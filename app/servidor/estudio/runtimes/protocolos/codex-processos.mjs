// Primitivas de processo do OD usadas pela limpeza de thread do codex (OD159).
// Porta parcial de packages/platform/src/process.ts: só as funções que
// thread-cleanup.ts importa, mais waitForProcessExit usado pelos testes do OD.
import { execFile } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { semPsModulePath } from '../../../plataforma/ambiente.mjs';

// porta de packages/platform/src/process.ts:22
function snapshotlimit(options) {
  if (options.timeoutMs === undefined) return {};
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs <= 0) {
    throw new RangeError('Process snapshot timeout must be a positive integer');
  }
  return { timeout: options.timeoutMs, killSignal: 'SIGKILL' };
}

// porta de packages/platform/src/process.ts:91
function normalizedGraceMs(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : undefined;
}

// porta de packages/platform/src/process.ts:130
function errorCode(error) {
  if (typeof error !== 'object' || error == null || !('code' in error)) return null;
  const code = error.code;
  return code == null ? null : String(code);
}

// porta de packages/platform/src/process.ts:327
export function isProcessAlive(pid) {
  if (typeof pid !== 'number') return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (errorCode(error) === 'ESRCH') return false;
    return true;
  }
}

// porta de packages/platform/src/process.ts:345
export async function waitForProcessExit(pid, timeoutMs = 5000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (!isProcessAlive(pid)) return true;
    await sleep(100);
  }
  return !isProcessAlive(pid);
}

// porta de packages/platform/src/process.ts:355
function parsePsOutput(stdout) {
  return stdout
    .split(/\r?\n/)
    .map((line) => {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.+)$/);
      if (!match) return null;
      return { pid: Number(match[1]), ppid: Number(match[2]), command: match[3] };
    })
    .filter((snapshot) => snapshot != null);
}

function execText(command, args, options) {
  return new Promise((resolveList, rejectList) => {
    execFile(command, args, { encoding: 'utf8', ...options }, (error, out) => {
      if (error) rejectList(error);
      else resolveList(out);
    });
  });
}

// porta de packages/platform/src/process.ts:367
async function listPosixProcessSnapshots(options = {}) {
  const stdout = await execText('ps', ['-axo', 'pid=,ppid=,command='],
    { maxBuffer: 8 * 1024 * 1024, ...snapshotlimit(options) });
  return parsePsOutput(stdout);
}

// porta de packages/platform/src/process.ts:378
async function listWindowsProcessSnapshots(options = {}) {
  const command = [
    "$ErrorActionPreference = 'Stop'",
    'Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, CommandLine, '
      + "@{Name='StartedAtMs';Expression={([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()}} "
      + '| ConvertTo-Json -Compress',
  ].join('; ');
  const stdout = await execText('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
    { maxBuffer: 8 * 1024 * 1024, env: semPsModulePath(), ...snapshotlimit(options) });
  return parseWindowsProcessSnapshots(stdout);
}

// porta de packages/platform/src/process.ts:415
export function parseWindowsProcessSnapshots(stdout) {
  const payload = stdout.trim();
  if (!payload) return [];
  const records = JSON.parse(payload);
  return (Array.isArray(records) ? records : [records])
    .map((record) => {
      const pid = Number(record.ProcessId);
      const ppid = Number(record.ParentProcessId);
      const startedAtMs = Number(record.StartedAtMs);
      const commandLine = record.CommandLine?.trim();
      if (!commandLine || Number.isNaN(pid) || Number.isNaN(ppid)) return null;
      return {
        command: commandLine,
        pid,
        ppid,
        ...(Number.isSafeInteger(startedAtMs) && startedAtMs > 0 ? { startedAtMs } : {}),
      };
    })
    .filter((snapshot) => snapshot != null);
}

// porta de packages/platform/src/process.ts:441
export async function captureProcessSnapshot(options = {}) {
  return process.platform === 'win32'
    ? await listWindowsProcessSnapshots(options)
    : await listPosixProcessSnapshots(options);
}

// porta de packages/platform/src/process.ts:606
export function collectProcessTreePids(processes, rootPids) {
  const queue = [...new Set(rootPids.filter((pid) => typeof pid === 'number'))];
  const visited = new Set();
  const childrenByParent = new Map();
  for (const processInfo of processes) {
    const children = childrenByParent.get(processInfo.ppid) ?? [];
    children.push(processInfo.pid);
    childrenByParent.set(processInfo.ppid, children);
  }
  while (queue.length > 0) {
    const pid = queue.shift();
    if (pid == null || visited.has(pid)) continue;
    visited.add(pid);
    for (const childPid of childrenByParent.get(pid) ?? []) {
      if (!visited.has(childPid)) queue.push(childPid);
    }
  }
  return [...visited].sort((left, right) => right - left);
}

// porta de packages/platform/src/process.ts:634
export function selectOwnedProcessTree(known, current) {
  const validTime = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
  const currentByPid = new Map(current.map((entry) => [entry.pid, entry]));
  const selected = new Map();
  const queue = known.flatMap((entry) => {
    const live = currentByPid.get(entry.pid);
    return live && validTime(entry.startedAtMs) && live.startedAtMs === entry.startedAtMs ? [live] : [];
  });
  for (let index = 0; index < queue.length; index++) {
    const parent = queue[index];
    if (selected.has(parent.pid)) continue;
    selected.set(parent.pid, parent);
    queue.push(...current.filter((entry) => entry.ppid === parent.pid
      && validTime(entry.startedAtMs) && entry.startedAtMs >= parent.startedAtMs));
  }
  return [...selected.values()];
}

// porta de packages/platform/src/process.ts:823
export function signalProcesses(pids, signal, onSignal) {
  for (const pid of pids) {
    try {
      process.kill(pid, signal);
    } catch (error) {
      if (errorCode(error) !== 'ESRCH') throw error;
      continue;
    }
    onSignal?.(pid, signal);
  }
}

// porta de packages/platform/src/process.ts:840
async function waitForProcessesToExit(pids, timeoutMs = 5000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const remaining = pids.filter(isProcessAlive);
    if (remaining.length === 0) return [];
    await sleep(100);
  }
  return pids.filter(isProcessAlive);
}

// porta de packages/platform/src/process.ts:857
export async function stopProcesses(pids, options = {}) {
  const uniquePids = [...new Set(pids)]
    .filter((pid) => typeof pid === 'number' && pid !== process.pid)
    .sort((left, right) => right - left);
  if (uniquePids.length === 0) {
    return { alreadyStopped: true, forcedPids: [], matchedPids: [], remainingPids: [], stoppedPids: [] };
  }
  signalProcesses(uniquePids, 'SIGTERM', options.onSignal);
  const remainingAfterTerm = await waitForProcessesToExit(uniquePids, normalizedGraceMs(options.termGraceMs));
  if (remainingAfterTerm.length === 0) {
    return { alreadyStopped: false, forcedPids: [], matchedPids: uniquePids, remainingPids: [], stoppedPids: uniquePids };
  }
  signalProcesses(remainingAfterTerm, 'SIGKILL', options.onSignal);
  const remainingAfterKill = await waitForProcessesToExit(remainingAfterTerm, normalizedGraceMs(options.killGraceMs));
  const stoppedPids = uniquePids.filter((pid) => !remainingAfterKill.includes(pid));
  return {
    alreadyStopped: false,
    forcedPids: remainingAfterTerm,
    matchedPids: uniquePids,
    remainingPids: remainingAfterKill,
    stoppedPids,
  };
}
