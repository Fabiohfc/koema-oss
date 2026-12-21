// Porta de apps/daemon/src/strategies/task-store.ts (OpenDesign, Apache-2.0): o armazém
// durável das StrategyTaskExecution do OD Next. Uma tarefa lógica tem identidade imutável
// (Snapshot, agente, Bundle e inputs congelados), transições por CAS de revisão e uma cadeia
// de Runs físicas que é revalidada inteira a cada leitura; qualquer adulteração falha fechado.
// Infraestrutura: better-sqlite3 do OD → node:sqlite (DatabaseSync), o mesmo da Koema;
// `db.transaction(fn).immediate()` → BEGIN IMMEDIATE/COMMIT/ROLLBACK explícitos.
import { createHash } from 'node:crypto';

import {
  OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1,
  OD_NEXT_REQUEST_TURN_SCHEMA_V1,
  OD_NEXT_RESUME_REQUEST_SCHEMA,
  parseOdNextPromptBundleV1,
  parseOdNextRequestTurnV1,
} from './contratos/od-next-prompt-bundle.mjs';
import {
  OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2,
  parseOdNextPromptBundleV2,
} from './contratos/od-next-prompt-bundle-v2.mjs';
import {
  OD_NEXT_INTENT_RESOLUTION_TURN_SCHEMA,
  parseOdNextIntentResolutionTurnV1,
} from './contratos/od-next-intent-resolution.mjs';
import {
  OD_NEXT_STRATEGY_ID,
  normalizeStrategySettlementReason,
  parseStrategyExecutionIntentV2,
  parseStrategySettlementFactsV2,
  parseStrategySettlementReasonV2,
  safeParseAppliedStrategyBindingV2,
} from './contratos/strategy-v2.mjs';
import { getSnapshot } from './snapshots.mjs';
import {
  getFrozenSkillPackage,
  insertFrozenSkillPackage,
  migrateFrozenSkillPackageStore,
} from './od-next/frozen-skill-package.mjs';
import {
  failIntentResolutionRecord,
  migrateIntentResolutionStore,
  readIntentResolution,
} from './od-next/intent-resolution-store.mjs';

const TASK_STORE_SCHEMA_VERSION = 1;
const TERMINAL_OUTCOMES = new Set(['completed', 'blocked', 'canceled']);

// porta de apps/daemon/src/strategies/task-store.ts:60
// Versão do Bundle que o daemon compõe para toda tarefa NOVA; linhas antigas guardam a sua.
const COMPOSED_PROMPT_BUNDLE_SCHEMA = OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2;

// porta de apps/daemon/src/strategies/task-store.ts:71
// Único lugar que decide a tolerância de versão: `bundle` lê v1 e v2; `turn` tem versões fixas.
// Rótulo fora do conjunto do seu tipo é linha corrompida, não versão a tolerar.
const ACCEPTED_FINAL_TEXT_SCHEMAS = {
  bundle: [OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1, OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2],
  turn: [OD_NEXT_REQUEST_TURN_SCHEMA_V1, OD_NEXT_INTENT_RESOLUTION_TURN_SCHEMA, OD_NEXT_RESUME_REQUEST_SCHEMA],
};

// porta de apps/daemon/src/strategies/task-store.ts:214
export class InvalidStrategyTaskRecordError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidStrategyTaskRecordError';
  }
}

// porta de apps/daemon/src/strategies/task-store.ts:221
export class InvalidStrategyTaskTransitionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidStrategyTaskTransitionError';
  }
}

// porta de apps/daemon/src/strategies/task-store.ts:228
export class StrategyTaskTransitionConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StrategyTaskTransitionConflictError';
  }
}

// Infraestrutura: equivalente a `db.transaction(fn).immediate()` do better-sqlite3.
function immediateTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  let result;
  try {
    result = fn();
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Transação já encerrada pelo SQLite; o erro original é o que importa.
    }
    throw error;
  }
  db.exec('COMMIT');
  return result;
}

// porta de apps/daemon/src/strategies/task-store.ts:235
export function migrateStrategyTaskStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS strategy_motion_deliveries (
    task_execution_id TEXT PRIMARY KEY, declarations_json TEXT NOT NULL,
    frozen INTEGER NOT NULL DEFAULT 0 CHECK (frozen IN (0,1))
  )`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS strategy_task_executions (
      task_execution_id TEXT PRIMARY KEY,
      schema_version INTEGER NOT NULL DEFAULT 1,
      revision INTEGER NOT NULL DEFAULT 0,
      project_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      snapshot_id TEXT NOT NULL,
      strategy_id TEXT NOT NULL,
      strategy_version TEXT NOT NULL,
      strategy_package_hash TEXT NOT NULL,
      selected_agent_id TEXT NOT NULL,
      route TEXT CHECK (route IN ('direct_edit', 'full_plan')),
      input_stage TEXT NOT NULL CHECK (
        input_stage IN ('request', 'clarification', 'contract_repair', 'production')
      ),
      outcome TEXT NOT NULL CHECK (
        outcome IN (
          'running', 'clarification_required', 'plan_ready',
          'completed', 'blocked', 'canceled'
        )
      ),
      execution_mode TEXT CHECK (execution_mode IN ('simple', 'complex')),
      execution_intent TEXT NOT NULL DEFAULT 'produce',
      plan_contract_json TEXT,
      plan_contract_hash TEXT,
      clarification_count INTEGER NOT NULL DEFAULT 0 CHECK (clarification_count BETWEEN 0 AND 1),
      plan_contract_repair_attempts INTEGER NOT NULL DEFAULT 0 CHECK (
        plan_contract_repair_attempts BETWEEN 0 AND 1
      ),
      initial_run_id TEXT NOT NULL,
      latest_run_id TEXT NOT NULL,
      prompt_bundle_schema TEXT,
      prompt_bundle_text TEXT,
      prompt_bundle_utf8_bytes INTEGER,
      prompt_bundle_sha256 TEXT,
      frozen_input_identity_json TEXT,
      blocked_reason_codes_json TEXT,
      blocked_visible_text TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY(snapshot_id) REFERENCES applied_plugin_snapshots(id)
    );

    CREATE INDEX IF NOT EXISTS idx_strategy_task_executions_project_conversation
      ON strategy_task_executions(project_id, conversation_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS strategy_task_runs (
      task_execution_id TEXT NOT NULL,
      run_id TEXT NOT NULL UNIQUE,
      input_stage TEXT NOT NULL CHECK (
        input_stage IN ('request', 'clarification', 'contract_repair', 'production')
      ),
      task_run_index INTEGER NOT NULL CHECK (task_run_index >= 0),
      source_run_id TEXT,
      final_text_kind TEXT,
      final_text_schema TEXT,
      final_text TEXT,
      final_text_utf8_bytes INTEGER,
      final_text_sha256 TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY(task_execution_id, task_run_index),
      FOREIGN KEY(task_execution_id) REFERENCES strategy_task_executions(task_execution_id)
        ON DELETE CASCADE
    );
  `);
  addColumnIfMissing(db, 'strategy_task_executions', "execution_intent TEXT NOT NULL DEFAULT 'produce'");
  addColumnIfMissing(db, 'strategy_task_executions', 'intent_resolution_version INTEGER');
  addColumnIfMissing(db, 'strategy_task_executions', 'deliverable_valid INTEGER');
  addColumnIfMissing(db, 'strategy_task_executions', 'continued_from_task_execution_id TEXT');
  addColumnIfMissing(db, 'strategy_task_runs', 'settlement_reason TEXT');
  addColumnIfMissing(db, 'strategy_task_runs', 'settlement_facts_json TEXT');
  addColumnIfMissing(db, 'strategy_task_runs', 'cold_start_final_text_json TEXT');
  addColumnIfMissing(db, 'strategy_task_runs', 'resume_final_text_json TEXT');
  migrateIntentResolutionStore(db);
  addColumnIfMissing(db, 'strategy_task_executions', 'prompt_bundle_schema TEXT');
  addColumnIfMissing(db, 'strategy_task_executions', 'prompt_bundle_text TEXT');
  addColumnIfMissing(db, 'strategy_task_executions', 'prompt_bundle_utf8_bytes INTEGER');
  addColumnIfMissing(db, 'strategy_task_executions', 'prompt_bundle_sha256 TEXT');
  addColumnIfMissing(db, 'strategy_task_executions', 'frozen_input_identity_json TEXT');
  addColumnIfMissing(db, 'strategy_task_executions', 'blocked_reason_codes_json TEXT');
  addColumnIfMissing(db, 'strategy_task_executions', 'blocked_visible_text TEXT');
  addColumnIfMissing(db, 'strategy_task_runs', 'final_text_kind TEXT');
  addColumnIfMissing(db, 'strategy_task_runs', 'final_text_schema TEXT');
  addColumnIfMissing(db, 'strategy_task_runs', 'final_text TEXT');
  addColumnIfMissing(db, 'strategy_task_runs', 'final_text_utf8_bytes INTEGER');
  addColumnIfMissing(db, 'strategy_task_runs', 'final_text_sha256 TEXT');
  migrateFrozenSkillPackageStore(db);
  // Aposenta o veredito de falha no nível da tarefa sem reescrever nenhuma Run física;
  // as colunas antigas de atribuição ficam como diagnóstico histórico.
  db.prepare(`UPDATE strategy_task_executions
    SET outcome = 'completed', deliverable_valid = 0, revision = revision + 1
    WHERE outcome = 'blocked'`).run();
}

// porta de apps/daemon/src/strategies/task-store.ts:337
export function createStrategyTaskExecution(db, input) {
  const taskExecutionId = requireNonEmpty(input.taskExecutionId, 'taskExecutionId');
  const projectId = requireNonEmpty(input.projectId, 'projectId');
  const conversationId = requireNonEmpty(input.conversationId, 'conversationId');
  const snapshotId = requireNonEmpty(input.snapshotId, 'snapshotId');
  const selectedAgentId = requireNonEmpty(input.selectedAgentId, 'selectedAgentId');
  const initialRunId = requireNonEmpty(input.initialRunId, 'initialRunId');
  const frozenSkillPackage = input.frozenSkillPackage;
  const promptBundle = composedPromptBundleIdentity(input.promptBundleText);
  const taskInputManifestSha256 = requireSha256(input.taskInputManifestSha256, 'taskInputManifestSha256');
  const now = normalizeTimestamp(input.createdAt ?? Date.now(), 'createdAt');

  immediateTransaction(db, () => {
    const conversation = db.prepare('SELECT id FROM conversations WHERE id = ? AND project_id = ?')
      .get(conversationId, projectId);
    if (!conversation) {
      throw new InvalidStrategyTaskRecordError(
        'Strategy task conversation must belong to the selected project.',
      );
    }
    assertSnapshotOwnership(db, snapshotId, projectId, conversationId);
    if (input.continuedFromTaskExecutionId) {
      const source = requireTask(db, input.continuedFromTaskExecutionId);
      if (source.projectId !== projectId || source.conversationId !== conversationId) {
        throw new InvalidStrategyTaskRecordError('Task handoff must stay in its project and conversation.');
      }
    }

    const snapshot = getSnapshot(db, snapshotId);
    const binding = safeParseAppliedStrategyBindingV2(snapshot?.strategy);
    if (!snapshot || !binding.success || snapshot.pluginId !== OD_NEXT_STRATEGY_ID) {
      throw new InvalidStrategyTaskRecordError(
        'Strategy task creation requires a verified OD Next strategy binding.',
      );
    }
    if (snapshot.pluginVersion !== binding.data.version || snapshot.snapshotId !== snapshotId) {
      throw new InvalidStrategyTaskRecordError(
        'Strategy task Snapshot identity does not match its verified strategy binding.',
      );
    }
    const verifiedFrozenSkillPackage = insertableFrozenSkillPackage(frozenSkillPackage);
    const frozenInputIdentity = {
      schema: 'open-design.od-next-frozen-input-identity/v1',
      snapshotId,
      strategyPackageHash: binding.data.packageHash,
      frozenSkillPackageIdentity: verifiedFrozenSkillPackage.identity,
      taskInputManifestSha256,
    };

    try {
      db.prepare(`
        INSERT INTO strategy_task_executions (
          task_execution_id, schema_version, revision,
          project_id, conversation_id, snapshot_id,
          strategy_id, strategy_version, strategy_package_hash, selected_agent_id,
          route, input_stage, outcome, execution_mode, execution_intent,
          plan_contract_json, plan_contract_hash,
          clarification_count, plan_contract_repair_attempts,
          initial_run_id, latest_run_id,
          prompt_bundle_schema, prompt_bundle_text,
          prompt_bundle_utf8_bytes, prompt_bundle_sha256,
          frozen_input_identity_json, created_at, updated_at
        ) VALUES (?, 1, 0, ?, ?, ?, ?, ?, ?, ?, NULL, 'request', 'running', NULL, ?,
                  NULL, NULL, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        taskExecutionId,
        projectId,
        conversationId,
        snapshotId,
        binding.data.id,
        binding.data.version,
        binding.data.packageHash,
        selectedAgentId,
        // O modo da sessão é contexto, não veto de escrita; só a intenção lida do pedido aperta isto.
        'produce',
        initialRunId,
        initialRunId,
        promptBundle.schema,
        promptBundle.text,
        promptBundle.utf8Bytes,
        promptBundle.sha256,
        JSON.stringify(canonicalJsonValue(frozenInputIdentity)),
        now,
        now,
      );
      db.prepare(`
        INSERT INTO strategy_task_runs (
          task_execution_id, run_id, input_stage, task_run_index, source_run_id,
          final_text_kind, final_text_schema, final_text,
          final_text_utf8_bytes, final_text_sha256, created_at
        ) VALUES (?, ?, 'request', 0, NULL, ?, ?, ?, ?, ?, ?)
      `).run(
        taskExecutionId,
        initialRunId,
        promptBundle.kind,
        promptBundle.schema,
        promptBundle.text,
        promptBundle.utf8Bytes,
        promptBundle.sha256,
        now,
      );
      if (input.continuedFromTaskExecutionId) {
        db.prepare('UPDATE strategy_task_executions SET continued_from_task_execution_id=? WHERE task_execution_id=?')
          .run(input.continuedFromTaskExecutionId, taskExecutionId);
      }
      insertFrozenSkillPackage(db, taskExecutionId, verifiedFrozenSkillPackage);
      // A tarefa é ela mesma uma referência durável ao Snapshot: limpa o TTL de linha
      // não referenciada na mesma transação que instala a chave estrangeira.
      db.prepare('UPDATE applied_plugin_snapshots SET expires_at = NULL WHERE id = ?').run(snapshotId);
    } catch (error) {
      throw new InvalidStrategyTaskRecordError(
        `Strategy task identity or initial Run is already bound: ${errorMessage(error)}`,
      );
    }
  });
  return requireTask(db, taskExecutionId);
}

// porta de apps/daemon/src/strategies/task-store.ts:476
export function getStrategyTaskExecution(db, taskExecutionId) {
  const row = db.prepare('SELECT * FROM strategy_task_executions WHERE task_execution_id = ?')
    .get(taskExecutionId);
  return row ? rowToTask(db, row) : null;
}

// porta de apps/daemon/src/strategies/task-store.ts:486
export function getStrategyTaskExecutionByRunId(db, runId) {
  const row = db.prepare(`
    SELECT execution.*
      FROM strategy_task_runs AS mapping
      JOIN strategy_task_executions AS execution
        ON execution.task_execution_id = mapping.task_execution_id
     WHERE mapping.run_id = ?
  `).get(runId);
  return row ? rowToTask(db, row) : null;
}

// porta de apps/daemon/src/strategies/task-store.ts:531
// Projeção barata para exibição: liga Runs físicas ao turno lógico da tarefa. Tarefa existente
// precisa pertencer ao projeto/conversa autorizados; só a linha de tarefa ausente mantém a
// posição do turno. Não passa por rowToTask para nunca derrubar a lista inteira.
export function strategyTaskTurnsForRunIds(db, runIds, owner) {
  const turns = new Map();
  const unique = [...new Set(runIds.filter((id) => typeof id === 'string' && id))];
  if (unique.length === 0) return turns;
  try {
    const CHUNK = 400;
    for (let index = 0; index < unique.length; index += CHUNK) {
      const chunk = unique.slice(index, index + CHUNK);
      const rows = db.prepare(`
        SELECT r.run_id AS runId,
               r.task_execution_id AS taskExecutionId,
               r.task_run_index AS taskRunIndex,
               t.outcome AS outcome,
               t.deliverable_valid AS deliverableValid,
               t.blocked_visible_text AS blockedVisibleText
          FROM strategy_task_runs r
          LEFT JOIN strategy_task_executions t
            ON t.task_execution_id = r.task_execution_id
         WHERE r.run_id IN (${chunk.map(() => '?').join(', ')})
           AND (t.task_execution_id IS NULL
                OR (t.project_id = ? AND t.conversation_id = ?))
      `).all(...chunk, owner.projectId, owner.conversationId);
      for (const row of rows) {
        if (
          typeof row.runId !== 'string'
          || typeof row.taskExecutionId !== 'string'
          || typeof row.taskRunIndex !== 'number'
        ) continue;
        const blocked = row.outcome === 'blocked';
        turns.set(row.runId, {
          taskExecutionId: row.taskExecutionId,
          taskRunIndex: row.taskRunIndex,
          delivered: row.outcome === 'completed' && row.deliverableValid === 1,
          blocked,
          blockedText: blocked
            && typeof row.blockedVisibleText === 'string'
            && row.blockedVisibleText.trim().length > 0
            ? row.blockedVisibleText
            : null,
        });
      }
    }
  } catch (error) {
    if (isMissingTaskStoreError(error)) return turns;
    throw error;
  }
  return turns;
}

// porta de apps/daemon/src/strategies/task-store.ts:586
export function getAwaitingClarificationStrategyTaskExecution(db, input) {
  try {
    const rows = db.prepare(`
      SELECT * FROM strategy_task_executions
       WHERE project_id = ? AND conversation_id = ?
         AND route = 'full_plan'
         AND input_stage = 'request'
         AND outcome = 'clarification_required'
       ORDER BY updated_at DESC, task_execution_id ASC
       LIMIT 2
    `).all(input.projectId, input.conversationId);
    // Dono ativo ambíguo falha fechado: continuação nunca é adivinhada entre duas tarefas.
    if (rows.length > 1) {
      throw new InvalidStrategyTaskRecordError(
        'Conversation has multiple strategy tasks awaiting clarification.',
      );
    }
    return rows.length === 1 ? rowToTask(db, rows[0]) : null;
  } catch (error) {
    if (isMissingTaskStoreError(error)) return null;
    throw error;
  }
}

// porta de apps/daemon/src/strategies/task-store.ts:615
// Estágio lógico `request` não prova que a Run física é dona do Bundle inicial.
export function isInitialStrategyTaskRun(task, runId) {
  const mapping = task.runs.find((run) => run.runId === runId);
  return task.initialRunId === runId && mapping?.taskRunIndex === 0
    && mapping.inputStage === 'request' && mapping.purpose === undefined && mapping.finalText.kind === 'bundle';
}

// porta de apps/daemon/src/strategies/task-store.ts:621
export function compareAndTransitionStrategyTaskExecution(db, input) {
  const updatedAt = normalizeTimestamp(input.updatedAt ?? Date.now(), 'updatedAt');
  immediateTransaction(db, () => {
    const current = requireTask(db, input.taskExecutionId);
    if (current.revision !== input.expectedRevision) {
      throw new StrategyTaskTransitionConflictError(
        `Strategy task revision changed from ${input.expectedRevision} to ${current.revision}.`,
      );
    }
    if (TERMINAL_OUTCOMES.has(current.outcome)) {
      throw new InvalidStrategyTaskTransitionError(
        `Strategy task terminal outcome ${current.outcome} is sticky.`,
      );
    }
    if (updatedAt < current.updatedAt) {
      throw new InvalidStrategyTaskTransitionError('Strategy task updatedAt cannot move backward.');
    }

    const next = validateTransition(current, input);

    const nextRunId = input.nextRun?.runId ?? current.latestRunId;
    const nextRunIndex = current.runs.length;
    const nextRunFinalText = input.nextRun
      ? continuationFinalTextIdentity({
        text: input.nextRun.finalText,
        taskExecutionId: current.taskExecutionId,
        stage: next.inputStage,
        taskRunIndex: nextRunIndex,
      })
      : null;
    if (input.nextRun?.coldStartText && next.inputStage !== 'production') {
      throw new InvalidStrategyTaskTransitionError('Cold start is only valid for production.');
    }
    const coldStartFinalText = input.nextRun?.coldStartText
      ? composedPromptBundleIdentity(input.nextRun.coldStartText) : null;
    const clarificationCount = current.clarificationCount
      + (next.inputStage === 'clarification' && current.inputStage !== 'clarification' ? 1 : 0);
    const repairAttempts = current.planContractRepairAttempts
      + (next.inputStage === 'contract_repair' && current.inputStage !== 'contract_repair' ? 1 : 0);
    if (clarificationCount > 1) {
      throw new InvalidStrategyTaskTransitionError(
        'Strategy tasks allow exactly one clarification stage at most.',
      );
    }
    if (repairAttempts > 1) {
      throw new InvalidStrategyTaskTransitionError(
        'Strategy tasks allow exactly one Plan Contract repair stage at most.',
      );
    }

    if (input.blockedContext && next.outcome !== 'blocked') {
      throw new InvalidStrategyTaskTransitionError(
        'Blocked attribution is only valid when transitioning to blocked.',
      );
    }
    const blockedContext = next.outcome === 'blocked'
      ? normalizeBlockedContext(input.blockedContext)
      : null;
    const deliverableValid = input.deliverableValid === undefined
      ? (input.nextRun ? 0 : null)
      : Number(input.deliverableValid);

    const result = db.prepare(`
      UPDATE strategy_task_executions
         SET revision = revision + 1,
             route = ?, input_stage = ?, outcome = ?, execution_mode = ?, execution_intent = ?,
             deliverable_valid = COALESCE(?, deliverable_valid),
             blocked_reason_codes_json = ?, blocked_visible_text = ?,
             clarification_count = ?, plan_contract_repair_attempts = ?,
             latest_run_id = ?, updated_at = ?
       WHERE task_execution_id = ? AND revision = ?
    `).run(
      next.route,
      next.inputStage,
      next.outcome,
      next.executionMode,
      next.executionIntent,
      deliverableValid,
      blockedContext ? JSON.stringify(blockedContext.reasonCodes) : null,
      blockedContext ? blockedContext.visibleText : null,
      clarificationCount,
      repairAttempts,
      nextRunId,
      updatedAt,
      current.taskExecutionId,
      input.expectedRevision,
    );
    if (result.changes !== 1) {
      throw new StrategyTaskTransitionConflictError(
        'Strategy task revision changed while applying the transition.',
      );
    }

    if (input.settlementReason) {
      db.prepare('UPDATE strategy_task_runs SET settlement_reason = ?, settlement_facts_json = ? WHERE run_id = ?')
        .run(
          parseStrategySettlementReasonV2(input.settlementReason),
          input.settlementFacts ? JSON.stringify(parseStrategySettlementFactsV2(input.settlementFacts)) : null,
          current.latestRunId,
        );
    }
    if (TERMINAL_OUTCOMES.has(next.outcome)) failIntentResolutionRecord(db, current.taskExecutionId);
    if (input.nextRun) {
      try {
        db.prepare(`
          INSERT INTO strategy_task_runs (
            task_execution_id, run_id, input_stage, task_run_index, source_run_id,
            final_text_kind, final_text_schema, final_text,
            final_text_utf8_bytes, final_text_sha256, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          current.taskExecutionId,
          requireNonEmpty(input.nextRun.runId, 'nextRun.runId'),
          next.inputStage,
          nextRunIndex,
          requireNonEmpty(input.nextRun.sourceRunId, 'nextRun.sourceRunId'),
          nextRunFinalText.kind,
          nextRunFinalText.schema,
          nextRunFinalText.text,
          nextRunFinalText.utf8Bytes,
          nextRunFinalText.sha256,
          updatedAt,
        );
        if (coldStartFinalText) {
          db.prepare('UPDATE strategy_task_runs SET cold_start_final_text_json = ? WHERE run_id = ?')
            .run(JSON.stringify(coldStartFinalText), input.nextRun.runId);
        }
      } catch (error) {
        throw new StrategyTaskTransitionConflictError(
          `Strategy next Run is already claimed: ${errorMessage(error)}`,
        );
      }
    }
  });
  return requireTask(db, input.taskExecutionId);
}

// porta de apps/daemon/src/strategies/task-store.ts:759
export function cancelStrategyTaskExecution(db, input) {
  const updatedAt = normalizeTimestamp(input.updatedAt ?? Date.now(), 'updatedAt');
  immediateTransaction(db, () => {
    const current = requireTask(db, input.taskExecutionId);
    if (current.revision !== input.expectedRevision) {
      throw new StrategyTaskTransitionConflictError(
        `Strategy task revision changed from ${input.expectedRevision} to ${current.revision}.`,
      );
    }
    if (TERMINAL_OUTCOMES.has(current.outcome)) {
      throw new InvalidStrategyTaskTransitionError(
        `Strategy task terminal outcome ${current.outcome} is sticky.`,
      );
    }
    if (updatedAt < current.updatedAt) {
      throw new InvalidStrategyTaskTransitionError('Strategy task updatedAt cannot move backward.');
    }
    const result = db.prepare(`
      UPDATE strategy_task_executions
         SET revision = revision + 1, outcome = 'canceled', updated_at = ?
       WHERE task_execution_id = ? AND revision = ?
         AND outcome NOT IN ('completed', 'blocked', 'canceled')
    `).run(updatedAt, current.taskExecutionId, input.expectedRevision);
    if (result.changes !== 1) {
      throw new StrategyTaskTransitionConflictError('Strategy task changed while applying cancellation.');
    }
    db.prepare('UPDATE strategy_task_runs SET settlement_reason = ? WHERE run_id = ?')
      .run('canceled', current.latestRunId);
    failIntentResolutionRecord(db, current.taskExecutionId);
  });
  return requireTask(db, input.taskExecutionId);
}

// porta de apps/daemon/src/strategies/task-store.ts:809
// Converge a tarefa lógica depois que o boot reconcilia sua última Run física. Falha encerra a
// tarefa (erro e autoridade de retry ficam na Run); cancelamento mantém o desfecho próprio.
// Banco sem as tabelas de tarefa é no-op intencional.
export function reconcileStrategyTaskRunTerminal(db, input) {
  try {
    return immediateTransaction(db, () => {
      const current = getStrategyTaskExecutionByRunId(db, input.runId);
      if (!current || current.latestRunId !== input.runId || current.outcome !== 'running') {
        return false;
      }
      const result = db.prepare(`
        UPDATE strategy_task_executions
           SET revision = revision + 1, outcome = ?, updated_at = ?, deliverable_valid = 0,
               blocked_reason_codes_json = ?, blocked_visible_text = NULL
         WHERE task_execution_id = ? AND revision = ?
           AND latest_run_id = ? AND outcome = 'running'
      `).run(
        input.status === 'canceled' ? 'canceled' : 'completed',
        Math.max(current.updatedAt, normalizeTimestamp(input.updatedAt ?? Date.now(), 'updatedAt')),
        null,
        current.taskExecutionId,
        current.revision,
        input.runId,
      );
      if (result.changes === 1) {
        db.prepare('UPDATE strategy_task_runs SET settlement_reason = ?, settlement_facts_json = ? WHERE run_id = ?')
          .run('ended', JSON.stringify({ physicalStatus: input.status }), input.runId);
        failIntentResolutionRecord(db, current.taskExecutionId);
      }
      return result.changes === 1;
    });
  } catch (error) {
    if (isMissingTaskStoreError(error)) return false;
    throw error;
  }
}

// porta de apps/daemon/src/strategies/task-store.ts:858
function requireTask(db, taskExecutionId) {
  const task = getStrategyTaskExecution(db, taskExecutionId);
  if (!task) {
    throw new InvalidStrategyTaskRecordError(`Unknown strategy task execution ${taskExecutionId}.`);
  }
  return task;
}

// porta de apps/daemon/src/strategies/task-store.ts:1037-1038
function storedSettlement(mapping) {
  return {
    ...(mapping.settlementReason == null
      ? {}
      : { settlementReason: normalizeStrategySettlementReason(mapping.settlementReason) }),
    ...(mapping.settlementFactsJson == null
      ? {}
      : {
        settlementFacts: parseStrategySettlementFactsV2(
          JSON.parse(requireStoredString(mapping.settlementFactsJson, 'settlement_facts_json')),
        ),
      }),
  };
}

// porta de apps/daemon/src/strategies/task-store.ts:982 (mapeamento de cada Run física)
function rowToRunMapping(mapping, index, context) {
  const { taskExecutionId, intentResolution, updatedAt } = context;
  const taskRunIndex = requireNonNegativeInteger(mapping.taskRunIndex, 'task_run_index');
  if (taskRunIndex !== index) {
    throw new InvalidStrategyTaskRecordError('Strategy task Run indices must be contiguous from zero.');
  }
  const mappingCreatedAt = requireNonNegativeInteger(mapping.createdAt, 'run.created_at');
  if (mappingCreatedAt < context.previousMappingCreatedAt || mappingCreatedAt > updatedAt) {
    throw new InvalidStrategyTaskRecordError(
      'Strategy task Run mapping timestamps must be monotonic within the task lifetime.',
    );
  }
  context.previousMappingCreatedAt = mappingCreatedAt;
  const finalText = parseStoredFinalText({
    kind: mapping.finalTextKind,
    schema: mapping.finalTextSchema,
    text: mapping.finalText,
    utf8Bytes: mapping.finalTextUtf8Bytes,
    sha256: mapping.finalTextSha256,
  });
  const resumeFinalText = mapping.resumeFinalTextJson == null ? undefined
    : parseStoredFinalText(JSON.parse(requireStoredString(mapping.resumeFinalTextJson, 'resume_final_text_json')));
  if (resumeFinalText) {
    if (resumeFinalText.kind !== 'turn' || resumeFinalText.schema !== OD_NEXT_RESUME_REQUEST_SCHEMA
      || mapping.inputStage !== 'request' || taskRunIndex !== 0) {
      throw new InvalidStrategyTaskRecordError('Resume input must belong to its initial request.');
    }
  }
  const coldStartFinalText = mapping.coldStartFinalTextJson == null ? undefined
    : parseStoredFinalText(JSON.parse(
      requireStoredString(mapping.coldStartFinalTextJson, 'cold_start_final_text_json'),
    ));
  if (coldStartFinalText) {
    if (mapping.inputStage !== 'production' || coldStartFinalText.kind !== 'bundle'
      || coldStartFinalText.schema !== OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2) {
      throw new InvalidStrategyTaskRecordError('Cold start input must be a production bundle.');
    }
    parseOdNextPromptBundleV2(coldStartFinalText.text);
  }
  const purpose = intentResolution?.runId === mapping.runId ? { purpose: 'intent_resolution' } : {};
  validateMappedFinalText(finalText, {
    taskExecutionId,
    inputStage: parseStage(mapping.inputStage),
    taskRunIndex,
    ...purpose,
  });
  return {
    runId: requireStoredString(mapping.runId, 'run_id'),
    ...purpose,
    inputStage: parseStage(mapping.inputStage),
    taskRunIndex,
    ...(mapping.sourceRunId == null
      ? {}
      : { sourceRunId: requireStoredString(mapping.sourceRunId, 'source_run_id') }),
    finalText,
    ...(coldStartFinalText ? { coldStartFinalText } : {}),
    ...(resumeFinalText ? { resumeFinalText } : {}),
    ...storedSettlement(mapping),
  };
}

// porta de apps/daemon/src/strategies/task-store.ts:868
// Toda leitura revalida a tarefa inteira contra Snapshot, Bundle, cadeia de Runs e inputs congelados.
function rowToTask(db, row) {
  if (row.schema_version !== TASK_STORE_SCHEMA_VERSION) {
    throw new InvalidStrategyTaskRecordError('Unsupported strategy task schema version.');
  }
  const taskExecutionId = requireStoredString(row.task_execution_id, 'task_execution_id');
  let intentResolution;
  try {
    intentResolution = readIntentResolution(db, taskExecutionId);
  } catch {
    throw new InvalidStrategyTaskRecordError('Unsupported strategy task schema version.');
  }
  if ((row.intent_resolution_version === 1 && !intentResolution)
    || (row.intent_resolution_version == null && intentResolution)
    || (row.intent_resolution_version != null && row.intent_resolution_version !== 1)) {
    throw new InvalidStrategyTaskRecordError('Unsupported strategy task schema version.');
  }
  const projectId = requireStoredString(row.project_id, 'project_id');
  const conversationId = requireStoredString(row.conversation_id, 'conversation_id');
  const snapshotId = requireStoredString(row.snapshot_id, 'snapshot_id');
  const strategyId = requireStoredString(row.strategy_id, 'strategy_id');
  const strategyVersion = requireStoredString(row.strategy_version, 'strategy_version');
  const strategyPackageHash = requireStoredString(row.strategy_package_hash, 'strategy_package_hash');
  const conversation = db.prepare('SELECT id FROM conversations WHERE id = ? AND project_id = ?')
    .get(conversationId, projectId);
  if (!conversation) {
    throw new InvalidStrategyTaskRecordError(
      'Persisted strategy task conversation no longer belongs to its project.',
    );
  }
  assertSnapshotOwnership(db, snapshotId, projectId, conversationId);
  const snapshot = getSnapshot(db, snapshotId);
  const binding = safeParseAppliedStrategyBindingV2(snapshot?.strategy);
  if (
    !snapshot
    || !binding.success
    || snapshot.pluginId !== OD_NEXT_STRATEGY_ID
    || snapshot.pluginVersion !== binding.data.version
    || snapshot.snapshotId !== snapshotId
    || strategyId !== binding.data.id
    || strategyVersion !== binding.data.version
    || strategyPackageHash !== binding.data.packageHash
  ) {
    throw new InvalidStrategyTaskRecordError(
      'Persisted strategy task identity no longer matches its verified Snapshot binding.',
    );
  }

  const promptBundle = parseStoredFinalText({
    kind: 'bundle',
    schema: row.prompt_bundle_schema,
    text: row.prompt_bundle_text,
    utf8Bytes: row.prompt_bundle_utf8_bytes,
    sha256: row.prompt_bundle_sha256,
  });
  const route = parseNullableRoute(row.route);
  const inputStage = parseStage(row.input_stage);
  const outcome = parseOutcome(row.outcome);
  const executionMode = parseNullableExecutionMode(row.execution_mode);
  const executionIntent = parseStrategyExecutionIntentV2(row.execution_intent ?? 'produce');
  validateStoredState({ route, inputStage, outcome, executionMode, executionIntent });
  const blockedContext = outcome === 'blocked'
    ? parseStoredBlockedContext(row.blocked_reason_codes_json, row.blocked_visible_text, outcome)
    : null;
  // Contratos de modelo aposentados são só dado histórico; nunca condicionam a leitura.
  const plan = readHistoricalPlan(row.plan_contract_json, row.plan_contract_hash);

  const runs = db.prepare(`
    SELECT run_id AS runId, input_stage AS inputStage,
           task_run_index AS taskRunIndex, source_run_id AS sourceRunId,
           final_text_kind AS finalTextKind,
           final_text_schema AS finalTextSchema,
           final_text AS finalText,
           final_text_utf8_bytes AS finalTextUtf8Bytes,
           final_text_sha256 AS finalTextSha256,
           settlement_reason AS settlementReason,
           settlement_facts_json AS settlementFactsJson,
           cold_start_final_text_json AS coldStartFinalTextJson,
           resume_final_text_json AS resumeFinalTextJson,
           created_at AS createdAt
      FROM strategy_task_runs
     WHERE task_execution_id = ?
     ORDER BY task_run_index ASC
  `).all(taskExecutionId);
  const createdAt = requireNonNegativeInteger(row.created_at, 'created_at');
  const updatedAt = requireNonNegativeInteger(row.updated_at, 'updated_at');
  if (updatedAt < createdAt) {
    throw new InvalidStrategyTaskRecordError('Strategy task updated_at cannot precede created_at.');
  }
  const mappingContext = {
    taskExecutionId,
    intentResolution,
    updatedAt,
    previousMappingCreatedAt: createdAt,
  };
  const mappings = runs.map((mapping, index) => rowToRunMapping(mapping, index, mappingContext));
  const initialRunId = requireStoredString(row.initial_run_id, 'initial_run_id');
  const latestRunId = requireStoredString(row.latest_run_id, 'latest_run_id');
  if (
    mappings.length === 0
    || mappings[0]?.runId !== initialRunId
    || mappings.at(-1)?.runId !== latestRunId
    || mappings.at(-1)?.inputStage !== inputStage
  ) {
    throw new InvalidStrategyTaskRecordError(
      'Strategy task Run mapping does not match its initial/latest identity.',
    );
  }

  const clarificationCount = requireBoundedCount(row.clarification_count, 'clarification_count');
  const planContractRepairAttempts = requireBoundedCount(
    row.plan_contract_repair_attempts,
    'plan_contract_repair_attempts',
  );
  validateRunChain(mappings, route, inputStage, clarificationCount, planContractRepairAttempts);
  const frozenSkillPackage = getFrozenSkillPackage(db, taskExecutionId);

  parseStoredPromptBundle(promptBundle);
  if (!sameFinalTextIdentity(promptBundle, mappings[0].finalText)) {
    throw new InvalidStrategyTaskRecordError(
      'Initial strategy task Run text must exactly match the persisted Prompt Bundle.',
    );
  }
  if (intentResolution?.runId) {
    const mapping = mappings.find((item) => item.runId === intentResolution.runId);
    if (!mapping || mapping.purpose !== 'intent_resolution' || mapping.sourceRunId !== intentResolution.sourceRunId) {
      throw new InvalidStrategyTaskRecordError('Strategy task Run mapping is incomplete.');
    }
    const turn = parseOdNextIntentResolutionTurnV1(mapping.finalText.text);
    if (turn.sourceRunId !== intentResolution.sourceRunId
      || turn.sourceResultSha256 !== intentResolution.sourceResultSha256
      || turn.promptBundleSha256 !== promptBundle.sha256) {
      throw new InvalidStrategyTaskRecordError('Persisted request Turn does not match its task Run mapping.');
    }
  }
  const frozenInputIdentity = parseFrozenInputIdentity(row.frozen_input_identity_json, {
    snapshotId,
    strategyPackageHash,
    frozenSkillPackageIdentity: frozenSkillPackage.identity,
  });
  return {
    schemaVersion: TASK_STORE_SCHEMA_VERSION,
    revision: requireNonNegativeInteger(row.revision, 'revision'),
    taskExecutionId,
    projectId,
    conversationId,
    snapshotId,
    strategyId: OD_NEXT_STRATEGY_ID,
    strategyVersion,
    strategyPackageHash,
    selectedAgentId: requireStoredString(row.selected_agent_id, 'selected_agent_id'),
    route,
    inputStage,
    outcome,
    executionMode,
    ...(executionIntent ? { executionIntent } : {}),
    intentResolution,
    ...(typeof row.continued_from_task_execution_id === 'string'
      ? { continuedFromTaskExecutionId: row.continued_from_task_execution_id }
      : {}),
    ...(row.deliverable_valid == null ? {} : { deliverableValid: row.deliverable_valid === 1 }),
    ...(blockedContext ? { blockedContext } : {}),
    ...(plan.contract ? { planContract: plan.contract } : {}),
    ...(plan.hash ? { planContractHash: plan.hash } : {}),
    clarificationCount,
    planContractRepairAttempts,
    initialRunId,
    latestRunId,
    activeRunId: outcome === 'running' ? latestRunId : null,
    terminalRunId: TERMINAL_OUTCOMES.has(outcome) ? latestRunId : null,
    runs: mappings,
    frozenSkillPackage,
    promptBundle,
    frozenInputIdentity,
    createdAt,
    updatedAt,
  };
}

// porta de apps/daemon/src/strategies/task-store.ts:1132
function normalizeBlockedContext(input) {
  if (!input) return null;
  const reasonCodes = [...new Set(
    input.reasonCodes.filter((code) => typeof code === 'string' && code.length > 0),
  )];
  if (reasonCodes.length === 0) return null;
  const visibleText = typeof input.visibleText === 'string' && input.visibleText.trim().length > 0
    ? input.visibleText
    : null;
  return { reasonCodes, visibleText };
}

// porta de apps/daemon/src/strategies/task-store.ts:1146
function parseStoredBlockedContext(reasonCodesJson, visibleText, outcome) {
  if (reasonCodesJson == null) return null;
  if (outcome !== 'blocked') {
    throw new InvalidStrategyTaskRecordError('Blocked attribution is only valid on blocked strategy tasks.');
  }
  const raw = requireStoredString(reasonCodesJson, 'blocked_reason_codes_json');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new InvalidStrategyTaskRecordError('Persisted blocked reason codes must be valid JSON.');
  }
  if (
    !Array.isArray(parsed)
    || parsed.length === 0
    || !parsed.every((code) => typeof code === 'string' && code.length > 0)
  ) {
    throw new InvalidStrategyTaskRecordError(
      'Persisted blocked reason codes must be a non-empty string array.',
    );
  }
  return {
    reasonCodes: parsed,
    visibleText: visibleText == null ? null : requireStoredString(visibleText, 'blocked_visible_text'),
  };
}

// porta de apps/daemon/src/strategies/task-store.ts:1183
function addColumnIfMissing(db, table, definition) {
  const column = definition.split(/\s+/u)[0];
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((entry) => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
  }
}

// porta de apps/daemon/src/strategies/task-store.ts:1191
function insertableFrozenSkillPackage(value) {
  if (!value || typeof value !== 'object') {
    throw new InvalidStrategyTaskRecordError('Strategy task creation requires a frozen Skill package.');
  }
  return value;
}

// porta de apps/daemon/src/strategies/task-store.ts:1209
// O schema é argumento, nunca derivado de `kind`: escrita cunha a versão atual, leitura
// reproduz a versão gravada; confundir as duas re-rotularia em silêncio uma linha legada.
function finalTextIdentity(input) {
  if (typeof input.text !== 'string' || !input.text.length) {
    throw new InvalidStrategyTaskRecordError('Strategy task final text must not be empty.');
  }
  return {
    kind: input.kind,
    schema: acceptedFinalTextSchema(input.kind, input.schema),
    text: input.text,
    utf8Bytes: Buffer.byteLength(input.text, 'utf8'),
    sha256: createHash('sha256').update(input.text, 'utf8').digest('hex'),
  };
}

// porta de apps/daemon/src/strategies/task-store.ts:1233
function acceptedFinalTextSchema(kind, schema) {
  const match = ACCEPTED_FINAL_TEXT_SCHEMAS[kind].find((candidate) => candidate === schema);
  if (!match) {
    throw new InvalidStrategyTaskRecordError('Mapped OD Next task Run is missing its versioned final text.');
  }
  return match;
}

// porta de apps/daemon/src/strategies/task-store.ts:1255
// Cada versão tem o seu parser, que também prova re-serialização byte a byte.
function parseStoredPromptBundle(identity) {
  if (identity.schema === OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2) {
    parseOdNextPromptBundleV2(identity.text);
    return;
  }
  if (identity.schema === OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1) {
    parseOdNextPromptBundleV1(identity.text);
    return;
  }
  throw new InvalidStrategyTaskRecordError(
    'Persisted OD Next Prompt Bundle does not carry a Prompt Bundle schema.',
  );
}

// porta de apps/daemon/src/strategies/task-store.ts:1276
// Tarefa nova é só da versão corrente: texto v1 é recusado na escrita, embora linhas v1 sigam legíveis.
function composedPromptBundleIdentity(text) {
  const identity = finalTextIdentity({ kind: 'bundle', schema: COMPOSED_PROMPT_BUNDLE_SCHEMA, text });
  parseOdNextPromptBundleV2(identity.text);
  return identity;
}

// porta de apps/daemon/src/strategies/task-store.ts:1286
function continuationFinalTextIdentity(input) {
  if (input.stage === 'request') {
    throw new InvalidStrategyTaskTransitionError('A continuation final text cannot use the request stage.');
  }
  const identity = finalTextIdentity({ kind: 'turn', schema: OD_NEXT_REQUEST_TURN_SCHEMA_V1, text: input.text });
  const parsed = parseOdNextRequestTurnV1(identity.text);
  if (
    parsed.taskExecutionId !== input.taskExecutionId
    || parsed.stage !== input.stage
    || parsed.taskRunIndex !== input.taskRunIndex
  ) {
    throw new InvalidStrategyTaskTransitionError(
      'Continuation final text identity does not match its task Run mapping.',
    );
  }
  return identity;
}

// porta de apps/daemon/src/strategies/task-store.ts:1315
function parseStoredFinalText(input) {
  if (input.kind !== 'bundle' && input.kind !== 'turn') {
    throw new InvalidStrategyTaskRecordError('Mapped OD Next task Run is missing its final text kind.');
  }
  const schema = acceptedFinalTextSchema(input.kind, input.schema);
  if (typeof input.text !== 'string' || !input.text.length) {
    throw new InvalidStrategyTaskRecordError('Mapped OD Next task Run is missing its versioned final text.');
  }
  const identity = finalTextIdentity({ kind: input.kind, schema, text: input.text });
  if (input.utf8Bytes !== identity.utf8Bytes || input.sha256 !== identity.sha256) {
    throw new InvalidStrategyTaskRecordError(
      'Mapped OD Next task Run final text failed UTF-8 bytes or SHA-256 validation.',
    );
  }
  return identity;
}

// porta de apps/daemon/src/strategies/task-store.ts:1345
function validateMappedFinalText(identity, mapping) {
  if (mapping.taskRunIndex === 0) {
    if (mapping.inputStage !== 'request' || identity.kind !== 'bundle') {
      throw new InvalidStrategyTaskRecordError('Initial strategy task Run must own the persisted Prompt Bundle.');
    }
    parseStoredPromptBundle(identity);
    return;
  }
  if (mapping.purpose === 'intent_resolution') {
    if (identity.kind !== 'turn' || identity.schema !== OD_NEXT_INTENT_RESOLUTION_TURN_SCHEMA) {
      throw new InvalidStrategyTaskRecordError('Continuation strategy task Run must own a persisted request Turn.');
    }
    const parsed = parseOdNextIntentResolutionTurnV1(identity.text);
    if (parsed.taskExecutionId !== mapping.taskExecutionId || parsed.stage !== mapping.inputStage
      || parsed.taskRunIndex !== mapping.taskRunIndex) {
      throw new InvalidStrategyTaskRecordError('Persisted request Turn does not match its task Run mapping.');
    }
    return;
  }
  if (identity.kind !== 'turn' || identity.schema !== OD_NEXT_REQUEST_TURN_SCHEMA_V1 || mapping.inputStage === 'request') {
    throw new InvalidStrategyTaskRecordError('Continuation strategy task Run must own a persisted request Turn.');
  }
  const parsed = parseOdNextRequestTurnV1(identity.text);
  if (
    parsed.taskExecutionId !== mapping.taskExecutionId
    || parsed.stage !== mapping.inputStage
    || parsed.taskRunIndex !== mapping.taskRunIndex
  ) {
    throw new InvalidStrategyTaskRecordError('Persisted request Turn does not match its task Run mapping.');
  }
}

// porta de apps/daemon/src/strategies/task-store.ts:1386
function sameFinalTextIdentity(left, right) {
  return left.kind === right.kind
    && left.schema === right.schema
    && left.text === right.text
    && left.utf8Bytes === right.utf8Bytes
    && left.sha256 === right.sha256;
}

// porta de apps/daemon/src/strategies/task-store.ts:1397
function parseFrozenInputIdentity(value, expected) {
  if (typeof value !== 'string') {
    throw new InvalidStrategyTaskRecordError('Mapped OD Next task is missing its frozen input identity.');
  }
  let parsed;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new InvalidStrategyTaskRecordError('Frozen input identity contains invalid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InvalidStrategyTaskRecordError('Frozen input identity is invalid.');
  }
  if (
    parsed.schema !== 'open-design.od-next-frozen-input-identity/v1'
    || parsed.snapshotId !== expected.snapshotId
    || parsed.strategyPackageHash !== expected.strategyPackageHash
    || parsed.frozenSkillPackageIdentity !== expected.frozenSkillPackageIdentity
  ) {
    throw new InvalidStrategyTaskRecordError('Frozen input identity no longer matches the task-owned inputs.');
  }
  return {
    schema: parsed.schema,
    snapshotId: parsed.snapshotId,
    strategyPackageHash: parsed.strategyPackageHash,
    frozenSkillPackageIdentity: parsed.frozenSkillPackageIdentity,
    taskInputManifestSha256: requireSha256(
      parsed.taskInputManifestSha256,
      'frozen_input_identity.taskInputManifestSha256',
    ),
  };
}

// porta de apps/daemon/src/strategies/task-store.ts:1438
function requireSha256(value, field) {
  if (typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)) return value;
  throw new InvalidStrategyTaskRecordError(`${field} must contain a SHA-256 digest.`);
}

// porta de apps/daemon/src/strategies/task-store.ts:1443
function assertSnapshotOwnership(db, snapshotId, projectId, conversationId) {
  const owner = db.prepare(`
    SELECT project_id AS projectId, conversation_id AS conversationId
      FROM applied_plugin_snapshots WHERE id = ?
  `).get(snapshotId);
  if (owner?.projectId !== projectId || owner.conversationId !== conversationId) {
    throw new InvalidStrategyTaskRecordError(
      'Strategy task project/conversation must exactly match the locked Snapshot owner.',
    );
  }
}

const ALLOWED_STAGE_STEPS = new Set([
  'request:clarification',
  'request:contract_repair',
  'request:production',
  'clarification:contract_repair',
  'clarification:production',
  'contract_repair:production',
]);

// porta de apps/daemon/src/strategies/task-store.ts:1463
function validateRunChain(mappings, route, currentStage, clarificationCount, repairCount) {
  if (mappings.length === 0 || mappings[0]?.inputStage !== 'request') {
    throw new InvalidStrategyTaskRecordError('A strategy task Run chain must start with the request stage.');
  }
  if (mappings[0]?.sourceRunId !== undefined) {
    throw new InvalidStrategyTaskRecordError('The initial strategy task Run cannot have a source Run.');
  }
  for (let index = 1; index < mappings.length; index += 1) {
    const previous = mappings[index - 1];
    const current = mappings[index];
    if (!previous || !current) {
      throw new InvalidStrategyTaskRecordError('Strategy task Run mapping is incomplete.');
    }
    if (current.sourceRunId !== previous.runId) {
      throw new InvalidStrategyTaskRecordError('Each strategy task Run must source the immediately preceding Run.');
    }
    const isResolution = current.purpose === 'intent_resolution'
      && previous.purpose !== 'intent_resolution'
      && ['request', 'clarification'].includes(current.inputStage)
      && previous.inputStage === current.inputStage;
    if (!isResolution && !ALLOWED_STAGE_STEPS.has(`${previous.inputStage}:${current.inputStage}`)) {
      throw new InvalidStrategyTaskRecordError(
        'Strategy task Run stages must be ordered and cannot repeat or move backward.',
      );
    }
  }
  const clarificationMappings = mappings.filter(
    (mapping) => mapping.inputStage === 'clarification' && mapping.purpose !== 'intent_resolution',
  ).length;
  const repairMappings = mappings.filter((mapping) => mapping.inputStage === 'contract_repair').length;
  if (clarificationMappings !== clarificationCount || repairMappings !== repairCount) {
    throw new InvalidStrategyTaskRecordError(
      'Strategy task clarification/repair counts must match the physical Run chain.',
    );
  }
  if (mappings.at(-1)?.inputStage !== currentStage) {
    throw new InvalidStrategyTaskRecordError('Strategy task current stage must match its latest Run mapping.');
  }
  if (route === 'direct_edit' && (mappings.length !== 1 || mappings[0]?.inputStage !== 'request')) {
    throw new InvalidStrategyTaskRecordError('Direct Edit can only own its single request Run.');
  }
  if (route === null && mappings.length !== 1) {
    throw new InvalidStrategyTaskRecordError('An unrouted strategy task cannot own a next Run.');
  }
}

// porta de apps/daemon/src/strategies/task-store.ts:1543
function validateTransition(current, input) {
  const next = {
    ...input.to,
    executionIntent: input.to.executionIntent ?? current.executionIntent ?? 'produce',
  };
  if ((current.executionIntent === 'plan_only' && next.executionIntent !== 'plan_only')
    || (next.executionIntent === 'plan_only'
      && (next.route !== 'full_plan' || ['production', 'contract_repair'].includes(next.inputStage)))) {
    throw new InvalidStrategyTaskTransitionError('Illegal strategy task outcome.');
  }
  if (current.route && current.route !== next.route) {
    throw new InvalidStrategyTaskTransitionError('Strategy route is locked for the task chain.');
  }
  if (current.executionMode && current.executionMode !== next.executionMode) {
    throw new InvalidStrategyTaskTransitionError('Strategy execution mode is locked once selected.');
  }
  if (next.route === 'direct_edit') {
    if (next.inputStage !== 'request' || next.executionMode !== 'simple' || input.nextRun) {
      throw new InvalidStrategyTaskTransitionError(
        'Direct Edit is request-only, simple, and cannot create a next Run.',
      );
    }
  }
  if (
    next.inputStage === 'clarification'
    && current.inputStage !== 'clarification'
    && next.executionMode !== null
  ) {
    throw new InvalidStrategyTaskTransitionError(
      'Clarification must be entered before execution mode is locked.',
    );
  }
  if ((next.inputStage === 'contract_repair' || next.inputStage === 'production') && next.executionMode === null) {
    throw new InvalidStrategyTaskTransitionError(`${next.inputStage} requires a locked execution mode.`);
  }

  const changesStage = next.inputStage !== current.inputStage;
  if (changesStage) {
    if (!input.nextRun || next.outcome !== 'running') {
      throw new InvalidStrategyTaskTransitionError(
        'A physical-stage change must atomically claim one running next Run.',
      );
    }
    if (input.nextRun.sourceRunId !== current.latestRunId) {
      throw new InvalidStrategyTaskTransitionError('The next Run source must be the task chain latest Run.');
    }
  } else if (input.nextRun) {
    throw new InvalidStrategyTaskTransitionError('A next Run must advance to a different physical stage.');
  }
  return next;
}

// porta de apps/daemon/src/strategies/task-store.ts:1617
function canonicalJsonValue(value) {
  if (Array.isArray(value)) return value.map(canonicalJsonValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, child]) => [key, canonicalJsonValue(child)]),
    );
  }
  return value;
}

// porta de apps/daemon/src/strategies/task-store.ts:1626
function readHistoricalPlan(json, hash) {
  if (typeof json !== 'string') return {};
  try {
    const value = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? { contract: value, ...(typeof hash === 'string' ? { hash } : {}) }
      : {};
  } catch {
    return {};
  }
}

// porta de apps/daemon/src/strategies/task-store.ts:1635
function validateStoredState(state) {
  if (state.route === null) {
    if (
      state.inputStage !== 'request'
      || state.executionMode !== null
      || !['running', 'completed', 'canceled', 'blocked'].includes(state.outcome)
    ) {
      throw new InvalidStrategyTaskRecordError(
        'An unlocked route is valid only for an initial request before routing.',
      );
    }
    return;
  }
  if (state.outcome === 'running') {
    if (state.route === 'direct_edit') {
      if (state.inputStage !== 'request' || state.executionMode !== 'simple') {
        throw new InvalidStrategyTaskRecordError('A running Direct Edit must remain request/simple.');
      }
    } else if (
      (state.inputStage === 'contract_repair' || state.inputStage === 'production')
      && state.executionMode === null
    ) {
      throw new InvalidStrategyTaskRecordError(
        'A running repair/production stage requires a locked execution mode.',
      );
    }
  }
}

// porta de apps/daemon/src/strategies/task-store.ts:1674
function parseNullableRoute(value) {
  if (value == null) return null;
  if (value === 'direct_edit' || value === 'full_plan') return value;
  throw new InvalidStrategyTaskRecordError('Stored strategy route is invalid.');
}

// porta de apps/daemon/src/strategies/task-store.ts:1680
function parseStage(value) {
  if (['request', 'clarification', 'contract_repair', 'production'].includes(value)) return value;
  throw new InvalidStrategyTaskRecordError('Stored strategy input stage is invalid.');
}

// porta de apps/daemon/src/strategies/task-store.ts:1690
function parseOutcome(value) {
  if (['running', 'clarification_required', 'plan_ready', 'completed', 'blocked', 'canceled'].includes(value)) {
    return value;
  }
  throw new InvalidStrategyTaskRecordError('Stored strategy outcome is invalid.');
}

// porta de apps/daemon/src/strategies/task-store.ts:1702
function parseNullableExecutionMode(value) {
  if (value == null) return null;
  if (value === 'simple' || value === 'complex') return value;
  throw new InvalidStrategyTaskRecordError('Stored strategy execution mode is invalid.');
}

// porta de apps/daemon/src/strategies/task-store.ts:1708
function requireBoundedCount(value, field) {
  if (value === 0 || value === 1) return value;
  throw new InvalidStrategyTaskRecordError(`${field} must be zero or one.`);
}

// porta de apps/daemon/src/strategies/task-store.ts:1713
function requireNonNegativeInteger(value, field) {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return value;
  throw new InvalidStrategyTaskRecordError(`${field} must be a non-negative integer.`);
}

// porta de apps/daemon/src/strategies/task-store.ts:1718
function normalizeTimestamp(value, field) {
  if (Number.isInteger(value) && value >= 0) return value;
  throw new InvalidStrategyTaskRecordError(`${field} must be a non-negative integer.`);
}

// porta de apps/daemon/src/strategies/task-store.ts:1723
function requireNonEmpty(value, field) {
  const normalized = value.trim();
  if (!normalized) throw new InvalidStrategyTaskRecordError(`${field} must not be empty.`);
  return normalized;
}

// porta de apps/daemon/src/strategies/task-store.ts:1729
function requireStoredString(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new InvalidStrategyTaskRecordError(`${field} must contain a non-empty string.`);
  }
  return value;
}

// porta de apps/daemon/src/strategies/task-store.ts:1736
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

// porta de apps/daemon/src/strategies/task-store.ts:1740
function isMissingTaskStoreError(error) {
  return error instanceof Error
    && /no such table: strategy_task_(?:executions|runs)/iu.test(error.message);
}

// porta de apps/daemon/src/strategies/task-store.ts:1746
// Guarda o pedido incremental real ao lado do Bundle completo de recuperação.
export function persistStrategyResumeText(db, runId, text) {
  const task = getStrategyTaskExecutionByRunId(db, runId);
  if (!task || task.initialRunId !== runId || !text.trim()) {
    throw new InvalidStrategyTaskRecordError('Resume input must belong to its initial request.');
  }
  const identity = finalTextIdentity({ kind: 'turn', schema: OD_NEXT_RESUME_REQUEST_SCHEMA, text });
  const existing = task.runs[0]?.resumeFinalText;
  if (existing && !sameFinalTextIdentity(existing, identity)) {
    throw new InvalidStrategyTaskRecordError('Persisted resume input cannot change within a Run.');
  }
  db.prepare('UPDATE strategy_task_runs SET resume_final_text_json = ? WHERE run_id = ?')
    .run(JSON.stringify(identity), runId);
  return identity;
}
