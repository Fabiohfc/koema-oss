// OD215 · porta de apps/daemon/tests/memory-connectors.test.ts (16 casos).
// Mesmas entradas e expectativas; muda só a infraestrutura:
// - dataDir do OD → diretório de perfil temporário do Estúdio (criarMemoriaEstudio);
// - writeMemoryConfig/readMemoryEntry/listExtractions → salvarConfiguracao/lerEntrada/listarExtracoes;
// - globalThis.fetch mockado → `fetch` injetado; process.env mutado → `env` injetado;
// - vi.fn/expect.objectContaining → gravador simples + assert.partialDeepStrictEqual.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMemoriaEstudio } from '../servidor/estudio/od/memoria.mjs';
import { defineConnectorTool } from '../servidor/estudio/od/memoria-conectores.mjs';

const contem = (actual, expected) => assert.partialDeepStrictEqual(actual, expected);

function gravador(impl) {
  const fn = async (...args) => {
    fn.calls.push(args);
    return impl(...args);
  };
  fn.calls = [];
  return fn;
}

function respostaJson(body) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

function fetchComEntradas(entries) {
  return gravador(async () => respostaJson({
    choices: [{ message: { content: JSON.stringify({ entries }) } }],
  }));
}

const notionDefinition = {
  id: 'notion',
  name: 'Notion',
  provider: 'composio',
  category: 'Productivity',
  description: 'Search and read Notion pages.',
  authentication: 'composio',
  tools: [
    defineConnectorTool({
      name: 'notion.notion_search',
      providerToolId: 'NOTION_SEARCH',
      title: 'Search Notion',
      description: 'Search Notion pages and databases.',
      inputSchemaJson: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
        additionalProperties: false,
      },
      outputSchemaJson: { type: 'object', additionalProperties: true },
      requiredScopes: ['read'],
      curation: {
        useCases: ['personal_daily_digest'],
        reason: 'Searches the workspace for personal context.',
      },
    }),
  ],
  allowedToolNames: ['notion.notion_search'],
  curatedToolNames: ['notion.notion_search'],
  minimumApproval: 'auto',
};

function servicoBase(definition) {
  return {
    listFastDefinitions: () => [definition],
    listConnectorStatuses: () => ({ notion: { status: 'connected', accountLabel: 'Product wiki' } }),
    getStatus: () => ({ status: 'connected', accountLabel: 'Product wiki' }),
  };
}

function createNotionService(executeCalls = []) {
  return {
    ...servicoBase(notionDefinition),
    execute: async (request) => {
      executeCalls.push(request);
      return {
        ok: true,
        connectorId: request.connectorId,
        accountLabel: 'Product wiki',
        toolName: request.toolName,
        safety: notionDefinition.tools[0].safety,
        outputSummary: 'Found OpenDesign design memory notes in Notion.',
        output: {
          pages: [
            {
              title: 'OpenDesign memory plan',
              text: 'OpenDesign connector memory should collect design preferences, UI decisions, '
                + 'and visual references from Notion.',
            },
          ],
        },
      };
    },
  };
}

function resposta(request, safety, outputSummary, output) {
  return {
    ok: true,
    connectorId: request.connectorId,
    accountLabel: 'Product wiki',
    toolName: request.toolName,
    safety,
    outputSummary,
    output,
  };
}

describe('OD215 · suggestMemoryFromConnectors / extractMemoryFromConnectors (connector memory extraction)', () => {
  let dataDir;
  let memoria;
  let fetchFake;

  const sugerir = (opcoes) => memoria.sugerirDeConectores(dataDir, {
    projectsRoot: process.cwd(),
    projectRoot: process.cwd(),
    connectorIds: ['notion'],
    fetch: fetchFake,
    env: {},
    ...opcoes,
  });

  beforeEach(() => {
    dataDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'od215-')));
    memoria = criarMemoriaEstudio();
    fetchFake = fetchComEntradas([
      {
        type: 'project',
        name: 'OpenDesign design memory',
        description: 'Connector memories should stay design-related',
        body: 'OpenDesign connector memories should focus on design preferences, UI decisions, '
          + 'and visual references rather than generic app activity.',
      },
    ]);
    memoria.salvarConfiguracao(dataDir, {
      extraction: { provider: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' },
    });
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('reads connected app context and returns reviewable memory suggestions', async () => {
    const executeCalls = [];
    const service = createNotionService(executeCalls);

    const result = await sugerir({ service });

    assert.equal(result.attemptedLLM, true);
    assert.equal(result.suggestions.length, 1);
    contem(result.suggestions[0], {
      id: 'project_opendesign_design_memory_1',
      type: 'project',
      name: 'OpenDesign design memory',
      source: { kind: 'connector', connectorId: 'notion', connectorName: 'Notion' },
    });
    assert.equal(executeCalls.length, 1);
    contem(executeCalls[0], { connectorId: 'notion', toolName: 'notion.notion_search' });
    assert.equal(typeof executeCalls[0].input.query, 'string');
    assert.equal(memoria.lerEntrada(dataDir, 'project_opendesign_design_memory'), null);
    contem(memoria.listarExtracoes(dataDir)[0], { kind: 'connector', phase: 'success', writtenCount: 0 });
  });

  test('tries additional connector queries when the first read is empty', async () => {
    const executeCalls = [];
    const service = {
      ...createNotionService(executeCalls),
      execute: async (request) => {
        executeCalls.push(request);
        if (executeCalls.length === 1) {
          return resposta(request, notionDefinition.tools[0].safety, 'No results', { pages: [] });
        }
        return resposta(request, notionDefinition.tools[0].safety, 'Found project notes.', {
          pages: [
            {
              title: 'Memory project',
              text: 'OpenDesign should summarize connector findings when no durable memory is obvious.',
            },
          ],
        });
      },
    };

    const result = await sugerir({ service });

    assert.ok(executeCalls.length > 1);
    assert.equal(executeCalls[0].input.query, '设计思路 设计偏好 UI UX 视觉风格 品牌 logo 设计系统 OpenDesign');
    assert.equal(executeCalls[1].input.query, '设计思路');
    assert.equal(result.connectors.length, 1);
    contem(result.connectors[0], { status: 'succeeded', summary: 'Found project notes.' });
    assert.equal(result.suggestions.length, 1);
  });

  test('continues past readable but off-topic results to find Chinese design notes', async () => {
    const executeCalls = [];
    const service = {
      ...createNotionService(executeCalls),
      execute: async (request) => {
        executeCalls.push(request);
        if (executeCalls.length === 1) {
          return resposta(request, notionDefinition.tools[0].safety, 'Found 2 readable items from Notion: clipping, sticker.', {
            pages: [
              { title: 'clipping', text: 'Saved shopping snippets and unrelated web clips.' },
              { title: 'sticker', text: 'Sticker collection notes for personal errands.' },
            ],
          });
        }
        return resposta(request, notionDefinition.tools[0].safety, 'Found Chinese design notes.', {
          pages: [{ title: '设计思路', text: 'comfyui 用黑色 logo，整体视觉偏深色主题。' }],
        });
      },
    };

    const result = await sugerir({ service });

    assert.ok(executeCalls.length > 1);
    assert.ok(executeCalls.map((call) => call.input.query).includes('设计思路'));
    assert.equal(result.connectors.length, 1);
    contem(result.connectors[0], { status: 'succeeded', summary: 'Found Chinese design notes.' });
    assert.equal(result.attemptedLLM, true);
    assert.equal(result.suggestions.length, 1);
  });

  test('uses the Notion empty-query fallback when specific title searches miss', async () => {
    const searchPagesTool = defineConnectorTool({
      name: 'notion.notion_search_notion_page',
      providerToolId: 'NOTION_SEARCH_NOTION_PAGE',
      title: 'Search Notion pages and databases',
      description: 'Searches Notion pages and databases by title. If a specific title search misses, '
        + 'try an empty query to list all accessible items and filter client-side.',
      inputSchemaJson: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            default: '',
            description: 'Text to search for in page titles. Try an empty query as a fallback.',
          },
          page_size: { type: 'integer' },
          timestamp: { type: 'string' },
          direction: { type: 'string' },
          filter_value: { type: 'string' },
          filter_property: { type: 'string' },
        },
        additionalProperties: false,
      },
      outputSchemaJson: { type: 'object', additionalProperties: true },
      requiredScopes: ['read'],
      curation: {
        useCases: ['personal_daily_digest'],
        reason: 'Searches the workspace for personal context.',
      },
    });
    const definition = {
      ...notionDefinition,
      tools: [searchPagesTool],
      allowedToolNames: [searchPagesTool.name],
      curatedToolNames: [searchPagesTool.name],
    };
    const executeCalls = [];
    const service = {
      ...servicoBase(definition),
      execute: async (request) => {
        executeCalls.push(request);
        const query = request.input.query ?? '';
        if (query !== '') {
          return resposta(request, searchPagesTool.safety, 'Found 2 readable items from Notion: clipping, sticker.', {
            pages: [
              { title: 'clipping', text: 'Saved shopping snippets and unrelated web clips.' },
              { title: 'sticker', text: 'Sticker collection notes for personal errands.' },
            ],
          });
        }
        return resposta(request, searchPagesTool.safety, 'Listed accessible Notion pages.', {
          pages: [
            { title: 'clipping', text: 'Saved shopping snippets.' },
            { title: '设计思路', text: 'comfyui 用黑色 logo，整体视觉偏深色主题。' },
          ],
        });
      },
    };

    const result = await sugerir({ service });

    const emptyFallbackCall = executeCalls.find((call) => call.input.query === '');
    assert.ok(emptyFallbackCall);
    contem(emptyFallbackCall.input, {
      query: '',
      page_size: 25,
      timestamp: 'last_edited_time',
      direction: 'descending',
      filter_value: 'page',
      filter_property: 'object',
    });
    assert.equal(result.connectors.length, 1);
    contem(result.connectors[0], { status: 'succeeded', summary: 'Listed accessible Notion pages.' });
    assert.equal(result.suggestions.length, 1);
  });

  test('opens relevant Notion pages after search so page body reaches the memory model', async () => {
    const pageId = '21a58690-0954-80a9-8ab6-ea4c93f87da2';
    const searchPagesTool = defineConnectorTool({
      name: 'notion.notion_search_notion_page',
      providerToolId: 'NOTION_SEARCH_NOTION_PAGE',
      title: 'Search Notion pages and databases',
      description: 'Searches Notion pages and databases by title.',
      inputSchemaJson: {
        type: 'object',
        properties: {
          query: { type: 'string', default: '' },
          page_size: { type: 'integer' },
          timestamp: { type: 'string' },
          direction: { type: 'string' },
          filter_value: { type: 'string' },
          filter_property: { type: 'string' },
        },
        additionalProperties: false,
      },
      outputSchemaJson: { type: 'object', additionalProperties: true },
      requiredScopes: ['read'],
      curation: {
        useCases: ['personal_daily_digest'],
        reason: 'Searches the workspace for memory context.',
      },
    });
    const getPageMarkdownTool = defineConnectorTool({
      name: 'notion.notion_get_page_markdown',
      providerToolId: 'NOTION_GET_PAGE_MARKDOWN',
      title: 'Get page markdown',
      description: 'Retrieve a Notion page full content rendered as markdown.',
      inputSchemaJson: {
        type: 'object',
        properties: {
          page_id: { type: 'string' },
          include_transcript: { type: 'boolean' },
        },
        required: ['page_id'],
        additionalProperties: false,
      },
      outputSchemaJson: { type: 'object', additionalProperties: true },
      requiredScopes: ['read'],
    });
    const definition = {
      ...notionDefinition,
      tools: [searchPagesTool, getPageMarkdownTool],
      allowedToolNames: [searchPagesTool.name, getPageMarkdownTool.name],
      curatedToolNames: [searchPagesTool.name],
    };
    const executeCalls = [];
    const service = {
      ...servicoBase(definition),
      execute: async (request) => {
        executeCalls.push(request);
        if (request.toolName === getPageMarkdownTool.name) {
          return resposta(request, getPageMarkdownTool.safety, 'Fetched page markdown.', {
            markdown: '设计思路\n\ncomfyui 用黑色 logo，整体视觉偏深色主题，信息密度可以更高。',
          });
        }
        return resposta(request, searchPagesTool.safety, 'Found 25 readable items from Notion: clipping.', {
          results: [
            {
              object: 'page',
              id: pageId,
              url: `https://www.notion.so/${pageId.replaceAll('-', '')}`,
              properties: { Name: { title: [{ plain_text: '设计思路' }] } },
            },
          ],
        });
      },
    };

    const result = await sugerir({ service });

    assert.equal(executeCalls.length, 2);
    contem(executeCalls[0], { toolName: searchPagesTool.name });
    contem(executeCalls[1], {
      toolName: getPageMarkdownTool.name,
      input: { page_id: pageId, include_transcript: false },
    });
    assert.equal(result.connectors.length, 1);
    assert.equal(result.connectors[0].status, 'succeeded');
    assert.ok(result.connectors[0].summary.includes('Read page content: 设计思路'));
    const [, init] = fetchFake.calls[0];
    const requestBody = JSON.parse(String(init?.body));
    assert.ok(requestBody.messages[1].content.includes('comfyui 用黑色 logo'));
    assert.equal(result.suggestions.length, 1);
  });

  test('tries another search tool when the first tool only finds off-topic pages', async () => {
    const titleSearchTool = defineConnectorTool({
      name: 'notion.notion_search_notion_page',
      providerToolId: 'NOTION_SEARCH_NOTION_PAGE',
      title: 'Search Notion pages and databases',
      description: 'Searches Notion pages and databases by title. If a specific title search misses, '
        + 'try an empty query to list all accessible items.',
      inputSchemaJson: {
        type: 'object',
        properties: {
          query: { type: 'string', default: '' },
          page_size: { type: 'integer' },
        },
        additionalProperties: false,
      },
      outputSchemaJson: { type: 'object', additionalProperties: true },
      requiredScopes: ['read'],
      curation: { useCases: ['personal_daily_digest'] },
    });
    const broadSearchTool = defineConnectorTool({
      name: 'notion.notion_search',
      providerToolId: 'NOTION_SEARCH',
      title: 'Search Notion',
      description: 'Search Notion pages and databases.',
      inputSchemaJson: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
        additionalProperties: false,
      },
      outputSchemaJson: { type: 'object', additionalProperties: true },
      requiredScopes: ['read'],
      curation: { useCases: ['personal_daily_digest'] },
    });
    const definition = {
      ...notionDefinition,
      tools: [titleSearchTool, broadSearchTool],
      allowedToolNames: [titleSearchTool.name, broadSearchTool.name],
      curatedToolNames: [titleSearchTool.name, broadSearchTool.name],
    };
    const executeCalls = [];
    const service = {
      ...servicoBase(definition),
      execute: async (request) => {
        executeCalls.push(request);
        if (request.toolName === titleSearchTool.name) {
          return resposta(request, titleSearchTool.safety, 'Found 5 readable items from Notion: clipping.', {
            pages: [{ title: 'clipping', text: 'Saved shopping snippets.' }],
          });
        }
        return resposta(request, broadSearchTool.safety, 'Found design thinking note.', {
          pages: [{ title: '设计思路', text: 'comfyui 用黑色 logo，整体视觉偏深色主题。' }],
        });
      },
    };

    const result = await sugerir({ service });

    assert.equal(executeCalls.some((call) => call.toolName === broadSearchTool.name), true);
    assert.equal(result.connectors.length, 1);
    contem(result.connectors[0], {
      status: 'succeeded',
      toolName: broadSearchTool.name,
      summary: 'Found design thinking note.',
    });
    assert.equal(result.suggestions.length, 1);
  });

  test('tries the next connector tool when a provider tool id is missing', async () => {
    const fallbackTool = defineConnectorTool({
      name: 'notion.notion_search_notion_page',
      providerToolId: 'NOTION_SEARCH_NOTION_PAGE',
      title: 'Search Notion pages and databases',
      description: 'Search Notion pages and databases.',
      inputSchemaJson: {
        type: 'object',
        properties: { query: { type: 'string' } },
        additionalProperties: false,
      },
      outputSchemaJson: { type: 'object', additionalProperties: true },
      requiredScopes: ['read'],
    });
    const definition = {
      ...notionDefinition,
      tools: [...notionDefinition.tools, fallbackTool],
      allowedToolNames: ['notion.notion_search', 'notion.notion_search_notion_page'],
    };
    const executeCalls = [];
    const service = {
      ...servicoBase(definition),
      execute: async (request) => {
        executeCalls.push(request);
        if (request.toolName === 'notion.notion_search') {
          throw new Error('Tool NOTION_SEARCH not found');
        }
        return resposta(request, fallbackTool.safety, 'Found Notion pages from the current search API.', {
          pages: [
            {
              title: 'Memory source notes',
              text: 'OpenDesign should read the currently available Notion search tool.',
            },
          ],
        });
      },
    };

    const result = await sugerir({ service });

    assert.deepEqual(executeCalls.map((call) => call.toolName), [
      'notion.notion_search',
      'notion.notion_search_notion_page',
    ]);
    assert.equal(result.attemptedLLM, true);
    assert.equal(result.connectors.length, 1);
    contem(result.connectors[0], {
      status: 'succeeded',
      toolName: 'notion.notion_search_notion_page',
      summary: 'Found Notion pages from the current search API.',
    });
  });

  test('does not invent suggestions when the model finds no design memory', async () => {
    fetchFake = fetchComEntradas([]);
    const service = createNotionService();

    const result = await sugerir({ service });

    assert.equal(result.attemptedLLM, true);
    assert.deepEqual(result.suggestions, []);
  });

  test('keeps derived read summaries out of suggested memories', async () => {
    fetchFake = fetchComEntradas([]);
    const service = {
      ...createNotionService(),
      execute: async (request) => resposta(request, notionDefinition.tools[0].safety, 'notion.notion_search', {
        pages: [
          {
            title: 'Memory source notes',
            text: 'OpenDesign should summarize connector findings before saving them as memory.',
          },
        ],
      }),
    };

    const result = await sugerir({ service });

    assert.equal(result.connectors.length, 1);
    contem(result.connectors[0], {
      status: 'succeeded',
      summary: 'Found 1 readable item from Notion: Memory source notes.',
    });
    assert.deepEqual(result.suggestions, []);
  });

  test('filters connector meta copy even when the model returns it', async () => {
    fetchFake = fetchComEntradas([
      {
        type: 'reference',
        name: 'GitHub context summary',
        description: 'Summary from GitHub',
        body: 'OpenDesign read GitHub via List notifications. Summary: Found 5 readable items from GitHub. '
          + 'Save this if it should be reused as context in future chats.',
      },
      {
        type: 'feedback',
        name: 'UI density preference',
        description: 'The user prefers denser design interfaces',
        body: 'The user prefers OpenDesign UI to use higher information density with clear hierarchy '
          + 'instead of spacious marketing-style cards.',
      },
    ]);

    const result = await sugerir({ service: createNotionService() });

    assert.equal(result.suggestions.length, 1);
    contem(result.suggestions[0], { type: 'feedback', name: 'UI density preference' });
    assert.ok(result.suggestions[0].body.includes('higher information density'));
  });

  const casosLocalCli = [
    {
      titulo: 'uses the current Local CLI for same-as-chat connector suggestions',
      agentId: 'claude',
      model: 'default',
      entry: {
        type: 'feedback',
        name: 'Design memory source',
        description: 'Connector memory should use Claude Code',
        body: 'OpenDesign connector memory extraction should use the same Claude Code Local CLI selected '
          + 'for chat when the memory model is set to same as chat.',
      },
      provider: { kind: 'anthropic', model: 'default', credentialSource: 'chat-cli' },
    },
    {
      titulo: 'uses OpenCode Local CLI for same-as-chat connector suggestions',
      agentId: 'opencode',
      model: 'openai/gpt-5',
      entry: {
        type: 'project',
        name: 'OpenCode design memory',
        description: 'Connector memory should use OpenCode',
        body: 'OpenDesign connector memory extraction should use the same OpenCode Local CLI selected '
          + 'for chat instead of falling back to an OpenAI API key.',
      },
      provider: { kind: 'openai', model: 'openai/gpt-5', credentialSource: 'chat-cli' },
    },
    {
      titulo: 'uses Codex Local CLI for same-as-chat connector suggestions',
      agentId: 'codex',
      model: 'gpt-5',
      entry: {
        type: 'project',
        name: 'Codex design memory',
        description: 'Connector memory should use Codex',
        body: 'OpenDesign connector memory extraction should use the same Codex Local CLI selected '
          + 'for chat instead of falling back to an OpenAI API key.',
      },
      provider: { kind: 'openai', model: 'gpt-5', credentialSource: 'chat-cli' },
    },
  ];

  for (const caso of casosLocalCli) {
    test(caso.titulo, async () => {
      memoria.salvarConfiguracao(dataDir, { extraction: null });
      const localCliRunner = gravador(async () => JSON.stringify({ entries: [caso.entry] }));

      const result = await sugerir({
        chatAgentId: caso.agentId,
        chatModel: caso.model,
        service: createNotionService(),
        localCliRunner,
      });

      assert.equal(fetchFake.calls.length, 0);
      assert.equal(localCliRunner.calls.length, 1);
      contem(localCliRunner.calls[0][0], {
        agentId: caso.agentId,
        model: caso.model,
        projectRoot: process.cwd(),
        dataDir,
      });
      assert.equal(result.suggestions.length, 1);
      contem(result.suggestions[0], { type: caso.entry.type, name: caso.entry.name });
      contem(memoria.listarExtracoes(dataDir)[0], {
        kind: 'connector',
        phase: 'success',
        provider: caso.provider,
      });
    });
  }

  function cliFalso(prefixo, nomeBin, script) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
    const binPath = path.join(tempDir, nomeBin);
    fs.writeFileSync(binPath, script, 'utf8');
    fs.chmodSync(binPath, 0o755);
    return { tempDir, capturePath: path.join(tempDir, 'capture.json') };
  }

  test('runs Codex Local CLI through JSON event stream with stdin prompt', async () => {
    memoria.salvarConfiguracao(dataDir, { extraction: null });
    const { tempDir, capturePath } = cliFalso('od-codex-memory-', 'codex', `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const stdin = fs.readFileSync(0, 'utf8');
fs.writeFileSync(process.env.OD_MEMORY_CODEX_ARGS_OUT, JSON.stringify({ args, stdin }));
process.stdout.write(JSON.stringify({
  type: 'item.completed',
  item: {
    type: 'agent_message',
    text: JSON.stringify({
      entries: [{
        type: 'project',
        name: 'Codex stdin prompt',
        description: 'Codex memory used stdin',
        body: 'OpenDesign connector memory extraction should pass the compacted prompt to Codex stdin and parse the JSON event stream response.'
      }]
    })
  }
}) + '\\n');
`);
    try {
      const result = await sugerir({
        chatAgentId: 'codex',
        chatModel: 'gpt-5',
        service: createNotionService(),
        env: {
          ...process.env,
          PATH: `${tempDir}${path.delimiter}${process.env.PATH ?? ''}`,
          OD_MEMORY_CODEX_ARGS_OUT: capturePath,
        },
      });

      assert.equal(fetchFake.calls.length, 0);
      assert.equal(result.suggestions.length, 1);
      contem(result.suggestions[0], { type: 'project', name: 'Codex stdin prompt' });

      const captured = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
      for (const arg of ['exec', '--json', '--skip-git-repo-check', '-C', process.cwd(), '--model', 'gpt-5']) {
        assert.ok(captured.args.includes(arg), `faltou ${arg}`);
      }
      assert.ok(captured.stdin.includes('You are a design-memory extractor'));
      assert.ok(captured.stdin.includes('OpenDesign connector memory should collect design preferences'));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('runs OpenCode Local CLI memory extraction with the prompt on stdin', async () => {
    memoria.salvarConfiguracao(dataDir, { extraction: null });
    // Modela o parser real de `opencode run`: `-f, --file` engole todo token seguinte
    // que não é flag; o formato suportado é `run` puro com o prompt no stdin.
    const { tempDir, capturePath } = cliFalso('od-opencode-memory-', 'opencode-cli', `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const stdin = fs.readFileSync(0, 'utf8');
const files = [];
const fileFlag = args.findIndex((a) => a === '--file' || a === '-f');
if (fileFlag >= 0) {
  for (let i = fileFlag + 1; i < args.length; i += 1) {
    if (args[i].startsWith('-')) break;
    files.push(args[i]);
  }
}
fs.writeFileSync(process.env.OD_MEMORY_OPENCODE_ARGS_OUT, JSON.stringify({ args, stdin, files }));
for (const f of files) {
  if (!fs.existsSync(f)) {
    process.stderr.write('Error: File not found: ' + f + '\\n');
    process.exit(1);
  }
}
process.stdout.write(JSON.stringify({
  type: 'text',
  part: {
    type: 'text',
    text: JSON.stringify({
      entries: [{
        type: 'project',
        name: 'OpenCode stdin prompt',
        description: 'OpenCode memory used stdin',
        body: 'OpenDesign connector memory extraction should pass the compacted prompt to OpenCode on stdin and parse the JSON event stream response.'
      }]
    })
  }
}) + '\\n');
`);
    try {
      const result = await sugerir({
        chatAgentId: 'opencode',
        chatModel: 'openai/gpt-5',
        service: createNotionService(),
        env: {
          ...process.env,
          PATH: `${tempDir}${path.delimiter}${process.env.PATH ?? ''}`,
          OD_MEMORY_OPENCODE_ARGS_OUT: capturePath,
        },
      });

      assert.equal(fetchFake.calls.length, 0);
      assert.equal(result.suggestions.length, 1);
      contem(result.suggestions[0], { type: 'project', name: 'OpenCode stdin prompt' });

      const captured = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
      for (const arg of ['run', '--format', 'json', 'openai/gpt-5']) {
        assert.ok(captured.args.includes(arg), `faltou ${arg}`);
      }
      assert.ok(!captured.args.includes('--file'));
      assert.ok(!captured.args.includes('-f'));
      assert.deepEqual(captured.files, []);
      assert.ok(captured.stdin.includes('You are a design-memory extractor'));
      assert.ok(captured.stdin.includes('OpenDesign connector memory should collect design preferences'));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('reads connected app context and saves connector-sourced memory', async () => {
    const executeCalls = [];
    const service = createNotionService(executeCalls);

    const result = await memoria.extrairDeConectores(dataDir, {
      projectsRoot: process.cwd(),
      projectRoot: process.cwd(),
      connectorIds: ['notion'],
      service,
      fetch: fetchFake,
      env: {},
    });

    assert.equal(result.attemptedLLM, true);
    assert.equal(result.connectors.length, 1);
    contem(result.connectors[0], {
      connectorId: 'notion',
      connectorName: 'Notion',
      accountLabel: 'Product wiki',
      status: 'succeeded',
      toolName: 'notion.notion_search',
    });
    assert.equal(executeCalls.length, 1);
    contem(executeCalls[0], { connectorId: 'notion', toolName: 'notion.notion_search' });
    assert.equal(typeof executeCalls[0].input.query, 'string');
    assert.equal(result.changed.length, 1);
    contem(result.changed[0], {
      id: 'project_opendesign_design_memory',
      type: 'project',
      name: 'OpenDesign design memory',
    });

    const stored = memoria.lerEntrada(dataDir, 'project_opendesign_design_memory');
    assert.ok(stored?.body.includes('design preferences'));
    contem(memoria.listarExtracoes(dataDir)[0], { kind: 'connector', phase: 'success', writtenCount: 1 });
  });
});
