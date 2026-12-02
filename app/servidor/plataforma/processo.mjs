// Encerrar um programa e os filhos dele (spawn com detached: true). POSIX: sinal ao grupo de processo (-pid). Windows não tem
// grupo de processo e `process.kill(-pid)` só falha calado (o cancelamento e o tempo limite não matavam nada): lá a árvore cai pelo
// taskkill do sistema (/T árvore, /F forçado: o Windows não tem "primeiro sinal"), chamado pelo caminho absoluto do System32.
// Limite declarado: no Windows, neto cujo pai já saiu não é alcançável pela árvore (precisaria de Job Object, fora do Node).
import { execFile } from 'node:child_process';
import path from 'node:path';

export function mataGrupo(pid, sinal = 'SIGTERM', { plataforma = process.platform, env = process.env, executar = execFile } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (plataforma !== 'win32') { try { process.kill(-pid, sinal); return true; } catch { return false; } }
  const taskkill = path.win32.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32', 'taskkill.exe');
  try { executar(taskkill, ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 10000 }, () => {}); return true; } catch { return false; }
}
