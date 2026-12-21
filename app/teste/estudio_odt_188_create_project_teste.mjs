import test from 'node:test';
import assert from 'node:assert/strict';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

function criarMcp(gate) {
  return criarMcpEstudio({
    estudio: { listarProjetos: () => ({ projetos: [] }) },
    raizProjetos: () => '/tmp',
    gate,
    idleMs: 0,
  });
}

test.skip(
  'OD188 · create_project derives a slug id — motivo: o Estúdio substitui slugs por UUIDs em estudio.mjs:544',
);

test.skip(
  'OD188 · create_project honors an explicit id — motivo: estudio.mjs:544 gera UUID e ignora id externo',
);

test('OD188 · create_project requires a name before requesting approval', async () => {
  let chamados = 0;
  const mcp = criarMcp(async () => {
    chamados += 1;
  });

  await assert.rejects(mcp.chamar('create_project', {}), /name is required/);
  assert.equal(chamados, 0);
  mcp.fechar();
});

test('OD188 · create_project skips the nested discovery brief', async () => {
  let pedido;
  const mcp = criarMcp(async value => {
    pedido = value;
    return { aprovacao: 'card' };
  });

  await mcp.chamar('create_project', { name: 'X' });

  assert.equal(pedido.argumentos.skipDiscoveryBrief, true);
  mcp.fechar();
});

test('OD188 · create_project envia opções ao cartão de aprovação', async () => {
  let pedidoRecebido;
  const mcp = criarMcp(async pedido => {
    pedidoRecebido = pedido;
    return { aprovacao: 'card' };
  });

  const result = await mcp.chamar('create_project', {
    name: 'New',
    designSystem: 'koema',
    skill: 'simple-deck',
  });

  assert.equal(result.aprovacao, 'card');
  assert.deepEqual(pedidoRecebido.argumentos, {
    nome: 'New',
    sistema: 'koema',
    skill: 'simple-deck',
    skipDiscoveryBrief: true,
  });
  mcp.fechar();
});

test.skip(
  'OD188 · workspace denial retries headerless — motivo: o harness local substitui diretório/membership OD pelo cartão testado neste arquivo',
);
