// Onda 18e (P2-7) · a confirmação deixou de ser eco: token de uso único, curto, preso ao resumo, liberado só depois do diálogo aberto.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { exigeConfirmacao, abrirConfirmacao, liberarConfirmacao, criarRoteador, registrarConfirmacao } from '../servidor/onda2/comum.mjs';

const pega = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('devia recusar'); };
const R = 'Enviar e-mail para a@b · Assunto: x · Tamanho: 1 caracteres.';

test('o eco do resumo não confirma; o token só sai depois de o diálogo abrir; uso único; preso ao resumo', () => {
  const e1 = pega(() => exigeConfirmacao({}, R)); assert.equal(e1.status, 428); assert.equal(e1.extra.resumo, R); assert.match(e1.extra.pedido, /^[0-9a-f]{32}$/);
  const eco = pega(() => exigeConfirmacao({ confirmacao: R }, R)); assert.equal(eco.status, 428, 'devolver o resumo não vale'); assert.ok(eco.extra.pedido);
  assert.equal(pega(() => liberarConfirmacao(e1.extra.pedido)).status, 409, 'sem o diálogo aberto não há token');
  abrirConfirmacao(e1.extra.pedido); const { token } = liberarConfirmacao(e1.extra.pedido);
  assert.equal(pega(() => liberarConfirmacao(e1.extra.pedido)).status, 404, 'o pedido some depois de liberado');
  assert.equal(pega(() => exigeConfirmacao({ confirmacao: token }, R + ' outro')).status, 409, 'token de outro resumo não vale');
  assert.equal(pega(() => exigeConfirmacao({ confirmacao: token }, R)).status, 428, 'token tentado uma vez (mesmo errado) morre');
  const e2 = pega(() => exigeConfirmacao({}, R)); abrirConfirmacao(e2.extra.pedido); const t2 = liberarConfirmacao(e2.extra.pedido).token;
  exigeConfirmacao({ confirmacao: t2 }, R); // vale uma vez
  assert.equal(pega(() => exigeConfirmacao({ confirmacao: t2 }, R)).status, 428, 'uso único');
  assert.equal(pega(() => abrirConfirmacao('nao-existe')).status, 404);
});

test('rotas do diálogo: só com token da sessão e Origin local; abrir e liberar em ordem', async () => {
  const TOKEN = 'tk-' + crypto.randomBytes(8).toString('hex'), hosts = new Set(), rot = criarRoteador({ token: TOKEN, hosts }); registrarConfirmacao(rot, undefined, { ensaio: true }); // ensaio: o navegador de teste libera
  const srv = http.createServer(async (q, r) => { if (!(await rot.atende(q, r))) { r.writeHead(404); r.end(); } }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const h = `127.0.0.1:${srv.address().port}`; hosts.add(h);
  const posta = async (c, corpo, tk = TOKEN) => { const r = await fetch(`http://${h}${c}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://${h}`, 'x-koema-token': tk }, body: JSON.stringify(corpo) }); return { status: r.status, dado: await r.json() }; };
  try {
    const { pedido } = pega(() => exigeConfirmacao({}, R)).extra;
    assert.equal((await posta('/api/k/o2/confirmar/abrir', { pedido }, 'errado')).status, 403);
    assert.equal((await posta('/api/k/o2/confirmar/liberar', { pedido })).status, 409);
    assert.equal((await posta('/api/k/o2/confirmar/abrir', { pedido })).status, 200);
    const l = await posta('/api/k/o2/confirmar/liberar', { pedido }); assert.equal(l.status, 200); assert.match(l.dado.token, /^cf_[0-9a-f]{48}$/);
    exigeConfirmacao({ confirmacao: l.dado.token }, R);
  } finally { srv.close(); }
});

// ── Onda 18f (P1-1): o token da sessão (que está no HTML) não basta para liberar; só a chave do app, que só o processo principal do
// Electron lê do disco. "Um clique = um pedido" e "outra não libera" (escolha do pedido do diálogo, src/v2/confirmacaoEscolha.ts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { novaChaveApp } from '../servidor/onda2/comum.mjs';
import { escolhePedido } from '../src/v2/confirmacaoEscolha.ts';

async function servidor(opcoes) {
  const TOKEN = 'tk-' + crypto.randomBytes(8).toString('hex'), hosts = new Set(), rot = criarRoteador({ token: TOKEN, hosts }); registrarConfirmacao(rot, undefined, opcoes);
  const srv = http.createServer(async (q, r) => { if (!(await rot.atende(q, r))) { r.writeHead(404); r.end(); } }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const h = `127.0.0.1:${srv.address().port}`; hosts.add(h);
  const posta = async (c, corpo, extra = {}) => { const r = await fetch(`http://${h}${c}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://${h}`, 'x-koema-token': TOKEN, ...extra }, body: JSON.stringify(corpo) }); return { status: r.status, dado: await r.json() }; };
  const le = async (c) => (await fetch(`http://${h}${c}`, { headers: { 'x-koema-token': TOKEN } })).json();
  return { srv, posta, le };
}

test('18h P1-3: a chave só chega pelo pipe herdado do pai; arquivo, terminal ou fd inválido = sem chave (falha segura)', async () => {
  const chave = novaChaveApp();
  const filho = (stdio3, env = { KOEMA_UI_CHAVE_FD: '3' }) => new Promise((ok) => {
    const f = spawn(process.execPath, ['--input-type=module', '-e', `import { chaveDoPai } from ${JSON.stringify(new URL('../servidor/onda2/comum.mjs', import.meta.url).href)}; process.stdout.write(String(await chaveDoPai(process.env.KOEMA_UI_CHAVE_FD)))`],
      { env: { PATH: process.env.PATH, ...env }, stdio: ['ignore', 'pipe', 'inherit', stdio3] });
    if (stdio3 === 'pipe') f.stdio[3].on('error', () => {}).end(chave + '\n');
    let t = ''; f.stdout.on('data', (x) => { t += x; }); f.on('close', () => ok(t));
  });
  assert.equal(await filho('pipe'), chave, 'pipe do pai: chave');
  const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ch-')), 'k'); fs.writeFileSync(arq, chave);
  assert.equal(await filho(fs.openSync(arq, 'r')), 'null', 'arquivo herdado não conta (só pipe)');
  assert.equal(await filho('ignore'), 'null', 'sem fd: sem chave');
  assert.equal(await filho('pipe', { KOEMA_UI_CHAVE_FD: '3x' }), 'null', 'fd torto: sem chave');
});

test('18f P1-1: autoaprovação por HTTP com o token da sessão e SEM a chave do app é recusada (403); com a chave, libera', async () => {
  const chave = novaChaveApp();
  const { srv, posta, le } = await servidor({ chaveApp: chave });
  try {
    assert.deepEqual(await le('/api/k/o2/confirmar/modo'), { http_libera: false });
    const { pedido } = pega(() => exigeConfirmacao({}, R)).extra;
    assert.equal((await posta('/api/k/o2/confirmar/abrir', { pedido })).status, 200, 'abrir só marca');
    const sem = await posta('/api/k/o2/confirmar/liberar', { pedido });
    assert.equal(sem.status, 403); assert.equal(sem.dado.precisa_app, true); assert.equal(sem.dado.token, undefined);
    assert.equal((await posta('/api/k/o2/confirmar/liberar', { pedido }, { 'x-koema-app': 'f'.repeat(64) })).status, 403, 'chave errada');
    const com = await posta('/api/k/o2/confirmar/liberar', { pedido }, { 'x-koema-app': chave });
    assert.equal(com.status, 200); exigeConfirmacao({ confirmacao: com.dado.token }, R);
  } finally { srv.close(); }
});

test('18f P1-1: sem chave configurada e fora do ensaio, nada libera por HTTP (modo web)', async () => {
  const { srv, posta } = await servidor({});
  try {
    const { pedido } = pega(() => exigeConfirmacao({}, R)).extra; await posta('/api/k/o2/confirmar/abrir', { pedido });
    assert.equal((await posta('/api/k/o2/confirmar/liberar', { pedido }, { 'x-koema-app': '' })).status, 403);
  } finally { srv.close(); }
});

test('11/12: sem app desktop (instalação pelo navegador) o diálogo da página aprova; com a chave do app, a trava do app continua', async () => {
  const s1 = await servidor({ navegador: true });
  try {
    const { pedido } = pega(() => exigeConfirmacao({}, R)).extra; await s1.posta('/api/k/o2/confirmar/abrir', { pedido });
    assert.equal((await s1.posta('/api/k/o2/confirmar/liberar', { pedido })).status, 200);
    assert.equal((await s1.le('/api/k/o2/confirmar/modo')).http_libera, true, 'a tela sabe que pode aprovar');
  } finally { s1.srv.close(); }
  const s2 = await servidor({ navegador: true, chaveApp: novaChaveApp() });
  try {
    const { pedido } = pega(() => exigeConfirmacao({}, R)).extra; await s2.posta('/api/k/o2/confirmar/abrir', { pedido });
    assert.equal((await s2.posta('/api/k/o2/confirmar/liberar', { pedido })).status, 403, 'com app desktop, só o app libera');
  } finally { s2.srv.close(); }
});

test('18h P3: um clique = um pedido (o do diálogo, pelo ID; nunca pelo texto; sem ID só o que acabou de chegar); nunca todos os recentes', () => {
  const agora = 1e6, p = new Map([['Apagar A', { pedido: 'a'.repeat(32), em: agora - 60e3 }], ['Apagar B', { pedido: 'b'.repeat(32), em: agora - 50e3 }], ['Apagar C', { pedido: 'c'.repeat(32), em: agora - 1e3 }]]);
  assert.deepEqual(escolhePedido(p, 'b'.repeat(32), agora), { resumo: 'Apagar B', pedido: 'b'.repeat(32), peloId: true });
  assert.equal(escolhePedido(p, 'Confirmar?\nApagar B', agora), null, 'texto no lugar do ID não acha nada (nunca cai para outro pedido)');
  assert.equal(escolhePedido(p, 'd'.repeat(32), agora), null, 'ID que não está pendente: nada');
  assert.deepEqual(escolhePedido(p, null, agora), { resumo: 'Apagar C', pedido: 'c'.repeat(32), peloId: false }, 'sem ID: só o que chegou há menos de 15 s, e o diálogo tem de mostrá-lo');
  p.delete('Apagar C');
  assert.equal(escolhePedido(p, null, agora), null, 'pedidos antigos sem ID não são liberados');
  assert.equal(escolhePedido(p, 'a'.repeat(32), agora + 120e3), null, 'vencido não conta');
  assert.doesNotMatch(fs.readFileSync(new URL('../src/v2/confirmacaoEscolha.ts', import.meta.url), 'utf8'), /includes\(/, 'a escolha não compara texto');
  // no servidor: liberar um pedido não libera o outro
  const e1 = pega(() => exigeConfirmacao({}, R)).extra, e2 = pega(() => exigeConfirmacao({}, R + ' 2')).extra;
  abrirConfirmacao(e1.pedido); abrirConfirmacao(e2.pedido); const t1 = liberarConfirmacao(e1.pedido).token;
  assert.equal(pega(() => exigeConfirmacao({ confirmacao: t1 }, R + ' 2')).status, 409, 'o token de um pedido não serve para o outro');
});

test('18f P1-1: "outra" nunca libera e o kit não chama liberar fora do botão principal; Sincronizar sem cabeçalho de confirmação', () => {
  const kit = fs.readFileSync(new URL('../src/v2/kit.tsx', import.meta.url), 'utf8');
  assert.match(kit, /p\.outra && <button className="k-btn k-btn-ghost" onClick=\{\(\) => fecha\('outra'\)\}>/);
  assert.equal((kit.match(/confirmacaoClicada\(\)/g) || []).length, 1, 'só o botão principal (ok) libera');
  assert.match(kit, /if \(v !== true\) confirmacaoCancelada\(\)/, 'qualquer fecho que não seja o botão principal esquece o pedido');
  const sinc = fs.readFileSync(new URL('../src/v2/Sincronizar.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(sinc, /X-Koema-Confirmacao/i);
  const preload = fs.readFileSync(new URL('../electron/preload.ts', import.meta.url), 'utf8'), main = fs.readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8');
  assert.match(preload, /sendSync\('confirmar:segredo'\)/); assert.doesNotMatch(preload, /exposeInMainWorld\([^)]*segredoJanela\s*\)/);
  assert.match(main, /isFocused\(\)/); assert.match(main, /'x-koema-app': chave/);
  assert.doesNotMatch(main, /app_confirmacao\.chave/, 'o app não lê chave de arquivo'); assert.doesNotMatch(main, /app\.sock|net\.connect/, '18h: sem socket da chave'); assert.match(main, /KOEMA_UI_CHAVE_FD: '3'/); assert.match(main, /DEPURA\.test/);
  assert.match(kit, /if \(d && !d\.peloId && !visto\.current\) return;/, 'diálogo sem o ID do pedido só libera depois de mostrar o resumo');
});
