import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { collectDesignSystemSourceContext, mergeSourceContextIntoInput } from './source-context.mjs';
import { createUserDesignSystem } from './usuario.mjs';

const GENERATION_STEPS = [
  ['explore-resources', 'Explore provided resources'],
  ['create-draft', 'Create design system draft'],
  ['generate-files', 'Generate preview cards and files'],
  ['register-files', 'Register files for review'],
  ['prepare-review', 'Prepare review workspace'],
];
const REVISION_STEPS = [
  ['read-draft', 'Read current draft'],
  ['apply-feedback', 'Apply requested changes'],
  ['create-revision', 'Create pending revision'],
  ['prepare-review', 'Prepare updated review'],
];
const TOKEN_STEPS = [
  ['read-token-report', 'Read token quality report'],
  ['assess-evidence', 'Assess schema evidence'],
  ['draft-contract-review', 'Draft contract rebuild review'],
  ['create-revision', 'Create pending revision'],
  ['prepare-review', 'Prepare token review'],
];

// porta de apps/daemon/src/design-systems/generation-jobs.ts:121
export function createDesignSystemGenerationJobStore(options = {}) {
  const jobs = new Map();
  const now = options.now || (() => new Date().toISOString());
  const idFactory = options.idFactory || crypto.randomUUID;
  const delayMs = options.delayMs ?? 280;
  const revisions = options.revisions || new Map();
  const createDraft = options.createDesignSystem || createDesignSystemDraft;
  const readDraft = options.readDesignSystem || defaultReadDesignSystem;
  const listDraftFiles = options.listFiles || defaultListFiles;

  // porta de apps/daemon/src/design-systems/generation-jobs.ts:131 (+ run, :192)
  function start(input, createDesignSystemForJob = createDraft) {
    return enqueue('generation', GENERATION_STEPS, input, async job => {
      let enrichedInput = input;
      await step(job, 'explore-resources', async () => {
        await delay(delayMs);
        const context = await safeCollect(options.collectSourceContext || collectDesignSystemSourceContext, input);
        enrichedInput = mergeSourceContextIntoInput(input, context);
        setMessage(job, 'explore-resources', sourceSummary(input, context));
      });
      let created;
      await step(job, 'create-draft', async () => {
        created = await createDesignSystemForJob(options.root, enrichedInput);
        job.designSystemId = created.id;
        setMessage(job, 'create-draft', `Created ${created.title}`);
      });
      await step(job, 'generate-files', async () => {
        await delay(delayMs);
        setMessage(job, 'generate-files', 'Generated DESIGN.md, README.md, SKILL.md, tokens, previews, and context files');
      });
      await step(job, 'register-files', async () => {
        const files = created?.id ? await listDraftFiles(options.root, created.id) : [];
        setMessage(job, 'register-files', `Registered ${files?.length ?? 0} files`);
      });
      await step(job, 'prepare-review', async () => {
        await delay(delayMs);
        setMessage(job, 'prepare-review', 'Review workspace is ready');
      });
      complete(job, 'succeeded', 'Design system ready for review');
    });
  }

  // porta de apps/daemon/src/design-systems/generation-jobs.ts:151 (+ runRevision, :231)
  function revise(input) {
    return enqueue('revision', REVISION_STEPS, input, async job => {
      const root = input.root ?? options.root;
      let body = input.body;
      const feedback = cleanFeedback(input.feedback);
      if (!feedback) throw new Error('Revision feedback is required');
      await step(job, 'read-draft', async () => {
        if (!body) body = await readDraft(root, input.designSystemId, { idPrefix: 'user:' });
        if (!body) throw new Error('Editable design system not found');
        setMessage(job, 'read-draft', `Loaded ${input.designSystemId}`);
      });
      let proposedBody;
      await step(job, 'apply-feedback', async () => {
        await delay(delayMs);
        proposedBody = applyRevision(body, feedback, input.sectionTitle);
        setMessage(job, 'apply-feedback', input.sectionTitle
          ? `Updated ${input.sectionTitle}` : 'Updated DESIGN.md');
      });
      await step(job, 'create-revision', async () => {
        const revision = await createRevision(options, revisions, root, input.designSystemId, {
          feedback, baseBody: body, proposedBody,
          ...(input.sectionTitle ? { sectionTitle: input.sectionTitle } : {}), jobId: job.id,
        });
        if (!revision) throw new Error('Could not create revision');
        job.revisionId = revision.id;
        job.designSystemId = input.designSystemId;
        setMessage(job, 'create-revision', `Created pending revision ${revision.id}`);
      });
      await reviewStep(job, delayMs, setMessage, 'Updated review is ready');
      complete(job, 'succeeded', 'Revision ready for review');
    });
  }

  // porta de apps/daemon/src/design-systems/generation-jobs.ts:169 (+ runTokenContractRebuild, :279)
  function rebuildTokenContract(input) {
    return enqueue('token-contract-rebuild', TOKEN_STEPS, input, async job => {
      const root = input.root ?? options.root;
      await step(job, 'read-token-report', async () => {
        await delay(delayMs);
        setMessage(job, 'read-token-report',
          `${input.decision.reportPath ?? 'source/token-contract.report.json'} (${input.decision.grade ?? 'unknown'} grade)`);
      });
      await step(job, 'assess-evidence', async () => {
        await delay(delayMs);
        const triggers = input.decision.triggers?.length
          ? input.decision.triggers.slice(0, 3).join('; ')
          : input.decision.forced ? 'Forced rebuild' : 'No quality trigger';
        setMessage(job, 'assess-evidence', triggers);
      });
      await step(job, 'draft-contract-review', async () => {
        await delay(delayMs);
        const count = input.decision.weakTokens?.length ?? 0;
        setMessage(job, 'draft-contract-review',
          `Prepared TOKEN_SCHEMA rebuild request (${count} weak token(s))`);
      });
      await step(job, 'create-revision', async () => {
        const revision = await createRevision(options, revisions, root, input.designSystemId, {
          feedback: input.feedback, baseBody: input.baseBody,
          proposedBody: input.proposedBody, sectionTitle: input.sectionTitle,
          jobId: job.id, ...(input.fileChanges?.length ? { fileChanges: input.fileChanges } : {}),
        });
        if (!revision) throw new Error('Could not create token contract revision');
        job.revisionId = revision.id;
        job.designSystemId = input.designSystemId;
        setMessage(job, 'create-revision', `Created pending token revision ${revision.id}`);
      });
      await reviewStep(job, delayMs, setMessage, 'Token contract rebuild is ready for review');
      complete(job, 'succeeded', 'Token contract rebuild ready for review');
    });
  }

  function get(id) {
    const job = jobs.get(id);
    return job ? snapshot(job) : null;
  }

  function update(id, patch) {
    const job = jobs.get(id);
    if (!job) throw Object.assign(new Error('job inexistente'), { status: 404 });
    Object.assign(job, patch, { updatedAt: now() });
    return snapshot(job);
  }

  function list() {
    return [...jobs.values()].map(snapshot);
  }

  function enqueue(kind, definitions, input, task) {
    const time = now();
    const job = {
      id: idFactory(), kind, status: 'queued', progress: 0,
      steps: definitions.map(([id, title]) => ({ id, title, status: 'pending' })),
      createdAt: time, updatedAt: time, message: kind === 'generation'
        ? 'Queued' : kind === 'revision' ? 'Queued revision' : 'Queued token contract rebuild',
      ...(input.designSystemId ? { designSystemId: input.designSystemId } : {}),
    };
    jobs.set(job.id, job);
    void (async () => {
      try {
        job.status = 'running';
        job.message = kind === 'generation' ? 'Starting generation'
          : kind === 'revision' ? 'Starting revision' : 'Starting token contract rebuild';
        touch(job);
        await task(job);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const running = job.steps.find(item => item.status === 'running');
        if (running) {
          running.status = 'failed';
          running.completedAt = now();
          running.message = message;
        }
        job.status = 'failed';
        job.error = message;
        job.message = 'Generation failed';
        job.completedAt = now();
        touch(job);
      }
    })();
    return snapshot(job);
  }

  return { start, revise, rebuildTokenContract, create: start, update, get, list };

  // porta de apps/daemon/src/design-systems/generation-jobs.ts:334 (o ramo de falha fica no catch de enqueue)
  async function step(job, id, task) {
    const current = job.steps.find(item => item.id === id);
    if (!current) throw new Error(`Unknown generation step: ${id}`);
    current.status = 'running';
    current.startedAt = now();
    touch(job);
    await task();
    current.status = 'succeeded';
    current.completedAt = now();
    job.progress = Math.round(job.steps.filter(item => item.status === 'succeeded').length
      / job.steps.length * 100);
    touch(job);
  }

  async function reviewStep(job, waitMs, message, text) {
    await step(job, 'prepare-review', async () => {
      await delay(waitMs);
      message(job, 'prepare-review', text);
    });
  }

  function setMessage(job, id, message) {
    const current = job.steps.find(item => item.id === id);
    if (current) current.message = message;
    touch(job);
  }

  function complete(job, status, message) {
    job.status = status;
    job.progress = 100;
    job.message = message;
    job.completedAt = now();
    touch(job);
  }

  function touch(job) {
    job.updatedAt = now();
  }

  function snapshot(job) {
    return structuredClone(job);
  }
}

// porta de apps/daemon/src/design-systems/generation-jobs.ts:318
export function updateDesignSystemGenerationRevision(root, designSystemId, revisionId, status) {
  const file = revisionPath(root, designSystemId, revisionId);
  if (!fs.existsSync(file)) return null;
  const revision = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (revision.status !== 'pending') return revision;
  if (!['accepted', 'rejected'].includes(status)) throw new Error('Invalid revision status');
  if (status === 'accepted') {
    const systemRoot = path.join(root, designSystemId.replace(/^user:/, ''));
    const designPath = path.join(systemRoot, 'DESIGN.md');
    const current = fs.readFileSync(designPath, 'utf8');
    if (current !== revision.baseBody) throw new Error('Design system changed since revision was created');
    fs.writeFileSync(designPath, revision.proposedBody, { mode: 0o600 });
    for (const change of revision.fileChanges || []) {
      const target = safeChild(systemRoot, change.path);
      const before = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
      if (before !== change.baseContent) throw new Error(`File changed since revision was created: ${change.path}`);
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
      fs.writeFileSync(target, change.proposedContent, { mode: 0o600 });
    }
  }
  revision.status = status;
  revision.updatedAt = new Date().toISOString();
  fs.writeFileSync(file, `${JSON.stringify(revision, null, 2)}\n`, { mode: 0o600 });
  return revision;
}

export function listDesignSystemGenerationRevisions(root, designSystemId) {
  const dir = path.join(root, designSystemId.replace(/^user:/, ''), '.revisions');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(name => name.endsWith('.json'))
    .map(name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function createRevision(options, memory, root, id, input) {
  if (options.createRevision) return options.createRevision(root, id, input);
  if (!root || !id) return null;
  const directory = path.join(root, id.replace(/^user:/, ''), '.revisions');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const revision = {
    id: crypto.randomUUID(), status: 'pending', ...input,
    createdAt: new Date().toISOString(),
  };
  const file = path.join(directory, `${revision.id}.json`);
  fs.writeFileSync(file, `${JSON.stringify(revision, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  memory.set(`${root}\0${id}\0${revision.id}`, revision);
  return revision;
}

// porta de apps/daemon/src/design-systems/generation-jobs.ts:408
async function safeCollect(collect, input) {
  try {
    return await collect(input);
  } catch (error) {
    return { github: [], notes: `Source context fetch failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

// porta de apps/daemon/src/design-systems/generation-jobs.ts:422
function sourceSummary(input, context) {
  const provenance = input.provenance;
  const counts = [
    provenance?.sourceUrls?.length ? `${provenance.sourceUrls.length} source link(s)` : '',
    provenance?.githubUrls?.length ? `${provenance.githubUrls.length} GitHub repo link(s)` : '',
    provenance?.localCodeFiles?.length ? `${provenance.localCodeFiles.length} local code reference(s)` : '',
    provenance?.figFiles?.length ? `${provenance.figFiles.length} Figma file(s)` : '',
    provenance?.assetFiles?.length ? `${provenance.assetFiles.length} asset(s)` : '',
  ].filter(Boolean);
  const base = counts.length > 0 ? counts.join(', ') : 'Using company context and notes';
  if (!context?.github?.length) return base;
  const readable = context.github.filter(repo => !repo.error).length;
  if (readable === 0) return `${base}; GitHub context unavailable`;
  return `${base}; read ${readable} GitHub repo(s)`;
}

// porta de apps/daemon/src/design-systems/generation-jobs.ts:442
function applyRevision(body, feedback, sectionTitle) {
  const section = sectionTitle?.trim();
  const title = section ? `Revision Request: ${section}` : 'Revision Request';
  const stamp = new Date().toISOString();
  return `${body.trim()}\n\n## ${title}\n\n${feedback}\n\n_Revision job applied at ${stamp}._\n`;
}

// porta de apps/daemon/src/design-systems/generation-jobs.ts:438
function cleanFeedback(value) {
  return String(value ?? '').trim().replace(/\n{3,}/g, '\n\n');
}

function revisionPath(root, id, revisionId) {
  const safeId = id.replace(/^user:/, '');
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(safeId)
    || !/^[a-z0-9-]{1,80}$/i.test(revisionId)) throw new Error('Invalid design system revision path');
  return path.join(root, safeId, '.revisions', `${revisionId}.json`);
}

function safeChild(root, relative) {
  if (typeof relative !== 'string' || !relative || relative.includes('\0')
    || relative.includes('\\') || path.isAbsolute(relative)
    || relative.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Invalid revision file path');
  }
  const target = path.resolve(root, relative);
  if (!target.startsWith(`${path.resolve(root)}${path.sep}`)) throw new Error('Revision path outside system');
  return target;
}

// porta de apps/daemon/src/design-systems/generation-jobs.ts:452
function delay(ms) {
  return ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve();
}

// Rascunho padrão do job (OD: createUserDesignSystem(root, input)); exportado para os testes portados.
export async function createDesignSystemDraft(root, input) {
  if (!root) throw new Error('Design system storage root is unavailable');
  const title = String(input.title || input.name || 'Design system').trim();
  const id = String(input.id || title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')).slice(0, 64);
  const summary = String(input.summary || '').trim();
  const sourceNotes = String(input.sourceNotes || '').trim();
  const category = input.category || 'Custom';
  const body = [
    '---',
    `name: ${title}`,
    `category: ${category}`,
    '---',
    '',
    `# ${title}`,
    '',
    summary,
    '',
    // porta de apps/daemon/src/design-systems/index.ts:3498 (só a linha de contexto; o corpo completo é do OD036)
    ...(sourceNotes ? [`Source context: ${sourceNotes}`, ''] : []),
  ].join('\n');
  const created = createUserDesignSystem({ root, id, name: title,
    category, designMd: body });
  return { ...created, id: `user:${created.id}`, title, body };
}

async function defaultReadDesignSystem(root, id) {
  const safeId = String(id || '').replace(/^user:/, '');
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(safeId)) return null;
  try {
    return fs.readFileSync(path.join(root, safeId, 'DESIGN.md'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function defaultListFiles(root, id) {
  const safeId = String(id || '').replace(/^user:/, '');
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(safeId)) return [];
  const directory = path.join(root, safeId);
  if (!fs.existsSync(directory)) return [];
  const files = [];
  const walk = (current, prefix = '') => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(current, entry.name), relative);
      else if (entry.isFile()) files.push({ path: relative });
    }
  };
  walk(directory);
  return files;
}
