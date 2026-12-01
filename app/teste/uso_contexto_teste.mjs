// Onda modelos e entradas · itens 5 (quebra do contexto por categoria) e 6 (uso e custo por fonte). Funções puras sobre mensagens e registro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { divisao, CATEGORIAS } from '../servidor/harness/contexto/contexto.mjs';
import { usoPorFonte, usoGeral } from '../servidor/harness/rotas.mjs';

const MSGS = [{ role: 'system', content: 'i'.repeat(100) },
  { role: 'user', content: `[RESUMOS DA SESSÃO · x]\n${'r'.repeat(80)}\n[/RESUMOS]\n\n${'p'.repeat(200)}\n\n[Anexo: tabela.csv]\n${'a'.repeat(300)}` },
  { role: 'assistant', content: 'h'.repeat(100), tool_calls: [{ id: 'c1', type: 'function', function: { name: 'quadro', arguments: '{}' } }] },
  { role: 'tool', tool_call_id: 'c1', content: 't'.repeat(400) },
  { role: 'user', content: [{ type: 'text', text: `${'q'.repeat(50)}\n\n[ESTADO DA SESSÃO]\n${'e'.repeat(60)}\n[/ESTADO]` }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] }];

test('item 5: as cinco categorias somam EXATAMENTE o total medido; cada parte cai na categoria certa', () => {
  const d = divisao(MSGS, 1237), por = Object.fromEntries(d.partes.map((p) => [p.id, p]));
  assert.deepEqual(d.partes.map((p) => p.id), CATEGORIAS.map(([id]) => id)); assert.deepEqual(d.partes.map((p) => p.id), ['instrucoes', 'memoria', 'historico', 'ferramentas', 'anexos']);
  assert.equal(d.base, 'medido'); assert.equal(d.total, 1237);
  assert.equal(d.partes.reduce((n, p) => n + p.tokens, 0), 1237, 'soma = total medido');
  assert.ok(Math.abs(d.partes.reduce((n, p) => n + p.fracao, 0) - 1) < 1e-9);
  assert.ok(por.ferramentas.fracao > por.instrucoes.fracao && por.anexos.fracao > por.instrucoes.fracao && por.memoria.tokens > 0 && por.historico.tokens > 0);
  for (const uso of [1, 7, 999, 200_000]) assert.equal(divisao(MSGS, uso).partes.reduce((n, p) => n + p.tokens, 0), uso, `soma com ${uso}`);
});
test('item 5: sem medida do motor não inventa tokens: só as proporções', () => {
  const d = divisao(MSGS, null);
  assert.equal(d.base, 'nao_medido'); assert.equal(d.total, null); assert.ok(d.partes.every((p) => p.tokens === null && p.fracao >= 0));
  assert.deepEqual(divisao([], 100).partes.map((p) => p.tokens), [null, null, null, null, null]);
});

const ev = (seq, type, turn, payload) => ({ seq, type, turn, payload });
const LOG = [ev(1, 'ui.resposta', 1, { modelo: 'local-a' }), ev(2, 'step.end', 1, { tokens: 40, entrada: 100 }),
  ev(3, 'ui.fonte', 2, { fonte: 'f1', nome: 'Fonte com custo', modelo: 'm1', local: false }), ev(4, 'step.end', 2, { tokens: 10, entrada: 50, custo: 0.002 }), ev(4.5, 'ui.fonte', 2, { fonte: 'f1', nome: 'Fonte com custo', modelo: 'm1', local: false }) /* conselho 4 (R6b): cada chamada grava a sua */, ev(5, 'step.end', 2, { tokens: 5, custo: 0.001 }),
  ev(6, 'ui.fonte', 3, { fonte: 'f2', nome: 'Fonte calada', modelo: 'm2', local: false }), ev(7, 'step.end', 3, {}),
  ev(8, 'ui.assinatura', null, { nome: 'Conta de teste', nuvem: true, pergunta: 'p', texto: 't' }), ev(9, 'step.end', 4, { vazio: true, tokens: 50 })];
test('item 6: uso e custo por fonte como a fonte informou; o que ela não informa fica null (nunca zero)', () => {
  const u = Object.fromEntries(usoPorFonte(LOG).map((l) => [l.nome, l]));
  assert.deepEqual([u['Este computador'].modelo, u['Este computador'].tokens, u['Este computador'].entrada, u['Este computador'].custo], ['local-a', 40, 100, null]);
  assert.deepEqual([u['Fonte com custo'].respostas, u['Fonte com custo'].tokens, u['Fonte com custo'].sem_custo], [2, 15, 0]); assert.ok(Math.abs(u['Fonte com custo'].custo - 0.003) < 1e-12);
  assert.deepEqual([u['Fonte calada'].tokens, u['Fonte calada'].custo, u['Fonte calada'].sem_tokens, u['Fonte calada'].sem_custo], [null, null, 1, 1]);
  assert.deepEqual([u['Conta de teste'].tipo, u['Conta de teste'].tokens, u['Conta de teste'].custo, u['Conta de teste'].local], ['assinatura', null, null, false]);
  assert.equal(usoPorFonte(LOG).length, 4, 'passo vazio não vira linha');
});
test('item 6: soma entre conversas por fonte', () => {
  const H = { sessoes: () => [{ sessao: 'a' }, { sessao: 'b' }], logDe: () => ({ eventos: () => LOG }) }, g = usoGeral(H), f = g.fontes.find((x) => x.nome === 'Fonte com custo');
  assert.equal(g.conversas, 2); assert.deepEqual([f.conversas, f.respostas, f.tokens], [2, 4, 30]); assert.equal(g.fontes.find((x) => x.nome === 'Fonte calada').custo, null);
});

test('conselho 4 (R6b): no MESMO turno, cada chamada vai para a fonte e o modelo que a atenderam (não para a última do turno)', () => {
  const log = [ev(1, 'ui.fonte', 1, { fonte: 'fa', nome: 'Fonte A', modelo: 'ma', local: false }), ev(2, 'step.end', 1, { tokens: 100, custo: 1 }),
    ev(3, 'step.end', 1, { tokens: 7 }), ev(4, 'ui.resposta', 1, { modelo: 'local-x', de_seq: 3 }), // o dono trocou para o modelo local no meio do turno
    ev(5, 'ui.fonte', 1, { fonte: 'fb', nome: 'Fonte B', modelo: 'mb', local: false }), ev(6, 'step.end', 1, { tokens: 30, custo: 5 }),
    ev(7, 'ui.fonte', 1, { fonte: 'fa', nome: 'Fonte A', modelo: 'ma2', local: false }), ev(8, 'step.end', 1, { tokens: 1, custo: 2 })];
  const u = usoPorFonte(log), de = (nome, modelo) => u.find((l) => l.nome === nome && l.modelo === modelo);
  assert.deepEqual([de('Fonte A', 'ma').tokens, de('Fonte A', 'ma').custo, de('Fonte A', 'ma').respostas], [100, 1, 1]);
  assert.deepEqual([de('Fonte B', 'mb').tokens, de('Fonte B', 'mb').custo], [30, 5]);
  assert.deepEqual([de('Fonte A', 'ma2').tokens, de('Fonte A', 'ma2').custo], [1, 2], 'mesma fonte, outro modelo: linha própria');
  assert.deepEqual([de('Este computador', 'local-x').tokens, de('Este computador', 'local-x').custo], [7, null]);
  assert.equal(u.length, 4);
});
