// Onda 18g · sobe a ponte de verdade (servidor/koema-ui.mjs) numa porta livre, com casa e pasta de execução isoladas, para os testes HTTP.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const portaLivre = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

/** amb: variáveis extras. ensaio=true usa KOEMA_UI_DADOS (pasta de ensaio); senão, casa real ISOLADA (KOEMA_UI_CASA_REAL=1 com HOME temporária). */
/** chave: como o processo principal do Electron (onda 18h), entrega a chave do app pelo pipe herdado no fd 3 (KOEMA_UI_CHAVE_FD). */
export async function sobe({ ensaio = false, amb = {}, chave = null, servidor = path.join(RAIZ, 'servidor/koema-ui.mjs') } = {}) {
  // forma canônica da base (no Windows o TEMP do CI vem em nome curto 8.3, RUNNER~1; o app compara caminhos já resolvidos)
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'ponte18g-'))), casa = path.join(base, 'casa'), run = path.join(base, 'run'), area = path.join(base, 'area');
  fs.mkdirSync(path.join(casa, '.koema'), { recursive: true }); fs.mkdirSync(run, { mode: 0o700 }); fs.mkdirSync(area);
  const porta = await portaLivre();
  const env = { PATH: process.env.PATH, HOME: casa, USERPROFILE: casa, // no Windows os.homedir() lê USERPROFILE, não HOME
    XDG_RUNTIME_DIR: run, TMPDIR: base, KOEMA_UI_PORT: String(porta), KOEMA_UI_SEM_GPU: '1', KOEMA_GATEWAY_PORT: '9',
    ...(chave ? { KOEMA_UI_CHAVE_FD: '3' } : {}),
    ...(ensaio ? { KOEMA_UI_DADOS: path.join(base, 'dados'), KOEMA_HARNESS_RAIZ: area } : { KOEMA_UI_CASA_REAL: '1' }), ...amb };
  const filho = spawn(process.execPath, [servidor], { env, stdio: ['ignore', 'pipe', 'pipe', ...(chave ? ['pipe'] : [])] });
  if (chave) filho.stdio[3].on('error', () => {}).end(`${chave}\n`);
  let log = ''; filho.stdout.on('data', (x) => { log += x; }); filho.stderr.on('data', (x) => { log += x; });
  const B = `http://127.0.0.1:${porta}`;
  for (let i = 0; i < 100; i++) { try { const r = await fetch(B + '/'); if (r.status) break; } catch { /* subindo */ } await new Promise((ok) => setTimeout(ok, 150)); if (filho.exitCode != null) throw new Error('a ponte não subiu:\n' + log); }
  const html = await (await fetch(B + '/')).text(), token = /<meta name="koema-token" content="([0-9a-f]{64})"/.exec(html)?.[1] || '';
  const pede = async (metodo, rota, corpo, extra = {}) => {
    const r = await fetch(B + rota, { method: metodo, headers: { 'x-koema-token': token, ...(metodo === 'POST' ? { 'content-type': 'application/json', origin: B } : {}), ...extra }, ...(metodo === 'POST' ? { body: JSON.stringify(corpo ?? {}) } : {}) });
    return { status: r.status, dado: await r.json().catch(() => null) };
  };
  return { B, porta, token, casa, run, base, pede, log: () => log, fecha: () => new Promise((ok) => { filho.once('exit', ok); filho.kill(); }) };
}
