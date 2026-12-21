import test from 'node:test';
import assert from 'node:assert/strict';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

const estudio = { listarProjetos: () => ({ projetos: [] }) };

function criarMcp(opcoes = {}) {
  return criarMcpEstudio({ estudio, idleMs: 0, ...opcoes });
}

test('OD183 · get_run devolve o status terminal da corrida', async () => {
  const corrida = { id: 'run-42', status: 'succeeded', projectId: 'p1' };
  const mcp = criarMcp({ executarRun: async () => corrida });
  await mcp.chamar('start_run', {});
  const resultado = await mcp.chamar('get_run', { runId: 'run-42' });
  assert.deepEqual(resultado, {
    ...corrida,
    hint: 'Corrida concluída. Para ler os arquivos, chame get_artifact '
      + 'com project: "p1" explicitamente.',
  });
  assert.notEqual(resultado, corrida);
  assert.equal(corrida.hint, undefined);
  mcp.fechar();
});

test('OD183 · get_run não adiciona link de prévia enquanto a corrida está ativa', async () => {
  const mcp = criarMcp({
    executarRun: async () => ({ id: 'run-99', status: 'running', projectId: 'p1' }),
  });
  await mcp.chamar('start_run', {});
  const resultado = await mcp.chamar('get_run', { runId: 'run-99' });
  assert.equal(resultado.status, 'running');
  assert.equal(resultado.previewUrl, undefined);
  mcp.fechar();
});

test.skip(
  'OD183 · get_run retorna link de recarga e instruções de retomada — motivo: '
    + 'faturamento e recarga do OpenDesign Cloud são serviço pago externo, '
    + 'sem equivalente no harness local da Koema',
  () => {},
);

test.skip(
  'OD183 · get_run monta studioUrl — motivo: deep link da interface web do '
    + 'daemon OD não tem equivalente; a prévia local é servida pela rota '
    + 'testada em estudio_tela.py',
  () => {},
);

test.skip(
  'OD183 · get_run monta previewUrl, artifactRef e hint de link temporário '
    + '— motivo: links do daemon OD são substituídos pela prévia local da '
    + 'rota testada em estudio_tela.py e leitura MCP em '
    + 'estudio_odt_174_get_artifact_teste.mjs',
  () => {},
);

test.skip(
  'OD183 · get_run usa nova porta web após reinício — motivo: registro de '
    + 'porta do daemon OpenDesign não existe no harness local da Koema',
  () => {},
);

test.skip(
  'OD183 · get_run omite studioUrl sem webBaseUrl — motivo: URL da interface '
    + 'web do daemon OD não tem equivalente local; prévia da Koema usa a rota '
    + 'testada em estudio_tela.py',
  () => {},
);

test('OD183 · get_run expõe caminho de eventos e instrução de progresso', async () => {
  const mcp = criarMcp({
    executarRun: async () => ({
      id: 'run-99',
      status: 'running',
      eventsLogPath: '/tmp/run-99/events.jsonl',
    }),
  });
  await mcp.chamar('start_run', {});
  const resultado = await mcp.chamar('get_run', { runId: 'run-99' });
  assert.equal(resultado.eventsLogPath, '/tmp/run-99/events.jsonl');
  assert.match(resultado.hint, /progresso/u);
  assert.match(resultado.hint, /events\.jsonl/u);
  mcp.fechar();
});

test('OD183 · get_run exige runId', async () => {
  const mcp = criarMcp();
  await assert.rejects(mcp.chamar('get_run', {}), /runId is required/u);
  mcp.fechar();
});

test.skip(
  'OD183 · get_run reagrupa deltas SSE em agentMessage — motivo: endpoint '
    + 'de eventos do daemon OD é substituído pelo harness; protocolos locais '
    + 'cobrem a captura em estudio_odt_156_acp_saida_teste.mjs e '
    + 'estudio_odt_159_codex_app_server_normalize_teste.mjs',
  () => {},
);

test.skip(
  'OD183 · get_run inclui agentMessage junto da prévia — motivo: '
    + 'reagrupamento SSE do daemon OD não existe no harness; saída de mensagem '
    + 'é capturada nos adaptadores testados em '
    + 'estudio_odt_156_acp_saida_teste.mjs e '
    + 'estudio_odt_159_codex_app_server_normalize_teste.mjs',
  () => {},
);

test('OD183 · get_run preserva mensagem já capturada pelo runtime', async () => {
  const mcp = criarMcp({
    executarRun: async () => ({
      id: 'run-42',
      status: 'succeeded',
      projectId: 'p1',
      agentMessage: 'Perguntas: <question-form>…</question-form>',
    }),
  });
  await mcp.chamar('start_run', {});
  const resultado = await mcp.chamar('get_run', { runId: 'run-42' });
  assert.match(resultado.agentMessage, /question-form/u);
  assert.equal(resultado.previewUrl, undefined);
  mcp.fechar();
});

test('OD183 · get_run preserva mensagem capturada com referência de artefato', async () => {
  const mcp = criarMcp({
    executarRun: async () => ({
      id: 'run-42',
      status: 'succeeded',
      projectId: 'p1',
      previewUrl: '/api/k/estudio/arquivo?projeto=p1&c=preview',
      agentMessage: 'Pronto: index.html.',
    }),
  });
  await mcp.chamar('start_run', {});
  const resultado = await mcp.chamar('get_run', { runId: 'run-42' });
  assert.equal(resultado.agentMessage, 'Pronto: index.html.');
  assert.ok(resultado.previewUrl);
  mcp.fechar();
});

test('OD183 · get_run tolera ausência de mensagem de agente', async () => {
  const mcp = criarMcp({
    executarRun: async () => ({ id: 'run-42', status: 'succeeded' }),
  });
  await mcp.chamar('start_run', {});
  const resultado = await mcp.chamar('get_run', { runId: 'run-42' });
  assert.equal(resultado.agentMessage, undefined);
  mcp.fechar();
});

test('OD183 · hint de sucesso manda informar explicitamente o projeto', async () => {
  const mcp = criarMcp({
    executarRun: async () => ({ id: 'run-42', status: 'succeeded', projectId: 'project-xyz' }),
  });
  await mcp.chamar('start_run', {});
  const resultado = await mcp.chamar('get_run', { runId: 'run-42' });
  assert.match(resultado.hint, /project-xyz/u);
  assert.match(resultado.hint, /explicitamente/u);
  mcp.fechar();
});

test('OD183 · get_run não altera o registro do runtime ao enriquecer o resultado', async () => {
  const corrida = { id: 'run-1', status: 'running', eventsLogPath: '/tmp/events.jsonl' };
  const mcp = criarMcp({ executarRun: async () => corrida });
  await mcp.chamar('start_run', {});
  const resultado = await mcp.chamar('get_run', { runId: 'run-1' });
  assert.notEqual(resultado, corrida);
  assert.equal(corrida.hint, undefined);
  assert.equal(resultado.status, 'running');
  mcp.fechar();
});

test('OD183 · get_run consulta o runtime quando a corrida não está no mapa local', async () => {
  const corrida = { id: 'run-runtime', status: 'running' };
  const mcp = criarMcp({ runtimes: { obter: id => (id === corrida.id ? corrida : null) } });
  const resultado = await mcp.chamar('get_run', { runId: corrida.id });
  assert.deepEqual(resultado, corrida);
  assert.notEqual(resultado, corrida);
  mcp.fechar();
});

test('OD183 · get_run falha quando o runtime não conhece a corrida', async () => {
  const mcp = criarMcp({ runtimes: { obter: () => null } });
  await assert.rejects(
    mcp.chamar('get_run', { runId: 'desconhecida' }),
    /corrida não encontrada/u,
  );
  mcp.fechar();
});
