import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFINICOES_FERRAMENTAS_ESTUDIO,
  criarMcpEstudio,
  protocoloMcpEstudio,
} from '../servidor/estudio/mcp/index.mjs';

const tipos = [
  'website',
  'product-prototype',
  'presentation',
  'document',
  'image',
  'video',
  'audio',
  'design-system',
];

function novoMcp() {
  return criarMcpEstudio({
    estudio: { listarProjetos: () => ({ projetos: [] }) },
    idleMs: 0,
  });
}

test('OD170 · collect_brief publica schema e enumeração canônica', () => {
  const tool = DEFINICOES_FERRAMENTAS_ESTUDIO.find(
    (entry) => entry.name === 'collect_brief',
  );
  assert.deepEqual(tool.inputSchema.required, ['artifactType']);
  assert.deepEqual(tool.inputSchema.properties.artifactType.enum, tipos);
  assert.equal(tool.inputSchema.additionalProperties, false);
});

test.skip(
  'OD170 · recurso MCP Apps canônico — motivo: UI web do OD sem equivalente na tela MCP do Estúdio; o schema da ferramenta tem teste acima',
  () => {},
);

test('OD170 · collect_brief retorna formulário completo de website e não pede gate', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const brief = await mcp.chamar('collect_brief', {
    artifactType: 'website',
    projectTitle: 'AI analytics startup',
  });
  assert.equal(brief.view, 'brief-form');
  assert.equal(brief.projectTitle, 'AI analytics startup');
  assert.equal(brief.questionForm.title, 'Choose the website direction');
  assert.deepEqual(
    brief.questionForm.questions.map((question) => question.id),
    ['website.goal', 'website.scope', 'website.character'],
  );
  assert.equal(brief.questionForm.questions[0].defaultValue, 'launch-product');
  assert.deepEqual(
    brief.questionForm.questions[0].options.map((option) => option.value),
    ['launch-product', 'sell-service', 'showcase-work'],
  );
  assert.ok(brief.briefDraftId);
  assert.ok(brief.nonce);
  assert.equal(brief.localeSource, 'fallback');
  assert.equal(mcp.estado().emVoo, 0);
});

test('OD170 · knownAnswers só preserva opções estáveis e skip preenche defaults', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const known = await mcp.chamar('collect_brief', {
    artifactType: 'website',
    knownAnswers: {
      'website.goal': 'sell-service',
      'website.scope': ['unknown-value'],
      unrelated: 'ignored',
    },
  });
  assert.deepEqual(known.questionForm.questions.map((question) => question.id), [
    'website.scope',
    'website.character',
  ]);
  const skipped = await mcp.chamar('collect_brief', {
    artifactType: 'website',
    skip: true,
  });
  assert.equal(skipped.questionForm.questions.length, 0);
  assert.deepEqual(skipped.questionForm.questions, []);
  assert.equal(skipped.questionFormsByLocale.en.questions.length, 0);
});

test('OD170 · locale explícito localiza título, perguntas e opções sem alterar IDs', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const expectations = [
    ['zh-CN', '选择网站方向', '这个网站需要实现什么目标？'],
    ['zh-TW', '選擇網站方向', '這個網站需要達成什麼目標？'],
    ['ja', 'ウェブサイトの方向性を選択', 'このウェブサイトの目的は何ですか？'],
  ];
  for (const [locale, title, question] of expectations) {
    const brief = await mcp.chamar('collect_brief', {
      artifactType: 'website', locale,
    });
    assert.equal(brief.locale, locale);
    assert.equal(brief.questionForm.title, title);
    assert.equal(brief.questionForm.questions[0].id, 'website.goal');
    assert.equal(brief.questionForm.questions[0].label, question);
    assert.equal(brief.questionForm.questions[0].defaultValue, 'launch-product');
  }
});

test('OD170 · locale não suportado usa inglês e metadado do host vira fallback', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const fallback = await mcp.chamar('collect_brief', {
    artifactType: 'website', locale: 'fr-FR',
  });
  assert.equal(fallback.locale, 'en');
  assert.equal(fallback.questionForm.title, 'Choose the website direction');

  const rpc = protocoloMcpEstudio(mcp);
  const localized = await rpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'collect_brief', arguments: { artifactType: 'website' }, _meta: { 'openai/locale': 'ja-JP' } },
  });
  const payload = JSON.parse(localized.result.content[0].text);
  assert.equal(payload.locale, 'ja');
  assert.equal(payload.localeSource, 'provided');
});

test('OD170 · contexto de plugin validado fica associado ao rascunho', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const brief = await mcp.chamar('collect_brief', {
    artifactType: 'website',
    skip: true,
    pluginWorkflowId: '018f6f2e-2222-7222-8222-222222222222',
    externalPluginContext: {
      id: 'open-design',
      version: '1.2.3',
      distributionMechanism: 'manual',
      publisherClass: 'third_party',
    },
  });
  assert.equal(brief.pluginWorkflowId, '018f6f2e-2222-7222-8222-222222222222');
  assert.equal(brief.externalPluginContext.id, 'open-design');
  await assert.rejects(mcp.chamar('collect_brief', {
    artifactType: 'website',
    externalPluginContext: { id: 'outro-plugin' },
  }), /PLUGIN_CONTRACT_REJECTED/);
});
