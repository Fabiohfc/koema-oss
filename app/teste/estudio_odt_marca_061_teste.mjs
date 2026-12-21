import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  createValidatingLookup,
  safeFetch,
} from '../servidor/estudio/marca/safe-fetch.mjs';
import { prefetchBrand } from '../servidor/estudio/sistemas-od.mjs';

const blockedUrls = [
  'http://169.254.169.254/latest/meta-data/',
  'http://10.0.0.1/',
  'http://192.168.1.1/',
  'http://172.16.0.5/',
  'http://100.64.0.1/',
  'http://127.0.0.1:8080/',
  'http://127.0.0.2/',
  'http://localhost:3000/',
  'http://[::1]/',
  'http://[ff02::1]/',
  'http://0.0.0.0/',
  'ftp://example.com/',
];

for (const url of blockedUrls) {
  test(`OD061 · fetch de marca recusa host não público: ${url}`, async () => {
    await assert.rejects(safeFetch(url));
  });
}

test('OD061 · fetch de marca recusa URL malformada', async () => {
  await assert.rejects(safeFetch('not a url'));
});

test('OD061 · fetch segue redirect público e retorna a resposta final', async () => {
  const calls = [];
  const result = await safeFetch('http://93.184.216.34/', {
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (calls.length === 1) {
        return new Response(null, {
          status: 302,
          headers: { location: 'http://93.184.216.35/final' },
        });
      }
      return new Response('ok', { status: 200 });
    },
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.bytes.toString(), 'ok');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.redirect, 'manual');
});

test('OD061 · fetch recusa redirect para endereço não público antes de requisitá-lo', async () => {
  let calls = 0;
  await assert.rejects(safeFetch('http://93.184.216.34/', {
    fetchImpl: async () => {
      calls += 1;
      return new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      });
    },
  }));
  assert.equal(calls, 1);
});

function runLookup(resolved, options = { all: true }) {
  return new Promise(resolve => {
    const lookupImpl = (_hostname, _options, callback) => {
      if (Array.isArray(resolved)) callback(null, resolved);
      else callback(null, resolved.address, resolved.family);
    };
    const lookup = createValidatingLookup(lookupImpl);
    lookup('rebind.attacker.example', options, (error, address) => {
      resolve({ error, address });
    });
  });
}

test('OD061 · lookup validado rejeita metadata, loopback e RFC1918', async () => {
  const metadata = await runLookup([
    { address: '169.254.169.254', family: 4 },
  ]);
  assert.ok(metadata.error instanceof Error);
  const loopback = await runLookup({ address: '127.0.0.1', family: 4 }, {});
  assert.ok(loopback.error instanceof Error);
  const privateAddress = await runLookup([
    { address: '10.0.0.7', family: 4 },
  ]);
  assert.ok(privateAddress.error instanceof Error);
});

test('OD061 · lookup validado preserva resolução pública', async () => {
  const publicAddress = [{ address: '93.184.216.34', family: 4 }];
  const result = await runLookup(publicAddress);
  assert.equal(result.error, null);
  assert.deepEqual(result.address, publicAddress);
});

test('OD061 · prefetch abortado interrompe após uma tentativa de fetch', async t => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'koema-brand-abort-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(prefetchBrand('https://example.com', {
    signal: controller.signal,
    lookup: async () => [{ address: '93.184.216.34' }],
    fetchImpl: async () => {
      calls += 1;
      controller.abort();
      throw new DOMException('Aborted', 'AbortError');
    },
  }), /abort/i);
  assert.equal(calls, 1);
});

test('OD061 · prefetch colhe CSS, fontes, texto e logo e persiste o material', async t => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'koema-brand-harvest-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const html = '<html><head><title>Acme</title>' +
    '<meta name="description" content="Tools for teams">' +
    '<link rel="stylesheet" href="/brand.css"></head><body>' +
    '<header><img alt="Acme logo" src="/logo.svg"></header>' +
    '<h1>Build with Acme</h1><p>' + 'Useful software for teams. '.repeat(2) + '</p>' +
    '</body></html>';
  const calls = [];
  const result = await prefetchBrand('https://public.example', {
    brandDir: directory,
    lookup: async () => [{ address: '93.184.216.34' }],
    fetchImpl: async url => {
      calls.push(url);
      if (url.endsWith('/brand.css')) {
        const css = ':root{--brand:#3b5bdb}' +
          '@font-face{font-family:"Inter";src:url("/inter.woff2") format("woff2")}' +
          'body{font-family:"Inter",sans-serif}';
        return new Response(css, {
          headers: { 'content-type': 'text/css' },
        });
      }
      if (url.endsWith('/inter.woff2')) {
        return new Response(Buffer.from('wOF2-font-data'), {
          headers: { 'content-type': 'font/woff2' },
        });
      }
      if (url.endsWith('/logo.svg')) {
        return new Response('<svg></svg>', { headers: { 'content-type': 'image/svg+xml' } });
      }
      return new Response(html, { headers: { 'content-type': 'text/html' } });
    },
  });
  assert.equal(result.brand.name, 'Acme');
  assert.equal(result.description, 'Tools for teams');
  assert.ok(result.colors.some(color => color.hex === '#3b5bdb'));
  assert.ok(result.fonts.some(font => font.family === 'Inter'));
  assert.deepEqual(result.headings, ['Build with Acme']);
  assert.equal(result.logos.length, 1);
  assert.ok(calls.some(url => url.endsWith('/brand.css')));
  assert.ok(calls.some(url => url.endsWith('/inter.woff2')));
  assert.ok(calls.some(url => url.endsWith('/logo.svg')));
  assert.equal(result.fontFiles.length, 1);
  assert.ok(result.fontFiles[0].file.endsWith('.woff2'));
  assert.ok(result.materialMd.includes('Build with Acme'));
});

test('OD061 · prefetch descarta conteúdo de página anti-bot', async () => {
  const result = await prefetchBrand('https://public.example', {
    lookup: async () => [{ address: '93.184.216.34' }],
    fetchImpl: async () => new Response(
      '<title>Just a moment...</title><h1>Checking your browser</h1>',
    ),
  });
  assert.equal(result.blocked, true);
  assert.equal(result.title, '');
  assert.deepEqual(result.headings, []);
});
