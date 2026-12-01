// Onda uso diário · item 6: busca de texto dentro das conversas (servidor/harness/rotas.mjs, buscarNasSessoes). Harness de mentira, só memória.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buscarNasSessoes } from '../servidor/harness/rotas.mjs';
const ev = (seq, type, turn, text) => ({ seq, type, turn, payload: { text } });
const LOGS = {
  s_a: [ev(1, 'session.meta', null, 'orçamento'), ev(2, 'message.user', 1, 'Qual é o ORÇAMENTO de março?'), ev(3, 'message.end', 1, 'O orçamento de março está na planilha.')],
  s_b: [ev(1, 'message.user', 1, 'fale da colheita'), ev(2, 'message.end', 1, 'x'.repeat(300) + ' colheita de soja ' + 'y'.repeat(300))],
  s_c: Array.from({ length: 10 }, (_, i) => ev(i + 1, 'message.user', i + 1, 'repetido aqui')),
};
const H = { sessoes: () => Object.keys(LOGS).map((s) => ({ sessao: s, titulo: `título ${s}` })), logDe: (s) => ({ eventos: () => LOGS[s] }) };
test('acha sem acento e sem caixa, com sessão, turno, papel e trecho; ignora evento que não é mensagem', () => {
  const r = buscarNasSessoes(H, 'orcamento');
  assert.deepEqual(r.resultados.map((x) => [x.sessao, x.turno, x.papel, x.seq]), [['s_a', 1, 'voce', 2], ['s_a', 1, 'koema', 3]]);
  assert.match(r.resultados[0].trecho, /ORÇAMENTO de março/);
  assert.equal(r.sessoes_olhadas, 3);
});
test('trecho em volta do achado, cortado com reticências', () => {
  const [x] = buscarNasSessoes(H, 'soja').resultados;
  assert.equal(x.sessao, 's_b'); assert.ok(x.trecho.startsWith('…') && x.trecho.endsWith('…') && x.trecho.includes('colheita de soja') && x.trecho.length < 140);
});
test('teto de 3 por sessão; termo curto ou longo demais é recusado com 400', () => {
  assert.equal(buscarNasSessoes(H, 'repetido').resultados.length, 3);
  assert.deepEqual(buscarNasSessoes(H, 'nada disso').resultados, []);
  for (const q of ['a', ' ', 'x'.repeat(101), null]) assert.throws(() => buscarNasSessoes(H, q), (e) => e.status === 400);
});
test('conselho 3 (9a): conversa que correu por assinatura (ui.assinatura) entra na busca, pergunta e resposta', () => {
  const L = { s_z: [{ seq: 1, type: 'ui.assinatura', turn: null, payload: { nome: 'Conta de teste', pergunta: 'como anda a safrinha?', texto: 'A safrinha fechou acima do plano.' } }] };
  const h = { sessoes: () => [{ sessao: 's_z', titulo: 't' }], logDe: (s) => ({ eventos: () => L[s] }) };
  const r = buscarNasSessoes(h, 'safrinha').resultados;
  assert.deepEqual(r.map((x) => [x.sessao, x.papel, x.assinatura]), [['s_z', 'voce', true]]);
  assert.deepEqual(buscarNasSessoes(h, 'acima do plano').resultados.map((x) => x.papel), ['koema']);
});
