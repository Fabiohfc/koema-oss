import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let pendente;
export async function provaElectron(t) {
  if (process.env.KOEMA_TESTE_SEM_REDE === '1') { t.skip('Prova Electron requer listeners; KOEMA_TESTE_SEM_REDE=1.'); return null; }
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) { t.skip('Sem display: execute com xvfb-run -a ou numa sessão gráfica.'); return null; }
  let bin;
  try { bin = process.env.KOEMA_ELECTRON_TESTE || require('electron'); if (!fs.existsSync(bin)) throw new Error(); }
  catch { t.skip('Binário Electron do app ausente (node_modules/electron).'); return null; }
  pendente ??= new Promise((ok, nao) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onda25-electron-'));
    const env = { ...process.env, KOEMA_TESTE_AREA: tmp, TMPDIR: tmp, XDG_CACHE_HOME: path.join(tmp, 'cache'), XDG_CONFIG_HOME: path.join(tmp, 'config') };
    delete env.NODE_OPTIONS; delete env.ELECTRON_RUN_AS_NODE;
    const f = spawn(bin, [fileURLToPath(new URL('./onda25_electron_main.cjs', import.meta.url))], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '', esgotou = false;
    const relogio = setTimeout(() => { esgotou = true; f.kill('SIGKILL'); }, 45_000);
    f.stdout.on('data', (d) => { out = (out + d).slice(-100_000); }); f.stderr.on('data', (d) => { err = (err + d).slice(-8000); });
    f.on('error', nao);
    f.on('close', (code) => {
      clearTimeout(relogio); fs.rmSync(tmp, { recursive: true, force: true });
      if (code || esgotou) return nao(new Error(`Electron falhou (${code}, tempo=${esgotou}): ${err}\n${out}`));
      try { ok(JSON.parse(out.split('\n').find((l) => l.startsWith('ONDA25:')).slice(7))); } catch { nao(new Error(`Electron sem resultado: ${out}\n${err}`)); }
    });
  });
  return pendente;
}
