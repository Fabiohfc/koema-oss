// Porta de apps/daemon/src/runtimes/run-restart-recovery.ts (OpenDesign, Apache-2.0).
const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'canceled']);

// porta de apps/daemon/src/runtimes/run-restart-recovery.ts:5
export const RESTART_ERROR_CODE = 'DAEMON_RESTARTED';
export const RESTART_ERROR_MESSAGE = 'Run interrupted because the daemon restarted.';

// porta de apps/daemon/src/runtimes/run-restart-recovery.ts:21
// Run não terminal no boot morreu com o processo: vira falha física marcada como reinício.
export function interruptDurableRunAfterDaemonRestart(state, now = Date.now()) {
  if (TERMINAL_STATUSES.has(state.status)) return false;
  state.status = 'failed';
  state.updatedAt = now;
  state.terminalAt = now;
  state.exitCode = 1;
  state.signal = null;
  state.error = RESTART_ERROR_MESSAGE;
  state.errorCode = RESTART_ERROR_CODE;
  state.terminalTrigger = 'daemon_restart';
  state.terminalRecoveryReason = 'daemon_restart';
  return true;
}
