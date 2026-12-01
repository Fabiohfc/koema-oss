import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { itensDaSessao, juntar } from '../servidor/harness/caixa.mjs';
import { projetar } from '../servidor/harness/log.mjs';
import { registrar } from '../servidor/harness/rotas.mjs';
import { criarRoteador, tokenInterno } from '../servidor/onda2/comum.mjs';
import { carregarTs } from './_carregar_ts.mjs';

const A = 1751500000000, DIA = 86_400_000;
const RECUSA = 'Conversa confidencial: só modelo local. Nada foi enviado à assinatura.';
const PRIV = { tipo: 'privacidade' };
const amostra = (quando = A, sessao = 's_0000000000000001') => {
  const eventos = [], poe = (type, payload = {}, turn = 1, origin = 'servidor', ts = quando) => {
    eventos.push({ seq: eventos.length + 1, ts, type, payload, turn, origin, session_id: sessao });
  };
  const proj = (agora = A, regras) => itensDaSessao({ eventos, p: projetar(eventos), agora, regras });
  return { eventos, poe, proj, sessao };
};
const pergunta = (id) => ({ id, call_id: id, pergunta: 'Qual exemplo?', expira: A + DIA });
const recusa = (poe, erro = RECUSA, turno = 1, op = PRIV) => {
  poe('turn.start', {}, turno);
  poe('message.user', { text: 'Solicitação sintética' }, turno, 'tela');
  poe('turn.end', { reason: 'error', erro, falha: op }, turno);
};
test('F1.1 volta da pergunta respondida e fechamento explícito da tarefa sem esconder proteção independente', () => {
  const { poe, proj } = amostra();
  poe('task.marked', {}, 1, 'tela');
  poe('question.ask', pergunta('q1'));
  poe('question.reply', { id: 'q1', texto: 'A', by: 'pessoa' });
  poe('question.ask', pergunta('q2'));
  poe('approval.ask', { id: 'a1', ferramenta: 'gravar_arquivo', expira: A + DIA });
  poe('task.closed', {}, 1, 'tela');
  assert.deepEqual(proj().itens.map((x) => x.id), ['aprovacao:a1', 'pergunta:q2']);
  assert.deepEqual(proj().arquivados.map((x) => x.motivo).sort(), ['pergunta_respondida', 'tarefa_encerrada']);
  assert.equal(proj().itens[0].prazo, A + DIA);
  poe('plan.proposed', { id: 'plano-independente', passos: [{ texto: 'ver' }] }, 2);
  assert.ok(proj().arquivados.some((x) => x.motivo === 'tarefa_encerrada'), 'um novo plano não reabre uma tarefa que foi encerrada');
  assert.ok(proj().itens.some((x) => x.id === 'plano:plano-independente'));
  poe('task.marked', {}, 1, 'tela');
  assert.deepEqual(proj().arquivados.map((x) => x.motivo), ['pergunta_respondida']);
});
test('F1.2 só recusa canônica antiga sem outra ação espera arquivamento por idade', () => {
  const antiga = amostra(A - 7 * DIA); recusa(antiga.poe);
  assert.equal(antiga.proj(A - 1).itens[0].motivo, 'recusa_confidencial');
  assert.equal(antiga.proj().itens.length, 0);
  assert.equal(antiga.proj().arquivados[0].motivo, 'recusa_confidencial');
  const desconhecida = amostra(A - 8 * DIA); recusa(desconhecida.poe, RECUSA + ' confira.');
  assert.equal(desconhecida.proj().itens.length, 1);
  antiga.poe('task.marked', {}, 1, 'tela');
  assert.equal(antiga.proj().itens[0].tipo, 'ajuda');
  antiga.poe('task.closed', {}, 1, 'tela');
  assert.ok(antiga.proj().arquivados.some((x) => x.motivo === 'recusa_confidencial'));
  antiga.poe('question.ask', pergunta('q1'));
  assert.deepEqual(antiga.proj().itens.map((x) => x.tipo), ['pergunta', 'ajuda']);
  const regra = amostra(A - 7 * DIA); recusa(regra.poe);
  const r = regra.proj(A, [{ id: 'r1', ferramenta: 'gravar_arquivo', alvo: { tipo: 'ferramenta' }, criada: A, vale_de: A + DIA }]);
  assert.deepEqual(r.itens.map((x) => x.tipo), ['ajuda', 'regra_criada']);
});
test('F1.2 recuperação usa o vínculo explícito de Refazer, não texto reutilizado em outro pedido', () => {
  const m = amostra(); recusa(m.poe);
  const responde = (n, origem) => {
    m.poe('turn.start', {}, n); m.poe('message.user', { text: 'Solicitação sintética' }, n, 'tela');
    if (origem) m.poe('ui.refazer', { de: 1, para: n }, n, origem);
    m.poe('message.end', { text: 'Resposta' }, n); m.poe('turn.end', { reason: 'completed' }, n);
  };
  responde(2);
  assert.equal(m.proj().arquivados.length, 0, 'texto igual não é identidade');
  responde(3, 'servidor');
  assert.equal(m.proj().arquivados.length, 0, 'não aceita vínculo que não veio do gesto da tela');
  responde(4, 'tela');
  assert.equal(m.proj().arquivados[0].motivo, 'recusa_confidencial');
});
test('F1.2 agrupa o texto e preserva o acesso a todos, inclusive id igual em sessões distintas', async () => {
  const { agruparAvisos } = await carregarTs(new URL('../src/v2/koema/caixa.ts', import.meta.url));
  const a = { sessao: 's1', id: 'ajuda:1', tipo: 'ajuda', titulo: RECUSA, motivo: 'recusa_confidencial' };
  const b = { ...a, sessao: 's2' };
  const c = { ...a, sessao: 's3', prazo: A };
  const d = { ...a, sessao: 's4', titulo: RECUSA + ' outra' };
  const e = { ...a, sessao: 's5', motivo: 'erro' };
  assert.deepEqual(agruparAvisos([a, b, c, d, e]).map((g) => g.itens), [[a, b], [c], [d], [e]]);
});
test('F1.3 restaurar/rearquivar passam pela projeção, pela proteção da rota e sobrevivem ao reinício', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'f1-harness-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dir = path.join(base, 'logs'), raiz = path.join(base, 'area');
  fs.mkdirSync(raiz);
  const instancia = () => criarHarness({ dir, raiz, home: base, motor: async function* () {}, agora: () => A });
  const h = instancia(), { sessao } = h.novaSessao(), l = h.logDe(sessao), item = 'pergunta:q1';
  l.acrescenta('turn.start', {}, { turno: 1 });
  l.acrescenta('question.ask', pergunta('q1'), { turno: 1 });
  l.acrescenta('question.reply', { id: 'q1', texto: 'A', by: 'pessoa' }, { turno: 1 });
  l.acrescenta('turn.end', { reason: 'completed' }, { turno: 1 });
  l.acrescenta('attention.restored', { item }, { origem: 'servidor' });
  assert.equal(h.precisaDeMim().total, 0);
  const pacote = new Set();
  const roteador = criarRoteador({ token: 'f1-sintetico', hosts: pacote });
  registrar(roteador, h);
  const s = http.createServer(async (req, res) => {
    if (!await roteador.atende(req, res)) { res.writeHead(404); res.end(); }
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => s.close(ok)));
  const host = `127.0.0.1:${s.address().port}`, origin = `http://${host}`; pacote.add(host);
  const post = (acao, corpo, extra = { origin, 'x-koema-token': 'f1-sintetico' }) => fetch(`${origin}/api/k/h/atencao/${acao}`, { method: 'POST', headers: { 'content-type': 'application/json', ...extra }, body: JSON.stringify(corpo) });
  assert.equal((await post('restaurar', { sessao, item }, {})).status, 403);
  assert.equal((await post('restaurar', { sessao, item: 'pergunta:ausente' })).status, 404);
  assert.equal((await post('restaurar', { sessao, item })).status, 200);
  assert.equal(h.precisaDeMim().arquivados.length, 0);
  assert.equal(h.precisaDeMim().itens[0].tipo, 'revisao');
  assert.equal(h.precisaDeMim().total, 1);
  assert.equal(instancia().precisaDeMim().itens[0].tipo, 'revisao');
  assert.equal(h.desde(sessao).projecoes.perguntas[0].estado, 'respondida');
  assert.equal((await post('rearquivar', { sessao, item })).status, 200);
  assert.equal(instancia().precisaDeMim().arquivados[0].id, item);
  assert.equal(instancia().precisaDeMim().total, 0);
});
test('F1.3 total do arquivo explícito com limite independente do selo', () => {
  const xs = Array.from({ length: 101 }, (_, k) => ({ id: String(k), tipo: 'pergunta', titulo: 'Encerrada', arquivado_em: k }));
  const c = juntar([{ sessao: 's', itens: [], arquivados: xs, estado: 'ociosa' }]);
  assert.equal(c.total, 0);
  assert.equal(c.arquivados_total, 101);
  assert.equal(c.arquivados.length, 100);
  assert.equal(c.arquivados[0].id, '100');
});
test('F1.4 arquivo de pendências existe só com recibos e resiste a ambiguidades e falhas', async (t) => {
  const { criarArquivoQuadro } = await import('../servidor/hoje/arquivo_quadro.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f1-quadro-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const texto = 'Revisar o exemplo sintético', quadro = { pendencias: [{ texto, em: A - DIA }] };
  let falha = true, indisponivel = false;
  const efeitos = { lerQuadro: () => { if (indisponivel) throw new Error('indisponível'); return structuredClone(quadro); }, kernel: async ([c]) => {
    if (falha) return [{ ok: false, erro: 'indisponível' }];
    if (c.acao === 'resolver') { const n = quadro.pendencias.length; quadro.pendencias = quadro.pendencias.filter((x) => x.texto !== c.texto); return [{ ok: true, dado: { removidas: n - quadro.pendencias.length } }]; }
    quadro.pendencias.push({ texto: c.texto, em: A });
    return [{ ok: true, dado: {} }];
  } };
  const novo = () => criarArquivoQuadro({ arquivo: path.join(dir, 'arquivo.jsonl'), efeitos, agora: () => A });
  const q = novo(), visto = { texto, em: A - DIA };
  async function confirma(f, corpo, alvo) {
    let resumo;
    await assert.rejects(() => f(corpo), (e) => {
      resumo = e.extra?.resumo;
      return e.status === 428 && typeof resumo === 'string' && (!alvo || resumo.includes(alvo));
    });
    return f({ ...corpo, confirmacao: tokenInterno(resumo) });
  }
  const concluir = () => confirma(q.concluir, visto, new Date(visto.em).toISOString());
  await assert.rejects(concluir, (e) => e.status === 502);
  assert.deepEqual(q.listar(), []);
  falha = false;
  quadro.pendencias.push({ texto, em: A - 2 * DIA });
  await assert.rejects(() => q.concluir(visto), (e) => e.status === 409);
  assert.deepEqual(q.listar(), []);
  quadro.pendencias.pop(); indisponivel = true;
  await assert.rejects(() => q.concluir(visto), /indisponível/);
  assert.deepEqual(q.listar(), []);
  indisponivel = false;
  quadro.pendencias[0].em = A;
  await assert.rejects(() => q.concluir(visto), (e) => e.status === 409, 'o texto igual de outro dia não é o item visto');
  quadro.pendencias[0].em = visto.em;
  await concluir();
  const [arquivada] = novo().listar();
  assert.deepEqual([arquivada.texto, arquivada.arquivado_em, quadro.pendencias.length], [texto, A, 0]);
  const reabrir = () => confirma(q.reabrir, { id: arquivada.id });
  quadro.pendencias.push({ texto, em: A + 1 });
  assert.equal(q.listar(quadro.pendencias)[0]?.id, arquivada.id, 'a pendência nova não oculta a conclusão anterior');
  await assert.rejects(() => q.reabrir({ id: arquivada.id }), (e) => e.status === 409);
  quadro.pendencias.pop();
  falha = true; await assert.rejects(reabrir, (e) => e.status === 502);
  assert.equal(q.listar().length, 1);
  falha = false; await reabrir();
  assert.deepEqual(novo().listar(), []);
  assert.equal(quadro.pendencias[0].texto, texto);
  await assert.rejects(() => q.concluir({ texto: 'token: •••', em: A }), (e) => e.status === 400);
});

test('F1.4 trava exclusiva de recibos rejeita uma segunda instância sobre o mesmo estado', async (t) => {
  const { criarArquivoQuadro } = await import('../servidor/hoje/arquivo_quadro.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f1-quadro-lock-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const vistos = [{ texto: 'Uma pendência de ensaio', em: A - 2 }, { texto: 'Outra pendência de ensaio', em: A - 1 }];
  let solta = () => {}, chegou = () => {};
  const livre = new Promise((ok) => { solta = ok; });
  const entrou = new Promise((ok) => { chegou = ok; });
  const efeitos = { lerQuadro: () => ({ pendencias: vistos }), kernel: async () => { chegou(); await livre; return [{ ok: true, dado: { removidas: 1 } }]; } };
  const novo = () => criarArquivoQuadro({ arquivo: path.join(dir, 'arquivo.jsonl'), efeitos, agora: () => A });
  const q1 = novo(), q2 = novo();
  let resumo;
  await assert.rejects(() => q1.concluir(vistos[0]), (e) => { resumo = e.extra?.resumo; return e.status === 428; });
  const primeira = q1.concluir({ ...vistos[0], confirmacao: tokenInterno(resumo) });
  await entrou;
  try { await assert.rejects(() => q2.concluir(vistos[1]), (e) => e.status === 423); }
  finally { solta(); await primeira; }
  await assert.rejects(() => q2.concluir(vistos[1]), (e) => e.status === 428, 'trava liberada após o recibo');
  assert.equal(q1.listar().length, 1);
});
