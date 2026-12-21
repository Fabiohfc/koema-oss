import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  adoptExistingLogos,
  ensureLogoFallback,
} from '../servidor/estudio/marca/logo-fallback.mjs';
import { renderBrandPreviewIntoProject } from '../servidor/estudio/marca/start-extraction.mjs';

function temporaryDirectory() {
  return mkdtempSync(path.join(os.tmpdir(), 'koema-od062-'));
}

test('OD062 · finalização adota logos existentes sem rede e atualiza o slot', async () => {
  const root = temporaryDirectory();
  try {
    const logos = path.join(root, 'logos');
    mkdirSync(logos);
    writeFileSync(path.join(logos, 'header.svg'), '<svg>mark</svg>');
    writeFileSync(path.join(logos, 'apple-touch-icon.png'), Buffer.alloc(24));
    const slot = { primary: null, alternates: [], notes: '' };
    let networkCalls = 0;
    const result = await ensureLogoFallback('https://acme.com', logos, slot, {
      fetchImpl: async () => {
        networkCalls += 1;
        throw new Error('a adoção local não deve acessar a rede');
      },
    });
    assert.deepEqual(result, { changed: true });
    assert.equal(slot.primary, 'logos/header.svg');
    assert.deepEqual(slot.alternates, ['logos/apple-touch-icon.png']);
    assert.equal(slot.notes, 'Logo files saved during extraction.');
    assert.equal(networkCalls, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('OD062 · adoção ignora diretórios e extensões sem imagem', () => {
  const root = temporaryDirectory();
  try {
    const logos = path.join(root, 'logos');
    mkdirSync(path.join(logos, 'folder'), { recursive: true });
    writeFileSync(path.join(logos, 'notes.txt'), 'not a logo');
    const slot = { primary: null, alternates: [], notes: '' };
    assert.deepEqual(adoptExistingLogos(logos, slot), { changed: false });
    assert.deepEqual(slot, { primary: null, alternates: [], notes: '' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('OD062 · adoção preserva alternates, remove duplicata e não altera primary existente', () => {
  const root = temporaryDirectory();
  try {
    const logos = path.join(root, 'logos');
    mkdirSync(logos);
    writeFileSync(path.join(logos, 'z.png'), 'png');
    writeFileSync(path.join(logos, 'b.svg'), '<svg></svg>');
    writeFileSync(path.join(logos, 'a.svg'), '<svg></svg>');
    const slot = {
      primary: null,
      alternates: ['logos/keep.svg', 'logos/a.svg'],
      notes: 'custom note',
    };
    assert.deepEqual(adoptExistingLogos(logos, slot), { changed: true });
    assert.equal(slot.primary, 'logos/a.svg');
    assert.deepEqual(slot.alternates, ['logos/keep.svg', 'logos/b.svg', 'logos/z.png']);
    assert.equal(slot.notes, 'custom note');
    assert.deepEqual(adoptExistingLogos(logos, slot), { changed: false });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('OD062 · prévia adota logo do projeto e o inclui no payload renderizado', async () => {
  const root = temporaryDirectory();
  try {
    const brandsRoot = path.join(root, 'brands');
    const projectsRoot = path.join(root, 'projects');
    const projectId = 'brand-acme';
    const project = path.join(projectsRoot, projectId);
    mkdirSync(path.join(brandsRoot, 'acme'), { recursive: true });
    mkdirSync(path.join(project, 'logos'), { recursive: true });
    writeFileSync(path.join(brandsRoot, 'acme', 'meta.json'), JSON.stringify({
      id: 'acme',
      sourceUrl: 'https://acme.com',
      projectId,
      status: 'draft',
    }));
    writeFileSync(path.join(project, 'brand.json'), JSON.stringify({
      name: 'Acme',
      sourceUrl: 'https://acme.com',
    }));
    writeFileSync(path.join(project, 'logos', 'header.svg'), '<svg></svg>');
    let previewBrand;
    const result = await renderBrandPreviewIntoProject({
      id: 'acme',
      brandsRoot,
      projectsRoot,
      projectId,
    }, {
      writeBrandKitPreview: async brand => {
        previewBrand = brand;
        return JSON.stringify(brand);
      },
    });
    assert.equal(result.rendered, true);
    assert.equal(previewBrand.logo.primary, 'logos/header.svg');
    assert.match(readFileSync(path.join(project, 'brand.html'), 'utf8'), /logos\/header\.svg/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('OD062 · fallback colhe ícones ordenados e grava arquivos utilizáveis', async () => {
  const root = temporaryDirectory();
  try {
    const calls = [];
    const icon = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><text>${'x'.repeat(100)}</text></svg>`);
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith('/')) {
        return new Response(
          '<link rel="icon" href="/favicon.svg"><link rel="apple-touch-icon" href="/touch.svg">',
          { headers: { 'content-type': 'text/html' } },
        );
      }
      if (url.endsWith('/touch.svg') || url.endsWith('/favicon.svg')) {
        return new Response(icon, { headers: { 'content-type': 'image/svg+xml' } });
      }
      return new Response('missing', { status: 404 });
    };
    const slot = { primary: null, alternates: [], notes: '' };
    assert.deepEqual(await ensureLogoFallback('https://example.com/', root, slot, {
      fetchImpl,
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    }), { changed: true });
    assert.equal(slot.primary, 'logos/apple-touch-icon.svg');
    assert.deepEqual(slot.alternates, ['logos/favicon-1.svg']);
    assert.equal(readFileSync(path.join(root, 'apple-touch-icon.svg')).length, icon.length);
    assert.equal(calls[0].init.headers['User-Agent'].includes('Chrome/126'), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('OD062 · fallback mantém marca declarada e tolera URL inválida ou fetch sem resultado', async () => {
  const root = temporaryDirectory();
  try {
    const slot = { primary: 'logos/declared.svg', alternates: [], notes: '' };
    assert.deepEqual(await ensureLogoFallback('https://example.com', root, slot), { changed: false });
    const empty = { primary: null, alternates: [], notes: '' };
    assert.deepEqual(await ensureLogoFallback('invalid-url', root, empty), { changed: false });
    assert.deepEqual(empty, { primary: null, alternates: [], notes: '' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
