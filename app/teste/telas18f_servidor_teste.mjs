// Onda 18f · o lado do servidor das telas novas: navegador do agente (C1), webhook das automações (C7) e importar/buscar histórico (C9).
// Tudo em pasta temporária; nenhuma rede além de 127.0.0.1.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarConfigNavegador } from '../servidor/navegador/config_navegador.mjs';
import { criarWebhookPonte } from '../servidor/fluxos/webhook_ponte.mjs';
import { registrarImportacao } from '../servidor/importacao/rotas_importacao.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'telas18f-'));
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia recusar'); };

test('C1 navegador: ligar pede confirmação e vale após reiniciar; desligar vale na hora; páginas anotadas sem texto', async () => {
  const dados = path.join(TMP, 'nav'), cfg = criarConfigNavegador({ dados, ativoNaPartida: true });
  assert.equal(cfg.estado().ligada, false); assert.ok(cfg.estado().politica.some((p) => /cartão de aprovação/.test(p)));
  assert.equal((await pega(() => cfg.gravar({ ligada: true }))).status, 428);
  await confirmaPelaTela((c) => cfg.gravar(c), { ligada: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dados, 'navegador.json'), 'utf8')), { ligada: true });
  const efeito = cfg.embrulha({ confere: () => ({ args: {}, resumo: 'x' }), rodar: async (nome, a) => (nome === 'navegador_abrir' ? { ok: true, url: a.url } : { texto: 'SEGREDO DA PAGINA' }) });
  await efeito.rodar('navegador_abrir', { url: 'https://exemplo.com/a' }); await efeito.rodar('navegador_ler', {});
  const pags = cfg.estado().paginas; assert.equal(pags.length, 2); assert.equal(pags[1].url, 'https://exemplo.com/a');
  assert.ok(!fs.readFileSync(path.join(dados, 'navegador_paginas.jsonl'), 'utf8').includes('SEGREDO'), 'o texto da página não é guardado');
  cfg.gravar({ ligada: false }); // desligar não pede confirmação
  assert.equal((await pega(() => efeito.confere('navegador_abrir', { url: 'https://x' }))).status, 403, 'desligado: recusa na hora');
  assert.equal((await efeito.rodar('navegador_abrir', { url: 'https://x' })).ok, false);
  assert.equal(criarConfigNavegador({ dados, ativoNaPartida: false }).embrulha(null), null);
});

test('C7 webhook: sem segredo recusa; gerar pede confirmação; segredo certo dispara, errado não; desligar', async () => {
  const dados = path.join(TMP, 'wh'), W = criarWebhookPonte({ dados, endereco: 'http://127.0.0.1:1/api/k/webhook' });
  const srv = http.createServer((q, r) => W.handler(q, r)); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const posta = (tk, corpo) => fetch(`http://127.0.0.1:${srv.address().port}/`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-koema-token': tk }, body: JSON.stringify(corpo) }).then((r) => r.status);
  try {
    assert.equal(await posta('qualquer', { tipo: 'x' }), 403);
    assert.equal(W.estado().ligado, false);
    assert.equal((await pega(() => W.gerar({}))).status, 428);
    const { segredo } = await confirmaPelaTela((c) => W.gerar(c), {});
    assert.match(segredo, /^[0-9a-f]{48}$/); process.platform !== 'win32' && assert.equal(fs.statSync(path.join(dados, 'webhook.json')).mode & 0o777, 0o600);
    assert.equal(W.estado().prefixo, `${segredo.slice(0, 4)}…`); assert.ok(!JSON.stringify(W.estado()).includes(segredo), 'o estado nunca mostra o segredo inteiro');
    assert.equal(await posta('f'.repeat(48), { tipo: 'x' }), 401);
    assert.equal(await posta(segredo, { tipo: 'backup_pronto', id: '7', dados: { senha: 'não guardar' } }), 200);
    assert.equal(W.chaves().length, 1); assert.equal(W.estado().recebidos[0].tipo, 'backup_pronto');
    assert.ok(!fs.readFileSync(path.join(dados, 'webhook_recebidos.jsonl'), 'utf8').includes('não guardar'));
    await confirmaPelaTela((c) => W.desligar(c), {});
    assert.equal(await posta(segredo, { tipo: 'x' }), 403);
  } finally { srv.close(); }
});

test('18g P3-8 webhook: registro roda (≤ 1,5 × teto linhas) e mais de N chamadas por minuto → 429', async () => {
  const dados = path.join(TMP, 'wh2'); let t = 1e9;
  const W = criarWebhookPonte({ dados, endereco: 'http://127.0.0.1:1/api/k/webhook', teto: 10, porMinuto: 25, agora: () => t });
  const { segredo } = await confirmaPelaTela((c) => W.gerar(c), {});
  const srv = http.createServer((q, r) => W.handler(q, r)); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const posta = (tk) => fetch(`http://127.0.0.1:${srv.address().port}/`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-koema-token': tk }, body: JSON.stringify({ tipo: 'x', id: String(Math.random()) }) }).then((r) => r.status);
  try {
    for (let i = 0; i < 24; i++) assert.equal(await posta(segredo), 200);
    const linhas = fs.readFileSync(path.join(dados, 'webhook_recebidos.jsonl'), 'utf8').split('\n').filter(Boolean).length;
    assert.ok(linhas <= 15, `o arquivo roda: ${linhas} linhas`); assert.equal(W.chaves().length, 10);
    assert.equal(await posta(segredo), 200); assert.equal(await posta('errado'), 429, 'a 26ª chamada no minuto (mesmo com segredo errado) é recusada');
    t += 60e3; assert.equal(await posta(segredo), 200, 'no minuto seguinte volta');
    assert.equal(criarWebhookPonte({ dados, endereco: 'x', teto: 10 }).chaves().length, 10, 'relê só as últimas');
  } finally { srv.close(); }
});

function harnessFake() {
  const sessoes = [], logs = new Map();
  return { sessoes: () => sessoes.map((s) => ({ sessao: s.id, titulo: s.titulo || '' })),
    novaSessao: () => { const id = 's_' + Math.random().toString(16).slice(2, 12), ev = []; sessoes.push({ id }); logs.set(id, { eventos: () => ev, acrescenta: (type, payload, meta) => ev.push({ seq: ev.length + 1, type, payload, turn: meta?.turno ?? null }) }); return { sessao: id }; },
    logDe: (id) => logs.get(id) || { eventos: () => [], acrescenta: () => {} } };
}
test('C9 importar: prévia lista as conversas (formato real do Claude Code); importar só as escolhidas, com confirmação; pasta do pedido ignorada; busca', async () => {
  const claude = path.join(TMP, 'cc', 'projects'); fs.mkdirSync(path.join(claude, '-home-x-proj'), { recursive: true });
  fs.writeFileSync(path.join(claude, '-home-x-proj', 'abc.jsonl'), [
    { type: 'user', sessionId: 'abc', timestamp: '2026-11-10T10:00:00Z', message: { role: 'user', content: 'Revisar o orçamento de safra' } },
    { type: 'assistant', sessionId: 'abc', timestamp: '2026-11-10T10:00:05Z', message: { role: 'assistant', content: [{ type: 'text', text: 'O orçamento está na planilha.' }, { type: 'tool_use', name: 'x' }] } },
    { type: 'summary', summary: 'ignorado' }].map((o) => JSON.stringify(o)).join('\n'));
  fs.writeFileSync(path.join(claude, '-home-x-proj', 'def.jsonl'), JSON.stringify({ type: 'user', sessionId: 'def', timestamp: '2026-11-11T10:00:00Z', message: { content: 'Outra conversa' } }));
  const L = new Map(), E = new Map(), h = harnessFake();
  registrarImportacao({ leitura: (c, f) => L.set(c, f), escrita: (c, f) => E.set(c, f) }, h, { dirs: { claude, codex: path.join(TMP, 'nada') } });
  const previa = L.get('/api/k/h/importar-historico/previa')(new URLSearchParams());
  assert.equal(previa.sessoes.length, 2); assert.equal(previa.novas, 2);
  const abc = previa.sessoes.find((s) => s.chave === 'claude-code:abc'); assert.equal(abc.mensagens, 2); assert.match(abc.titulo, /orçamento de safra/);
  const imp = E.get('/api/k/h/importar-historico');
  assert.equal((await pega(() => imp({}))).status, 400, 'sem lista escolhida, nada');
  assert.equal((await pega(() => imp({ chaves: ['claude-code:abc'] }))).status, 428, 'importar pede confirmação');
  const r = await confirmaPelaTela(imp, { chaves: ['claude-code:abc'], baseDir: '/etc' });
  assert.equal(r.importadas, 1); assert.equal(h.sessoes().length, 1, 'só a escolhida');
  const p2 = L.get('/api/k/h/importar-historico/previa')(new URLSearchParams()); assert.equal(p2.novas, 1); assert.ok(p2.sessoes.find((s) => s.chave === 'claude-code:abc').ja_importada);
  const b = L.get('/api/k/h/busca-historico')(new URLSearchParams({ q: 'orcamento' }));
  assert.ok(b.resultados.length >= 1);
  assert.equal((await pega(() => L.get('/api/k/h/busca-historico')(new URLSearchParams({ q: 'x' })))).status, 400);
});
