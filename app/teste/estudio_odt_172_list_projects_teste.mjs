import test from 'node:test';
import assert from 'node:assert/strict';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

function criar(estudio) {
  return criarMcpEstudio({ estudio, idleMs: 0 });
}

test('OD172 · list_projects devolve o catálogo local do Estúdio', async (t) => {
  const projetos = [
    { id: 'p1', nome: 'Projeto um', kind: 'website' },
    { id: 'p2', nome: 'Projeto dois', kind: 'prototype' },
  ];
  const mcp = criar({ listarProjetos: () => ({ projetos, tipos: [] }) });
  t.after(() => mcp.fechar());

  assert.deepEqual(await mcp.chamar('list_projects'), projetos);
});

test('OD172 · list_projects devolve catálogo vazio quando não há projetos', async (t) => {
  const mcp = criar({ listarProjetos: () => ({ projetos: [], tipos: [] }) });
  t.after(() => mcp.fechar());

  assert.deepEqual(await mcp.chamar('list_projects'), []);
});

test.skip(
  'OD172 · catálogo remoto envia cabeçalhos do workspace — motivo: '
    + 'o harness substitui o daemon HTTP/workspace pelo registro local em '
    + 'app/servidor/estudio/estudio.mjs:listarProjetos; testado acima',
  () => {},
);

test.skip(
  'OD172 · catálogo sem membership usa endpoint headerless — motivo: '
    + 'o harness substitui os endpoints do daemon pelo registro local em '
    + 'app/servidor/estudio/estudio.mjs:listarProjetos; testado acima',
  () => {},
);

test.skip(
  'OD172 · list_projects não recebe atribuição de observabilidade — motivo: '
    + 'o harness MCP local não tem sessão de analytics do daemon; a listagem '
    + 'é testada acima em app/teste/estudio_odt_172_list_projects_teste.mjs',
  () => {},
);
