import test from 'node:test';
import assert from 'node:assert/strict';
import {
  criarMcpEstudio,
  DEFINICOES_FERRAMENTAS_ESTUDIO,
} from '../servidor/estudio/mcp/index.mjs';

const estudio = { listarProjetos: () => ({ projetos: [] }) };

function criarMcp(opcoes = {}) {
  return criarMcpEstudio({
    estudio,
    raizProjetos: () => '/tmp/koema-estudio-od182',
    idleMs: 0,
    ...opcoes,
  });
}

test('OD182 · mcp-runs: schema não publica perfil BYOK nem campos de segredo', () => {
  const schema = DEFINICOES_FERRAMENTAS_ESTUDIO
    .find(ferramenta => ferramenta.name === 'start_run').inputSchema;

  assert.equal(schema.properties.byokProfile, undefined);
  assert.equal(schema.properties.apiKey, undefined);
  assert.deepEqual(schema.properties.skills.items, { type: 'string' });
  assert.equal(schema.properties.inputs.type, 'object');
});

test('OD182 · mcp-runs: rejeita credenciais aninhadas antes de executar', async () => {
  let executou = false;
  const mcp = criarMcp({
    executarRun: async () => {
      executou = true;
      return { id: 'run-segredo' };
    },
  });

  const argumentosComSegredo = [
    { prompt: 'Criar página', apiKey: 'não pode vazar' },
    { prompt: 'Criar página', inputs: { provider: { api_key: 'não pode vazar' } } },
  ];
  for (const argumentos of argumentosComSegredo) {
    await assert.rejects(
      mcp.chamar('start_run', argumentos),
      /credenciais não são aceitas/u,
    );
  }
  assert.equal(executou, false);
  mcp.fechar();
});

test('OD182 · mcp-runs: inputs precisa ser objeto antes de iniciar', async () => {
  let executou = false;
  const mcp = criarMcp({
    executarRun: async () => {
      executou = true;
      return { id: 'run-input' };
    },
  });

  await assert.rejects(
    mcp.chamar('start_run', { prompt: 'Criar página', inputs: ['inválido'] }),
    /inputs deve ser um objeto/u,
  );
  assert.equal(executou, false);
  mcp.fechar();
});

test.skip(
  'OD182 · mcp-runs: POST /api/runs por nome — motivo: daemon HTTP substituído pelo harness local, coberto nos testes de delegação',
  () => {},
);
test.skip(
  'OD182 · mcp-runs: projeto ativo — motivo: resolução de contexto do daemon substituída pelo harness local',
  () => {},
);
test.skip(
  'OD182 · mcp-runs: envia skillId — motivo: daemon remoto substituído pelo harness local',
  () => {},
);
test.skip(
  'OD182 · mcp-runs: envia skills[] — motivo: daemon remoto substituído pelo harness local',
  () => {},
);
test.skip(
  'OD182 · mcp-runs: omite skills[] ausente — motivo: serialização HTTP substituída pelo harness local',
  () => {},
);
test.skip(
  'OD182 · mcp-runs: omite agentId ausente — motivo: serialização HTTP substituída pelo harness local',
  () => {},
);
test.skip(
  'OD182 · mcp-runs: studioUrl e conversationId — motivo: são entregas do daemon remoto, substituído pelo harness local',
  () => {},
);
test.skip(
  'OD182 · mcp-observability: validador runtime do daemon — motivo: o schema MCP local substitui esse adaptador',
  () => {},
);
