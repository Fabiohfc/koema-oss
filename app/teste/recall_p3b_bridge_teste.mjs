// Executar somente em namespace bwrap sem rede externa e com HOME sintético.
// Nenhum modelo: enviar apenas torna a sessão ativa, semGpu recusa inferência.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const hash = x => crypto.createHash('sha256').update(x).digest('hex');
test('HTTP bridge completa: entrada nativa, token/origin, lookup e revogação', { timeout: 30000 }, async t => {
  const probe = net.createServer(); let porta;
  try { await new Promise((ok, no) => { probe.once('error', no); probe.listen(0, '127.0.0.1', ok); }); porta = probe.address().port; await new Promise(ok => probe.close(ok)); }
  catch (e) { if (['EPERM', 'EACCES'].includes(e.code)) return t.skip('listen recusado pelo CLI; fixture preservada para bwrap'); throw e; }
  if (process.env.P3B_NAMESPACE !== '1') return t.skip('exige bwrap --unshare-net e P3B_NAMESPACE=1; não executar no host');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3b-bridge-'));
  const casa = path.join(dir, 'casa'), dados = path.join(dir, 'dados'), hub = path.join(dir, 'hub'), raiz = path.join(dir, 'area'), dist = path.join(dir, 'dist');
  for (const d of [casa, dados, hub, raiz, dist]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(dist, 'index.html'), '<meta name="koema-token" content="__KOEMA_TOKEN__">');
  const perfil = path.join(dados, 'memoria_continua.json');
  fs.writeFileSync(perfil, JSON.stringify({ recallCombinado: true, lembrarDoHub: true }));
  const bridge = fileURLToPath(new URL('../servidor/koema-ui.mjs', import.meta.url));
  const proc = spawn(process.execPath, [bridge], { stdio: ['ignore', 'pipe', 'pipe'], env: {
    PATH: process.env.PATH, LANG: 'C.UTF-8', HOME: casa, TMPDIR: dir, XDG_RUNTIME_DIR: dir,
    KOEMA_UI_DADOS: dados, KOEMA_UI_HUB: hub, KOEMA_HARNESS_RAIZ: raiz, KOEMA_UI_DIST: dist,
    KOEMA_UI_PORT: String(porta), KOEMA_UI_SO_LEITURA: '1', KOEMA_UI_SEM_GPU: '1', KOEMA_LLM_URL: 'http://127.0.0.1:9',
  } });
  let saida = ''; proc.stdout.on('data', b => { saida += b; }); proc.stderr.on('data', b => { saida += b; });
  t.after(async () => { if (proc.exitCode === null) { proc.kill('SIGTERM'); await new Promise(ok => proc.once('exit', ok)); } fs.rmSync(dir, { recursive: true, force: true }); });
  const ate = async fn => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(ok => setTimeout(ok, 100)); } throw Error('prazo da bridge'); };
  await ate(() => /Koema em http/.test(saida) || proc.exitCode !== null);
  assert.equal(proc.exitCode, null, saida.slice(-2000));
  const base = `http://127.0.0.1:${porta}`;
  const token = /content="([a-f0-9]{64})"/.exec(await (await fetch(base)).text())?.[1]; assert.ok(token);
  const pedir = async (rota, corpo, extra = {}) => {
    const r = await fetch(base + rota, { method: corpo ? 'POST' : 'GET', headers: { origin: base, 'x-koema-token': token, 'content-type': 'application/json', ...extra }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
    return { status: r.status, dado: await r.json() };
  };
  const rota = '/api/k/h/memoria/recall-combinado?q=quasar';
  assert.equal((await pedir(rota)).status, 403); // nenhuma sessão ativa
  const nova = await pedir('/api/k/h/sessao/nova', {}); assert.equal(nova.status, 200);
  const sessao = nova.dado.sessao;
  const escopo = { dono: hash(`${process.getuid?.() ?? ''}:${casa}`), workspace: hash(fs.realpathSync(raiz)), sessao, destino: 'local' };
  for (const [id, texto] of [['a', '# A\nquasar [[b]]'], ['b', '# B\nquasar evidência sintética']]) fs.writeFileSync(path.join(hub, id + '.md'), texto);
  fs.writeFileSync(path.join(hub, '_recall_p3b.json'), JSON.stringify(['a', 'b'].map(id => ({ id, escopo }))));
  assert.equal((await pedir('/api/k/h/enviar', { sessao, texto: 'ensaio sintético' })).status, 200);
  const r = await pedir(rota); assert.equal(r.status, 200); assert.match(r.dado.envelope, /nativo-grafo/);
  assert.equal((await pedir(rota, null, { 'x-koema-token': 'negado' })).status, 403);
  assert.equal((await pedir(rota, null, { origin: 'http://estrangeiro' })).status, 403);
  assert.equal((await pedir(rota + '&sessao=outra')).status, 400);
  fs.writeFileSync(perfil, JSON.stringify({ recallCombinado: false, lembrarDoHub: true }));
  assert.equal((await pedir(rota)).status, 403);
});
