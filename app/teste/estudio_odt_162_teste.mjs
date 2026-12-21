import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { executeGenerateImage } from '../servidor/estudio/runtimes/byok.mjs';

const PROJECT_ID = 'test-project';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'odt-162-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return {
    root,
    projectsRoot: path.join(root, 'projects'),
    projectId: PROJECT_ID,
    upstreamApiKey: 'sa-byok-key',
    upstreamBaseUrl: 'https://api.senseaudio.cn',
  };
}

function response(data, status = 200) {
  return new Response(typeof data === 'string' ? data : JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function mockImageFetch(payload = {}, bytes = Buffer.from([0x89, 0x50])) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/v1/image/sync')) {
      return response(payload);
    }
    return new Response(bytes, { status: 200 });
  };
  return { calls, fetchImpl };
}

test('OD162 · envia solicitação, baixa bytes, grava imagem e retorna URL do projeto', async (t) => {
  const ctx = await fixture(t);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const { calls, fetchImpl } = mockImageFetch({
    url: 'https://93.184.216.34/generated/cat.png',
    base_resp: { status_code: 0, status_msg: 'success' },
  }, png);
  const assetCalls = [];
  const result = await executeGenerateImage({
    prompt: 'a tabby cat playing with yarn',
  }, {
    ...ctx,
    fetchImpl,
    requestInit: { dispatcher: { id: 'turn-proxy' } },
    fetchExternalAsset: async (url, options) => {
      assetCalls.push({ url, options });
      return new Response(png, { status: 200 });
    },
  });
  assert.equal(result.ok, true);
  assert.match(result.url, /^\/api\/projects\/test-project\/files\/byok-[a-z0-9-]+\.png$/);
  assert.equal(calls.length, 1);
  assert.equal(assetCalls.length, 1);
  assert.equal(assetCalls[0].options.redirect, 'error');
  assert.equal(assetCalls[0].options.dispatcher, undefined);
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    model: 'senseaudio-image-2.0-260319',
    prompt: 'a tabby cat playing with yarn',
    size: '1024x1024',
  });
  assert.equal(calls[0].options.headers.authorization, 'Bearer sa-byok-key');
  assert.deepEqual(
    await fs.readFile(path.join(ctx.projectsRoot, PROJECT_ID, result.url.split('/').pop())),
    png,
  );
});

test('OD162 · usa o modelo SenseAudio escolhido pelo argumento', async (t) => {
  const ctx = await fixture(t);
  const { calls, fetchImpl } = mockImageFetch({ url: 'https://93.184.216.34/a.png' });
  assert.equal((await executeGenerateImage({ prompt: 'wallpaper',
    model: 'doubao-seedream-5-0-260128' }, { ...ctx, fetchImpl })).ok, true);
  assert.equal(JSON.parse(calls[0].options.body).model, 'doubao-seedream-5-0-260128');
});

test('OD162 · usa o modelo padrão configurado quando o argumento falta', async (t) => {
  const ctx = await fixture(t);
  const { calls, fetchImpl } = mockImageFetch({ url: 'https://93.184.216.34/a.png' });
  await executeGenerateImage({ prompt: 'standard' }, {
    ...ctx, defaultImageModel: 'senseaudio-image-1.0-260319', fetchImpl,
  });
  assert.equal(JSON.parse(calls[0].options.body).model, 'senseaudio-image-1.0-260319');
});

test('OD162 · ignora override de modelo fora da allowlist', async (t) => {
  const ctx = await fixture(t);
  const { calls, fetchImpl } = mockImageFetch({ url: 'https://93.184.216.34/a.png' });
  await executeGenerateImage({ prompt: 'spoofed', model: 'evil-model-id' }, {
    ...ctx, defaultImageModel: 'senseaudio-image-1.0-260319', fetchImpl,
  });
  assert.equal(JSON.parse(calls[0].options.body).model, 'senseaudio-image-1.0-260319');
});

test('OD162 · recorre ao modelo de registro quando os dois overrides são inválidos', async (t) => {
  const ctx = await fixture(t);
  const { calls, fetchImpl } = mockImageFetch({ url: 'https://93.184.216.34/a.png' });
  await executeGenerateImage({ prompt: 'no model', model: 'bad' }, {
    ...ctx, defaultImageModel: 'also-bad', fetchImpl,
  });
  assert.equal(JSON.parse(calls[0].options.body).model, 'senseaudio-image-2.0-260319');
});

test('OD162 · rejeita projectId inseguro antes de qualquer chamada upstream', async (t) => {
  const ctx = await fixture(t);
  let called = false;
  const result = await executeGenerateImage({ prompt: 'x' }, {
    ...ctx, projectId: '../escape', fetchImpl: async () => { called = true; },
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /invalid projectId/);
  assert.equal(called, false);
});

test('OD162 · converte proporção em tamanho SenseAudio', async (t) => {
  const ctx = await fixture(t);
  const { calls, fetchImpl } = mockImageFetch({ url: 'https://93.184.216.34/a.png' });
  await executeGenerateImage({ prompt: 'banner', aspect_ratio: '16:9' }, { ...ctx, fetchImpl });
  assert.equal(JSON.parse(calls[0].options.body).size, '1280x720');
});

test('OD162 · proporção desconhecida volta para 1:1', async (t) => {
  const ctx = await fixture(t);
  const { calls, fetchImpl } = mockImageFetch({ url: 'https://93.184.216.34/a.png' });
  await executeGenerateImage({ prompt: 'square', aspect_ratio: 'invalid' }, { ...ctx, fetchImpl });
  assert.equal(JSON.parse(calls[0].options.body).size, '1024x1024');
});

test('OD162 · prompt ausente retorna erro sem chamar fetch', async (t) => {
  const ctx = await fixture(t);
  let called = false;
  assert.deepEqual(await executeGenerateImage({}, {
    ...ctx, fetchImpl: async () => { called = true; },
  }), { ok: false, error: 'prompt is required' });
  assert.equal(called, false);
});

test('OD162 · ausência de chave retorna erro sem chamar fetch', async (t) => {
  const ctx = await fixture(t);
  let called = false;
  const result = await executeGenerateImage({ prompt: 'x' }, {
    ...ctx, upstreamApiKey: '', fetchImpl: async () => { called = true; },
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /no SenseAudio API key/);
  assert.equal(called, false);
});

test('OD162 · erro HTTP inclui status e corpo limitado', async (t) => {
  const ctx = await fixture(t);
  const result = await executeGenerateImage({ prompt: 'x' }, {
    ...ctx, fetchImpl: async () => response('unauthorized', 401),
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /senseaudio image 401/);
});

test('OD162 · erro da resposta JSON preserva error_message', async (t) => {
  const ctx = await fixture(t);
  const result = await executeGenerateImage({ prompt: 'x' }, {
    ...ctx, fetchImpl: async () => response({ error_message: 'sensitive_content_blocked' }),
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /sensitive_content_blocked/);
});

test('OD162 · erro base_resp preserva código e mensagem', async (t) => {
  const ctx = await fixture(t);
  const result = await executeGenerateImage({ prompt: 'x' }, {
    ...ctx,
    fetchImpl: async () => response({
      base_resp: { status_code: 1004, status_msg: 'quota exhausted' },
    }),
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /api error 1004/);
  assert.match(result.error, /quota exhausted/);
});

test('OD162 · resposta upstream sem URL retorna erro', async (t) => {
  const ctx = await fixture(t);
  const result = await executeGenerateImage({ prompt: 'x' }, {
    ...ctx,
    fetchImpl: async () => response({ base_resp: { status_code: 0, status_msg: 'ok' } }),
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /missing url/);
});

test('OD162 · download com status de erro não grava arquivo', async (t) => {
  const ctx = await fixture(t);
  const result = await executeGenerateImage({ prompt: 'x' }, {
    ...ctx,
    fetchImpl: async (url) => String(url).endsWith('/v1/image/sync')
      ? response({ url: 'https://93.184.216.34/will-404.png' })
      : response('not found', 404),
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /image download 404/);
});
