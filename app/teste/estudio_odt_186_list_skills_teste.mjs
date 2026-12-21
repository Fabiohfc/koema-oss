import test from 'node:test';
import assert from 'node:assert/strict';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

test.describe('OD186 · list_skills', () => {
  test('devolve o payload integral do catálogo de skills', async () => {
    const payload = {
      skills: [{ id: 'deck', name: 'Deck' }],
      total: 1,
    };
    const mcp = criarMcpEstudio({
      estudio: {},
      catalogos: { skills: async () => payload },
      idleMs: 0,
    });

    const tool = mcp.listar().find((item) => item.name === 'list_skills');
    assert.deepEqual(tool.inputSchema.properties.pluginWorkflowId, {
      type: 'string',
      description: 'Id opaco emitido pelo MCP local para chamadas atribuídas.',
    });
    assert.deepEqual(await mcp.chamar('list_skills'), payload);
    mcp.fechar();
  });
});
