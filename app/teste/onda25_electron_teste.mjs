import test from 'node:test';
import assert from 'node:assert/strict';
import { provaElectron } from './onda25_electron_prova.mjs';
test('Electron real: internet fechada, prefixo próprio, contenção e recuperação do módulo', { timeout: 50_000 }, async (t) => {
  const r = await provaElectron(t); if (!r) return;
  assert.equal(r.tcp, 0); assert.equal(r.udp, 0); assert.deepEqual(r.proibidos, []);
  assert.equal(r.token, false); assert.equal(r.ipcGenerico, false); assert.equal(r.abuso, 0);
  assert.equal(r.navegacao, true); assert.equal(r.contencao, true); assert.equal(r.vivo, true); assert.equal(r.trocou, true);
  assert.equal(r.previaViva, true); assert.equal(r.foraCatalogo, true);
  assert.equal(r.lacoEntrou, true);
  assert.equal(r.crashSobreviveu, true);
});
