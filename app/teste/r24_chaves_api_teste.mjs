import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarFontes, normalizarBase } from '../servidor/fontes/fontes.mjs';
import { tokenInterno } from '../servidor/onda2/comum.mjs';

const chave = 'sk-teste-' + crypto.randomBytes(18).toString('hex');
const pedido = { tipo: 'api', protocolo: 'openai', nome: 'Provedor', modelo: 'modelo-teste', base: 'https://provedor.invalid/v1', chave };
const semSegredo = (s) => assert.equal(String(s).includes(chave), false, 'segredo vazou');
const rejeita = (fn, status) => assert.rejects(fn, (e) => {
  semSegredo(JSON.stringify({ mensagem: e.message, extra: e.extra }));
  return e.status === status;
});
async function mundo(t, cifra, buscar) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fase14-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { criarCofreSafeStorage } = await import('../servidor/cofre/safe-storage.mjs');
  const arquivo = path.join(dir, 'fontes.json');
  const cofre = criarCofreSafeStorage({ dir: path.join(dir, 'cofre'), cifra });
  const f = criarFontes({ arquivo, cofre, marcaDe: (id) => id === 'sigilo' ? ['manual'] : [], buscar: buscar ?? (() => assert.fail('rede inesperada')) });
  return { f, dir, cofre };
}
const material = crypto.randomBytes(32);
const cifra = async (acao, valor) => {
  if (acao === 'cifrar') {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', material, iv);
    const corpo = Buffer.concat([c.update(valor, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), corpo]).toString('base64');
  }
  const b = Buffer.from(valor, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', material, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
};
async function confirma(fn) {
  let resumo;
  await assert.rejects(() => fn({}), (e) => {
    resumo = e.extra?.resumo;
    semSegredo(JSON.stringify(e.extra));
    return e.status === 428 && typeof resumo === 'string';
  });
  const resposta = await fn({ confirmacao: tokenInterno(resumo) });
  semSegredo(JSON.stringify(resposta));
  return { resposta, resumo };
}

test('chave por HTTPS fora desta máquina; http só no loopback (D946)', () => {
  for (const base of ['http://provedor.invalid', 'http://192.168.0.7']) assert.throws(() => normalizarBase(base, 'api'), { status: 400 });
  assert.equal(normalizarBase('http://127.0.0.1', 'api').local, true);
  assert.equal(normalizarBase('http://127.0.0.1', 'local').local, true);
});

test('cartão, cifra, sigilo, eco do provedor, remoção e varredura', async (t) => {
  let chamadas = 0;
  const { f, dir, cofre } = await mundo(t, cifra, async (url, op) => {
    chamadas++;
    semSegredo(url);
    assert.equal(op.headers.authorization === 'Bearer ' + chave, true);
    assert.equal(op.redirect, 'manual');
    return new Response(JSON.stringify({ data: [{ id: chave }, { id: pedido.modelo }] }));
  });
  const { resposta: { fonte }, resumo } = await confirma((c) => f.adicionar({ ...pedido, ...c }));
  assert.match(resumo, /sai desta máquina/);
  assert.equal(fonte.local, false);
  assert.deepEqual(fonte.modelos.map((m) => m.id), [pedido.modelo]);
  const blob = fs.readFileSync(path.join(dir, 'cofre', fonte.id + '.bin'));
  semSegredo(blob.toString('latin1'));
  semSegredo(blob.toString('base64'));
  const segredo = await cofre.ler(fonte.id);
  assert.equal(segredo.segredo === chave, true);
  const modelos = await f.buscarModelos({ id: fonte.id });
  semSegredo(JSON.stringify(modelos));
  assert.equal(chamadas, 1);
  await f.ligar({ id: fonte.id, ligada: true });
  assert.throws(() => f.paraUso({ fonte: fonte.id, conversa: 'sigilo' }), { status: 403 });
  assert.equal(chamadas, 1, 'bloqueio de sigilo antecede qualquer envio');
  const catalogo = await f.catalogo({ conversa: 'sigilo' });
  assert.equal(catalogo.grupos.some((g) => g.id === fonte.id), false);
  semSegredo(JSON.stringify(await f.listar()));
  for (const arq of fs.readdirSync(dir, { recursive: true })) {
    const alvo = path.join(dir, arq);
    if (fs.statSync(alvo).isFile()) semSegredo(fs.readFileSync(alvo, 'latin1'));
  }
  await confirma((c) => f.remover({ id: fonte.id, ...c }));
  assert.equal((await cofre.ler(fonte.id)).ok, false);
  assert.deepEqual((await f.listar()).fontes, []);
});

test('política opcional, host exato, arquivo inválido bloqueia, alteração revoga uso', async (t) => {
  const { f, dir } = await mundo(t, cifra);
  const pol = path.join(dir, 'politica-fontes.json');
  fs.writeFileSync(pol, JSON.stringify(['outro.invalid']));
  await rejeita(() => f.adicionar(pedido), 403);
  fs.writeFileSync(pol, 'inválido');
  await rejeita(() => f.adicionar(pedido), 403);
  fs.writeFileSync(pol, JSON.stringify(['provedor.invalid']));
  const { resposta: { fonte } } = await confirma((c) => f.adicionar({ ...pedido, ...c }));
  await f.ligar({ id: fonte.id, ligada: true });
  fs.writeFileSync(pol, '[]');
  assert.throws(() => f.paraUso({ fonte: fonte.id }), { status: 403 });
  await rejeita(() => f.buscarModelos({ id: fonte.id }), 403);
});

test('sem safeStorage, não grava nada; metadados com a chave são recusados sem eco', async (t) => {
  const { f, dir } = await mundo(t);
  for (const campos of [{ nome: chave }, { modelo: chave }, { base: pedido.base + '/' + chave }]) {
    await rejeita(() => f.adicionar({ ...pedido, ...campos }), 400);
  }
  const resumo = await f.adicionar(pedido).catch((e) => e.extra?.resumo);
  await rejeita(() => f.adicionar({ ...pedido, confirmacao: tokenInterno(resumo) }), 503);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('rotas reais sobre streams em memória: cartão, resposta, registro e arquivos sem chave', async (t) => {
  const { criarRoteador } = await import('../servidor/onda2/comum.mjs');
  const { registrar, P } = await import('../servidor/fontes/rotas.mjs');
  const { clica } = await import('./_confirmacao.mjs');
  const { Readable } = await import('node:stream');
  const { f, dir } = await mundo(t, cifra, () => new Response(JSON.stringify({ error: { message: chave } }), { status: 401 }));
  const logs = [];
  const host = '127.0.0.1:3030', token = 'token-sintetico';
  const rot = criarRoteador({ token, hosts: new Set([host]), registro: (l) => logs.push(l) });
  registrar(rot, f);
  const rota = async (sufixo, corpo) => {
    const url = P + sufixo;
    semSegredo(url);
    const req = Object.assign(Readable.from(corpo ? [Buffer.from(JSON.stringify(corpo))] : []), {
      method: corpo ? 'POST' : 'GET', url,
      headers: { host, origin: 'http://' + host, 'content-type': 'application/json', 'x-koema-token': token },
    });
    let status, bruto;
    await rot.atende(req, { writeHead: (s) => { status = s; }, end: (b) => { bruto = b; } });
    semSegredo(bruto);
    return { status, corpo: JSON.parse(bruto) };
  };
  const previa = await rota('/adicionar', pedido);
  assert.equal(previa.status, 428);
  const cadastro = await rota('/adicionar', { ...pedido, confirmacao: clica(previa.corpo) });
  assert.equal(cadastro.status, 200);
  const { id } = cadastro.corpo.fonte;
  assert.equal((await rota('/testar', { id })).corpo.teste.status, 401);
  await rota('/lista');
  await rota('/catalogo');
  const log = path.join(dir, 'rotas.log');
  fs.writeFileSync(log, logs.map((l) => JSON.stringify(l)).join('\n'));
  assert.ok(logs.some((l) => l.status === 200 && l.rota === P + '/adicionar'));
  for (const arq of fs.readdirSync(dir, { recursive: true })) {
    const a = path.join(dir, arq);
    if (fs.statSync(a).isFile()) semSegredo(fs.readFileSync(a, 'latin1'));
  }
});

test('resposta curta e stream não devolvem eco de chave, nem dividida entre deltas', async (t) => {
  const { clienteMensagens } = await import('../servidor/fontes/conversa.mjs');
  const { criarLocais } = await import('../servidor/fontes/locais.mjs');
  const buscar = (_url, op) => {
    assert.equal(op.headers.authorization === 'Bearer ' + chave, true);
    const frame = (content) => 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n';
    return new Response(frame('antes ' + chave.slice(0, 11)) + frame(chave.slice(11) + ' depois') + 'data: [DONE]\n\n');
  };
  const eventos = [];
  for await (const e of clienteMensagens({ ...pedido, buscar, mensagens: [{ role: 'user', content: 'teste' }] })) eventos.push(e);
  const deltas = eventos.filter((e) => e.tipo === 'texto').map((e) => e.delta).join('');
  semSegredo(deltas);
  assert.equal(deltas, 'antes ••• depois');
  const { f, cofre } = await mundo(t, cifra, buscar);
  const { resposta: { fonte } } = await confirma((c) => f.adicionar({ ...pedido, ...c }));
  const locais = criarLocais({ fontes: f, cofre, buscar });
  await assert.rejects(() => locais.testar({ id: fonte.id, modelo: pedido.modelo }), { status: 400 });
  const r = await locais.testarApi({ id: fonte.id, modelo: pedido.modelo });
  assert.equal(r.teste.ok, true);
  semSegredo(JSON.stringify(r));
  assert.equal(r.teste.resposta, undefined);
});

test('sigilo ativado durante a leitura da chave ainda impede o envio', async (t) => {
  const { criarConversaPorFonte } = await import('../servidor/fontes/conversa.mjs');
  const { f, cofre, dir } = await mundo(t, cifra);
  const sessao = 's_0123456789abcdef';
  const arquivo = path.join(dir, 'outras-fontes.json');
  let marcada = false, chamadas = 0;
  const fontes = criarFontes({ arquivo, cofre, marcaDe: () => marcada ? ['manual'] : [] });
  const { resposta: { fonte } } = await confirma((c) => fontes.adicionar({ ...pedido, ...c }));
  await fontes.ligar({ id: fonte.id, ligada: true });
  const conversa = criarConversaPorFonte({ fontes, arquivo: path.join(dir, 'escolhas.json'),
    cofre: { async ler(id) { marcada = true; return cofre.ler(id); } },
    buscar: () => { chamadas++; throw new Error('não deve enviar'); } });
  conversa.escolher({ sessao, fonte: fonte.id, modelo: pedido.modelo });
  await assert.rejects(async () => {
    for await (const _ of conversa.motor({ sessao, mensagens: [{ role: 'user', content: 'teste' }] })) { /* drena */ }
  }, { status: 403 });
  assert.equal(chamadas, 0);
  assert.deepEqual((await f.listar()).fontes, []);
});
