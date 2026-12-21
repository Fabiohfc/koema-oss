import test from 'node:test';
import assert from 'node:assert/strict';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

const estudio = { listarProjetos: () => ({ projetos: [] }) };

test('OD173 · get_active_context devolve inativo sem provedor', async () => {
  const mcp = criarMcpEstudio({ estudio, idleMs: 0 });
  assert.deepEqual(await mcp.chamar('get_active_context'), {
    active: false,
    hint: 'Abra um projeto do Estúdio para definir o contexto ativo.',
  });
  mcp.fechar();
});

test('OD173 · get_active_context explica contexto expirado ou ausente', async () => {
  const mcp = criarMcpEstudio({
    estudio,
    idleMs: 0,
    obterContextoAtivoAtual: async () => ({ active: false }),
  });
  const contexto = await mcp.chamar('get_active_context');
  assert.equal(contexto.active, false);
  assert.match(contexto.hint, /Abra um projeto/);
  mcp.fechar();
});

test('OD173 · get_active_context preserva o contexto ativo informado', async () => {
  const esperado = {
    active: true,
    projectId: 'p7',
    projectName: 'Projeto 7',
    fileName: 'index.html',
    ageMs: 500,
  };
  const mcp = criarMcpEstudio({
    estudio,
    idleMs: 0,
    obterContextoAtivoAtual: async () => esperado,
  });
  assert.deepEqual(await mcp.chamar('get_active_context'), esperado);
  mcp.fechar();
});
