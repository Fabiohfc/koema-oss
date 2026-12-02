// Programa falso (CLI de conta, motor) que o app roda PELO MESMO CAMINHO de um programa de verdade: sem shell, o arquivo direto.
// POSIX: script com `#!<node>` e bit de execução. Windows: o app só roda .exe (o .cmd do npm vira o .exe dele, nunca o shell), e
// script com shebang não executa lá. Então o mesmo código vira um .exe de verdade: executável único do Node (SEA) injetado com o
// postject do próprio node_modules. Um .exe por código (cache), e cada falso é um link físico dele com o próprio nome; no executável
// único, __filename é o caminho do .exe chamado, então `<falso>.modo`/`<falso>.visto.json` continuam valendo por falso.
// KOEMA_TESTE_FALSO_SEA=1 força o .exe também fora do Windows (para conferir este caminho num Linux com Node oficial).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

export const FALSO_EXE = process.platform === 'win32' || process.env.KOEMA_TESTE_FALSO_SEA === '1';
const FUSIVEL = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const cache = new Map();

async function exeDe(codigo) {
  const h = crypto.createHash('sha256').update(process.execPath).update('\0').update(codigo).digest('hex').slice(0, 16);
  if (cache.has(h)) return cache.get(h);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `falso-sea-${h}-`)), exe = path.join(dir, process.platform === 'win32' ? 'falso.exe' : 'falso');
  fs.writeFileSync(path.join(dir, 'main.js'), codigo);
  fs.writeFileSync(path.join(dir, 'sea.json'), JSON.stringify({ main: path.join(dir, 'main.js'), output: path.join(dir, 'blob'), disableExperimentalSEAWarning: true }));
  execFileSync(process.execPath, ['--experimental-sea-config', path.join(dir, 'sea.json')], { stdio: 'ignore' });
  fs.copyFileSync(process.execPath, exe);
  const { inject } = createRequire(import.meta.url)('postject');
  await inject(exe, 'NODE_SEA_BLOB', fs.readFileSync(path.join(dir, 'blob')), { sentinelFuse: FUSIVEL, ...(process.platform === 'darwin' ? { machoSegmentName: 'NODE_SEA' } : {}) });
  fs.chmodSync(exe, 0o755);
  cache.set(h, exe);
  return exe;
}

/** Prepara o falso para um código (no Windows, constrói o .exe uma vez) e devolve `grava(arquivo)`, síncrona: grava o falso em
 *  `arquivo` (no Windows, `arquivo.exe`) e devolve o caminho que o app deve rodar. */
export async function fabricaFalso(codigo, { mode = 0o755 } = {}) {
  if (!FALSO_EXE) return (arquivo) => { fs.writeFileSync(arquivo, `#!${process.execPath}\n${codigo}`, { mode }); return arquivo; };
  const exe = await exeDe(codigo);
  return (arquivo) => {
    const destino = process.platform === 'win32' ? `${arquivo}.exe` : arquivo;
    fs.rmSync(destino, { force: true });
    try { fs.linkSync(exe, destino); } catch { fs.copyFileSync(exe, destino); }
    return destino;
  };
}
