import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as ds from '../servidor/estudio/sistemas-od.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od052-'));

function zipEntries(buffer) {
  const entries = new Map();
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const size = buffer.readUInt32LE(offset + 18);
    const nameSize = buffer.readUInt16LE(offset + 26);
    const extraSize = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameSize + extraSize;
    const name = buffer.toString('utf8', nameStart, nameStart + nameSize);
    const data = buffer.subarray(dataStart, dataStart + size);
    assert.equal(method, 0);
    entries.set(name, data.toString('utf8'));
    offset = dataStart + size;
  }
  return entries;
}

test('OD052 · packs the file tree and generates a faithful SKILLS.md', () => {
  const root = tmp();
  try {
    const dir = path.join(root, 'marca-ensaio');
    fs.mkdirSync(path.join(dir, 'system'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'DESIGN.md'), [
      '# Marca de Ensaio',
      '',
      'Resumo sintético da identidade visual.',
      '',
      'Parágrafo adicional fora do resumo.',
      '> Category: Identidade Sintética',
      '> Surface: web',
      '',
      '## Paleta',
      '- Background: `#fafafa`',
      '- Border: `#dedede`',
      '- Foreground: `#202020`',
      '- Accent: `#d84a32`',
      '',
    ].join('\n'));
    fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({
      title: 'Marca de Ensaio',
      provenance: { sourceUrls: ['https://ensaio.example.test'] },
    }));
    fs.writeFileSync(path.join(dir, 'system', 'kit.html'), '<h1>Kit Sintético</h1>');

    const archive = ds.buildUserDesignSystemArchive(root, 'user:marca-ensaio');
    const entries = zipEntries(archive.buffer);
    const skills = entries.get('SKILLS.md');
    assert.equal(archive.title, 'Marca de Ensaio');
    assert.ok(entries.has('DESIGN.md'));
    assert.ok(entries.has('system/kit.html'));
    assert.ok(skills.includes('Resumo sintético da identidade visual.'));
    assert.ok(!skills.includes('Parágrafo adicional fora do resumo.'));
    assert.ok(skills.includes('Identidade Sintética'));
    assert.ok(skills.includes('https://ensaio.example.test'));
    assert.ok(skills.includes('#fafafa'));
    assert.ok(skills.includes('#dedede'));
    assert.ok(skills.includes('#202020'));
    assert.ok(skills.includes('#d84a32'));
    assert.ok(!entries.has('metadata.json'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD052 · returns null for presets and missing systems', () => {
  const root = tmp();
  try {
    assert.equal(ds.buildUserDesignSystemArchive(root, 'airbnb'), null);
    assert.equal(ds.buildUserDesignSystemArchive(root, 'user:nao-existe'), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD052 · never follows a symlink outside the design-system root', () => {
  const root = tmp();
  try {
    const dir = path.join(root, 'kit-sintetico');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'DESIGN.md'), '# Kit Sintético');
    fs.writeFileSync(path.join(root, 'segredo-sintetico.txt'), 'SEGREDO DE ENSAIO');
    fs.symlinkSync(path.join(root, 'segredo-sintetico.txt'), path.join(dir, 'vazamento.txt'));
    const entries = zipEntries(ds.buildUserDesignSystemArchive(root, 'user:kit-sintetico').buffer);
    assert.ok(!entries.has('vazamento.txt'));
    assert.ok(![...entries.values()].some(content => content.includes('SEGREDO DE ENSAIO')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD052 · preserves a package-owned SKILLS.md', () => {
  const root = tmp();
  try {
    const dir = path.join(root, 'kit-proprio');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'DESIGN.md'), '# Kit Sintético');
    fs.writeFileSync(path.join(dir, 'SKILLS.md'), 'GUIA SINTÉTICO PRÓPRIO');
    const entries = zipEntries(ds.buildUserDesignSystemArchive(root, 'user:kit-proprio').buffer);
    assert.equal(entries.get('SKILLS.md'), 'GUIA SINTÉTICO PRÓPRIO');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
