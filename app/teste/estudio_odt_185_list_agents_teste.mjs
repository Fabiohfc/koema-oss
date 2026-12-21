import test from 'node:test';
import assert from 'node:assert/strict';
import { listarAgentes } from '../servidor/estudio/mcp/list-agents.mjs';

test('OD185 · list_agents filtra indisponíveis e retorna formato enxuto', async () => {
  const result = await listarAgentes({}, {
    obterAgentes: async () => ({ agents: [
      {
        id: 'claude',
        name: 'Claude Code',
        bin: 'claude',
        version: '2.1.153',
        available: true,
        path: '/usr/local/bin/claude',
        installUrl: 'https://example.test/install',
        promptInputFormat: 'stream-json',
        streamFormat: 'claude-stream-json',
        models: [
          { id: 'default', label: 'Default' },
          { id: 'sonnet', label: 'Sonnet' },
          { id: 'opus', label: 'Opus' },
        ],
      },
      {
        id: 'devin',
        name: 'Devin for Terminal',
        available: false,
        installUrl: 'https://example.test/devin',
        models: [{ id: 'default', label: 'Default' }],
      },
    ] }),
  });
  assert.deepEqual(result, { agents: [{
    id: 'claude',
    name: 'Claude Code',
    models: [
      { id: 'default', label: 'Default' },
      { id: 'sonnet', label: 'Sonnet' },
      { id: 'opus', label: 'Opus' },
    ],
    modelsCount: 3,
    version: '2.1.153',
  }] });
  assert.equal('bin' in result.agents[0], false);
  assert.equal('promptInputFormat' in result.agents[0], false);
  assert.equal('streamFormat' in result.agents[0], false);
});

test('OD185 · list_agents limita modelos expostos e conserva a contagem real', async () => {
  const models = Array.from({ length: 165 }, (_, index) => ({
    id: `m-${index}`,
    label: `M${index}`,
  }));
  const result = await listarAgentes({}, {
    obterAgentes: async () => ({
      agents: [{ id: 'opencode', name: 'OpenCode', available: true, models }],
    }),
  });
  assert.equal(result.agents[0].models.length, 10);
  assert.equal(result.agents[0].modelsCount, 165);
});

test('OD185 · list_agents inclui indisponíveis e seus links quando solicitado', async () => {
  const result = await listarAgentes({ includeUnavailable: true }, {
    obterAgentes: async () => ({ agents: [
      { id: 'claude', name: 'Claude Code', available: true, models: [] },
      {
        id: 'devin',
        name: 'Devin',
        available: false,
        installUrl: 'https://cli.devin.ai',
        models: [],
      },
    ] }),
  });
  assert.deepEqual(result.agents[1], {
    id: 'devin',
    name: 'Devin',
    models: [],
    modelsCount: 0,
    available: false,
    installUrl: 'https://cli.devin.ai',
  });
});
