import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od187-mcp-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const projeto = path.join(dir, 'p1');
fs.mkdirSync(projeto);

const estudio = {
  listarProjetos: () => ({ projetos: [] }),
};

test('OD187 · list_plugins maps to a slim agent-friendly shape pulled from manifest', async () => {
  const plugins = [
    {
      id: 'example-html-ppt-pitch-deck',
      title: 'Html Ppt Pitch Deck',
      sourceKind: 'bundled',
      fsPath: '/some/path',
      installedAt: 1234,
      manifest: {
        name: 'example-html-ppt-pitch-deck',
        title: 'HTML PPT Pitch Deck',
        description: 'Investor-ready 10-slide HTML pitch deck — gradient hero, big numbers, traction bar chart.',
        tags: ['deck', 'pitch'],
        od: { kind: 'scenario', taskKind: 'deck' },
      },
    },
  ];
  const mcp = criarMcpEstudio({
    estudio,
    raizProjetos: () => projeto,
    catalogos: { plugins: async () => ({ plugins }) },
  });

  const parsed = await mcp.chamar('list_plugins');
  assert.deepEqual(parsed.plugins, [
    {
      id: 'example-html-ppt-pitch-deck',
      title: 'HTML PPT Pitch Deck',
      description: 'Investor-ready 10-slide HTML pitch deck — gradient hero, big numbers, traction bar chart.',
      kind: 'deck',
      tags: ['deck', 'pitch'],
    },
  ]);
  assert.equal(Object.hasOwn(parsed.plugins[0], 'fsPath'), false);
  assert.equal(Object.hasOwn(parsed.plugins[0], 'sourceKind'), false);
  mcp.fechar();
});

test('OD187 · list_plugins applies OD fallbacks and returns an empty catalog when absent', async () => {
  const mcp = criarMcpEstudio({
    estudio,
    raizProjetos: () => projeto,
    catalogos: {
      plugins: [
        { id: 'fallback-title', title: 'Plugin title', manifest: { od: { kind: 'scenario' } } },
        { id: 'id-title', manifest: { description: 4, tags: 'not-an-array', od: { taskKind: 5 } } },
      ],
    },
  });

  assert.deepEqual(await mcp.chamar('list_plugins'), {
    plugins: [
      { id: 'fallback-title', title: 'Plugin title', kind: 'scenario' },
      { id: 'id-title', title: 'id-title' },
    ],
  });
  mcp.fechar();

  const vazio = criarMcpEstudio({ estudio, raizProjetos: () => projeto });
  assert.deepEqual(await vazio.chamar('list_plugins'), { plugins: [] });
  vazio.fechar();
});
