// Porta de apps/daemon/src/runtimes/invocation.ts (Open Design @ac476788b, Apache-2.0).
import { execFile } from 'node:child_process';
import os from 'node:os';

// porta de apps/daemon/src/runtimes/invocation.ts:20-48.
// Probes de agente (modelos/versão/auth) rodam em cwd neutro e morrem com SIGKILL no timeout.
// execFileImpl é a dependência injetável (teste usa execFile falso, sem processo real).
export function execAgentFile(command, args, options = {}, execFileImpl = execFile) {
  const invocationOptions = {
    killSignal: 'SIGKILL',
    ...options,
    cwd: options.cwd ?? os.tmpdir(),
  };
  return new Promise((resolve, reject) => {
    execFileImpl(command, args, invocationOptions, (error, stdout, stderr) => {
      if (error) reject(error);
      else resolve({ stdout, stderr });
    });
  });
}
