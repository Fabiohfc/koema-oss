import test from 'node:test';
import assert from 'node:assert/strict';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

test('OD184 · cancel_run encaminha cancelamento da corrida pelo runtime', async () => {
  let cancelada;
  const runtime = {
    cancelar: async runId => {
      cancelada = runId;
      return { ok: true };
    },
  };
  const mcp = criarMcpEstudio({
    estudio: {},
    runtimes: runtime,
  });

  const resultado = await mcp.chamar('cancel_run', { runId: 'run-42' });

  assert.deepEqual(resultado, { ok: true });
  assert.equal(cancelada, 'run-42');
  mcp.fechar();
});
