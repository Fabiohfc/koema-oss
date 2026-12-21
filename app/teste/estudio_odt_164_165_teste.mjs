import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { executeGenerateSpeech } from '../servidor/estudio/runtimes/byok.mjs';
import {
  bindProjectToPersistedAutomationWorkspace,
  normalizePersistedAutomationWorkspaceScope,
} from '../servidor/estudio/estrategias.mjs';

async function withProject(callback) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'estudio-odt-speech-'));
  try {
    return await callback(root, path.join(root, 'projects'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

function speechContext(projectsRoot, overrides = {}) {
  return {
    projectsRoot,
    projectId: 'test-project',
    upstreamApiKey: 'sa-byok-key',
    upstreamBaseUrl: 'https://api.senseaudio.cn',
    ...overrides,
  };
}

test('OD164 · calls SenseAudio TTS, stores MP3 bytes, and returns project URL', async () => {
  await withProject(async (_root, projectsRoot) => {
    const bytes = Buffer.from([0x49, 0x44, 0x33, 0x04]);
    let request;
    const result = await executeGenerateSpeech(
      { text: '  hello  ' },
      speechContext(projectsRoot, {
        fetchImpl: async (url, init) => {
          request = { url, init };
          return new Response(JSON.stringify({
            data: { audio: bytes.toString('hex') },
            base_resp: { status_code: 0, status_msg: 'success' },
          }));
        },
      }),
    );
    assert.equal(request.url, 'https://api.senseaudio.cn/v1/t2a_v2');
    assert.equal(request.init.method, 'POST');
    assert.equal(request.init.redirect, 'error');
    assert.equal(request.init.headers.authorization, 'Bearer sa-byok-key');
    assert.deepEqual(JSON.parse(request.init.body), {
      model: 'senseaudio-tts-1.5-260319',
      text: 'hello',
      stream: false,
      voice_setting: { voice_id: 'female_0033_b', speed: 1, vol: 1, pitch: 0 },
      audio_setting: {
        format: 'mp3', sample_rate: 32000, bitrate: 128000, channel: 2,
      },
    });
    assert.equal(result.ok, true);
    const filename = result.url.split('/').pop();
    assert.deepEqual(
      await fs.readFile(path.join(projectsRoot, 'test-project', filename)),
      bytes,
    );
  });
});

test('OD164 · appends TTS to an already versioned gateway path', async () => {
  await withProject(async (_root, projectsRoot) => {
    let endpoint;
    const result = await executeGenerateSpeech({ text: 'hello' }, speechContext(
      projectsRoot,
      {
        upstreamBaseUrl: 'https://gateway.example.com/api/v1/openai',
        fetchImpl: async (url) => {
          endpoint = url;
          return new Response(JSON.stringify({ data: { audio: '494433' } }));
        },
      },
    ));
    assert.equal(endpoint, 'https://gateway.example.com/api/v1/openai/t2a_v2');
    assert.equal(result.ok, true);
  });
});

test('OD164 · rejects missing text before making a request', async () => {
  let called = false;
  const result = await executeGenerateSpeech({ text: '  ' }, {
    fetchImpl: async () => { called = true; },
  });
  assert.deepEqual(result, { ok: false, error: 'text is required' });
  assert.equal(called, false);
});

test('OD164 · reports malformed upstream JSON and network errors', async () => {
  await withProject(async (_root, projectsRoot) => {
    const malformed = await executeGenerateSpeech({ text: 'hello' }, speechContext(
      projectsRoot,
      { fetchImpl: async () => new Response('not json') },
    ));
    assert.match(malformed.error, /senseaudio speech non-JSON/);
    const network = await executeGenerateSpeech({ text: 'hello' }, speechContext(
      projectsRoot,
      { fetchImpl: async () => { throw new Error('network down'); } },
    ));
    assert.deepEqual(network, { ok: false, error: 'network down' });
  });
});

test('OD164 · passes redirect:error so redirected providers fail closed', async () => {
  await withProject(async (_root, projectsRoot) => {
    let redirectMode;
    const result = await executeGenerateSpeech({ text: 'hello' }, speechContext(
      projectsRoot,
      {
        fetchImpl: async (_url, init) => {
          redirectMode = init.redirect;
          throw new TypeError('redirect mode is set to error');
        },
      },
    ));
    assert.equal(redirectMode, 'error');
    assert.deepEqual(result, { ok: false, error: 'redirect mode is set to error' });
  });
});

test('OD164 · rejects malformed hex audio before writing a file', async () => {
  await withProject(async (_root, projectsRoot) => {
    for (const audio of ['aaZZ', 'abc']) {
      const result = await executeGenerateSpeech({ text: 'hello' }, speechContext(
        projectsRoot,
        {
          fetchImpl: async () => new Response(JSON.stringify({ data: { audio } })),
        },
      ));
      assert.equal(result.ok, false);
      assert.match(result.error, /invalid hex audio/);
    }
    const files = await fs.readdir(path.join(projectsRoot, 'test-project'));
    assert.deepEqual(files, []);
  });
});

test('OD165 · normalizes only complete persisted workspace pairs', () => {
  assert.deepEqual(normalizePersistedAutomationWorkspaceScope({
    workspaceId: ' workspace-a ',
    workspaceMemberId: ' member-a ',
  }), { workspaceId: 'workspace-a', workspaceMemberId: 'member-a' });
  for (const value of [undefined, null, {}, { workspaceId: 'workspace-a' }, []]) {
    assert.equal(normalizePersistedAutomationWorkspaceScope(value), null);
  }
});

test('OD165 · binds the exact persisted workspace address without membership lookup', () => {
  let received;
  bindProjectToPersistedAutomationWorkspace(
    (input) => { received = input; },
    { workspaceId: 'workspace-a', workspaceMemberId: 'member-a' },
    'project-a',
    123,
  );
  assert.deepEqual(received, {
    projectId: 'project-a',
    workspaceId: 'workspace-a',
    visibility: 'personal',
    resourceState: 'active',
    createdByWorkspaceMemberId: 'member-a',
    updatedByWorkspaceMemberId: 'member-a',
    syncState: 'local_only',
    resourceHubResourceId: null,
    cloudTombstonedAt: null,
    createdAt: 123,
    updatedAt: 123,
  });
});

test('OD165 · historical automation without scope stays unbound', () => {
  let called = false;
  bindProjectToPersistedAutomationWorkspace(() => { called = true; }, null, 'p', 1);
  assert.equal(called, false);
});
