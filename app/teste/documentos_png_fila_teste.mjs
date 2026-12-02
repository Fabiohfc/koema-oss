import test from 'node:test';
import assert from 'node:assert/strict';
import { criarGeradorPngDocumento } from '../servidor/documentos/png.mjs';

test('serializa dois renderizadores, não admite terceiro e não renderiza espera cancelada', { skip: process.platform !== 'linux' && 'o PNG de documento só existe no Linux: fora dele o gerador recusa (503) antes de enfileirar' }, async () => {
  const ids = [], controles = [], fim = [];
  const png = criarGeradorPngDocumento({gerar: (doc,op) => new Promise(ok => {
    ids.push(doc); controles.push(op); fim.push(ok);
  })});
  const a = png('A'), ctrl = new AbortController();
  const b = png('B',{signal:ctrl.signal});
  await assert.rejects(png('C'), {status:503});
  assert.deepEqual(ids,['A']);
  ctrl.abort();
  await assert.rejects(b,{status:503});
  const d = png('D');
  assert.deepEqual(ids,['A']);
  fim[0]('a');
  assert.equal(await a,'a');
  assert.deepEqual(ids,['A','D']);
  assert.ok(controles.every(c=>c.ate>Date.now()&&c.ate<=Date.now()+25000));
  fim[1]('d');
  assert.equal(await d,'d');
});
