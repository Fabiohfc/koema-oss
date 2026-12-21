import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { selfHostGoogleFonts } from '../servidor/estudio/marca/fonts.mjs';

const makeDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od064-'));
const googleUrl = family => `https://fonts.googleapis.com/css?family=${encodeURIComponent(family)}`;
const fontBytes = (magic = 'wOF2', size = 12) => Buffer.concat([
  Buffer.from(magic),
  Buffer.alloc(Math.max(4, size - 4)),
]);
const publicOptions = fetchImpl => ({
  lookup: async () => [{ address: '93.184.216.34' }],
  fetchImpl,
});
const fontCss = (family, url, attrs = '') => (
  `@font-face{font-family:'${family}';${attrs}src:url(${url}) format('woff2')}`
);

test('OD064 · sem URLs Google retorna o manifesto atual sem buscar', async t => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'fonts'));
  const manifest = { format: 'brand-fonts/1', files: [{ family: 'Saved', bytes: 3 }] };
  fs.writeFileSync(path.join(dir, 'fonts', 'manifest.json'), JSON.stringify(manifest));
  let calls = 0;
  const result = await selfHostGoogleFonts({
    typography: { display: { googleFontsUrl: 'https://example.com/css' } },
  }, dir, publicOptions(async () => { calls += 1; throw new Error('unexpected'); }));
  assert.deepEqual(result, manifest.files);
  assert.equal(calls, 0);
});

test('OD064 · agrega URLs únicas, envia headers e prioriza famílias declaradas', async t => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stylesheet = [
    fontCss('Fallback Sans', 'https://fonts.gstatic.com/fallback.woff2'),
    fontCss('Brand Sans', 'https://fonts.gstatic.com/brand.woff2'),
  ].join('\n');
  const requests = [];
  const result = await selfHostGoogleFonts({
    typography: {
      display: { family: 'Brand Sans', fallbacks: ['Fallback Sans'], googleFontsUrl: googleUrl('Brand') },
      body: { family: 'Brand Sans', googleFontsUrl: googleUrl('Brand') },
    },
  }, dir, publicOptions(async (url, init) => {
    requests.push({ url: String(url), headers: init.headers });
    return String(url).includes('fonts.googleapis.com')
      ? new Response(stylesheet)
      : new Response(fontBytes());
  }));
  assert.deepEqual(result.map(face => face.family), ['Brand Sans', 'Fallback Sans']);
  assert.equal(requests.filter(item => item.url.includes('fonts.googleapis.com')).length, 1);
  assert.match(requests[0].headers['User-Agent'], /Chrome/);
  assert.match(requests[0].headers.Accept, /text\/css/);
  const fontRequest = requests.find(item => item.url.includes('fonts.gstatic.com'));
  assert.equal(fontRequest.headers['Sec-Fetch-Dest'], 'font');
  assert.equal(fontRequest.headers.Referer, 'https://fonts.gstatic.com/');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'fonts/manifest.json'))).files.length, 2);
  assert.match(fs.readFileSync(path.join(dir, 'fonts/fonts.css'), 'utf8'), /font-display: swap/);
});

test('OD064 · stylesheet fora do ar ou não OK é ignorada e preserva manifesto', async t => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'fonts'));
  const saved = [{ family: 'Saved', weight: '400', style: 'normal', bytes: 10 }];
  fs.writeFileSync(path.join(dir, 'fonts/manifest.json'), JSON.stringify({ files: saved }));
  let calls = 0;
  const result = await selfHostGoogleFonts({
    typography: { display: { googleFontsUrl: googleUrl('Missing') }, mono: { googleFontsUrl: googleUrl('Fail') } },
  }, dir, publicOptions(async () => {
    calls += 1;
    if (calls === 1) throw new Error('network failure');
    return new Response('no css', { status: 503 });
  }));
  assert.deepEqual(result, saved);
  assert.equal(calls, 2);
});

test('OD064 · escolhe fonte woff2, subset Latin e ignora faces sem src ou de ícones', async t => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stylesheet = [
    fontCss('Brand', 'https://fonts.gstatic.com/brand.woff2', 'unicode-range: U+0400-04FF;'),
    fontCss('Brand', 'https://fonts.gstatic.com/brand-latin.woff2', 'unicode-range: U+0000-00FF;'),
    "@font-face{font-family:'Ranked';src:url(https://fonts.gstatic.com/ranked.woff) "
      + "format('woff'), url(https://fonts.gstatic.com/ranked.woff2) format('woff2')}",
    "@font-face{font-family:'Icons';src:url(https://fonts.gstatic.com/icons.woff2) format('woff2')}",
    "@font-face{font-family:'Missing source';font-weight:700}",
  ].join('\n');
  const downloaded = [];
  const result = await selfHostGoogleFonts({
    typography: { display: { family: 'Brand', googleFontsUrl: googleUrl('Brand') } },
  }, dir, publicOptions(async url => {
    const value = String(url);
    if (value.includes('fonts.googleapis.com')) return new Response(stylesheet);
    downloaded.push(value);
    return new Response(fontBytes());
  }));
  assert.deepEqual(downloaded, [
    'https://fonts.gstatic.com/brand-latin.woff2',
    'https://fonts.gstatic.com/ranked.woff2',
  ]);
  assert.equal(result[0].unicodeRange, 'U+0000-00FF');
  assert.match(fs.readFileSync(path.join(dir, 'fonts/fonts.css'), 'utf8'), /unicode-range: U\+0000-00FF/);
});

test('OD064 · deduplica faces existentes, mantém metadados e evita colisão de nome', async t => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'fonts'));
  fs.writeFileSync(path.join(dir, 'fonts/manifest.json'), JSON.stringify({ files: [
    { family: 'Already', weight: '400', style: 'normal', bytes: 9, file: 'already-400.woff2' },
  ] }));
  fs.writeFileSync(path.join(dir, 'fonts/a-b-400.woff2'), fontBytes());
  let fontRequests = 0;
  const css = [
    fontCss('Already', 'https://fonts.gstatic.com/already.woff2'),
    fontCss('A+B', 'https://fonts.gstatic.com/one.woff2', 'font-weight: 400;'),
    fontCss('A B', 'https://fonts.gstatic.com/two.woff2', 'font-weight: 400;'),
  ].join('\n');
  const result = await selfHostGoogleFonts({
    typography: { display: { family: 'A+B', googleFontsUrl: googleUrl('A') } },
  }, dir, publicOptions(async url => {
    if (String(url).includes('fonts.googleapis.com')) return new Response(css);
    fontRequests += 1;
    return new Response(fontBytes());
  }));
  assert.equal(fontRequests, 2);
  assert.equal(result[0].family, 'Already');
  assert.equal(result[1].file, 'a-b-400-1.woff2');
  assert.equal(result[2].file, 'a-b-400-2.woff2');
  assert.ok(result.slice(1).every(face => face.sourceUrl.startsWith('https://fonts.gstatic.com/')));
});

test('OD064 · dados inline válidos são gravados e inválidos, downloads ruins ou erro são ignorados', async t => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const validData = `data:font/woff2;base64,${fontBytes().toString('base64')}`;
  const css = [
    fontCss('Inline', validData),
    fontCss('Bad inline', 'data:font/woff2;base64,%%%'),
    fontCss('Bad magic', 'https://fonts.gstatic.com/bad.woff2'),
    fontCss('Fetch error', 'https://fonts.gstatic.com/error.woff2'),
    fontCss('Empty', 'https://fonts.gstatic.com/empty.woff2'),
  ].join('\n');
  const result = await selfHostGoogleFonts({
    typography: { display: { family: 'Inline', googleFontsUrl: googleUrl('Inline') } },
  }, dir, publicOptions(async url => {
    if (String(url).includes('fonts.googleapis.com')) return new Response(css);
    if (String(url).endsWith('/bad.woff2')) return new Response(Buffer.from('nope nope!'));
    if (String(url).endsWith('/error.woff2')) throw new Error('fetch failed');
    return new Response(new Uint8Array());
  }));
  assert.equal(result.length, 1);
  assert.equal(result[0].sourceUrl, 'data:(inlined in site CSS)');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'fonts', result[0].file)), fontBytes());
});

test('OD064 · valida magic de cada formato e ignora formatos ou bytes inválidos', async t => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const css = [
    "@font-face{font-family:'Woff';src:url(https://fonts.gstatic.com/a.woff) format('woff')}",
    "@font-face{font-family:'OTF';src:url(https://fonts.gstatic.com/b.otf) format('opentype')}",
    "@font-face{font-family:'TTF';src:url(https://fonts.gstatic.com/c.ttf) format('truetype')}",
    "@font-face{font-family:'Bad format';src:url(https://fonts.gstatic.com/d.svg) format('svg')}",
  ].join('\n');
  const bytesByUrl = new Map([
    ['/a.woff', fontBytes('wOFF')],
    ['/b.otf', fontBytes('OTTO')],
    ['/c.ttf', fontBytes('\u0000\u0001\u0000\u0000')],
  ]);
  const result = await selfHostGoogleFonts({
    typography: { display: { family: 'Woff', googleFontsUrl: googleUrl('formats') } },
  }, dir, publicOptions(async url => {
    if (String(url).includes('fonts.googleapis.com')) return new Response(css);
    const bytes = bytesByUrl.get(new URL(String(url)).pathname);
    return new Response(bytes);
  }));
  assert.deepEqual(result.map(face => face.format), ['woff', 'opentype', 'truetype']);
});

test('OD064 · respeita teto de quantidade e tamanho total antes de baixar', async t => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'fonts'));
  const existing = Array.from({ length: 16 }, (_, index) => ({
    family: `Saved ${index}`, weight: '400', style: 'normal', bytes: 1,
  }));
  fs.writeFileSync(path.join(dir, 'fonts/manifest.json'), JSON.stringify({ files: existing }));
  let fontFetches = 0;
  const result = await selfHostGoogleFonts({
    typography: { display: { family: 'New', googleFontsUrl: googleUrl('New') } },
  }, dir, publicOptions(async url => {
    if (String(url).includes('fonts.googleapis.com')) {
      return new Response(fontCss('New', 'https://fonts.gstatic.com/new.woff2'));
    }
    fontFetches += 1;
    return new Response(fontBytes());
  }));
  assert.equal(result.length, 16);
  assert.equal(fontFetches, 0);
});

test('OD064 · respeita teto agregado de 12 MiB e não grava fonte acima de 4 MiB', async t => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'fonts'));
  const existing = [{ family: 'Saved', weight: '400', style: 'normal', bytes: 12 * 1024 * 1024 }];
  fs.writeFileSync(path.join(dir, 'fonts/manifest.json'), JSON.stringify({ files: existing }));
  let fontFetches = 0;
  const result = await selfHostGoogleFonts({
    typography: { display: { family: 'New', googleFontsUrl: googleUrl('New') } },
  }, dir, publicOptions(async url => {
    if (String(url).includes('fonts.googleapis.com')) {
      return new Response(fontCss('New', 'https://fonts.gstatic.com/new.woff2'));
    }
    fontFetches += 1;
    return new Response(fontBytes());
  }));
  assert.deepEqual(result, existing);
  assert.equal(fontFetches, 0);

  const oversizedDir = makeDir();
  t.after(() => fs.rmSync(oversizedDir, { recursive: true, force: true }));
  const oversizedResult = await selfHostGoogleFonts({
    typography: { display: { family: 'Large', googleFontsUrl: googleUrl('Large') } },
  }, oversizedDir, publicOptions(async url => {
    if (String(url).includes('fonts.googleapis.com')) {
      return new Response(fontCss('Large', 'https://fonts.gstatic.com/large.woff2'));
    }
    return new Response(fontBytes('wOF2', 4 * 1024 * 1024 + 1));
  }));
  assert.deepEqual(oversizedResult, []);
  assert.equal(fs.existsSync(path.join(oversizedDir, 'fonts/manifest.json')), false);
});
