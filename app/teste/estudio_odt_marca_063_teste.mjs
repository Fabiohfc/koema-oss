import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  adoptExistingImagery,
  ensureImageryFallback,
  findImageRefs,
  imageSize,
} from '../servidor/estudio/marca/imagery-fallback.mjs';

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-imagery-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function png(width = 640, height = 360, size = 4_000) {
  const data = Buffer.alloc(size);
  Buffer.from([0x89, 0x50, 0x4e, 0x47]).copy(data);
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
}

test('OD063 · refs priorizam social, srcset, preload, picture, img e CSS sem duplicar chrome', () => {
  const html = '<meta property="og:image" content="/cover.jpg">' +
    '<meta name="twitter:image" content="/cover.jpg">' +
    '<link rel="preload" as="image" imagesrcset="/hero-small.jpg 400w, /hero.jpg 1200w">' +
    '<picture><source srcset="/photo.webp 1x, /photo-large.webp 2x"></picture>' +
    '<img width="40" src="/tiny.png"><img width="800" src="/wide.png">' +
    '<div style="background-image:url(/bg.jpg)"></div>' +
    '<img src="/logo.png"><img src="data:image/png;base64,abc">';
  const refs = findImageRefs(html, 'https://site.example/page');
  assert.deepEqual(refs.map(ref => [new URL(ref.url).pathname, ref.kind]), [
    ['/cover.jpg', 'cover'], ['/hero.jpg', 'hero'], ['/photo-large.webp', 'hero'],
    ['/wide.png', 'hero'], ['/bg.jpg', 'hero'],
  ]);
});

test('OD063 · refs ignoram URL inválida, extensão não raster e candidatos vazios', () => {
  const refs = findImageRefs('<meta property="og:image" content="javascript:bad">' +
    '<img src="/mark.svg"><img src="data:image/png,x">', 'https://site.example');
  assert.deepEqual(refs, []);
});

test('OD063 · imageSize reconhece PNG e GIF e recusa buffer curto ou formato desconhecido', () => {
  const gif = Buffer.alloc(24);
  gif.write('GIF89a', 0, 'ascii');
  gif.writeUInt16LE(320, 6);
  gif.writeUInt16LE(200, 8);
  assert.deepEqual(imageSize(png(800, 450)), { w: 800, h: 450 });
  assert.deepEqual(imageSize(gif), { w: 320, h: 200 });
  assert.equal(imageSize(Buffer.alloc(23)), null);
  assert.equal(imageSize(Buffer.alloc(30, 1)), null);
});

test('OD063 · fallback adota imagens locais maiores, deduplica e respeita limite', t => {
  const directory = temporaryDirectory(t);
  fs.writeFileSync(path.join(directory, 'small.png'), png(200, 160));
  fs.writeFileSync(path.join(directory, 'large.png'), png(1000, 800));
  fs.writeFileSync(path.join(directory, 'notes.txt'), 'ignore');
  fs.mkdirSync(path.join(directory, 'folder.png'));
  const imagery = { samples: [{ file: 'imagery/large.png' }, { file: ' ' }, null] };
  assert.deepEqual(adoptExistingImagery(directory, imagery), { changed: true });
  assert.deepEqual(imagery.samples, [
    { file: 'imagery/large.png' }, { file: 'imagery/small.png', kind: 'image' },
  ]);
  assert.deepEqual(adoptExistingImagery(directory, imagery), { changed: false });
});

test('OD063 · fallback retorna inalterado quando já há amostras suficientes', async t => {
  const imagery = { samples: Array.from({ length: 4 }, (_, i) => ({ file: `x${i}` })) };
  let fetches = 0;
  assert.deepEqual(await ensureImageryFallback('invalid', temporaryDirectory(t), imagery, {
    fetchImpl: async () => { fetches++; throw new Error('não deveria buscar'); },
  }), { changed: false });
  assert.equal(fetches, 0);
});

test('OD063 · fallback salva cover representativa, legenda e deduplica conteúdo', async t => {
  const directory = temporaryDirectory(t);
  const html = '<meta property="og:image" content="/cover.jpg">' +
    '<img src="/same.jpg">';
  const calls = [];
  const imagery = { samples: [] };
  const result = await ensureImageryFallback('https://93.184.216.34/', directory, imagery, {
    fetchImpl: async url => {
      calls.push(String(url));
      if (String(url).endsWith('/')) return new Response(html, {
        headers: { 'content-type': 'text/html' },
      });
      return new Response(png(), { headers: { 'content-type': 'image/png' } });
    },
  });
  assert.deepEqual(result, { changed: true });
  assert.equal(calls.length, 3);
  assert.deepEqual(imagery.samples, [{
    file: 'imagery/cover-0.png', kind: 'cover', caption: 'Social cover image',
  }]);
  assert.ok(fs.existsSync(path.join(directory, 'cover-0.png')));
});

test('OD063 · fallback preserva amostras válidas quando fetch falha ou URL é inválida', async t => {
  const directory = temporaryDirectory(t);
  const imagery = { samples: [{ file: ' imagery/a.png ' }, { file: 'imagery/a.png' }] };
  assert.deepEqual(await ensureImageryFallback('bad url', directory, imagery), { changed: false });
  assert.deepEqual(imagery.samples, [{ file: 'imagery/a.png' }]);
  assert.deepEqual(await ensureImageryFallback('https://93.184.216.34/', directory, imagery, {
    fetchImpl: async () => new Response('offline', { status: 503 }),
  }), { changed: false });
});

test('OD063 · fallback adota quatro arquivos existentes sem buscar rede', async t => {
  const directory = temporaryDirectory(t);
  for (let index = 0; index < 4; index++) {
    fs.writeFileSync(path.join(directory, `image-${index}.png`), png(500 + index, 350));
  }
  let fetches = 0;
  const imagery = { samples: [] };
  assert.deepEqual(await ensureImageryFallback('invalid', directory, imagery, {
    fetchImpl: async () => { fetches++; throw new Error('não deveria buscar'); },
  }), { changed: true });
  assert.equal(imagery.samples.length, 4);
  assert.equal(fetches, 0);
});
