// Porta de apps/daemon/src/automations/workspace-scope.ts, strategies/od-next/{coordinator,resolver,rollout}.ts e strategies/task-store.ts.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AGENT_DEFS } from './runtimes/index.mjs';
import { migrateStrategyTaskStore } from './estrategias/task-store.mjs';
import { migrateAppliedPluginSnapshotStore } from './estrategias/snapshots.mjs';

// Porta de apps/daemon/src/automations/workspace-scope.ts:18-67.
export function normalizePersistedAutomationWorkspaceScope(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const workspaceId = typeof value.workspaceId === 'string'
    ? value.workspaceId.trim()
    : '';
  const workspaceMemberId = typeof value.workspaceMemberId === 'string'
    ? value.workspaceMemberId.trim()
    : '';
  return workspaceId && workspaceMemberId
    ? { workspaceId, workspaceMemberId }
    : null;
}

export function bindProjectToPersistedAutomationWorkspace(
  ensureWorkspaceProject,
  scope,
  projectId,
  now,
) {
  if (!scope) return;
  ensureWorkspaceProject({
    projectId,
    workspaceId: scope.workspaceId,
    visibility: 'personal',
    resourceState: 'active',
    createdByWorkspaceMemberId: scope.workspaceMemberId,
    updatedByWorkspaceMemberId: scope.workspaceMemberId,
    syncState: 'local_only',
    resourceHubResourceId: null,
    cloudTombstonedAt: null,
    createdAt: now,
    updatedAt: now,
  });
}

export function resolverEscopoWorkspace({ projeto, permitido }) {
  const raiz = path.resolve(projeto?.dir || ''); if (!projeto?.dir || !path.isAbsolute(raiz)) throw new Error('projeto sem raiz absoluta');
  if (permitido && !permitido(raiz, projeto)) throw new Error('automação fora do escopo do workspace');
  return Object.freeze({ raiz, projeto: projeto.id, permite: alvo => { const p = path.resolve(raiz, String(alvo)); return p === raiz || p.startsWith(raiz + path.sep); } });
}

export function resolverEstrategia({ kind = 'prototype', experiencia = 'intermediaria', experimento = false } = {}) {
  const next = experimento || ['prototype', 'website', 'webapp'].includes(kind) && experiencia !== 'iniciante';
  return { id: next ? 'od-next' : 'classic', razao: next ? 'tipo e experiência atendem critérios OD Next' : 'fallback estável', requiereConfirmacao: false };
}

// Port of apps/daemon/src/strategies/od-next/resolver.ts:8-38.
function availabilityReasonCodes(values, prefix) {
  return values
    .filter((value) => !value.available)
    .map((value) => `${prefix}:${value.id}`)
    .sort();
}

export function runIntakePreflight(input) {
  const reasonCodes = [
    ...input.inputRefs
      .filter((value) => !value.accessible)
      .map((value) => `od_next_preflight_input_unavailable:${value.id}`)
      .sort(),
    ...(!input.selectedAgentAvailable
      ? ['od_next_preflight_agent_unavailable']
      : []),
    ...(!input.taskProfileAvailable
      ? ['od_next_preflight_task_profile_unavailable']
      : []),
    ...availabilityReasonCodes(
      input.dependencies,
      'od_next_preflight_dependency_unavailable',
    ),
  ];
  return {
    status: reasonCodes.length === 0 ? 'passed' : 'blocked',
    reasonCodes,
  };
}

// Port of apps/daemon/src/strategies/od-next/coordinator.ts:50-75.
export class OdNextCoordinatorError extends Error {
  constructor(message, reasonCodes) {
    super(message);
    this.name = 'OdNextCoordinatorError';
    this.reasonCodes = reasonCodes;
  }
}

export function prepareStrategyIntake(getTask, input) {
  if (typeof getTask !== 'function') {
    throw new TypeError('getTask é obrigatório');
  }
  const current = getTask(input.taskExecutionId);
  if (!current) {
    throw new OdNextCoordinatorError(
      `Unknown OD Next task execution ${input.taskExecutionId}.`,
      ['od_next_task_not_found'],
    );
  }
  if (
    current.route !== null
    || current.inputStage !== 'request'
    || current.runs.length !== 1
  ) {
    throw new OdNextCoordinatorError(
      'OD Next routes each new logical task exactly once.',
      ['od_next_route_already_locked'],
    );
  }
  if (current.outcome !== 'running') {
    throw new OdNextCoordinatorError(
      'Only a running request can be routed.',
      ['od_next_task_not_running'],
    );
  }
  const { reasonCodes } = runIntakePreflight(input.intake);
  return { ok: reasonCodes.length === 0, reasonCodes };
}

export function coordenarOdNext({ etapas = [], executar } = {}) {
  if (typeof executar !== 'function') throw new TypeError('executar é obrigatório');
  return async (contexto) => {
    const resultados = [];
    for (const etapa of etapas) {
      resultados.push(await executar(etapa, contexto, resultados));
    }
    return { estrategia: 'od-next', resultados };
  };
}

const ROLLOUT_MODES = new Set(['off', 'observe', 'active']);
const DEFAULT_ROLLOUT_TASK_TYPES = Object.freeze([
  'prototype', 'ppt', 'marketing', 'hyperframes', 'discovery', 'motion-design',
]);

function rolloutList(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

function rolloutBool(value, fallback) {
  if (value === undefined) return fallback;
  return value === '1' || String(value).toLowerCase() === 'true';
}

function requestedRolloutMode(env) {
  const raw = String(env.OD_NEXT_STRATEGY_ROLLOUT || '').trim();
  if (raw === '') return { mode: 'active', source: 'default' };
  return { mode: ROLLOUT_MODES.has(raw) ? raw : 'off', source: 'env' };
}

// porta de apps/daemon/src/strategies/od-next/rollout.ts:42-105.
export function readOdNextRolloutPolicy(env = process.env, _appConfig = null) {
  const requested = requestedRolloutMode(env);
  const requestedTypes = rolloutList(env.OD_NEXT_STRATEGY_TASK_TYPES).filter(
    (value) => DEFAULT_ROLLOUT_TASK_TYPES.includes(value),
  );
  const percent = Number(env.OD_NEXT_STRATEGY_ASSIGNMENT_PERCENT ?? '100');
  const agentIds = rolloutList(env.OD_NEXT_STRATEGY_AGENTS);
  return {
    requestedMode: requested.mode,
    requestedModeSource: requested.source,
    assignmentPercent: Number.isFinite(percent)
      ? Math.max(0, Math.min(100, percent))
      : 0,
    assignmentSalt: env.OD_NEXT_STRATEGY_ASSIGNMENT_SALT?.trim()
      || 'od-next-v2-rollout',
    contentEnabled: rolloutBool(
      env.OD_NEXT_STRATEGY_CONTENT_ENABLED,
      true,
    ),
    behaviorEnabled: rolloutBool(
      env.OD_NEXT_STRATEGY_BEHAVIOR_ENABLED,
      true,
    ),
    eligibleTaskTypes: requestedTypes.length
      ? requestedTypes
      : DEFAULT_ROLLOUT_TASK_TYPES,
    eligibleAgents: agentIds.length
      ? agentIds
      : AGENT_DEFS.map((agent) => agent.id),
    productionActiveApproved: rolloutBool(
      env.OD_NEXT_STRATEGY_PRODUCTION_ACTIVE_APPROVED,
      true,
    ),
    localSyntheticCanary: rolloutBool(
      env.OD_NEXT_STRATEGY_LOCAL_SYNTHETIC_CANARY,
      false,
    ),
  };
}

// porta de apps/daemon/src/strategies/od-next/rollout.ts:107-124.
export function odNextTaskTypeForProjectScenarioBinding(binding) {
  if (binding?.provenance !== 'automatic_default') return null;
  return ['prototype', 'ppt', 'marketing', 'hyperframes', 'motion-design']
    .includes(binding.taskProfile) ? binding.taskProfile : null;
}

// porta de apps/daemon/src/strategies/od-next/rollout.ts:126-130.
export function stableOdNextAssignmentBucket(identity, salt) {
  const digest = crypto.createHash('sha256').update(`${salt}:${identity}`).digest();
  return digest.readUInt32BE(0) % 10_000;
}

// porta de apps/daemon/src/strategies/od-next/rollout.ts:132-224.
export function evaluateOdNextRollout(input) {
  const { policy } = input;
  const assignmentBucket = stableOdNextAssignmentBucket(
    input.assignmentIdentity,
    policy.assignmentSalt,
  );
  const reasons = [];
  const applicability = input.routeApplicability || 'eligible';
  if (applicability === 'explicit_user') {
    reasons.push('od_next_rollout_explicit_user_authority');
  } else if (applicability === 'not_applicable') {
    reasons.push('od_next_rollout_not_applicable');
  }
  const evaluateEligibility = applicability === 'eligible';
  if (policy.requestedMode === 'off') reasons.push('od_next_rollout_off');
  if (!policy.contentEnabled) reasons.push('od_next_rollout_content_disabled');
  if (!policy.behaviorEnabled) reasons.push('od_next_rollout_behavior_disabled');
  if (evaluateEligibility && (!input.taskType
    || !policy.eligibleTaskTypes.includes(input.taskType))) {
    reasons.push('od_next_rollout_task_bucket_ineligible');
  }
  if (evaluateEligibility && (!input.agentId
    || !policy.eligibleAgents.includes(input.agentId))) {
    reasons.push('od_next_rollout_agent_ineligible');
  }
  if (evaluateEligibility && input.sourceKind !== 'bundled') {
    reasons.push('od_next_rollout_bundled_identity_required');
  }
  if (evaluateEligibility && assignmentBucket >= policy.assignmentPercent * 100) {
    reasons.push('od_next_rollout_assignment_excluded');
  }
  const syntheticCanary = Boolean(
    policy.localSyntheticCanary && process.env.NODE_ENV !== 'production',
  );
  if (evaluateEligibility && !policy.productionActiveApproved && !syntheticCanary) {
    reasons.push('od_next_rollout_x2_active_unapproved');
  }
  const eligible = evaluateEligibility
    && policy.requestedMode === 'active'
    && reasons.length === 0;
  const effectiveMode = !evaluateEligibility
    ? 'off'
    : policy.requestedMode === 'off' || !policy.contentEnabled || !policy.behaviorEnabled
      ? 'off'
      : eligible ? 'active' : 'observe';
  return {
    schemaVersion: 1,
    decisionClass: applicability === 'explicit_user'
      ? 'explicit_user'
      : applicability === 'not_applicable' ? 'not_applicable' : effectiveMode,
    requestedMode: policy.requestedMode,
    effectiveMode,
    taskType: input.taskType,
    assignmentBucket,
    eligible,
    syntheticCanary,
    reasonCodes: [...new Set(reasons)],
    primaryReasonCode: reasons[0] || 'od_next_rollout_eligible',
  };
}

// porta de apps/daemon/src/strategies/od-next/rollout.ts:226-253.
export function readOdNextRolloutControlStatus(env = process.env, appConfig = null) {
  const policy = readOdNextRolloutPolicy(env, appConfig);
  const effectiveMode = policy.requestedMode === 'off'
    || !policy.contentEnabled || !policy.behaviorEnabled
    ? 'off'
    : policy.requestedMode;
  return {
    strategyId: 'od-next-strategy',
    scope: 'daemon_instance',
    requestedMode: policy.requestedMode,
    requestedModeSource: policy.requestedModeSource,
    effectiveMode,
  };
}

// porta de apps/daemon/src/strategies/od-next/rollout-analytics.ts.
export function odNextRolloutAnalyticsProperties(decision) {
  if (!decision) return {};
  return {
    strategy_rollout_decision_class: decision.decisionClass,
    strategy_rollout_effective_mode: decision.effectiveMode,
    strategy_rollout_requested_mode: decision.requestedMode,
    strategy_rollout_task_profile: decision.taskType ?? 'not_applicable',
    strategy_rollout_assignment_class: decision.eligible ? 'included' : 'not_included',
    strategy_rollout_primary_reason_code: decision.primaryReasonCode,
    strategy_rollout_synthetic_canary: decision.syntheticCanary,
  };
}

export function decidirRollout({ habilitado = false, percent = 0, chave = '' } = {}) {
  if (!habilitado) return false;
  const hash = crypto.createHash('sha256').update(String(chave)).digest();
  const bucket = hash.readUInt32BE(0) % 100;
  const limite = Math.max(0, Math.min(100, Number(percent) || 0));
  return bucket < limite;
}

export function criarTaskStore({ arquivo } = {}) {
  if (!arquivo) throw new TypeError('arquivo obrigatório');
  const DatabaseSync = process.getBuiltinModule?.('node:sqlite')?.DatabaseSync;
  if (typeof DatabaseSync !== 'function') throw new Error('SQLite nativo indisponível.');
  fs.mkdirSync(path.dirname(path.resolve(arquivo)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.resolve(arquivo));
  db.exec('PRAGMA busy_timeout=1000; PRAGMA synchronous=FULL;');
  // porta de apps/daemon/src/db.ts:90-91
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  // Pais exigidos pelas chaves estrangeiras do task-store: porta de db.ts:107 (projects) e :202 (conversations).
  db.exec(`CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_conv_project ON conversations(project_id, updated_at DESC);`);
  // Bancos existentes podem ter recebido o schema amplo do OpenDesign. Estas
  // tabelas são apenas pais de FK; projeto/conversa vivem no JSON do Estúdio.
  const paiCols = tabela => db.prepare(`PRAGMA table_info(${tabela})`).all().map(c => c.name);
  for (const coluna of paiCols('projects').filter(c => !['id', 'created_at', 'updated_at'].includes(c))) {
    db.exec(`ALTER TABLE projects DROP COLUMN "${coluna}"`);
  }
  for (const coluna of paiCols('conversations').filter(c => !['id', 'project_id', 'created_at', 'updated_at'].includes(c))) {
    db.exec(`ALTER TABLE conversations DROP COLUMN "${coluna}"`);
  }
  // porta de apps/daemon/src/db.ts:681-683 (migratePlugins, só a tabela de Snapshots, antes do task-store)
  migrateAppliedPluginSnapshotStore(db);
  migrateStrategyTaskStore(db);
  db.exec(`CREATE TABLE IF NOT EXISTS strategy_task_records (
    id TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  return {
    // Banco aberto, para as funções OD de task-store.mjs operarem sobre o mesmo arquivo.
    db,
    listar() {
      return db.prepare(`SELECT payload_json FROM strategy_task_records
        ORDER BY updated_at, id`).all().map((row) => JSON.parse(row.payload_json));
    },
    obter(id) {
      const row = db.prepare(`SELECT payload_json FROM strategy_task_records
        WHERE id = ?`).get(id);
      return row ? JSON.parse(row.payload_json) : null;
    },
    salvar(tarefa) {
      const id = tarefa.id || crypto.randomUUID();
      const item = { ...tarefa, id, updatedAt: new Date().toISOString() };
      db.prepare(`INSERT INTO strategy_task_records (id, payload_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          payload_json = excluded.payload_json,
          updated_at = excluded.updated_at`)
        .run(id, JSON.stringify(item), item.updatedAt);
      return item;
    },
    remover(id) {
      return db.prepare('DELETE FROM strategy_task_records WHERE id = ?').run(id).changes > 0;
    },
    fechar: () => db.close(),
  };
}
