import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createEmptyFrozenSkillPackage } from './estrategias/od-next/frozen-skill-package.mjs';
import { serializeOdNextPromptBundleV2 } from './estrategias/contratos/od-next-prompt-bundle-v2.mjs';
import { createSnapshot } from './estrategias/snapshots.mjs';
import {
  createStrategyTaskExecution,
  getStrategyTaskExecution,
} from './estrategias/task-store.mjs';
import {
  evaluateOdNextRollout,
  prepareStrategyIntake,
  readOdNextRolloutPolicy,
} from './estrategias.mjs';
import { strategyPackageHashFromDigests } from './estrategias/contratos/strategy-v2.mjs';
import { comporCabecalhoOdNext } from './estrategias/od-next/prompt-head.mjs';

// porta de apps/daemon/src/strategies/od-next/task-input-snapshot.ts:717-752
const HASH = value => crypto.createHash('sha256').update(value).digest('hex');
const canonicalJson = value => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => (
      `${JSON.stringify(key)}:${canonicalJson(value[key])}`
    )).join(',')}}`;
  }
  return JSON.stringify(value);
};

// porta de apps/daemon/src/strategies/od-next/task-input-snapshot.ts:571-752
function congelarManifesto({ raiz, taskExecutionId, taskType, agentId, sessionMode,
  projectRoot = raiz, arquivos = [], comentarios = [], linkedDirs = [], mcpServers = [] }) {
  const snapshotsRoot = path.join(raiz, 'task-input-snapshots');
  const snapshotDir = path.join(snapshotsRoot, taskExecutionId);
  fs.mkdirSync(snapshotsRoot, { recursive: true, mode: 0o700 });
  fs.mkdirSync(snapshotDir, { recursive: false, mode: 0o700 });
  fs.mkdirSync(path.join(snapshotDir, 'attachments'), { mode: 0o700 });
  const taskConfiguration = {
    schema: 'open-design.od-next-task-configuration/v1',
    taskType,
    locale: 'pt-BR',
    selectedAgentId: agentId,
    route: 'full_plan',
    mode: 'unresolved',
    configuration: { sessionMode, mediaExecution: { mode: 'disabled' } },
  };
  const attachments = [];
  const files = [];
  for (const relative of arquivos) {
    const sourcePath = path.resolve(projectRoot, relative);
    if (!sourcePath.startsWith(`${path.resolve(projectRoot)}${path.sep}`)) {
      throw new Error('Anexo do projeto fora da raiz segura.');
    }
    const stat = fs.lstatSync(sourcePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Anexo do projeto inválido.');
    const content = fs.readFileSync(sourcePath);
    const sha256 = HASH(content);
    const id = `attachment-${String(files.length + 1).padStart(3, '0')}`;
    const extension = path.extname(relative).slice(0, 12);
    const relativePath = `attachments/${id}${extension}`;
    fs.writeFileSync(path.join(snapshotDir, relativePath), content, { flag: 'wx', mode: 0o400 });
    files.push({ id, relativePath, kind: 'file', mediaType: 'application/octet-stream',
      bytes: content.length, sha256, sourcePathHash: HASH(Buffer.from(relative)) });
    attachments.push({ id, order: files.length, kind: 'file', reference: `task-input:${relativePath}`,
      mediaType: 'application/octet-stream', bytes: content.length, sha256 });
  }
  const requestInputFacts = {
    schema: 'open-design.od-next-request-input-facts/v1',
    attachmentTransport: {
      scheme: 'task-input',
      rootEnvironmentVariable: 'OD_TASK_INPUT_DIR',
      access: 'out_of_band',
    },
    attachments,
    comments: { count: comentarios.length },
    workspace: {
      project: { reference: 'workspace:project', access: 'out_of_band' },
      linkedDirectories: linkedDirs.map((entry, index) => ({
        reference: `linked-dir:${index + 1}:${HASH(Buffer.from(String(entry)))}`,
        access: 'out_of_band',
      })),
    },
    mcp: { serverCount: mcpServers.length, registration: 'out_of_band' },
  };
  const manifest = {
    schema: 'open-design.od-next-task-input-snapshot/v1',
    taskExecutionId,
    taskConfiguration,
    requestInputFacts,
    files,
  };
  const bytes = Buffer.from(JSON.stringify(manifest));
  fs.writeFileSync(path.join(snapshotDir, 'manifest.json'), bytes, { flag: 'wx', mode: 0o400 });
  return { snapshotDir, manifest, manifestSha256: HASH(bytes) };
}

// porta de apps/daemon/src/plugins/strategy-package.ts:130-222 e plugins/snapshots.ts:70-145
function strategyBinding(assets, taskType) {
  const file = path.join(assets, 'plugins/scenarios/od-next-strategy/open-design.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const strategy = manifest.od.strategy;
  const profile = strategy.assets.taskProfiles.find(item => item.taskType === taskType);
  if (!profile) throw new Error(`OD Next não oferece perfil ${taskType}.`);
  const paths = ['./open-design.json', './SKILL.md', strategy.assets.core.path,
    strategy.assets.orchestration.path, profile.path, strategy.assets.taskProfileMapping.path,
    ...(profile.resources || []).map(resource => resource.path)];
  const assetDigests = paths.map(relative => ({
    path: relative,
    sha256: HASH(fs.readFileSync(path.join(
      path.dirname(file), relative.replace(/^\.\//, ''),
    ))),
  })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const binding = {
    schema: 'open-design.applied-strategy/v2',
    id: strategy.id,
    version: manifest.version,
    packageHash: strategyPackageHashFromDigests(assetDigests),
    assetDigests,
    selectedTaskProfile: {
      taskType,
      version: profile.version,
      path: profile.path,
      sha256: assetDigests.find(item => item.path === profile.path)?.sha256,
    },
    taskProfileVersions: [profile.version],
    promptRecipe: strategy.promptRecipe,
  };
  return { manifest, strategy, profile, binding, assetDigests };
}

// porta de apps/daemon/src/strategies/od-next/initial-prompt-bundle-service.ts:341-397
function comporPromptBundle({ assets, taskType, profile, binding, snapshotId, taskConfiguration,
  requestInputFacts, systemPrompt, texto }) {
  const root = path.join(assets, 'plugins/scenarios/od-next-strategy');
  const ler = relative => fs.readFileSync(path.join(root, relative), 'utf8');
  const core = ler('assets/core-system-prompt.md');
  const orchestration = ler('assets/general-orchestration.md');
  const taskSkill = ler(profile.path.replace(/^\.\//, ''));
  const pipeline = binding.manifest.od.pipeline.stages.map(stage => ({
    name: stage.id,
    atoms: stage.atoms.map(name => {
      const atomPath = path.join(assets, 'plugins/atoms', name, 'SKILL.md');
      if (!fs.existsSync(atomPath)) return { name };
      const raw = fs.readFileSync(atomPath, 'utf8');
      const close = raw.startsWith('---') ? raw.indexOf('\n---', 3) : -1;
      const body = (close < 0 ? raw : raw.slice(close + 4)).replace(/^\r?\n/, '').trim();
      return { name, body };
    }),
  }));
  const head = comporCabecalhoOdNext({
    recipe: binding.strategy.promptRecipe,
    strategyId: binding.strategy.id,
    strategyVersion: binding.manifest.version,
    taskProfileVersion: profile.version,
    taskType,
    executionProfile: 'filesystem',
    coreStrategy: core,
    generalOrchestration: orchestration,
    taskSkill,
    activeStages: pipeline,
  });
  return serializeOdNextPromptBundleV2({
    coreSystemPrompt: head.coreSystemPrompt,
    sessionSkills: head.sessionSkills,
    activeStages: head.activeStages,
    taskMetadata: { taskType, taskConfiguration },
    context: {
      recipeIdentity: { ...head.recipeIdentity, appliedSnapshot: snapshotId },
      ...(requestInputFacts ? { requestInputFacts } : {}),
      clientSystemPrompt: systemPrompt,
    },
    userFirstPrompt: texto,
  });
}

// porta de packages/contracts/src/plugins/scenario-defaults.ts:107-125.
export function perfilOdNextParaProjeto(projeto = {}) {
  const kind = projeto.kind;
  const metadata = projeto.metadata || {};
  if (metadata.intent === 'marketing') {
    return kind === 'prototype' ? 'marketing' : null;
  }
  if (metadata.intent === 'motion-design') {
    return kind === 'video' ? 'motion-design' : null;
  }
  if (metadata.intent === 'hyperframes') {
    return kind === 'video' ? 'hyperframes' : null;
  }
  if (metadata.intent != null) return null;
  if (kind === 'deck' || kind === 'ppt') return 'ppt';
  return kind === 'prototype' ? 'prototype' : null;
}

// porta de apps/daemon/src/routes/runs.ts:2539-2596
export function prepararRunOdNext({ store, raiz, assets, projectId, conversationId,
  texto, systemPrompt, run, project = {}, agentId = run.agentId, env = process.env }) {
  if (typeof agentId !== 'string' || !agentId) throw new Error('OD Next exige o agente selecionado pelo host.');
  // porta de apps/daemon/src/strategies/od-next/rollout.ts:102-111.
  const taskType = perfilOdNextParaProjeto(project);
  if (!taskType) return null;
  const rolloutDecision = evaluateOdNextRollout({
    policy: readOdNextRolloutPolicy(env),
    assignmentIdentity: `${projectId}:${conversationId}`,
    taskType,
    agentId,
    sourceKind: 'bundled',
    routeApplicability: 'eligible',
  });
  if (rolloutDecision.effectiveMode !== 'active') {
    throw new Error(`OD Next rollout não ativo: ${rolloutDecision.reasonCodes.join(',')}`);
  }
  const taskExecutionId = `odnext_${crypto.randomUUID().replaceAll('-', '')}`;
  const frozenSkillPackage = createEmptyFrozenSkillPackage();
  const projectRoot = project.dir || raiz;
  const resolved = strategyBinding(assets, taskType);
  const files = Array.isArray(project.files) ? project.files.slice().sort() : [];
  const comentarios = Array.isArray(project.comments) ? project.comments : [];
  const linkedDirs = Array.isArray(project.linkedDirs) ? project.linkedDirs : [];
  const mcpServers = Array.isArray(project.mcpServers) ? project.mcpServers : [];
  let frozen;
  let applied;
  let insertedProject = false;
  let insertedConversation = false;
  try {
    frozen = congelarManifesto({ raiz, taskExecutionId, taskType, agentId,
      sessionMode: 'design', projectRoot, arquivos: files,
      comentarios, linkedDirs, mcpServers });
  // Pais mínimos: porta de apps/daemon/src/db.ts:107-118 (projects) e :202-217 (conversations).
  insertedProject = !store.db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
  insertedConversation = !store.db.prepare('SELECT id FROM conversations WHERE id = ?')
    .get(conversationId);
  store.db.prepare(`INSERT INTO projects (id, created_at, updated_at)
    VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at`)
    .run(projectId, Date.now(), Date.now());
  store.db.prepare(`INSERT INTO conversations (id, project_id, created_at, updated_at)
    VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at`)
    .run(conversationId, projectId, Date.now(), Date.now());
  applied = createSnapshot(store.db, {
    projectId,
    conversationId,
    pluginId: resolved.strategy.id,
    pluginVersion: resolved.manifest.version,
    manifestSourceDigest: HASH(fs.readFileSync(
      path.join(assets, 'plugins/scenarios/od-next-strategy/open-design.json'),
    )),
    strategy: resolved.binding,
    taskKind: 'new-generation',
    inputs: {
      projectFiles: files.map(file => ({ path: file,
        sha256: HASH(fs.readFileSync(path.join(projectRoot, file))) })),
      comments: comentarios,
      linkedDirectories: linkedDirs,
      mcpServers,
    },
    resolvedContext: {
      atoms: resolved.manifest.od.pipeline.stages.flatMap(stage => stage.atoms),
    },
    pipeline: resolved.manifest.od.pipeline,
    resolvedSource: path.dirname(path.join(assets, 'plugins/scenarios/od-next-strategy/open-design.json')),
    marketplaceTrust: 'bundled',
    capabilitiesGranted: resolved.manifest.od.capabilities,
    capabilitiesRequired: [],
    assetsStaged: files.map(file => ({ path: file,
      sha256: HASH(fs.readFileSync(path.join(projectRoot, file))) })),
    connectorsRequired: [],
    connectorsResolved: [],
    mcpServers,
    pluginTitle: resolved.manifest.title,
    pluginDescription: resolved.manifest.description,
  });
  const taskConfiguration = frozen.manifest.taskConfiguration;
  const promptBundleText = comporPromptBundle({
    assets,
    taskType,
    profile: resolved.profile,
    binding: resolved,
    snapshotId: applied.snapshotId,
    taskConfiguration: canonicalJson(taskConfiguration),
    requestInputFacts: canonicalJson(frozen.manifest.requestInputFacts),
    systemPrompt,
    texto,
  });
  createStrategyTaskExecution(store.db, {
    taskExecutionId,
    projectId,
    conversationId,
    snapshotId: applied.snapshotId,
    selectedAgentId: agentId,
    initialRunId: run.id,
    sessionMode: 'design',
    frozenSkillPackage,
    promptBundleText,
    taskInputManifestSha256: frozen.manifestSha256,
  });
  const prepared = prepareStrategyIntake(
    id => getStrategyTaskExecution(store.db, id),
    {
    taskExecutionId,
    intake: {
      inputRefs: [{ id: 'request', accessible: true }],
      selectedAgentAvailable: true,
      taskProfileAvailable: true,
      dependencies: [],
    },
    },
  );
  if (!prepared.ok) throw new Error(`OD Next rollout preflight blocked: ${prepared.reasonCodes.join(',')}`);
  return {
    taskExecutionId,
    snapshotId: applied.snapshotId,
    promptBundleSha256: HASH(promptBundleText),
    taskInputManifestSha256: frozen.manifestSha256,
    rolloutDecision,
    task: getStrategyTaskExecution(store.db, taskExecutionId),
    promptBundleText,
  };
  } catch (error) {
    try {
      store.db.prepare('DELETE FROM strategy_task_runs WHERE task_execution_id = ?')
        .run(taskExecutionId);
      store.db.prepare('DELETE FROM strategy_task_executions WHERE task_execution_id = ?')
        .run(taskExecutionId);
      if (applied?.snapshotId) {
        store.db.prepare('DELETE FROM applied_plugin_snapshots WHERE id = ?')
          .run(applied.snapshotId);
      }
      if (insertedConversation) {
        store.db.prepare('DELETE FROM conversations WHERE id = ?').run(conversationId);
      }
      if (insertedProject) store.db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
      const partialSnapshotDir = frozen?.snapshotDir
        || path.join(raiz, 'task-input-snapshots', taskExecutionId);
      fs.rmSync(partialSnapshotDir, { recursive: true, force: true });
      const snapshotsRoot = path.dirname(partialSnapshotDir);
      if (fs.existsSync(snapshotsRoot) && fs.readdirSync(snapshotsRoot).length === 0) {
        fs.rmdirSync(snapshotsRoot);
      }
    } catch (cleanupError) {
      error.cleanupError = cleanupError;
    }
    throw error;
  }
}
