import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { clica } from './_confirmacao.mjs';

const texto = () => ({ tipo: 'texto', delta: 'Etapa concluída.' });
const chamada = (nome, args = {}) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });
const grava = nome => chamada('gravar_arquivo', { caminho: nome, conteudo: 'conteúdo\n' });
function mundo(t, { limites = {}, roteiro = () => [texto()], leituraExtra = {} } = {}) {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'nunca-para-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, 'area'); fs.mkdirSync(raiz);
  const pedidos = [];
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa,
    sincronizadas: { pastas: [], falhas: [] }, limites: { prazoAprovacaoMs: 40, ...limites },
    leitura: { quadro: { descricao: 'quadro', parametros: {}, roda: () => ({ resultado: pedidos.length }), resumo: () => 'lido' }, ...leituraExtra },
    motor: async function* (entrada) { pedidos.push(entrada); for (const parte of roteiro(pedidos.length, entrada)) yield parte; } });
  const s = h.novaSessao().sessao; h.definirModo(s, 'escrita_aprovada');
  const eventos = () => h.desde(s).eventos;
  const abrir = () => h.logDe(s).acrescenta('task.marked', { proximo: 'terminar trabalho' }, { origem: 'tela' });
  const aguarda = async () => { await h.espera(s); for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
  const resposta = (id, escolha) => {
    try { return h.responderAprovacao(id, { escolha }); }
    catch (e) { if (e.status !== 428 || !e.extra?.pedido) throw e; return h.responderAprovacao(id, { escolha, texto: clica(e.extra) }); }
  };
  return { h, s, raiz, pedidos, eventos, abrir, aguarda, resposta };
}
const pendente = m => m.h.desde(m.s).projecoes.aprovacoes.find(a => a.estado === 'pendente');
const inicia = async m => { m.h.enviar(m.s, 'Execute a tarefa'); await m.aguarda(); };

test('prazo mantém cartão pendente e aprovação posterior retoma a mesma chamada', async t => {
  const m = mundo(t, { roteiro: n => n === 1 ? [grava('prazo.txt')] : [texto()] });
  await inicia(m); const a = pendente(m); assert.ok(a);
  const idChamada = m.eventos().find(e => e.type === 'approval.ask').payload.call_id;
  await new Promise(r => setTimeout(r, 100)); await m.aguarda();
  assert.ok(m.eventos().some(e => e.type === 'approval.waiting_prazo' && e.payload.id === a.id), 'prazo deve gerar approval.waiting_prazo');
  const fim = m.eventos().findLast(e => e.type === 'turn.end');
  assert.equal(fim.payload.reason, 'waiting_approval'); assert.equal(fim.payload.retomada, true);
  assert.equal(pendente(m)?.id, a.id); assert.equal(fs.existsSync(path.join(m.raiz, 'prazo.txt')), false);
  m.resposta(a.id, 'uma_vez'); await m.aguarda();
  assert.equal(fs.readFileSync(path.join(m.raiz, 'prazo.txt'), 'utf8'), 'conteúdo\n');
  assert.ok(m.eventos().some(e => e.type === 'tool.end' && e.payload.call_id === idChamada && e.payload.ok));
});

test('negação explícita não executa a escrita', async t => {
  const m = mundo(t, { roteiro: n => n === 1 ? [grava('negado.txt')] : [texto()] });
  await inicia(m); const a = pendente(m); assert.ok(a);
  m.resposta(a.id, 'negar'); await m.aguarda();
  assert.equal(fs.existsSync(path.join(m.raiz, 'negado.txt')), false);
  assert.ok(m.eventos().some(e => e.type === 'approval.reply' && e.payload.choice === 'negar'));
  assert.ok(m.h.desde(m.s).projecoes.chamadas.some(c => c.negado && c.ok === false));
});

test('completed com tarefa aberta retoma cinco vezes e para sem progresso', async t => {
  const m = mundo(t); m.abrir(); await inicia(m);
  const inicios = m.eventos().filter(e => e.type === 'turn.start');
  assert.equal(inicios.filter(e => e.payload.cliente?.id === 'continua_auto').length, 5);
  assert.equal(m.pedidos.length, 6);
  assert.equal(m.eventos().filter(e => e.type === 'turn.end' && e.payload.reason === 'completed').length, 6);
});

test('completed sem tarefa aberta não retoma', async t => {
  const m = mundo(t); await inicia(m);
  assert.equal(m.pedidos.length, 1);
  assert.equal(m.eventos().filter(e => e.type === 'turn.start').length, 1);
});

test('limite de passos com tarefa aberta retoma cinco vezes e então para no teto', async t => {
  const m = mundo(t, { limites: { passos: 1 }, roteiro: () => [chamada('quadro')] });
  m.abrir(); await inicia(m); const ev = m.eventos();
  assert.equal(ev.filter(e => e.type === 'turn.start' && e.payload.cliente?.id === 'continua_auto').length, 5);
  assert.equal(m.pedidos.length, 6);
  assert.equal(ev.filter(e => e.type === 'turn.end' && e.payload.reason === 'passos_excedidos_retomada').length, 5);
  assert.equal(ev.findLast(e => e.type === 'turn.end').payload.reason, 'error');
});

test('escrita em retomada automática pede cartão novo mesmo com concessão de sessão', async t => {
  const m = mundo(t, { roteiro: n => n === 1 ? [grava('primeiro.txt')] : n === 2 ? [texto()] : n === 3 ? [grava('segundo.txt')] : [texto()] });
  await inicia(m); const primeiro = pendente(m); assert.ok(primeiro);
  m.abrir(); m.resposta(primeiro.id, 'sessao'); await m.aguarda();
  assert.equal(fs.readFileSync(path.join(m.raiz, 'primeiro.txt'), 'utf8'), 'conteúdo\n');
  const segundo = pendente(m); assert.ok(segundo, 'retomada deve solicitar outro cartão');
  assert.notEqual(segundo.id, primeiro.id); assert.equal(fs.existsSync(path.join(m.raiz, 'segundo.txt')), false);
  const ask = m.eventos().find(e => e.type === 'approval.ask' && e.payload.id === segundo.id);
  assert.ok(m.eventos().some(e => e.type === 'turn.start' && e.turn === ask.turn && e.payload.cliente?.id === 'continua_auto'));
  assert.equal(ask.payload.mod, undefined, 'retomada não é mod: cartão não pode dizer O mod ""'); // missão s_668d seq 1287
  m.resposta(segundo.id, 'uma_vez'); await m.aguarda();
  assert.equal(fs.readFileSync(path.join(m.raiz, 'segundo.txt'), 'utf8'), 'conteúdo\n');
});

test('limite de tempo com tarefa aberta retoma cinco vezes e então para no teto (missão s_668d turno 25)', async t => {
  const m = mundo(t, { limites: { ms: -1 }, roteiro: () => [chamada('quadro')] });
  m.abrir(); await inicia(m); const ev = m.eventos();
  assert.equal(ev.filter(e => e.type === 'turn.start' && e.payload.cliente?.id === 'continua_auto').length, 5);
  assert.equal(ev.filter(e => e.type === 'turn.end' && e.payload.reason === 'tempo_excedido_retomada').length, 5);
  assert.equal(ev.findLast(e => e.type === 'turn.end').payload.erro, 'teto de tempo por turno');
});

test('até concluir (17/12): agindo, o teto retoma além de cinco vezes e só para no disjuntor retomadasTeto', async t => {
  const anotar = { anotar: { descricao: 'anota (conta como ação)', parametros: {}, roda: () => ({ ok: true }), resumo: () => 'anotado' } };
  const m = mundo(t, { limites: { passos: 1, retomadasTeto: 8 }, roteiro: () => [chamada('anotar')], leituraExtra: anotar });
  await inicia(m); const ev = m.eventos();
  assert.equal(ev.filter(e => e.type === 'turn.start' && e.payload.cliente?.id === 'continua_auto').length, 8);
  assert.equal(ev.findLast(e => e.type === 'turn.end').payload.reason, 'error');
  assert.match(ev.findLast(e => e.type === 'turn.end').payload.erro, /disjuntor de 8 retomadas/);
});

test('limite de tempo sem tarefa aberta retoma cinco vezes e então para no teto (17/12)', async t => {
  const m = mundo(t, { limites: { ms: -1 }, roteiro: () => [chamada('quadro')] });
  await inicia(m); const ev = m.eventos();
  assert.equal(ev.filter(e => e.type === 'turn.start' && e.payload.cliente?.id === 'continua_auto').length, 5);
  assert.equal(ev.findLast(e => e.type === 'turn.end').payload.reason, 'error');
});

test('limite de passos sem tarefa aberta retoma cinco vezes e então para no teto (17/12)', async t => {
  const m = mundo(t, { limites: { passos: 1 }, roteiro: () => [chamada('quadro')] });
  await inicia(m); const ev = m.eventos();
  assert.equal(ev.filter(e => e.type === 'turn.start' && e.payload.cliente?.id === 'continua_auto').length, 5);
  assert.equal(ev.filter(e => e.type === 'turn.end' && e.payload.reason === 'passos_excedidos_retomada').length, 5);
  assert.equal(ev.findLast(e => e.type === 'turn.end').payload.reason, 'error');
  assert.match(ev.filter(e => e.type === 'message.user').at(-1).payload.text, /Continue de onde parou/);
  assert.match(ev.findLast(e => e.type === 'turn.end').payload.erro, /parei: 5 turnos seguidos sem nenhuma ação/);
});
