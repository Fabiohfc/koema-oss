import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { executeGenerateVideo } from '../servidor/estudio/runtimes/byok.mjs';

const PROJECT_ID = 'test-project';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'odt-163-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const projectsRoot = path.join(root, 'projects');
  const written = [];
  return {
    root,
    projectsRoot,
    written,
    context(overrides = {}) {
      return {
        projectsRoot,
        projectId: PROJECT_ID,
        upstreamApiKey: 'sa-byok-key',
        upstreamBaseUrl: 'https://api.senseaudio.cn',
        videoPollIntervalMs: 0,
        fetchExternalAsset: async () => new Response(Buffer.from([0, 0, 0, 8])),
        writeFile: async (filename, bytes) => {
          written.push({ filename, bytes: Buffer.from(bytes) });
          await fs.writeFile(filename, bytes);
        },
        ...overrides,
      };
    },
  };
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('OD163 · cria, consulta até concluir, baixa e grava o MP4 no projeto', async (t) => {
  const f = await fixture(t);
  const mp4Bytes = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
  let polls = 0;
  const calls = [];
  const result = await executeGenerateVideo({
    prompt: 'a sunset over the ocean',
    aspect_ratio: '16:9',
    duration: 8,
    resolution: '1080p',
    generate_audio: true,
  }, f.context({
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith('/v1/video/create')) {
        assert.equal(init.method, 'POST');
        assert.equal(init.headers.authorization, 'Bearer sa-byok-key');
        assert.deepEqual(JSON.parse(init.body), {
          model: 'doubao-seedance-2-0-260128',
          content: [{ type: 'text', text: 'a sunset over the ocean' }],
          duration: 8,
          resolution: '1080p',
          ratio: '16:9',
          provider_specific: { generate_audio: true },
        });
        return jsonResponse({ task_id: 'task-abc' });
      }
      polls += 1;
      if (polls < 3) return jsonResponse({ status: polls === 1 ? 'pending' : 'processing' });
      return jsonResponse({
        status: 'completed',
        video_url: 'https://assets.example/video.mp4',
      });
    },
    fetchExternalAsset: async (url, init) => {
      assert.equal(url, 'https://assets.example/video.mp4');
      assert.equal(init.redirect, 'error');
      return new Response(mp4Bytes);
    },
  }));
  assert.equal(result.ok, true);
  assert.match(result.url, /^\/api\/projects\/test-project\/files\/byok-video-[a-z0-9-]+\.mp4$/);
  assert.equal(calls.length, 4);
  assert.equal(polls, 3);
  assert.deepEqual(f.written[0].bytes, mp4Bytes);
});

test('OD163 · aplica duração, resolução e proporção padrão', async (t) => {
  const f = await fixture(t);
  let body;
  const result = await executeGenerateVideo({ prompt: 'minimal' }, f.context({
    fetchImpl: async (url, init) => {
      if (String(url).endsWith('/v1/video/create')) {
        body = JSON.parse(init.body);
        return jsonResponse({ task_id: 'task-defaults' });
      }
      return jsonResponse({ status: 'completed', video_url: 'https://assets.example/d.mp4' });
    },
  }));
  assert.equal(result.ok, true);
  assert.equal(body.duration, 5);
  assert.equal(body.resolution, '720p');
  assert.equal(body.ratio, '16:9');
  assert.equal(body.provider_specific.generate_audio, false);
});

test('OD163 · limita duração e recusa proporção e resolução fora do enum', async (t) => {
  const f = await fixture(t);
  let body;
  await executeGenerateVideo({
    prompt: 'overflow', duration: 99, aspect_ratio: 'octagonal', resolution: '8k',
  }, f.context({
    fetchImpl: async (url, init) => {
      if (String(url).endsWith('/v1/video/create')) {
        body = JSON.parse(init.body);
        return jsonResponse({ task_id: 'task-clamp' });
      }
      return jsonResponse({ status: 'completed', video_url: 'https://assets.example/clamp.mp4' });
    },
  }));
  assert.equal(body.duration, 15);
  assert.equal(body.resolution, '720p');
  assert.equal(body.ratio, '16:9');
});

test('OD163 · retorna erro de conteúdo quando o provedor marca a tarefa failed', async (t) => {
  const f = await fixture(t);
  const result = await executeGenerateVideo({ prompt: 'blocked content' }, f.context({
    fetchImpl: async (url) => String(url).endsWith('/v1/video/create')
      ? jsonResponse({ task_id: 'task-fail' })
      : jsonResponse({ status: 'failed', error_message: 'sensitive_content_blocked' }),
  }));
  assert.equal(result.ok, false);
  assert.match(result.error, /senseaudio video failed/);
  assert.match(result.error, /sensitive_content_blocked/);
});

test('OD163 · encerra após 120 consultas quando a tarefa permanece pending', async (t) => {
  const f = await fixture(t);
  let calls = 0;
  const result = await executeGenerateVideo({ prompt: 'stuck job' }, f.context({
    fetchImpl: async (url) => {
      calls += 1;
      return String(url).endsWith('/v1/video/create')
        ? jsonResponse({ task_id: 'task-stuck' })
        : jsonResponse({ status: 'pending', progress: 0 });
    },
  }));
  assert.equal(result.ok, false);
  assert.match(result.error, /timed out/);
  assert.equal(calls, 121);
});

test('OD163 · reporta resposta de criação sem task_id', async (t) => {
  const f = await fixture(t);
  const result = await executeGenerateVideo({ prompt: 'x' }, f.context({
    fetchImpl: async () => jsonResponse({ oops: true }),
  }));
  assert.equal(result.ok, false);
  assert.match(result.error, /missing task_id/);
});

test('OD163 · reporta erro HTTP na criação da tarefa', async (t) => {
  const f = await fixture(t);
  const result = await executeGenerateVideo({ prompt: 'x' }, f.context({
    fetchImpl: async () => new Response('unauthorized', { status: 401 }),
  }));
  assert.equal(result.ok, false);
  assert.match(result.error, /senseaudio video create 401/);
});

test('OD163 · recusa projectId inseguro antes da chamada externa', async (t) => {
  const f = await fixture(t);
  let calls = 0;
  const result = await executeGenerateVideo({ prompt: 'x' }, f.context({
    projectId: '../escape',
    fetchImpl: async () => { calls += 1; return jsonResponse({}); },
  }));
  assert.equal(result.ok, false);
  assert.match(result.error, /invalid projectId/);
  assert.equal(calls, 0);
});

test('OD163 · recusa prompt vazio antes da chamada externa', async (t) => {
  const f = await fixture(t);
  let calls = 0;
  const result = await executeGenerateVideo({}, f.context({
    fetchImpl: async () => { calls += 1; return jsonResponse({}); },
  }));
  assert.equal(result.ok, false);
  assert.match(result.error, /prompt is required/);
  assert.equal(calls, 0);
});
