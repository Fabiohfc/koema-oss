// Porta de apps/daemon/src/agent-protocol/codex-app-server/thread-cleanup.ts (OD159).
// Arquiva, num processo novo, a thread que o writer original deixou aberta ao fechar.
import { spawn } from 'node:child_process';
import { codexHistoryCapabilities } from './codex-app-server-history.mjs';
import {
  captureProcessSnapshot,
  collectProcessTreePids,
  isProcessAlive,
  selectOwnedProcessTree,
  signalProcesses,
  stopProcesses,
} from './codex-processos.mjs';

export { codexHistoryCapabilities };

// porta de thread-cleanup.ts:35
const CLEANUP_limit_MS = 1_500;

const plataformaPadrao = { captureProcessSnapshot, stopProcesses };

/**
 * porta de thread-cleanup.ts:42
 * Best-effort cleanup after the original writer has closed. This process never
 * loads/resumes a thread: archive itself arbitrates any other active writer.
 * `plataforma` troca só a enumeração/parada de processos, como o vi.mock de
 * `@open-design/platform` nos testes do OD.
 */
export async function cleanupClosedCodexThread(opts, plataforma = plataformaPadrao) {
  const receipt = opts.receipt;
  if (!receipt) return { status: 'skipped', reason: 'no-owned-closed-thread' };
  const platform = { ...plataformaPadrao, ...plataforma };

  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(opts.command, [...opts.args], {
        cwd: opts.cwd,
        env: opts.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: false,
        detached: process.platform !== 'win32',
        windowsVerbatimArguments: opts.windowsVerbatimArguments,
      });
    } catch (error) {
      resolve({ status: 'failed', message: String(error) });
      return;
    }
    let result;
    let buffer = '';
    let awaiting = 'initialize';
    let knownProcesses = [];
    let terminating = false;
    let settled = false;
    let closed = false;
    let closeObserved;
    const closePromise = new Promise((done) => { closeObserved = done; });
    function settle() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result ?? { status: 'failed', message: 'codex thread cleanup exited before acknowledgement' });
    }
    const originalAlive = () => child.exitCode === null && child.signalCode === null;
    const timer = setTimeout(() => {
      result = { status: 'failed', message: 'codex thread cleanup timed out' };
      awaiting = null;
      if (process.platform === 'win32') {
        void terminateWindowsTree();
      } else void terminatePosixGroup();
    }, CLEANUP_limit_MS);

    function destroyStdio() {
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
    }

    async function waitCloseOrGrace() {
      let closeTimer;
      const grace = new Promise((done) => { closeTimer = setTimeout(done, 200); });
      await Promise.race([closePromise, grace]);
      clearTimeout(closeTimer);
    }

    // porta de thread-cleanup.ts:82
    async function terminatePosixGroup() {
      if (terminating) return;
      terminating = true;
      try {
        // Only this spawned group is proven owned. A detached descendant can
        // retain our pipes without belonging to that group.
        if (child.pid) signalProcesses([-child.pid], 'SIGKILL');
        else child.kill('SIGKILL');
      } catch (error) {
        result = { status: 'failed', message: `codex thread cleanup timed out; ${String(error)}` };
      }
      await waitCloseOrGrace();
      if (!closed) {
        destroyStdio();
        result = {
          status: 'failed',
          message: 'codex thread cleanup timed out; inherited stdio remained open; descendant ownership is unverified',
          treeVerified: false,
          remainingPids: originalAlive() && child.pid && isProcessAlive(child.pid) ? [child.pid] : [],
        };
      }
      settle();
    }

    // porta de thread-cleanup.ts:106
    async function captureOwnedTree() {
      const snapshot = await platform.captureProcessSnapshot({ timeoutMs: 500 });
      // The ChildProcess exit state fences the root identity across the async
      // query. A PID from a later snapshot alone is never ownership proof.
      if (knownProcesses.length === 0 && originalAlive()) {
        const root = snapshot.find((entry) => entry.pid === child.pid
          && Number.isSafeInteger(entry.startedAtMs) && entry.startedAtMs > 0);
        if (root) knownProcesses = [root];
      }
      const selected = selectOwnedProcessTree(knownProcesses, snapshot);
      const structural = collectProcessTreePids(snapshot, selected.map((entry) => entry.pid));
      if (structural.some((pid) => !selected.some((entry) => entry.pid === pid))) {
        throw new Error('codex cleanup descendant generation is unverified');
      }
      if (!knownProcesses.length) throw new Error('codex cleanup process ownership is unverified');
      knownProcesses = selected;
      return selected;
    }

    // porta de thread-cleanup.ts:125
    async function terminateWindowsTree(archiveAcknowledged = false) {
      if (terminating) return;
      terminating = true;
      // The RPC and owned wrapper have already completed; do not replace the
      // acknowledged archive with a late protocol timer.
      if (archiveAcknowledged) clearTimeout(timer);
      let treeVerified = false;
      let failure = '';
      let remainingPids = [];
      try {
        const owned = await captureOwnedTree();
        treeVerified = true;
        const pids = owned.map((entry) => entry.pid);
        const stopped = await platform.stopProcesses(pids, { termGraceMs: 0, killGraceMs: 200 });
        remainingPids = stopped.remainingPids;
      } catch (error) {
        failure = `; ${String(error)}`;
        remainingPids = knownProcesses.map((entry) => entry.pid).filter(isProcessAlive);
      } finally {
        // This actual child is owned even if enumeration failed.
        if (originalAlive()) {
          try {
            child.kill('SIGKILL');
          } catch (error) {
            failure += `; ${String(error)}`;
          }
        }
        await waitCloseOrGrace();
        if (!closed) {
          destroyStdio();
          treeVerified = false;
        }
        if (originalAlive() && child.pid) remainingPids.push(child.pid);
        remainingPids = [...new Set(remainingPids)].filter(isProcessAlive);
        if (archiveAcknowledged && !failure && remainingPids.length === 0) {
          // Reaping the previously observed set cannot prove that the exited
          // wrapper created no later, detached stdio-ignore descendants.
          result = { status: 'archived', treeVerified: false };
        } else {
          const message = archiveAcknowledged
            ? 'codex thread archive acknowledged; process cleanup failed'
            : 'codex thread cleanup timed out';
          result = { status: 'failed', message: `${message}${failure}`, remainingPids, treeVerified };
        }
        settle();
      }
    }

    // porta de thread-cleanup.ts:172
    function finish(value) {
      if (result) return;
      result = value;
      awaiting = null;
      child.stdin?.end();
    }
    // porta de thread-cleanup.ts:178
    function write(frame) {
      try {
        child.stdin?.write(`${JSON.stringify(frame)}\n`, (error) => {
          if (error) finish({ status: 'failed', message: error.message });
        });
      } catch (error) {
        finish({ status: 'failed', message: String(error) });
      }
    }
    child.on('error', (error) => finish({ status: 'failed', message: error.message }));
    child.stdin?.on('error', (error) => finish({ status: 'failed', message: error.message }));
    // Drain stderr so a chatty CLI cannot fill its pipe; do not expose its environment.
    child.stderr?.resume();
    child.once('close', (code, signal) => {
      closed = true;
      closeObserved();
      result ??= {
        status: 'failed',
        message: `codex thread cleanup exited before acknowledgement (${code ?? signal})`,
      };
      if (!terminating && process.platform === 'win32' && result.status === 'archived') {
        void terminateWindowsTree(true);
      } else if (!terminating) settle();
    });
    // porta de thread-cleanup.ts:197
    child.stdout?.on('data', (chunk) => {
      if (!awaiting) return;
      buffer += chunk.toString();
      if (buffer.length > 1_048_576) {
        finish({ status: 'failed', message: 'codex thread cleanup response exceeded limit' });
        return;
      }
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        let frame;
        try {
          const value = JSON.parse(line);
          if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
          frame = value;
        } catch {
          continue;
        }
        if (!awaiting || awaiting === 'ownership') continue;
        if (frame.id !== (awaiting === 'initialize' ? 1 : 2)) continue;
        if (frame.error !== undefined) {
          finish({ status: 'failed', message: `codex thread cleanup ${awaiting}: ${JSON.stringify(frame.error)}` });
          continue;
        }
        if (!frame.result || typeof frame.result !== 'object' || Array.isArray(frame.result)) {
          finish({ status: 'failed', message: `codex thread cleanup ${awaiting}: invalid response` });
          continue;
        }
        if (awaiting === 'initialize') {
          const capabilities = codexHistoryCapabilities(frame.result.userAgent);
          if (!capabilities[receipt.historyMode]) {
            finish({ status: 'skipped', reason: 'unverified-writer-lock' });
            continue;
          }
          const archive = () => {
            if (!awaiting || terminating || settled) return;
            write({ jsonrpc: '2.0', method: 'initialized', params: {} });
            awaiting = 'archive';
            write({ jsonrpc: '2.0', id: 2, method: 'thread/archive', params: { threadId: receipt.threadId } });
          };
          if (process.platform === 'win32') {
            awaiting = 'ownership';
            void captureOwnedTree().then(archive, (error) => {
              finish({ status: 'failed', message: String(error), treeVerified: false });
            });
          } else archive();
        } else finish({ status: 'archived' });
      }
    });
    write({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        clientInfo: { name: 'open-design', title: 'Open Design', version: '0.0.0' },
        capabilities: { experimentalApi: true, requestAttestation: false },
      },
    });
  });
}
