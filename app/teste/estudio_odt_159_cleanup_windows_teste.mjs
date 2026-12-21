// Casos portados de apps/daemon/tests/codex-thread-cleanup-windows.test.ts:1 (OD159).
// Como no OD, roda em qualquer SO: força process.platform = 'win32' e controla só
// os registros Win32/CIM. O vi.mock de '@open-design/platform' vira o objeto
// `plataforma` passado a cleanupClosedCodexThread (mesmas funções, mesmas checagens).
import { EventEmitter, once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from './estudio_odt_159_node_test_compat.mjs';
import { attachCodexAppServerSession } from '../servidor/estudio/runtimes/protocolos/codex-app-server.mjs';
import { cleanupClosedCodexThread } from '../servidor/estudio/runtimes/protocolos/codex-thread-cleanup.mjs';
import * as actual from '../servidor/estudio/runtimes/protocolos/codex-processos.mjs';

const { isProcessAlive, waitForProcessExit } = actual;
const state = { metadata: '', calls: 0, failRefresh: false, failInitial: false, stopped: [] };
const plataforma = {
  captureProcessSnapshot: async (options) => {
    expect(options.timeoutMs).toBe(500);
    state.calls++;
    if (state.failInitial || (state.calls > 1 && state.failRefresh)) throw new Error('controlled CIM timeout');
    const pids = JSON.parse(await readFile(state.metadata, 'utf8'));
    return [
      { pid: pids.wrapper, ppid: process.pid, command: 'controlled wrapper', startedAtMs: 100 },
      { pid: pids.descendant, ppid: pids.wrapper, command: 'controlled child', startedAtMs: 101 },
    ].filter((entry) => Number.isSafeInteger(entry.pid) && entry.pid > 0 && actual.isProcessAlive(entry.pid));
  },
  stopProcesses: async (pids, options) => {
    if (!pids.every((pid) => Number.isSafeInteger(pid) && pid > 0)) throw new Error('unsafe PID in controlled fixture');
    state.stopped.push(pids);
    return actual.stopProcesses(pids, options);
  },
};
const { captureProcessSnapshot, stopProcesses } = plataforma;

async function receipt() {
  let ready;
  const readyPromise = new Promise((resolve) => { ready = resolve; });
  const source = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stdin: {
      write: (line) => {
        const request = JSON.parse(line);
        if (request.method === 'initialize' || request.method === 'thread/start') {
          queueMicrotask(() => {
            source.stdout.emit('data', JSON.stringify({
              id: request.id,
              result: request.method === 'initialize'
                ? { userAgent: 'codex/0.154.0' }
                : { thread: { id: 'owned-thread', historyMode: 'paginated' } },
            }) + '\n');
          });
        }
      },
      end: () => {},
    },
  });
  const session = attachCodexAppServerSession({
    child: source,
    cwd: '/',
    prompt: 'owned',
    sandboxMode: 'workspace-write',
    manageThreadVisibility: true,
    onAgentEvent: () => {},
    onSessionReady: ready,
  });
  await readyPromise;
  source.emit('close');
  return session.takeClosedThreadCleanup();
}

function killOwned(owned) {
  for (const pid of [owned.descendant, owned.wrapper].filter((pid) => Number.isSafeInteger(pid) && pid > 0)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
}

describe('OD159 · cleanupClosedCodexThread · controlled process fixture PID safety', () => {
  it.each([-1, 0, 0.5, Number.MAX_SAFE_INTEGER + 1, '1', null])(
    'rejects invalid PID %s before any OS process operation',
    async (pid) => {
      const root = await mkdtemp(path.join(tmpdir(), 'codex-fixture-pid-'));
      state.metadata = path.join(root, 'owned-pids.json');
      state.calls = 0;
      state.stopped = [];
      state.failInitial = false;
      state.failRefresh = false;
      await writeFile(state.metadata, JSON.stringify({ wrapper: pid, descendant: pid }));
      // Even if this guard regresses, this test cannot deliver any OS signal (vi.spyOn).
      const realKill = process.kill;
      const processCalls = [];
      process.kill = (...args) => {
        processCalls.push(args);
        return true;
      };
      try {
        expect(await captureProcessSnapshot({ timeoutMs: 500 })).toEqual([]);
        await expect(stopProcesses([pid], { termGraceMs: 0, killGraceMs: 0 }))
          .rejects.toThrow('unsafe PID in controlled fixture');
        expect(state.stopped).toEqual([]);
        expect(processCalls).toEqual([]);
      } finally {
        process.kill = realKill;
        await rm(root, { recursive: true, force: true });
      }
    },
  );
});

describe('OD159 · cleanupClosedCodexThread · Windows owned cleanup lifecycle with controlled generation records', () => {
  it.each(['wrapper-alive', 'wrapper-exited', 'snapshot-failure', 'initial-snapshot-failure'])(
    'bounds cleanup and preserves ownership when %s',
    async (mode) => {
      const root = await mkdtemp(path.join(tmpdir(), 'codex-windows-tree-'));
      const wrapper = path.join(root, 'wrapper.mjs');
      const descendant = path.join(root, 'descendant.mjs');
      state.metadata = path.join(root, 'owned-pids.json');
      state.calls = 0;
      state.stopped = [];
      state.failRefresh = mode === 'snapshot-failure';
      state.failInitial = mode === 'initial-snapshot-failure';
      await writeFile(descendant, `import { createInterface } from 'node:readline';
        setInterval(() => {}, 1000);
        createInterface({ input: process.stdin }).on('line', line => {
          const frame = JSON.parse(line);
          if (frame.method === 'initialize') {
            process.stdout.write(JSON.stringify({ id: frame.id, result: { userAgent: 'codex/0.154.0' } }) + '\\n');
          }
          if (frame.method === 'thread/archive') {
            setInterval(() => {}, 1000);
            if (process.env.EXIT_WRAPPER === 'yes') process.send('exit-wrapper');
          }
        });`);
      await writeFile(wrapper, `import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
        const child = spawn(process.execPath, [process.argv[2]], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
        writeFileSync(process.env.OWNED_PIDS, JSON.stringify({ wrapper: process.pid, descendant: child.pid }));
        child.on('message', () => process.exit(0)); child.on('exit', code => process.exit(code ?? 1));`);
      const authority = await receipt();
      const sibling = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      const siblingClosed = once(sibling, 'close');
      const platform = Object.getOwnPropertyDescriptor(process, 'platform');
      let cleanup;
      let watchdog;
      try {
        Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
        cleanup = cleanupClosedCodexThread({
          receipt: authority,
          command: process.execPath,
          args: [wrapper, descendant],
          cwd: root,
          env: {
            PATH: process.env.PATH,
            OWNED_PIDS: state.metadata,
            EXIT_WRAPPER: mode === 'wrapper-exited' ? 'yes' : 'no',
          },
        }, plataforma);
        const result = await Promise.race([cleanup, new Promise((resolve) => {
          watchdog = setTimeout(() => resolve('still-pending'), 4000);
        })]);
        expect(result).not.toBe('still-pending');
        expect(result).toMatchObject({ status: 'failed' });
        const owned = JSON.parse(await readFile(state.metadata, 'utf8'));
        expect(await waitForProcessExit(owned.wrapper, 500)).toBe(true);
        if (mode === 'initial-snapshot-failure') {
          expect(result).toMatchObject({ treeVerified: false, remainingPids: [] });
          expect(state.stopped).toEqual([]);
          expect(isProcessAlive(owned.descendant)).toBe(true);
        } else if (mode === 'snapshot-failure') {
          expect(result).toMatchObject({ treeVerified: false, remainingPids: expect.arrayContaining([owned.descendant]) });
          expect(state.stopped).toEqual([]);
          expect(isProcessAlive(owned.descendant)).toBe(true);
        } else {
          expect(result).toMatchObject({ treeVerified: true, remainingPids: [] });
          expect(await waitForProcessExit(owned.descendant, 500)).toBe(true);
          expect(state.stopped.flat()).toContain(owned.descendant);
        }
        expect(isProcessAlive(sibling.pid)).toBe(true);
      } finally {
        clearTimeout(watchdog);
        Object.defineProperty(process, 'platform', platform);
        killOwned(JSON.parse(await readFile(state.metadata, 'utf8')));
        await cleanup;
        sibling.kill('SIGKILL');
        await siblingClosed;
        await rm(root, { recursive: true, force: true });
      }
    },
  );

  it.each(['known-child', 'late-unknown-child', 'known-child-snapshot-failure'])(
    'distinguishes archive acknowledgement from process cleanup for %s',
    async (mode) => {
      const root = await mkdtemp(path.join(tmpdir(), 'codex-windows-ack-'));
      const wrapper = path.join(root, 'wrapper.mjs');
      state.metadata = path.join(root, 'owned-pids.json');
      state.calls = 0;
      state.stopped = [];
      state.failRefresh = mode === 'known-child-snapshot-failure';
      state.failInitial = false;
      await writeFile(wrapper, `import { spawn } from 'node:child_process';
        import { writeFileSync } from 'node:fs'; import { createInterface } from 'node:readline';
        let child;
        const save = () => writeFileSync(process.env.OWNED_PIDS,
          JSON.stringify({ wrapper: process.pid, descendant: child?.pid ?? -1 }));
        const createChild = () => {
          child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
          save();
        };
        if (process.env.CHILD_MODE !== 'late-unknown-child') createChild(); else save();
        createInterface({ input: process.stdin }).on('line', line => {
          const frame = JSON.parse(line);
          if (frame.method === 'initialize') {
            process.stdout.write(JSON.stringify({ id: frame.id, result: { userAgent: 'codex/0.154.0' } }) + '\\n');
          }
          if (frame.method === 'thread/archive') {
            if (!child) createChild();
            process.stdout.write(JSON.stringify({ id: frame.id, result: {} }) + '\\n', () => process.exit(0));
          }
        });`);
      const authority = await receipt();
      const sibling = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      const siblingClosed = once(sibling, 'close');
      const platform = Object.getOwnPropertyDescriptor(process, 'platform');
      let cleanup;
      try {
        Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
        cleanup = cleanupClosedCodexThread({
          receipt: authority,
          command: process.execPath,
          args: [wrapper],
          cwd: root,
          env: { PATH: process.env.PATH, OWNED_PIDS: state.metadata, CHILD_MODE: mode },
        }, plataforma);
        const result = await cleanup;
        const owned = JSON.parse(await readFile(state.metadata, 'utf8'));
        expect(await waitForProcessExit(owned.wrapper, 500)).toBe(true);
        if (mode === 'known-child-snapshot-failure') {
          expect(result).toMatchObject({
            status: 'failed',
            treeVerified: false,
            message: expect.stringContaining('archive acknowledged; process cleanup failed'),
            remainingPids: expect.arrayContaining([owned.descendant]),
          });
          expect(isProcessAlive(owned.descendant)).toBe(true);
          expect(state.stopped).toEqual([]);
        } else if (mode === 'known-child') {
          expect(result).toMatchObject({ status: 'archived', treeVerified: false });
          expect(await waitForProcessExit(owned.descendant, 500)).toBe(true);
          expect(state.stopped.flat()).toContain(owned.descendant);
        } else {
          // It appeared only after the ownership snapshot. The dead wrapper
          // cannot prove this new process belongs to us, even with its old ppid.
          expect(result).toMatchObject({ status: 'archived', treeVerified: false });
          expect(isProcessAlive(owned.descendant)).toBe(true);
          expect(state.stopped.flat()).not.toContain(owned.descendant);
        }
        expect(isProcessAlive(sibling.pid)).toBe(true);
      } finally {
        Object.defineProperty(process, 'platform', platform);
        const stored = await readFile(state.metadata, 'utf8').catch((error) => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        });
        const owned = stored ? JSON.parse(stored) : null;
        if (owned) killOwned(owned);
        await cleanup;
        sibling.kill('SIGKILL');
        await siblingClosed;
        const pids = (owned ? [owned.descendant, owned.wrapper] : []).filter((pid) => Number.isSafeInteger(pid) && pid > 0);
        for (const pid of pids) expect(await waitForProcessExit(pid, 500)).toBe(true);
        await rm(root, { recursive: true, force: true });
      }
    },
  );
});
