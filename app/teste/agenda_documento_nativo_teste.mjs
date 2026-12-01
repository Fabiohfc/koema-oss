import assert from 'node:assert/strict';
import test from 'node:test';
import { criarVinculosAgenda } from '../electron/vinculo-agenda.ts';

function bancada() {
  const revogadas = [];
  const vinculos = criarVinculosAgenda(a => revogadas.push(a));
  const A = {}, B = {}, docA = {}, docB = {};
  return { vinculos, revogadas, A, B, docA, docB };
}

test('Agenda nativa · documento atual é estável e pertence à própria janela', () => {
  const { vinculos: v, A, B, docA, docB, revogadas } = bancada();
  const a = v.ativar(A, docA), b = v.ativar(B, docB);
  assert.ok(a && b);
  assert.notEqual(a, b);
  assert.strictEqual(v.ativar(A, docA), a);
  assert.strictEqual(v.capturar(A, docA), a);
  assert.strictEqual(v.capturar(B, docB), b);
  assert.equal(v.capturar(A, {}), null);
  assert.equal(v.capturar(B, docA), null);
  assert.deepEqual(revogadas, []);
});

test('Agenda nativa · conclusão assíncrona só continua na mesma associação ativa', async () => {
  const { vinculos: v, A, B, docA, docB, revogadas } = bancada();
  const a = v.ativar(A, docA), b = v.ativar(B, docB), seguinte = {};
  let liberar;
  const embarcado = new Promise(ok => { liberar = ok; }).then(() => v.vigente(A, a));
  v.invalidar(A);
  assert.equal(v.capturar(A, docA), null);
  const novo = v.ativar(A, seguinte);
  assert.notEqual(novo, a);
  liberar();
  assert.equal(await embarcado, false);
  assert.equal(v.vigente(A, novo), true);
  assert.equal(v.vigente(B, b), true);
  assert.deepEqual(revogadas, [a]);
});

test('Agenda nativa · revogação é idempotente e vinculada à geração esperada', () => {
  const { vinculos: v, A, docA, revogadas } = bancada();
  const a = v.ativar(A, docA);
  v.invalidar(A, a);
  v.invalidar(A, a);
  const b = v.ativar(A, {});
  v.invalidar(A, a);
  assert.equal(v.vigente(A, b), true);
  v.invalidar(A);
  assert.equal(v.vigente(A, b), false);
  assert.deepEqual(revogadas, [a, b]);
});
