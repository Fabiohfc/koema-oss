// Duas negativas isoladas do parecer F4 RC1. Nada usa a sessão do dono.
import assert from 'node:assert/strict';
import test from 'node:test';
import { arvore } from '../servidor/harness/arvore.mjs';
import { projetar } from '../servidor/harness/log.mjs';

const A = 's_000000000000000a', id = 'fixture-chamada';
function fluxo(...linhas) {
  return [['turn.start', {}], ...linhas, ['turn.end', { reason: 'completed' }]].map(([type, payload], i) => ({
    session_id: A, seq: i + 1, ts: i + 1, origin: 'servidor', turn: 1, parent_id: null, type, payload,
  }));
}

test('F4 · final órfão não cria uso nem filho bem-sucedido', () => {
  const ev = fluxo(['tool.end', { call_id: id, ok: true }]);
  assert.equal(projetar(ev).turnos[0].usos, 0);
  assert.deepEqual(arvore(ev).turnos[0].filhos, []);
});

test('F4 · recusa tardia não altera final confirmado', () => {
  const ev = fluxo(['tool.start', { call_id: id, name: 'quadro' }],
    ['tool.end', { call_id: id, ok: true }], ['tool.refused', { call_id: id, motivo: 'não se aplica' }]);
  assert.equal(projetar(ev).turnos[0].usos, 1);
  assert.deepEqual(arvore(ev).turnos[0].filhos.map(x => [x.id, x.resultado]), [[id, 'ok']]);
});
