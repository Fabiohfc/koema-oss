// Porta de apps/daemon/src/runtimes/run-terminal-reconciliation.ts (OpenDesign, Apache-2.0):
// no boot, varre runs/<id>/state.json, interrompe Runs que morreram com o processo, repara
// mensagens e converge a tarefa de estratégia dona de cada Run terminal.
// shortcut: o replay de telemetria (PostHog `run_finished` e entrega Langfuse, :507-806) não
// entra — a Koema não envia telemetria externa; portar junto quando houver destino de telemetria.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { reconcileStrategyTaskRunTerminal } from '../estrategias/task-store.mjs';
import {
  interruptDurableRunAfterDaemonRestart,
  RESTART_ERROR_CODE,
  RESTART_ERROR_MESSAGE,
} from './run-restart-recovery.mjs';

const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'canceled']);
const RECONCILED_STATUS_MESSAGE = 'Run terminal state reconciled after daemon restart.';

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// porta de apps/daemon/src/runtimes/run-terminal-reconciliation.ts:219
function readState(filePath) {
  try {
    const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!isObject(value) || value.schemaVersion !== 1) return null;
    if (typeof value.id !== 'string' || typeof value.status !== 'string') return null;
    if (typeof value.createdAt !== 'number' || typeof value.updatedAt !== 'number') return null;
    return value;
  } catch {
    return null;
  }
}

// porta de apps/daemon/src/runtimes/run-terminal-reconciliation.ts:231
function writeState(filePath, state) {
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tempPath, `${JSON.stringify(state)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, filePath);
    return true;
  } catch {
    try { fs.unlinkSync(tempPath); } catch { /* limpeza best-effort */ }
    return false;
  }
}

// porta de apps/daemon/src/runtimes/run-terminal-reconciliation.ts:298
// Sem tabela `messages` (banco só de tarefas) é no-op. `appendMessageStatusEvent` vem do dono
// da tabela de mensagens (db.ts:3416 no OD); sem ele, só o status é reparado.
function reconcileMessages(db, statesByRunId, now, deferredRunIds, appendMessageStatusEvent) {
  let rows = [];
  try {
    rows = db.prepare(`SELECT id, run_id AS runId FROM messages WHERE run_status IN ('queued', 'running')`).all();
  } catch {
    return 0;
  }
  let reconciled = 0;
  for (const row of rows) {
    if (row.runId && deferredRunIds.has(row.runId)) continue;
    reconciled += 1;
    const state = row.runId ? statesByRunId.get(row.runId) : undefined;
    const status = state && TERMINAL_STATUSES.has(state.status) ? state.status : 'failed';
    db.prepare(`UPDATE messages SET run_status = ?, ended_at = COALESCE(ended_at, ?)
      WHERE id = ? AND run_status IN ('queued', 'running')`).run(status, state?.updatedAt ?? now, row.id);
    const isDaemonRestart = state?.terminalRecoveryReason === 'daemon_restart'
      || state?.errorCode === RESTART_ERROR_CODE;
    appendMessageStatusEvent?.(db, row.id, status === 'failed'
      ? { label: 'error', detail: isDaemonRestart ? RESTART_ERROR_MESSAGE : state?.error ?? RECONCILED_STATUS_MESSAGE }
      : { label: status, detail: RECONCILED_STATUS_MESSAGE });
  }
  return reconciled;
}

// porta de apps/daemon/src/runtimes/run-terminal-reconciliation.ts:351
// Um registro de tarefa ilegível é problema da própria Run; nunca derruba a obrigação das irmãs.
function reconcileStrategyTaskRunTerminalIsolated(db, input) {
  try {
    return reconcileStrategyTaskRunTerminal(db, input);
  } catch (error) {
    console.warn('[runs] strategy task terminal reconciliation skipped', input.runId, error);
    return false;
  }
}

// porta de apps/daemon/src/runtimes/run-terminal-reconciliation.ts:363
export async function reconcileDurableRunTerminals(options) {
  const result = {
    scanned: 0,
    interrupted: 0,
    messagesReconciled: 0,
    strategyTasksReconciled: 0,
    analyticsReplayed: 0,
    langfuseReplayed: 0,
  };
  let entries = [];
  try {
    entries = fs.readdirSync(options.runsLogDir, { withFileTypes: true });
  } catch {
    entries = [];
  }
  let states = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      filePath: path.join(options.runsLogDir, entry.name, 'state.json'),
      state: readState(path.join(options.runsLogDir, entry.name, 'state.json')),
    }))
    .filter((entry) => entry.state !== null);
  result.scanned = states.length;
  const now = Date.now();

  // A beta v1 gravou falha de transporte como terminal: repara o estado derivado no lugar.
  for (const entry of states) {
    if (entry.state.telemetryDelivery?.status !== 'failed') continue;
    delete entry.state.telemetryDelivery.finalizedAt;
    entry.state.telemetryDelivery.crashWindow = false;
    delete entry.state.langfuseCompletedAt;
    writeState(entry.filePath, entry.state);
  }

  const deferredRunIds = new Set();
  if (options.recoverBeforeInterrupt) {
    const originalStates = new Map(states.map((entry) => [entry.state.id, entry.state]));
    states = states.filter((entry) => {
      try {
        const recovered = options.recoverBeforeInterrupt(entry.state, originalStates, now);
        if (!recovered) return true;
        const next = { ...entry.state, ...recovered };
        // Veredito local validado corrige uma falha de reinício derivada antes.
        if (recovered.status === 'succeeded' && entry.state.status === 'failed'
          && entry.state.errorCode === RESTART_ERROR_CODE
          && entry.state.terminalRecoveryReason === 'daemon_restart') {
          delete next.terminalRecoveryReason;
          if (next.terminalTrigger === 'daemon_restart') delete next.terminalTrigger;
        }
        if (!writeState(entry.filePath, next)) {
          deferredRunIds.add(entry.state.id);
          console.warn('[runs] local terminal recovery persistence deferred', entry.state.id);
          return false;
        }
        entry.state = next;
        return true;
      } catch (error) {
        deferredRunIds.add(entry.state.id);
        console.warn('[runs] local terminal recovery deferred', entry.state.id, error);
        return false;
      }
    });
  }

  for (const entry of states) {
    if (!interruptDurableRunAfterDaemonRestart(entry.state, now)) continue;
    writeState(entry.filePath, entry.state);
    result.interrupted += 1;
  }

  for (const { state } of states) {
    if (state.status !== 'failed' && state.status !== 'canceled') continue;
    try {
      options.finalizeTerminalLocally?.(state, state.status, state.terminalAt ?? state.updatedAt);
    } catch (error) {
      console.warn('[runs] terminal local finalizer failed during restart reconciliation', error);
    }
  }

  const statesByRunId = new Map(states.map((entry) => [entry.state.id, entry.state]));
  result.messagesReconciled = reconcileMessages(
    options.db, statesByRunId, now, deferredRunIds, options.appendMessageStatusEvent,
  );
  for (const { state } of states) {
    if (state.status !== 'failed' && state.status !== 'canceled') continue;
    if (reconcileStrategyTaskRunTerminalIsolated(options.db, {
      runId: state.id,
      status: state.status,
      updatedAt: state.updatedAt,
    })) {
      result.strategyTasksReconciled += 1;
    }
  }
  return result;
}
