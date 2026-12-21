// porta de apps/daemon/src/routes/automation.ts:31-120 e automations/automation-*.ts.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarAppHttp, comTravasKoema } from './marca/rotas-http.mjs';

// porta de apps/daemon/src/automation-templates.ts:14 — catalog.
const templates = [
  { id: 'ingest-source-memory-tree', title: 'Ingest source into memory tree',
    description: 'Turn uploaded, URL, repo, connector, artifact, or chat content into reviewable memory nodes.',
    purpose: 'Keep durable project and user knowledge available to future agent runs.',
    triggerKinds: ['manual', 'schedule', 'connector'],
    sourceKinds: ['upload', 'url', 'repo', 'connector', 'artifact', 'chat'],
    stages: [{ id: 'ingest', kind: 'ingest', title: 'Capture source' },
      { id: 'canonicalize', kind: 'canonicalize', title: 'Canonicalize content' },
      { id: 'classify', kind: 'classify', title: 'Classify memory scope' },
      { id: 'propose', kind: 'propose', title: 'Propose memory nodes' }],
    outputSinks: ['memory'], reviewPolicy: 'always', tokenCompression: 'balanced',
    tags: ['memory', 'ingestion'] },
  { id: 'extract-design-system', title: 'Extract design system',
    description: 'Draft a DESIGN.md from brand docs, screenshots, repos, connectors, websites, or strong artifacts.',
    purpose: 'Make the design-system tree evolve from real source material and successful outputs.',
    triggerKinds: ['manual', 'connector', 'project-event'],
    sourceKinds: ['upload', 'url', 'repo', 'connector', 'artifact'],
    stages: [{ id: 'ingest', kind: 'ingest', title: 'Capture design source' },
      { id: 'compress', kind: 'compress', title: 'Compact source context' },
      { id: 'agent-run', kind: 'agent-run', title: 'Draft DESIGN.md' },
      { id: 'propose', kind: 'propose', title: 'Create design-system proposal' }],
    outputSinks: ['design-system', 'memory'], reviewPolicy: 'always', tokenCompression: 'balanced',
    tags: ['design-system', 'self-evolution'] },
  { id: 'crystallize-run-into-skill', title: 'Crystallize successful run into skill',
    description: 'Convert a completed run into a draft SKILL.md, examples, and follow-up test prompts.',
    purpose: 'Let repeated design work become reusable agent capability.',
    triggerKinds: ['manual', 'project-event'], sourceKinds: ['artifact', 'chat'],
    stages: [{ id: 'classify', kind: 'classify', title: 'Find reusable workflow' },
      { id: 'agent-run', kind: 'agent-run', title: 'Draft skill files' },
      { id: 'propose', kind: 'propose', title: 'Create skill proposal' }],
    outputSinks: ['skill', 'memory'], reviewPolicy: 'always', tokenCompression: 'balanced',
    tags: ['skills', 'crystallization'] },
  { id: 'connector-digest-design-context', title: 'Connector digest to design context',
    description: 'Pull trusted connector updates into memory and artifact-ready design context.',
    purpose: 'Use scheduled connector activity as input for later design work without manual prompting.',
    triggerKinds: ['schedule', 'connector'], sourceKinds: ['connector'],
    stages: [{ id: 'ingest', kind: 'ingest', title: 'Pull connector updates' },
      { id: 'redact', kind: 'redact', title: 'Redact sensitive details' },
      { id: 'compress', kind: 'compress', title: 'Summarize high-volume updates' },
      { id: 'propose', kind: 'propose', title: 'Propose memory updates' }],
    outputSinks: ['memory', 'artifact'], reviewPolicy: 'trusted-source',
    tokenCompression: 'aggressive', tags: ['connectors', 'digest'] },
  { id: 'compress-project-context', title: 'Compress project context',
    description: 'Rewrite oversized source packets and memory nodes into compact, traceable context.',
    purpose: 'Control token pressure while preserving originals and provenance.',
    triggerKinds: ['manual', 'schedule'],
    sourceKinds: ['upload', 'url', 'repo', 'connector', 'artifact', 'chat'],
    stages: [{ id: 'classify', kind: 'classify', title: 'Select oversized context' },
      { id: 'compress', kind: 'compress', title: 'Apply compression policy' },
      { id: 'propose', kind: 'propose', title: 'Propose compact nodes' }],
    outputSinks: ['memory'], reviewPolicy: 'always', tokenCompression: 'aggressive',
    tags: ['compression', 'tokens'] },
  { id: 'promote-artifact-style', title: 'Promote artifact style',
    description: 'Extract reusable visual rules from a strong artifact into a design-system variant.',
    purpose: 'Turn successful generated design direction into reusable project style.',
    triggerKinds: ['manual', 'project-event'], sourceKinds: ['artifact'],
    stages: [{ id: 'classify', kind: 'classify', title: 'Score artifact style' },
      { id: 'agent-run', kind: 'agent-run', title: 'Extract visual rules' },
      { id: 'propose', kind: 'propose', title: 'Create design-system variant proposal' }],
    outputSinks: ['design-system', 'memory'], reviewPolicy: 'always', tokenCompression: 'balanced',
    tags: ['design-system', 'artifacts'] },
];

function read(file, key) {
  try { const data = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(data[key]) ? data[key] : []; }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

function write(file, key, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify({ [key]: rows }, null, 2), { flag: 'wx', mode: 0o600 });
  fs.renameSync(temp, file);
}

function slug(value) {
  return String(value || 'proposal').toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 80) || 'proposal';
}

function bodyObject(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }

function targetSlug(proposal, kind) {
  const folder = kind === 'skill' ? 'skills' : 'design-systems';
  const leaf = kind === 'skill' ? 'SKILL.md' : 'DESIGN.md';
  const match = new RegExp('^' + folder + '/([^/]+)/' + leaf + '$')
    .exec(String(proposal.targetRef || ''));
  const candidate = match?.[1] || proposal.metadata?.slug;
  return typeof candidate === 'string' && /^[a-z0-9][a-z0-9._-]{1,79}$/.test(candidate)
    ? candidate : slug(proposal.title);
}

// porta de apps/daemon/src/routes/routine.ts:267 — template routes.
function templateRoutes(app, dados) {
  const file = path.join(dados, 'automation-templates', 'templates.json');
  app.get('/api/automation-templates', (_req, res) => {
    try {
      const user = read(file, 'templates');
      res.json({ templates: [...templates, ...user.filter(item => !templates.some(t => t.id === item.id))] });
    } catch (error) { res.status(500).json({ error: String(error.message || error) }); }
  });
  app.get('/api/automation-templates/:id', (req, res) => {
    try {
      const user = read(file, 'templates');
      const template = [...templates, ...user].find(item => item.id === req.params.id);
      if (!template) return res.status(404).json({ error: 'automation template not found' });
      res.json({ template });
    } catch (error) { res.status(500).json({ error: String(error.message || error) }); }
  });
}

// porta de apps/daemon/src/automation-ingestions.ts:91 — source ingestion.
function ingest(dados, input) {
  if (typeof input.sourceKind !== 'string'
    || !['upload', 'url', 'repo', 'connector', 'artifact', 'chat'].includes(input.sourceKind)) {
    throw new Error('sourceKind must be one of upload, url, repo, connector, artifact, chat');
  }
  if (typeof input.bodyMarkdown !== 'string' || !input.bodyMarkdown.trim()) {
    throw new Error('bodyMarkdown is required');
  }
  const template = templates.find(item => item.id === input.templateId);
  const id = `packet_${crypto.randomUUID()}`;
  const original = input.bodyMarkdown.trim();
  const mode = ['off', 'balanced', 'aggressive'].includes(input.tokenCompression)
    ? input.tokenCompression : template?.tokenCompression || 'balanced';
  const validSinks = new Set(['memory', 'skill', 'design-system', 'automation-template', 'artifact']);
  const requestedSinks = Array.isArray(input.candidateSinks) ? input.candidateSinks : template?.outputSinks || ['memory'];
  const candidateSinks = [...new Set(requestedSinks.filter(item => validSinks.has(item)))];
  const beforeTokens = Math.max(1, Math.ceil(original.length / 4));
  const maxChars = mode === 'aggressive' ? 1600 : 3200;
  const compacted = mode !== 'off' && original.length > maxChars;
  const body = compacted ? `${original.slice(0, maxChars).trimEnd()}\n\n> Full source preserved in packet ${id}.` : original;
  const afterTokens = Math.max(1, Math.ceil(body.length / 4));
  const sourceRef = String(input.sourceRef || input.connectorId || input.artifactId
    || input.conversationId || input.sourceKind).trim();
  const title = String(input.title || original.split(/\r?\n/).map(line => line.replace(/^#+\s*/, '').trim())
    .find(Boolean) || `${input.sourceKind} source`).slice(0, 100);
  const capturedAt = new Date().toISOString();
  const packet = {
    id, sourceEventId: `source_event_${crypto.randomUUID()}`,
    sourceKind: input.sourceKind, sourceRef, title,
    bodyMarkdown: original, capturedAt,
    sensitivity: ['public', 'workspace', 'private', 'secret-adjacent'].includes(input.sensitivity)
      ? input.sensitivity : 'workspace',
    candidateSinks: candidateSinks.length ? candidateSinks : ['memory'],
    tokenStats: { originalTokens: beforeTokens, canonicalTokens: beforeTokens,
      compressedTokens: afterTokens, compressionRatio: beforeTokens ? Number((afterTokens / beforeTokens).toFixed(3)) : 1 },
    capabilityHints: Array.isArray(input.capabilityHints) ? input.capabilityHints
      : input.connectorId ? [`connector:${input.connectorId}`] : [],
    provenance: [{ kind: input.sourceKind,
      label: [input.connectorId, input.accountLabel, title].filter(Boolean).join(' / ') || title,
      ref: sourceRef, ...(sourceRef.startsWith('http://') || sourceRef.startsWith('https://') ? { url: sourceRef } : {}) }],
    attachments: [],
    metadata: Object.fromEntries(Object.entries({ templateId: template?.id, projectId: input.projectId,
      connectorId: input.connectorId, accountLabel: input.accountLabel, artifactId: input.artifactId,
      conversationId: input.conversationId, ...(input.metadata || {}) }).filter(([, value]) => value !== undefined)),
  };
  const packetFile = path.join(dados, 'automation-source-packets', 'packets.json');
  const packets = read(packetFile, 'packets');
  packets.unshift(packet);
  write(packetFile, 'packets', packets);
  const compressionReport = {
    mode, status: mode === 'off' ? 'skipped' : compacted ? 'applied' : 'skipped',
    beforeTokens, afterTokens,
    summary: mode === 'off' ? 'Token compression disabled for this ingestion.'
      : compacted ? 'Trimmed oversized source context while preserving the original packet.'
        : 'Source packet was already below the compression threshold.',
    preservedSourcePacketId: id,
  };
  const proposalTime = new Date().toISOString();
  const proposals = (packet.candidateSinks || []).filter(sink =>
    ['memory', 'skill', 'design-system', 'automation-template'].includes(sink)).map(sink => {
    const slugged = slug(title);
    const targetKind = sink === 'memory' ? 'memory-node' : sink;
    let patch;
    if (sink === 'memory') {
      patch = { format: 'json', after: JSON.stringify({ name: title,
        description: `Ingested from ${packet.sourceKind}: ${sourceRef}`,
        type: input.memoryType || 'project', body: `# ${title}\n\nSource: ${packet.sourceKind} ${sourceRef}`
          + `\nSource packet: ${id}\n\n${body}` }, null, 2),
      diffSummary: 'Creates one editable memory-tree entry from the ingested source packet.' };
    } else if (sink === 'design-system') {
      patch = { format: 'markdown', after: [`# ${title} Design System`, '', '> Category: Self-evolved',
        '> Surface: web', '', '## Source Provenance', '', `- Source kind: ${packet.sourceKind}`,
        `- Source ref: ${sourceRef}`, `- Source packet: ${id}`, '', '## Extracted Direction', '', body,
        '', '## Evolution Notes', '', '- Review, rename, and tighten tokens before promoting this into the active catalogue.'].join('\n'),
      diffSummary: 'Creates a reviewable DESIGN.md draft from the source packet.' };
    } else if (sink === 'skill') {
      patch = { format: 'markdown', after: ['---', `name: "${title} skill"`,
        `description: "Self-evolved from ${packet.sourceKind} ${sourceRef}"`, 'triggers:', `  - "${title}"`,
        '---', '', `# ${title} skill`, '', `Source packet: ${id}`, '', '## When To Use', '',
        'Use this skill when a future request matches the workflow or reusable design guidance below.',
        '', '## Workflow', '', body].join('\n') };
    } else {
      patch = { format: 'json', after: JSON.stringify({ id: slugged, title,
        description: `Self-evolved from ${packet.sourceKind} ${sourceRef}`,
        purpose: `Reuse reviewed context from ${title}.`, triggerKinds: ['manual'],
        sourceKinds: [packet.sourceKind], stages: [{ id: 'ingest', kind: 'ingest', title: 'Capture source' },
          { id: 'propose', kind: 'propose', title: 'Create proposals' }], outputSinks: ['memory'],
        reviewPolicy: 'always', tokenCompression: mode, tags: ['self-evolution'] }, null, 2) };
    }
    return { id: `proposal_${crypto.randomUUID()}`,
      title: `${sink === 'memory' ? 'Memory' : sink === 'skill' ? 'Skill' : 'Design system'}: ${title}`,
      summary: `Draft a ${targetKind} proposal from ${packet.sourceKind} source ${sourceRef}.`,
      targetKind, action: 'create', status: 'pending-review', reviewPolicy: 'always',
      createdAt: proposalTime, updatedAt: proposalTime, sourcePacketIds: [id],
      ...(sink === 'memory' ? {} : { targetRef: `${sink === 'skill' ? 'skills' : 'design-systems'}`
        + `/${slugged}/${sink === 'skill' ? 'SKILL.md' : 'DESIGN.md'}` }),
      patch, compressionReport, metadata: { sourceKind: packet.sourceKind, sourceRef, slug: slugged } };
  });
  if (proposals.length) {
    const proposalFile = path.join(dados, 'automation-proposals', 'proposals.json');
    write(proposalFile, 'proposals', [...proposals, ...read(proposalFile, 'proposals')]);
  }
  return { packet, compressionReport, proposals };
}

// porta de apps/daemon/src/automation-proposals.ts:249 — proposal application.
function applyProposal(dados, proposal) {
  if (!['pending-review', 'draft'].includes(proposal.status)) {
    throw new Error(`proposal ${proposal.id} is ${proposal.status}, not reviewable`);
  }
  const text = String(proposal.patch?.after || '').trimEnd() + '\n';
  let result;
  if (proposal.targetKind === 'memory-node') {
    let entry;
    try { entry = JSON.parse(proposal.patch?.after || ''); }
    catch { throw new Error('proposal patch.after is not valid JSON'); }
    const memoryId = proposal.targetRef || String(entry.type || 'project') + '_'
      + slug(entry.name || proposal.title).replace(/-/g, '_');
    if (!/^[a-z0-9_]{1,96}$/.test(memoryId)) throw new Error('memory id is invalid');
    const dir = path.join(dados, 'memory', 'entries');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, `${memoryId}.md`), text, { mode: 0o600 });
    result = { memoryId, action: proposal.action };
  } else if (proposal.targetKind === 'skill' || proposal.targetKind === 'design-system') {
    const folder = proposal.targetKind === 'skill' ? 'skills' : 'design-systems';
    const leaf = proposal.targetKind === 'skill' ? 'SKILL.md' : 'DESIGN.md';
    const slugged = targetSlug(proposal, proposal.targetKind);
    const dir = path.join(dados, folder, slugged);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, leaf), text, { mode: 0o600 });
    result = proposal.targetKind === 'skill'
      ? { skillSlug: slugged, action: proposal.action, path: `${folder}/${slugged}/${leaf}` }
      : { designSystemId: slugged, action: proposal.action, path: `${folder}/${slugged}/${leaf}` };
  } else if (proposal.targetKind === 'automation-template') {
    let template;
    try { template = JSON.parse(proposal.patch.after); } catch { throw new Error('proposal patch.after is not valid JSON'); }
    if (templates.some(item => item.id === template.id)) throw new Error('cannot overwrite built-in automation template');
    if (!/^[a-z0-9][a-z0-9._-]{1,95}$/.test(template.id || '')) throw new Error('automation template id is invalid');
    const file = path.join(dados, 'automation-templates', 'templates.json');
    const saved = read(file, 'templates').filter(item => item.id !== template.id);
    saved.push(template);
    write(file, 'templates', saved);
    result = { automationTemplateId: template.id, action: proposal.action,
      path: `automation-templates/${template.id}.json` };
  } else {
    throw new Error(`proposal target ${proposal.targetKind} needs a specialized applier`);
  }
  return result;
}

// porta de apps/daemon/src/routes/automation.ts:31 — automation data routes.
export function registrarRotasAutomacaoDados({ dados, hosts, token, soLeitura = false }) {
  const app = criarAppHttp();
  templateRoutes(app, dados);
  const packetsFile = path.join(dados, 'automation-source-packets', 'packets.json');
  const proposalsFile = path.join(dados, 'automation-proposals', 'proposals.json');
  app.get('/api/automation-source-packets', (req, res) => {
    try {
      const all = read(packetsFile, 'packets').sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
      const limit = Number(req.query.limit);
      res.json({ packets: limit > 0 ? all.slice(0, Math.floor(limit)) : all });
    } catch (error) { res.status(500).json({ error: String(error.message || error) }); }
  });
  app.post('/api/automation-ingestions', (req, res) => {
    try { res.json(ingest(dados, bodyObject(req.body))); }
    catch (error) { res.status(400).json({ error: String(error.message || error) }); }
  });
  app.get('/api/automation-source-packets/:id', (req, res) => {
    const packet = read(packetsFile, 'packets').find(item => item.id === req.params.id);
    if (!packet) return res.status(404).json({ error: 'automation source packet not found' });
    res.json({ packet });
  });
  app.get('/api/automation-proposals', (req, res) => {
    const status = req.query.status;
    const all = read(proposalsFile, 'proposals');
    res.json({ proposals: status && status !== 'all' ? all.filter(item => item.status === status) : all });
  });
  app.post('/api/automation-proposals', (req, res) => {
    const body = bodyObject(req.body);
    if (typeof body.title !== 'string' || !body.title.trim()) return res.status(400).json({ error: 'proposal title is required' });
    if (typeof body.summary !== 'string' || !body.summary.trim()) return res.status(400).json({ error: 'proposal summary is required' });
    if (!body.patch || typeof body.patch !== 'object') return res.status(400).json({ error: 'proposal patch is required' });
    const now = new Date().toISOString();
    const proposal = { ...body, id: body.id || `proposal_${crypto.randomUUID()}`,
      title: body.title.trim(), summary: body.summary.trim(), status: body.status || 'pending-review',
      reviewPolicy: body.reviewPolicy || 'always', createdAt: now, updatedAt: now };
    const all = read(proposalsFile, 'proposals').filter(item => item.id !== proposal.id);
    all.push(proposal); write(proposalsFile, 'proposals', all); res.json({ proposal });
  });
  app.get('/api/automation-proposals/:id', (req, res) => {
    const proposal = read(proposalsFile, 'proposals').find(item => item.id === req.params.id);
    if (!proposal) return res.status(404).json({ error: 'automation proposal not found' });
    res.json({ proposal });
  });
  app.post('/api/automation-proposals/:id/apply', (req, res) => {
    try {
      const all = read(proposalsFile, 'proposals');
      const proposal = all.find(item => item.id === req.params.id);
      if (!proposal) return res.status(404).json({ error: 'automation proposal not found' });
      const result = applyProposal(dados, proposal);
      proposal.status = 'applied'; proposal.updatedAt = new Date().toISOString();
      proposal.metadata = { ...(proposal.metadata || {}), appliedResult: result };
      write(proposalsFile, 'proposals', all); res.json({ proposal, result });
    } catch (error) {
      const message = String(error.message || error);
      res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });
  app.post('/api/automation-proposals/:id/reject', (req, res) => {
    const all = read(proposalsFile, 'proposals');
    const proposal = all.find(item => item.id === req.params.id);
    if (!proposal) return res.status(404).json({ error: 'automation proposal not found' });
    if (!['pending-review', 'draft'].includes(proposal.status)) {
      return res.status(400).json({ error: `proposal ${proposal.id} is ${proposal.status}, not reviewable` });
    }
    proposal.status = 'rejected'; proposal.updatedAt = new Date().toISOString();
    const reason = bodyObject(req.body).reason;
    if (typeof reason === 'string' && reason.trim()) proposal.metadata = { ...(proposal.metadata || {}), rejectedReason: reason.trim() };
    write(proposalsFile, 'proposals', all); res.json({ proposal });
  });
  return comTravasKoema(app, { hosts, token, soLeitura });
}
