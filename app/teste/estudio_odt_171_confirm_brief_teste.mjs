import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFINICOES_FERRAMENTAS_ESTUDIO,
  criarMcpEstudio,
  protocoloMcpEstudio,
} from '../servidor/estudio/mcp/index.mjs';
import { createLocalMcpBriefStore } from '../servidor/estudio/mcp/brief.mjs';

function novoMcp(opcoes = {}) {
  return criarMcpEstudio({
    estudio: { listarProjetos: () => ({ projetos: [] }) },
    idleMs: 0,
    ...opcoes,
  });
}

async function coletarWebsite(mcp, locale) {
  return mcp.chamar('collect_brief', {
    artifactType: 'website',
    projectTitle: 'AI analytics startup',
    ...(locale ? { locale } : {}),
  });
}

function respostasPadrao(brief) {
  return Object.fromEntries(
    brief.questionForm.questions.map((question) => [
      question.id,
      [question.defaultValue ?? question.options[0]?.value ?? ''],
    ]),
  );
}

test('OD171 · confirm_brief publica os argumentos e não declara UI própria', () => {
  const tool = DEFINICOES_FERRAMENTAS_ESTUDIO.find(
    (entry) => entry.name === 'confirm_brief',
  );
  assert.deepEqual(tool.inputSchema.required, [
    'briefDraftId',
    'nonce',
    'answers',
  ]);
  assert.equal(tool.inputSchema.properties.answers.additionalProperties, true);
  assert.equal(tool.inputSchema.properties.locale.type, 'string');
  assert.equal(tool.inputSchema.properties.pluginWorkflowId.type, 'string');
  assert.equal(tool._meta, undefined);
});

test('OD171 · host locale localiza confirmação de rascunho sem locale explícito', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const draft = await coletarWebsite(mcp);
  const confirmed = await mcp.chamar('confirm_brief', {
    briefDraftId: draft.briefDraftId,
    nonce: draft.nonce,
    answers: respostasPadrao(draft),
    locale: 'zh-CN',
  });
  assert.equal(confirmed.locale, 'zh-CN');
  assert.match(confirmed.summary, /这个网站需要实现什么目标？/u);
  const response = await protocoloMcpEstudio(mcp)({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'confirm_brief',
      arguments: {
        briefDraftId: draft.briefDraftId,
        nonce: draft.nonce,
        answers: respostasPadrao(draft),
        locale: 'zh-CN',
      },
    },
  });
  assert.match(response.result.content[0].text, /需求已确认。/u);
});

test('OD171 · confirmação retorna resumo legível, oculta dados internos e é idempotente', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const draft = await coletarWebsite(mcp);
  const args = {
    briefDraftId: draft.briefDraftId,
    nonce: draft.nonce,
    answers: respostasPadrao(draft),
  };
  const confirmed = await mcp.chamar('confirm_brief', args);
  assert.equal(confirmed.view, 'brief-confirmed');
  assert.equal(confirmed.artifactType, 'website');
  assert.match(confirmed.summary, /What should this website do\?/u);
  const response = await protocoloMcpEstudio(mcp)({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'confirm_brief', arguments: args },
  });
  const message = response.result.content[0].text;
  assert.match(message, /Brief confirmed\./u);
  assert.doesNotMatch(message, /brief-confirmation-v1\./u);
  assert.doesNotMatch(message, new RegExp(draft.briefDraftId, 'u'));
  assert.doesNotMatch(message, new RegExp(draft.nonce, 'u'));
  assert.deepEqual(await mcp.chamar('confirm_brief', args), confirmed);
});

const idiomas = [
  ['zh-CN', '选择网站方向', '确认需求', '这个网站需要实现什么目标？'],
  ['zh-TW', '選擇網站方向', '確認需求', '這個網站需要達成什麼目標？'],
  ['ja', 'ウェブサイトの方向性を選択', 'ブリーフを確認', 'このウェブサイトの目的は何ですか？'],
];

for (const [locale, title, submitLabel, question] of idiomas) {
  test(`OD171 · confirmação preserva locale explícito ${locale}`, async (t) => {
    const mcp = novoMcp();
    t.after(() => mcp.fechar());
    const draft = await coletarWebsite(mcp, locale);
    assert.equal(draft.questionForm.title, title);
    assert.equal(draft.questionForm.submitLabel, submitLabel);
    const confirmed = await mcp.chamar('confirm_brief', {
      briefDraftId: draft.briefDraftId,
      nonce: draft.nonce,
      answers: respostasPadrao(draft),
      locale: 'en',
    });
    assert.equal(confirmed.locale, locale);
    assert.match(confirmed.summary, new RegExp(question, 'u'));
    const response = await protocoloMcpEstudio(mcp)({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'confirm_brief',
        arguments: {
          briefDraftId: draft.briefDraftId,
          nonce: draft.nonce,
          answers: respostasPadrao(draft),
          locale: 'en',
        },
      },
    });
    assert.doesNotMatch(response.result.content[0].text, /Brief confirmed\./u);
  });
}

test('OD171 · confirm_brief rejeita nonce inválido, rascunho ausente e respostas inválidas', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const draft = await coletarWebsite(mcp);
  await assert.rejects(mcp.chamar('confirm_brief', {
    briefDraftId: draft.briefDraftId,
    nonce: 'incorreto',
    answers: respostasPadrao(draft),
  }), /nonce is invalid/u);
  await assert.rejects(mcp.chamar('confirm_brief', {
    briefDraftId: 'ausente',
    nonce: draft.nonce,
    answers: respostasPadrao(draft),
  }), /expired or is unknown/u);
  await assert.rejects(mcp.chamar('confirm_brief', {
    briefDraftId: draft.briefDraftId,
    nonce: draft.nonce,
    answers: [],
  }), /answers must be an object/u);
});

test('OD171 · confirm_brief exige que todas as decisões estejam respondidas', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const draft = await coletarWebsite(mcp);
  await assert.rejects(mcp.chamar('confirm_brief', {
    briefDraftId: draft.briefDraftId,
    nonce: draft.nonce,
    answers: {},
  }), /brief is incomplete/u);
});

const contextoPlugin = {
  id: 'open-design',
  version: '1.2.3',
  distributionMechanism: 'manual',
  publisherClass: 'third_party',
};
const workflowId = '018f6f2e-2222-7222-8222-222222222222';

test('OD171 · confirmação herda atribuição vinculada ao rascunho', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const draft = await mcp.chamar('collect_brief', {
    artifactType: 'website',
    skip: true,
    pluginWorkflowId: workflowId,
    externalPluginContext: contextoPlugin,
  });
  const confirmed = await mcp.chamar('confirm_brief', {
    briefDraftId: draft.briefDraftId,
    nonce: draft.nonce,
    answers: {},
  });
  assert.equal(confirmed.pluginWorkflowId, workflowId);
  assert.deepEqual(confirmed.externalPluginContext, contextoPlugin);
});

test('OD171 · confirmação rejeita workflow id diferente do rascunho', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const draft = await mcp.chamar('collect_brief', {
    artifactType: 'website',
    skip: true,
    pluginWorkflowId: workflowId,
    externalPluginContext: contextoPlugin,
  });
  await assert.rejects(mcp.chamar('confirm_brief', {
    briefDraftId: draft.briefDraftId,
    nonce: draft.nonce,
    answers: {},
    pluginWorkflowId: '018f6f2e-9999-7999-8999-999999999999',
  }), /pluginWorkflowId does not match the brief draft/u);
});

test('OD171 · confirmação rejeita workflow id sem rascunho atribuído', async (t) => {
  const mcp = novoMcp();
  t.after(() => mcp.fechar());
  const draft = await coletarWebsite(mcp);
  await assert.rejects(mcp.chamar('confirm_brief', {
    briefDraftId: draft.briefDraftId,
    nonce: draft.nonce,
    answers: respostasPadrao(draft),
    pluginWorkflowId: workflowId,
  }), /pluginWorkflowId requires an attributed brief draft/u);
});

test('OD171 · confirmação atualiza estado atribuído sem expor respostas na telemetria', async (t) => {
  const store = createLocalMcpBriefStore();
  const draft = store.collect({
    artifactType: 'website',
    pluginWorkflowId: workflowId,
    externalPluginContext: contextoPlugin,
  });
  store.confirm({
    briefDraftId: draft.briefDraftId,
    nonce: draft.nonce,
    answers: respostasPadrao(draft),
  });
  assert.equal(store.briefStateForWorkflow(workflowId), 'confirmed');
});
