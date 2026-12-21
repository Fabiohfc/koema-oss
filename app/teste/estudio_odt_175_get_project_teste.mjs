import test, { after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

const fixtures = [];

describe('OD175 · get_project', () => {

  function fixture({ metadata = {}, files = [] } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od175-'));
    const root = path.join(dir, 'project');
    fs.mkdirSync(root);
    for (const file of files) {
      const target = path.join(root, file.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.content || '');
    }
    const project = {
      id: 'p1', nome: 'Demo', kind: 'prototype', metadata,
    };
    const estudio = {
      listarProjetos: () => ({ projetos: [project] }),
      obter: id => ({
        projeto: { ...project, id },
        arquivos: files.map(file => file.path),
        fase: 'producao',
        sessao: 's1',
      }),
    };
    const mcp = criarMcpEstudio({ estudio, raizProjetos: () => root });
    fixtures.push({ dir, mcp });
    return { dir, root, mcp };
  }

  test('get_project returns the resolved project directory and metadata', async () => {
    const { root, mcp } = fixture({
      metadata: { kind: 'prototype', entryFile: 'index.html' },
      files: [{ path: 'index.html', content: '<h1>Demo</h1>' }],
    });
    const result = await mcp.chamar('get_project', { project: 'p1' });
    assert.equal(result.resolvedDir, root);
    assert.equal(result.name, 'Demo');
    assert.equal(result.entryFile, 'index.html');
    assert.equal(result.kind, 'prototype');
    assert.equal(result.fase, 'producao');
  });

  test('get_project prefers metadata.entryFile', async () => {
    const { mcp } = fixture({
      metadata: { entryFile: 'home.html' },
      files: [{ path: 'index.html' }, { path: 'home.html' }],
    });
    const result = await mcp.chamar('get_project', { id: 'p1' });
    assert.equal(result.entryFile, 'home.html');
  });

  test('get_project omits entryFile when no HTML entry exists', async () => {
    const { mcp } = fixture({ files: [{ path: 'styles.css' }] });
    const result = await mcp.chamar('get_project', { id: 'p1' });
    assert.equal(result.entryFile, null);
  });

  test('get_project falls back to index.html when metadata has no entry', async () => {
    const { mcp } = fixture({
      files: [{ path: 'index.html' }, { path: 'styles.css' }],
    });
    const result = await mcp.chamar('get_project', { id: 'p1' });
    assert.equal(result.entryFile, 'index.html');
  });

  test('get_project falls back to the only root HTML file', async () => {
    const { mcp } = fixture({
      files: [{ path: 'deck.html' }, { path: 'styles.css' }],
    });
    const result = await mcp.chamar('get_project', { id: 'p1' });
    assert.equal(result.entryFile, 'deck.html');
  });

  test('get_project does not guess between multiple root HTML files', async () => {
    const { mcp } = fixture({
      files: [{ path: 'a.html' }, { path: 'b.html' }],
    });
    const result = await mcp.chamar('get_project', { id: 'p1' });
    assert.equal(result.entryFile, null);
  });

  test('get_project resolves a project by its workspace-visible name', async () => {
    const { mcp } = fixture({
      metadata: { entryFile: 'index.html' },
      files: [{ path: 'index.html' }],
    });
    const result = await mcp.chamar('get_project', { project: 'Demo' });
    assert.equal(result.id, 'p1');
    assert.equal(result.name, 'Demo');
  });

  test.skip(
    'get_project OD studioUrl — motivo: OpenDesign web/conversas não existem; Estúdio usa app/src/v2/criar/Estudio.tsx',
    () => {},
  );
  test.skip(
    'get_project OD workspace headers — motivo: Koema usa o registro local; autenticação workspace é própria do daemon OD',
    () => {},
  );
});

after(() => {
  for (const fixture of fixtures) {
    fixture.mcp.fechar();
    fs.rmSync(fixture.dir, { recursive: true, force: true });
  }
});
