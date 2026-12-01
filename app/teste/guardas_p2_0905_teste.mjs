import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarHarness } from '../servidor/harness/harness.mjs';

const chama = (nome = 'consulta', args = {}) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });
const diz = delta => ({ tipo: 'texto', delta });
async function mundo(t, { valores = ['igual'], passos, pedido = 'Consulte o estado.', falha = false } = {}) {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-p2-0905-'));
  let recebidas = 0, geracoes = 0, seguintes = 0;
  const srv = http.createServer((_req, res) => {
    const valor = valores[Math.min(recebidas++, valores.length - 1)];
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(valor));
  });
  const loopback = process.env.P2_LOOPBACK === '1' || process.env.KOEMA_TESTE_SEM_REDE === '1';
  t.after(async () => { if (srv.listening) await new Promise(resolve => srv.close(resolve)); fs.rmSync(casa, { recursive: true, force: true }); });
  if (loopback) await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
  const url = loopback ? `http://127.0.0.1:${srv.address().port}` : null;
  const h = criarHarness({ home: casa, dir: path.join(casa, 'estado'), soLeitura: true,
    sincronizadas: { pastas: [], falhas: [] },
    motor: async function* () { const passo = geracoes++; for (const parte of passos?.[passo] ?? [chama()]) yield parte; },
    leitura: {
      consulta: { descricao: 'fixture', parametros: {}, roda: async () => { const dado = loopback ? await (await fetch(url, { redirect: 'error' })).json() : valores[Math.min(recebidas++, valores.length - 1)]; if (falha) throw new Error('falha sintética'); return dado; } },
      seguinte: { descricao: 'sentinela', parametros: {}, roda: () => { seguintes++; return 'nova'; } },
    }, efeitos: { kernel: () => assert.fail('kernel não autorizado'), lerQuadro: () => assert.fail('quadro não autorizado') },
  });
  const s = h.novaSessao().sessao;
  const roda = async texto => { h.enviar(s, texto); await h.espera(s); return h.desde(s); };
  const resultado = await roda(pedido);
  return { h, s, roda, resultado, contagens: () => ({ recebidas, geracoes, seguintes }) };
}

test('P2 post: três observações idênticas encerram antes da próxima ação do lote', async t => {
  const m = await mundo(t, { passos: [[chama()], [chama()], [chama(), chama('seguinte')], [diz('concluído')]] });
  assert.deepEqual(m.contagens(), { recebidas: 3, geracoes: 3, seguintes: 0 });
  const { eventos, projecoes } = m.resultado;
  const g = eventos.find(e => e.type === 'guard.loop');
  assert.equal(g.payload.fase, 'post');
  assert.equal(g.payload.motivo, 'leitura_sem_progresso');
  assert.equal(g.payload.provas.length, 3);
  for (const id of g.payload.provas) assert.ok(eventos.some(e => e.turn === g.turn && e.type === 'tool.end' && e.payload.call_id === id && e.payload.ok));
  assert.equal(projecoes.turnos.at(-1).falha.tipo, 'repeticao');
  assert.doesNotMatch(projecoes.turnos.at(-1).falha.orientacao ?? '', /falhou duas vezes/);
  assert.equal(eventos.filter(e => e.type === 'tool.end' && g.payload.provas.includes(e.payload.call_id)).length, 3);
  const retomada = await m.roda('Novo pedido independente.');
  assert.equal(retomada.projecoes.turnos.at(-1).estado, 'completed');
});

test('P2 post: não envia novo pedido ao motor depois do limiar', async t => {
  const m = await mundo(t);
  assert.equal(m.contagens().recebidas, 3);
  assert.equal(m.contagens().geracoes, 3);
  assert.equal(m.resultado.eventos.filter(e => e.type === 'guard.loop').length, 1);
});

test('P2 normal: chamadas iguais com resultado novo, inclusive além do corte de log', async t => {
  const m = await mundo(t, { valores: ['x'.repeat(4000)+'1', 'x'.repeat(4000)+'2', 'x'.repeat(4000)+'3', 'x'.repeat(4000)+'4'], passos: [[chama()], [chama()], [chama()], [chama()], [diz('fim')]] });
  assert.equal(m.contagens().recebidas, 4);
  assert.equal(m.resultado.projecoes.turnos.at(-1).estado, 'completed');
  assert.equal(m.resultado.eventos.filter(e => e.type === 'guard.loop').length, 0);
});

test('P2 normal: duas leituras iguais não bloqueiam e novo turno não herda contagem', async t => {
  const m = await mundo(t, { passos: [[chama(), chama()], [diz('fim')], [chama(), chama()], [diz('fim')]] });
  await m.roda('Novo pedido.');
  assert.equal(m.contagens().recebidas, 4);
  assert.equal(m.h.desde(m.s).eventos.filter(e => e.type === 'guard.loop').length, 0);
});

test('P2 normal: monitoramento explícito mantém exceção existente', async t => {
  const m = await mundo(t, { pedido: 'Monitore o estado periodicamente.', passos: [[chama()], [chama()], [chama()], [chama()], [diz('fim')]] });
  assert.equal(m.contagens().recebidas, 4);
  assert.equal(m.resultado.projecoes.turnos.at(-1).estado, 'completed');
});

test('P2 pre existente: falhas repetidas param antes da terceira invocação', async t => {
  const m = await mundo(t, { falha: true });
  assert.equal(m.contagens().recebidas, 2);
  assert.equal(m.resultado.projecoes.turnos.at(-1).falha.tipo, 'repeticao');
});

test('P2 denial: escrita recusada não vira sucesso nem executa efeito', async t => {
  const m = await mundo(t, { passos: [[chama('gravar_arquivo', { caminho: 'nunca.txt', conteudo: 'sintético' })], [diz('feito')]] });
  assert.equal(m.contagens().recebidas, 0);
  assert.ok(m.resultado.eventos.some(e => e.type === 'tool.refused'));
  assert.ok(m.resultado.eventos.some(e => e.type === 'tool.end' && e.payload.ok === false));
  assert.equal(m.resultado.eventos.filter(e => e.type === 'side.effect').length, 0);
});

test('P2 identidade: ordem de chaves não disfarça repetição', async t => {
  const m = await mundo(t, { passos: [[chama('consulta', { a: 1, b: 2 })], [chama('consulta', { b: 2, a: 1 })], [chama('consulta', { a: 1, b: 2 }), chama('seguinte')], [diz('fim')]] });
  assert.equal(m.contagens().seguintes, 0);
  assert.ok(m.resultado.eventos.some(e => e.type === 'guard.loop'));
});

test('P2 progresso: outro resultado ou ferramenta interrompe a sequência', async t => {
  const m = await mundo(t, { valores: ['a', 'a', 'b', 'b', 'b', 'b'], passos: [[chama(), chama()], [chama(), chama()], [chama('seguinte')], [chama(), chama()], [diz('fim')]] });
  assert.equal(m.contagens().recebidas, 6);
  assert.equal(m.resultado.projecoes.turnos.at(-1).estado, 'completed');
});

test('P2 identidade: argumentos diferentes não são duplicata', async t => {
  const m = await mundo(t, { passos: [[chama('consulta', { n: 1 }), chama('consulta', { n: 2 }), chama('consulta', { n: 3 })], [diz('fim')]] });
  assert.equal(m.contagens().recebidas, 3);
  assert.equal(m.resultado.projecoes.turnos.at(-1).estado, 'completed');
});
