import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fetchArtifactFile, getArtifact } from '../servidor/estudio/mcp/get-artifact.mjs';

const PROJECT_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

function fixture() {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'od174-'));
  const root = path.join(parent, 'project');
  fs.mkdirSync(root);
  return {
    root,
    write(name, content) {
      const file = path.join(root, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    },
    close() {
      fs.rmSync(parent, { recursive: true, force: true });
    },
  };
}

function project(metadata = { entryFile: 'index.html' }) {
  return { id: PROJECT_ID, name: 'Test', metadata };
}

test('OD174 · caps at 200 files and marks a 250-file project truncated', async () => {
  const f = fixture();
  try {
    for (let index = 0; index < 250; index += 1) {
      f.write(`file${index}.css`, 'a {}');
    }
    const result = await getArtifact({
      root: f.root,
      project: project(),
      entry: 'file0.css',
      include: 'all',
      maxBytes: 10_000_000,
    });
    assert.equal(result.truncated, true);
    assert.equal(result.files.length, 200);
  } finally {
    f.close();
  }
});

test('OD174 · stops reading and marks truncated when the byte cap is reached', async () => {
  const f = fixture();
  try {
    for (let index = 0; index < 10; index += 1) f.write(`file${index}.css`, 'a'.repeat(200));
    const result = await getArtifact({
      root: f.root,
      project: project(),
      entry: 'file0.css',
      include: 'all',
      maxBytes: 400,
    });
    assert.equal(result.truncated, true);
    assert.ok(result.files.length < 10);
  } finally {
    f.close();
  }
});

test('OD174 · counts UTF-8 bytes rather than JavaScript string length', async () => {
  const f = fixture();
  try {
    f.write('first.css', '你好');
    f.write('second.css', '你好');
    const result = await getArtifact({
      root: f.root,
      project: project(),
      entry: 'first.css',
      include: 'all',
      maxBytes: 6,
    });
    assert.equal(result.files.length, 1);
    assert.equal(result.truncated, true);
  } finally {
    f.close();
  }
});

test('OD174 · reports failed dependency reads as a partial bundle', async () => {
  const f = fixture();
  try {
    f.write('index.html', '<link href="ok.css"><link href="broken.css">');
    f.write('ok.css', 'ok');
    f.write('broken.css', 'broken');
    const result = await getArtifact({
      root: f.root,
      project: project(),
      readFile(file) {
        if (file.endsWith('broken.css')) throw new Error('fixture read failure');
        return fs.readFileSync(file, 'utf8');
      },
    });
    assert.equal(result.skippedFileCount, 1);
    assert.equal(result.truncated, false);
  } finally {
    f.close();
  }
});

test('OD174 · rejects a file whose advertised size exceeds the remaining limit before reading',
  async () => {
    const f = fixture();
    try {
      f.write('styles.css', 'x'.repeat(10_000));
      let read = false;
      await assert.rejects(
        fetchArtifactFile(f.root, 'styles.css', 5_000, {
          readFile() {
            read = true;
            return 'x'.repeat(10_000);
          },
        }),
        /exceeds remaining limit/,
      );
      assert.equal(read, false);
    } finally {
      f.close();
    }
  });

test('OD174 · fetches a file when its size fits the remaining budget', async () => {
  const f = fixture();
  try {
    f.write('styles.css', 'x'.repeat(10_000));
    const file = await fetchArtifactFile(f.root, 'styles.css', 20_000);
    assert.equal(file.binary, false);
    assert.equal(file.content.length, 10_000);
  } finally {
    f.close();
  }
});

test('OD174 · marks a bundle truncated when a file pre-check exceeds the remaining budget', async () => {
  const f = fixture();
  try {
    for (let index = 0; index < 5; index += 1) f.write(`file${index}.css`, 'a'.repeat(250));
    const result = await getArtifact({
      root: f.root,
      project: project(),
      entry: 'file0.css',
      include: 'all',
      maxBytes: 400,
    });
    assert.equal(result.truncated, true);
    assert.equal(result.files.length, 1);
  } finally {
    f.close();
  }
});

test('OD174 · uses the active file ahead of metadata.entryFile', async () => {
  const f = fixture();
  try {
    f.write('landing.html', '<h1>Active artifact</h1>');
    f.write('index.html', '<h1>Metadata artifact</h1>');
    const active = {
      active: true,
      projectId: PROJECT_ID,
      projectName: 'Active Project',
      fileName: 'landing.html',
    };
    const result = await getArtifact({ root: f.root, project: project(), active, include: 'shallow' });
    assert.equal(result.entryFile, 'landing.html');
    assert.equal(result.files.length, 1);
    assert.deepEqual(result.usedActiveContext, {
      projectId: PROJECT_ID,
      projectName: 'Active Project',
      fileName: 'landing.html',
    });
  } finally {
    f.close();
  }
});

test('OD174 · falls back to metadata.entryFile when the active project has no active file', async () => {
  const f = fixture();
  try {
    f.write('index.html', '<h1>Metadata artifact</h1>');
    const result = await getArtifact({
      root: f.root,
      project: project(),
      active: { active: true, projectId: PROJECT_ID, projectName: 'Active Project' },
      include: 'shallow',
    });
    assert.equal(result.entryFile, 'index.html');
    assert.equal(result.usedActiveContext.fileName, null);
    assert.match(result.files[0].content, /Metadata artifact/);
  } finally {
    f.close();
  }
});

test('OD174 · does not stamp active context when project and entry are explicit', async () => {
  const f = fixture();
  try {
    f.write('explicit.html', '<h1>Explicit artifact</h1>');
    const result = await getArtifact({
      root: f.root,
      project: project(),
      entry: 'explicit.html',
      include: 'shallow',
    });
    assert.equal(result.entryFile, 'explicit.html');
    assert.equal(result.usedActiveContext, undefined);
    assert.match(result.files[0].content, /Explicit artifact/);
  } finally {
    f.close();
  }
});

test('OD174 · auto mode follows local HTML, CSS, and JS references while skipping remote refs',
  async () => {
    const f = fixture();
    try {
      f.write(
        'index.html',
        '<script src="app.js"></script><link href="styles.css">'
          + '<img src="https://cdn.example/image.png"><img srcset="hero.png 2x">',
      );
      f.write('app.js', "import './nested.js';");
      f.write('styles.css', "body { background: url('images/bg.png'); }");
      f.write('nested.js', 'export const ok = true;');
      f.write('hero.png', 'binary');
      f.write('images/bg.png', 'binary');

      const result = await getArtifact({ root: f.root, project: project() });
      assert.deepEqual(result.files.map((file) => file.name), [
        'index.html', 'app.js', 'styles.css', 'hero.png', 'nested.js', 'images/bg.png',
      ]);
      assert.equal(result.files.find((file) => file.name === 'hero.png').binary, true);
      assert.equal(result.skippedFileCount, 0);
    } finally {
      f.close();
    }
  });
