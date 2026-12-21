// Onda 26a · os 3 defeitos achados no teste com mouse real do app empacotado (modo portátil, primeira conversa, passo 3):
//   defeito 1 · a escolha do motor (ex.: LM Studio) não voltava como padrão depois de reiniciar a ponte;
//   defeito 3 · não havia como informar um endereço de servidor local fora das portas padrão (11434, 1234, 8080), com validação no SERVIDOR.
// (o defeito 2 — sondar de nov ao entrar no passo 3 — é só de tela; a prova dele é o teste de tela onda22_portatil_tela.py.)
// Execute dentro de unshare -rn (como os outros testes desta pasta): nenhum provedor externo participa.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { criarPrimeira } from '../servidor/primeira/primeira.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporaria = () => fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'onda26a-')));

// ── defeito 3 · endereço de servidor local fora da lista fixa: validação no servidor (não só na tela) ──────────────────────────────────
test('onda26a · defeito 3: endereço de servidor local fora das portas padrão — validado no SERVIDOR, achando modelo entra na lista', async () => {
  const buscar = async (url) => (/^http:\/\/(?:127\.0\.0\.1|localhost):5000\/v1\/models$/.test(url)
    ? { ok: true, json: async () => ({ data: [{ id: 'modelo-fora-da-porta' }] }) } : { ok: false });
  const p = criarPrimeira({ arquivo: path.join(temporaria(), 'primeira.json'), buscar });

  // host fora desta máquina: recusado, com motivo claro — a MESMA régua vale para sondar e para ligar de verdade (usarLocal)
  await assert.rejects(() => p.sondarEndereco('http://meuservidor.exemplo.com:5000'), (e) => e.status === 400 && /endereço inválido/.test(e.message));
  await assert.rejects(() => p.usarLocal({ base: 'http://meuservidor.exemplo.com:5000' }), (e) => e.status === 400 && /endereço inválido/.test(e.message));
  // sem porta, ou protocolo errado: também recusados
  await assert.rejects(() => p.sondarEndereco('http://127.0.0.1'), (e) => e.status === 400);
  await assert.rejects(() => p.sondarEndereco('https://127.0.0.1:5000'), (e) => e.status === 400);
  // caminho fora de /v1 (ex.: /v1/models direto): também recusado — só "com ou sem /v1 no fim"
  await assert.rejects(() => p.sondarEndereco('http://127.0.0.1:5000/v1/models'), (e) => e.status === 400);

  // endereço local válido, fora da lista fixa (11434/1234/8080): sonda e acha o modelo, sem /v1 no pedido
  const r = await p.sondarEndereco('http://127.0.0.1:5000');
  assert.equal(r.achado, true);
  assert.deepEqual(r.motor.modelos, ['modelo-fora-da-porta']);
  assert.equal(r.motor.base, 'http://127.0.0.1:5000/v1');
  // o mesmo endereço, com /v1 e em localhost: aceito também
  const r2 = await p.sondarEndereco('http://localhost:5000/v1');
  assert.equal(r2.achado, true);
  assert.equal(r2.motor.base, 'http://localhost:5000/v1');
  // endereço local, válido no formato, mas sem nada respondendo: recusa explicada, não um erro cru
  const r3 = await p.sondarEndereco('http://127.0.0.1:5001');
  assert.equal(r3.achado, false);
  assert.match(r3.motivo, /não encontrei nenhum modelo/);
});

// ── defeito 1 · motor escolhido na primeira conversa não voltava como padrão depois de reiniciar a ponte ──────────────────────────────
// Reproduz o caso de verdade: o motor embutido do app (llama.cpp, em `KOEMA_LLM_URL`) está no ar mas OCIOSO (ninguém pediu nada ainda,
// `/running` responde `{running: []}`) — o que acontece sempre que a ponte acaba de subir. Antes do conserto, `rodando` (a resposta do
// `/running`) era truthy mesmo vazia, e a ponte nunca olhava para o motor escolhido na primeira conversa (`PRIMEIRA.ativoPadrao()`).
const TMP1 = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'onda26a-reinicio-')));
const CASA = path.join(TMP1, 'casa'), DADOS = path.join(TMP1, 'dados'), RUN = path.join(TMP1, 'run'), DIST = path.join(TMP1, 'dist');
for (const d of [CASA, DADOS, RUN, DIST, path.join(DADOS, 'Koema-area')]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
fs.writeFileSync(path.join(DIST, 'index.html'), '<!doctype html><meta name="koema-token" content="__KOEMA_TOKEN__">');
// Motor embutido de mentira: no ar, sem nada carregado — exatamente o estado "logo depois de abrir o app de novo".
const llmSim = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  if (req.url === '/running') return res.end(JSON.stringify({ running: [] }));
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [] }));
  res.end('{}');
});
await new Promise((ok) => llmSim.listen(0, '127.0.0.1', ok));
const URL_LLM = `http://127.0.0.1:${llmSim.address().port}`;
// primeira.json de quem já concluiu a primeira conversa escolhendo um motor local extra (ex.: LM Studio).
fs.writeFileSync(path.join(DADOS, 'primeira.json'), JSON.stringify({ concluida: true, passo: 'pronto',
  motor: { tipo: 'fonte', fonte: 's_fontefakefake00', modelo: 'simulado-teste', nome: 'LM Studio', local: true }, teste: { ok: true } }));

let ponte, PORTA, TOKEN, BASE, saida = '';
const ate = async (fn, ms = 10000) => { const fim = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > fim) return null; await new Promise((r) => setTimeout(r, 40)); } };
const pede = async (rota) => { const r = await fetch(BASE + rota, { headers: TOKEN ? { 'x-koema-token': TOKEN } : {} }); return { status: r.status, dado: await r.json().catch(() => null) }; };

before(async () => {
  PORTA = await new Promise((fim) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => fim(p)); }); });
  BASE = `http://127.0.0.1:${PORTA}`;
  ponte = spawn(process.execPath, [path.join(RAIZ, 'servidor', 'koema-ui.mjs')], { cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, LANG: process.env.LANG || 'C.UTF-8', HOME: CASA, USERPROFILE: CASA, XDG_RUNTIME_DIR: RUN, TMPDIR: RUN, KOEMA_UI_PORT: String(PORTA), KOEMA_UI_DADOS: DADOS, KOEMA_UI_DIST: DIST,
      KOEMA_LLM_URL: URL_LLM, KOEMA_UI_SEM_DECISAO: '1', KOEMA_INBOX_PORTA: '9', KOEMA_INBOX_DIR: path.join(DADOS, 'inbox') } });
  ponte.stdout.on('data', (d) => { saida += d; }); ponte.stderr.on('data', (d) => { saida += d; });
  assert.ok(await ate(() => /Koema em http:\/\/127\.0\.0\.1:/.test(saida) || ponte.exitCode !== null, 15000), `a ponte não subiu:\n${saida}`);
  assert.equal(ponte.exitCode, null, `a ponte caiu ao subir:\n${saida}`);
  TOKEN = /content="([a-f0-9]{64})"/.exec((await (await fetch(BASE + '/')).text()))?.[1];
  assert.ok(TOKEN, 'a página servida traz o token da sessão');
});
after(() => {
  llmSim.closeAllConnections(); llmSim.close();
  if (ponte && ponte.exitCode === null) ponte.kill('SIGTERM');
  console.log(`# pasta temporária deste teste (não apagada): ${TMP1}`);
});

test('onda26a · defeito 1: motor embutido no ar e ocioso não esconde o motor escolhido na primeira conversa (reinício da ponte)', async () => {
  const r = await pede('/api/k/motor');
  assert.equal(r.status, 200, JSON.stringify(r.dado));
  assert.ok(Array.isArray(r.dado.ativos) && r.dado.ativos.length === 1, `ativos deveria trazer o motor padrão da primeira conversa, veio: ${JSON.stringify(r.dado.ativos)}`);
  assert.equal(r.dado.ativos[0].id, 'simulado-teste');
  assert.equal(r.dado.ativos[0].nome, 'LM Studio');
});
