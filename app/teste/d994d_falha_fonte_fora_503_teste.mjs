// D994d: fonte de fora em manutenção (503) virava "desconhecida" sem nova tentativa; a mensagem vem como "erro do lado dela (503)".
import test from 'node:test';
import assert from 'node:assert/strict';
import { classificarFalha } from '../servidor/harness/falhas.mjs';

test('503 da fonte de fora é temporária e pode repetir', () => {
  const f = classificarFalha(new Error('a fonte está com erro do lado dela (503): Down for maintenance: the model is offline and we are bringing it back now.'));
  assert.equal(f.tipo, 'temporaria');
  assert.equal(f.podeRepetir, true);
});

test('400 da fonte de fora não vira temporária', () => {
  assert.notEqual(classificarFalha(new Error('a fonte está com erro do lado dela (400): bad')).tipo, 'temporaria');
});
