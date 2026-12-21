import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { executarCLI } from '../servidor/estudio/cli/index.mjs';

const roots = new Set();

async function makeFile(name, contents) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'koema-artifacts-cli-'));
  roots.add(root);
  const filePath = path.join(root, name);
  await fs.writeFile(filePath, contents);
  return filePath;
}

async function run(args, chamarMcp) {
  let stdout = '';
  let stderr = '';
  const exitCode = await executarCLI(['artifacts', ...args], {
    chamar: chamarMcp,
    stdout: { write: value => { stdout += value; } },
    stderr: { write: value => { stderr += value; } },
  });
  return { exitCode, stdout, stderr };
}

describe('OD193 · runArtifactsCli', () => {
  test('creates an artifact in an explicit project through the approval gate', async t => {
    t.after(async () => Promise.all([...roots].map(root => fs.rm(root, { recursive: true, force: true }))));
    const inputPath = await makeFile('deck.html', '<!doctype html><h1>Deck</h1>');
    let call;
    const result = await run([
      'create', '--project', 'project-1', '--name', 'deck.html', '--input', inputPath,
    ], async (...args) => { call = args; return { file: { name: 'deck.html' } }; });

    assert.equal(result.exitCode, 0);
    assert.deepEqual(call, ['create_artifact', {
      project: 'project-1',
      name: 'deck.html',
      content: '<!doctype html><h1>Deck</h1>',
      encoding: 'utf8',
    }]);
    assert.deepEqual(JSON.parse(result.stdout), { ok: true, file: { name: 'deck.html' } });
    assert.equal(result.stderr, '');
  });

  test('uses the active project when --project is omitted', async t => {
    t.after(async () => Promise.all([...roots].map(root => fs.rm(root, { recursive: true, force: true }))));
    const inputPath = await makeFile('index.html', '<!doctype html><h1>Active</h1>');
    let call;
    const result = await run(['create', '--name', 'index.html', '--input', inputPath],
      async (...args) => { call = args; return { usedActiveContext: { projectId: 'active-1' } }; });

    assert.equal(result.exitCode, 0);
    assert.deepEqual(call, ['create_artifact', {
      name: 'index.html',
      content: '<!doctype html><h1>Active</h1>',
      encoding: 'utf8',
    }]);
    assert.deepEqual(JSON.parse(result.stdout), {
      ok: true,
      usedActiveContext: { projectId: 'active-1' },
    });
  });

  test('sends the manifest file when provided', async t => {
    t.after(async () => Promise.all([...roots].map(root => fs.rm(root, { recursive: true, force: true }))));
    const inputPath = await makeFile('report.md', '# Report');
    const manifest = {
      kind: 'markdown-document',
      renderer: 'markdown',
      exports: ['md', 'html', 'pdf', 'zip'],
      title: 'Report',
    };
    const manifestPath = await makeFile('manifest.json', JSON.stringify(manifest));
    let call;
    const result = await run([
      'create', '--project', 'Demo', '--name', 'report.md', '--input', inputPath,
      '--manifest', manifestPath,
    ], async (...args) => { call = args; return {}; });

    assert.equal(result.exitCode, 0);
    assert.deepEqual(call[1].artifactManifest, manifest);
    assert.equal(call[1].content, '# Report');
    assert.equal(call[1].project, 'Demo');
  });

  test('surfaces rejection from artifact creation without writing to stdout', async t => {
    t.after(async () => Promise.all([...roots].map(root => fs.rm(root, { recursive: true, force: true }))));
    const inputPath = await makeFile('index.html', '<!doctype html>');
    const result = await run([
      'create', '--project', 'Demo', '--name', 'index.html', '--input', inputPath,
    ], async () => {
      const error = new Error('target already exists');
      error.status = 409;
      throw error;
    });

    assert.equal(result.exitCode, 1);
    assert.equal(result.stdout, '');
    assert.deepEqual(JSON.parse(result.stderr), {
      ok: false,
      status: 409,
      error: { message: 'target already exists' },
    });
  });
});
