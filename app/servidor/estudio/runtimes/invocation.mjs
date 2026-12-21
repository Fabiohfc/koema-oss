// Porta de apps/daemon/src/runtimes/invocation.ts (Open Design @ac476788b, Apache-2.0).
import { execFile } from 'node:child_process';
import os from 'node:os';

// porta de packages/platform/src/command.ts:45
function quoteWindowsCommandArg(value) {
  if (!/[\s"&<>|^%]/.test(value)) return value;
  const escaped = value.replace(/"/g, '""').replace(/%/g, '"^%"');
  return `"${escaped}"`;
}

// porta de packages/platform/src/command.ts:65
function buildCmdShimInvocation(command, args, env) {
  const inner = [command, ...args].map(quoteWindowsCommandArg).join(' ');
  return {
    args: ['/d', '/s', '/c', `"${inner}"`],
    command: env.ComSpec ?? process.env.ComSpec ?? 'cmd.exe',
    windowsVerbatimArguments: true,
  };
}

// porta de packages/platform/src/command.ts:85
export function createCommandInvocation({ args = [], command, env = process.env }) {
  if (process.platform === 'win32' && /\.(bat|cmd)$/i.test(command)) {
    return buildCmdShimInvocation(command, args, env);
  }
  return { args, command };
}

// porta de apps/daemon/src/runtimes/invocation.ts:20-48.
// Probes de agente (modelos/versão/auth) rodam em cwd neutro e morrem com SIGKILL no timeout.
// execFileImpl é a dependência injetável (teste usa execFile falso, sem processo real).
export function execAgentFile(command, args, options = {}, execFileImpl = execFile) {
  // porta de invocation.ts:25-36: no Windows, `.cmd`/`.bat` (como o npm instala os CLIs) vão por cmd.exe com
  // aspas e %VAR% neutralizados; sem isso o execFile recusa o shim e a detecção dá o motor como ausente.
  const invocation = createCommandInvocation(options.env ? { command, args, env: options.env } : { command, args });
  const invocationOptions = {
    killSignal: 'SIGKILL',
    ...options,
    cwd: options.cwd ?? os.tmpdir(),
    windowsVerbatimArguments: invocation.windowsVerbatimArguments,
  };
  return new Promise((resolve, reject) => {
    execFileImpl(invocation.command, invocation.args, invocationOptions, (error, stdout, stderr) => {
      if (error) reject(error);
      else resolve({ stdout, stderr });
    });
  });
}
