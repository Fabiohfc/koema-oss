import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { executarMediaGenerate } from '../servidor/estudio/cli/media_generate.mjs';
import { criarCicloTarefasMidia } from '../servidor/estudio/mcp/media-tasks.mjs';
import {
  criarMcpEstudio,
  DEFINICOES_FERRAMENTAS_ESTUDIO,
  autorizarRequisicaoMidia,
  iniciarServidorMcpEstudio,
} from '../servidor/estudio/mcp/index.mjs';
import { executarCLI } from '../servidor/estudio/cli/index.mjs';
import {
  gerarComRegistroOD,
  providerForModel,
  resolverConfigProvedor,
} from '../servidor/estudio/mcp/media-provider.mjs';

const executar = (args, opcoes = {}) => {
  const chamadas = [];
  let saida = '';
  let erro = '';
  let flushes = 0;
  return executarMediaGenerate(args, {
    chamarMcp: async (...entrada) => {
      chamadas.push(entrada);
      return { taskId: 'task-1', status: 'queued' };
    },
    stdout: { write: texto => { saida += texto; } },
    stderr: { write: texto => { erro += texto; } },
    env: { OD_PROJECT_ID: 'p1' },
    flush: async () => { flushes += 1; },
    ...opcoes,
  }).then(codigo => ({ codigo, chamadas, saida, erro, flushes }));
};

test('OD192 · help retorna antes de validar parâmetros de geração', async () => {
  for (const flag of ['--help', '--h']) {
    const resultado = await executar([flag], { env: {} });
    assert.equal(resultado.codigo, 0);
    assert.match(resultado.saida, /media generate --surface/);
    assert.equal(resultado.chamadas.length, 0);
  }
});

test('OD192 · help funciona com projeto injetado pelo runtime', async () => {
  const resultado = await executar(['--help'], { env: { OD_PROJECT_ID: 'project-media' } });
  assert.equal(resultado.codigo, 0);
  assert.match(resultado.saida, /media generate --surface/);
  assert.equal(resultado.chamadas.length, 0);
});

test('OD192 · help funciona no contexto de projeto e não dispara geração', async () => {
  const resultado = await executar(['--surface', 'image', '--model', 'vela/model', '--help']);
  assert.equal(resultado.codigo, 0);
  assert.equal(resultado.chamadas.length, 0);
});

for (const args of [['help'], ['--help'], ['scaffold', '--help']]) {
  test(`OD192 · preserves media help entry ${args.join(' ')}`, async () => {
    const resultado = await executar(args, { env: {} });
    assert.equal(resultado.codigo, 0);
    assert.match(resultado.saida, /media generate --surface/);
    assert.equal(resultado.chamadas.length, 0);
  });
}

test('OD192 · exige projeto quando não há token', async () => {
  await assert.rejects(executar(['--surface', 'image', '--model', 'm'], { env: {} }), /project id required/);
});

test('OD192 · exige superfície válida', async () => {
  await assert.rejects(executar(['--surface', '3d', '--model', 'm']), /surface must be one of/);
});

test('OD192 · exige modelo', async () => {
  await assert.rejects(executar(['--surface', 'image']), /--model required/);
});

test('OD192 · envia as cinco imagens e preserva o campo primário legado', async () => {
  const imagens = ['um.png', 'dois.png', 'tres.png', 'quatro.png', 'cinco.png'];
  const resultado = await executar([
    '--surface', 'image', '--model', 'vela/gpt-image-2', '--prompt', 'Editar',
    ...imagens.flatMap(imagem => ['--image', imagem]),
  ]);
  const payload = resultado.chamadas[0][1];
  assert.equal(payload.image, 'um.png');
  assert.deepEqual(payload.images, imagens);
});

test('OD192 · rejeita seis imagens Vela antes de chamar o MCP', async () => {
  const args = ['--surface', 'image', '--model', 'vela/gpt-image-2'];
  args.push(...Array.from({ length: 6 }, (_, i) => ['--image', `ref-${i}.png`]).flat());
  await assert.rejects(executar(args), /at most 5 --image values/);
});

test('OD192 · lê prompt longo de arquivo e envia ao despacho', async () => {
  const resultado = await executar([
    '--surface', 'image', '--model', 'm', '--prompt-file', '/tmp/prompt.txt',
  ], { lerArquivo: async () => 'prompt longo' });
  assert.equal(resultado.chamadas[0][1].prompt, 'prompt longo');
});

test('OD192 · lê prompt de stdin quando prompt-file é hífen', async () => {
  const resultado = await executar([
    '--surface', 'image', '--model', 'm', '--prompt-file', '-',
  ], { stdin: 'prompt via stdin' });
  assert.equal(resultado.chamadas[0][1].prompt, 'prompt via stdin');
});

test('OD192 · inline prompt tem precedência sobre prompt-file', async () => {
  const resultado = await executar([
    '--surface', 'image', '--model', 'm', '--prompt', 'inline', '--prompt-file', '/tmp/prompt',
  ], { lerArquivo: async () => 'arquivo' });
  assert.equal(resultado.chamadas[0][1].prompt, 'inline');
});

test('OD192 · converte opções numéricas e preserva loop', async () => {
  const resultado = await executar([
    '--surface', 'video', '--model', 'm', '--length', '8', '--duration', '12',
    '--prompt-influence', '0.5', '--loop',
  ]);
  assert.equal(resultado.chamadas[0][1].length, 8);
  assert.equal(resultado.chamadas[0][1].duration, 12);
  assert.equal(resultado.chamadas[0][1].promptInfluence, 0.5);
  assert.equal(resultado.chamadas[0][1].loop, true);
});

test('OD192 · preserva envelope seguro de erro MCP sem detalhes internos', async () => {
  const resultado = await executar([
    '--surface', 'image', '--model', 'test-model', '--prompt', 'Draw',
  ], {
    chamarMcp: async () => {
      const erro = new Error('media generation is disabled for this run');
      Object.assign(erro, {
        code: 'MEDIA_EXECUTION_DISABLED',
        retryable: false,
        details: { internalPath: '/private/media-config.json', runId: 'run-secret' },
      });
      throw erro;
    },
  });
  assert.equal(resultado.codigo, 4);
  assert.equal(resultado.saida, '');
  assert.deepEqual(JSON.parse(resultado.erro), {
    error: {
      code: 'MEDIA_EXECUTION_DISABLED',
      message: 'media generation is disabled for this run',
      retryable: false,
      nextStep: 'unsupported',
    },
  });
  assert.doesNotMatch(resultado.erro, /internalPath|run-secret/);
});

test('OD192 · faz flush do envelope estruturado grande antes de retornar', async () => {
  const message = 'x'.repeat(2 * 1024 * 1024);
  const resultado = await executar([
    '--surface', 'image', '--model', 'test-model', '--prompt', 'Draw',
  ], {
    chamarMcp: async () => {
      const erro = new Error(message);
      Object.assign(erro, { code: 'provider_error', retryable: true });
      throw erro;
    },
  });
  assert.equal(resultado.codigo, 4);
  assert.deepEqual(JSON.parse(resultado.erro), {
    error: {
      code: 'provider_error',
      message,
      retryable: true,
      nextStep: 'retry-later',
    },
  });
  assert.equal(resultado.flushes, 1);
});

test('OD192 · classifica falha MCP sem envelope sem expor o corpo bruto', async () => {
  const resultado = await executar([
    '--surface', 'image', '--model', 'test-model', '--prompt', 'Draw',
  ], { chamarMcp: async () => { throw new Error('fatal: token=secret at /private/dispatcher'); } });
  assert.equal(resultado.codigo, 4);
  assert.deepEqual(JSON.parse(resultado.erro), {
    error: {
      code: 'MEDIA_DISPATCH_FAILED',
      message: 'media dispatcher failed before generation started',
      nextStep: 'contact-support',
    },
  });
  assert.doesNotMatch(resultado.erro, /secret|private/);
});

test('OD192 · classifica indisponibilidade do dispatcher sem expor rede ou endpoint', async () => {
  const resultado = await executar([
    '--surface', 'image', '--model', 'test-model', '--prompt', 'Draw',
  ], {
    chamarMcp: async () => {
      const erro = new Error('fetch failed at http://private.invalid ECONNREFUSED');
      erro.code = 'MEDIA_DISPATCHER_UNREACHABLE';
      throw erro;
    },
  });
  assert.equal(resultado.codigo, 3);
  assert.deepEqual(JSON.parse(resultado.erro), {
    error: {
      code: 'MEDIA_DISPATCHER_UNREACHABLE',
      message: 'local media dispatcher could not be reached',
      nextStep: 'retry-later',
    },
  });
  assert.doesNotMatch(resultado.erro, /private|ECONNREFUSED/);
});

async function projetoTemporario() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'koema-od192-'));
  return { root, limpar: () => fs.rm(root, { recursive: true, force: true }) };
}

test('OD192 · generation success writes bytes and terminal metadata to project', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    provider: async () => ({ bytes: Buffer.from('fake-png'), mime: 'image/png' }),
  });
  const accepted = await tasks.gerar({ project: 'p', surface: 'image', model: 'gpt-image-2' });
  const done = await tasks.esperar(accepted.taskId, { timeoutMs: 500 });
  assert.equal(done.status, 'done');
  assert.equal(done.file.name, `media/${accepted.taskId}.png`);
  assert.equal(await fs.readFile(path.join(root, done.file.name), 'utf8'), 'fake-png');
  assert.equal(done.file.size, 8);
});

test('OD192 · provider failure persists a structured task error', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const tasks = criarCicloTarefasMidia({ raizProjetos: () => root, provider: async () => {
    throw Object.assign(new Error('upstream busy'), {
      code: 'UPSTREAM_BUSY', status: 503, retryable: true,
    });
  } });
  const accepted = await tasks.gerar({ project: 'p', surface: 'image', model: 'gpt-image-2' });
  const failed = await tasks.esperar(accepted.taskId, { timeoutMs: 500 });
  assert.equal(failed.status, 'failed');
  assert.deepEqual(failed.error, {
    code: 'UPSTREAM_BUSY', message: 'upstream busy', status: 503,
    retryable: true, nextStep: 'retry-later',
  });
  assert.equal((await tasks.obter(accepted.taskId)).error.code, 'UPSTREAM_BUSY');
});

test('OD192 · persisted task metadata round-trips through restart recovery', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    provider: async () => { throw Object.assign(new Error('refused'), {
      code: 'safety_rejection', status: 400, subject: 'prompt', retryable: false,
    }); },
  });
  const accepted = await tasks.gerar({ project: 'p', surface: 'image', model: 'gpt-image-2' });
  const failed = await tasks.esperar(accepted.taskId, { timeoutMs: 500 });
  const restarted = criarCicloTarefasMidia({
    raizProjetos: () => root,
    listarProjetos: () => [{ id: 'p' }],
  });
  assert.deepEqual((await restarted.obter(accepted.taskId)).error, failed.error);
  assert.equal(failed.error.subject, 'prompt');
  assert.equal(failed.error.retryable, false);
});

for (const subject of ['prompt', 'input_image', 'output_image']) {
  test(`OD192 · persisted task retains the ${subject} error subject`, async t => {
    const { root, limpar } = await projetoTemporario();
    t.after(limpar);
    const tasks = criarCicloTarefasMidia({
      raizProjetos: () => root,
      provider: async () => { throw Object.assign(new Error('refused'), {
        code: 'safety_rejection', subject,
      }); },
    });
    const accepted = await tasks.gerar({ project: 'p', surface: 'image', model: 'gpt-image-2' });
    const failed = await tasks.esperar(accepted.taskId, { timeoutMs: 500 });
    assert.equal(failed.error.subject, subject);
  });
}

test('OD192 · persisted errors leave unreported subject and retryability absent', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    provider: async () => { throw Object.assign(new Error('unknown failure'), { code: 'provider_error' }); },
  });
  const accepted = await tasks.gerar({ project: 'p', surface: 'image', model: 'gpt-image-2' });
  const failed = await tasks.esperar(accepted.taskId, { timeoutMs: 500 });
  assert.equal(failed.error.code, 'provider_error');
  assert.equal(failed.error.status, 400);
  assert.equal(Object.hasOwn(failed.error, 'subject'), false);
  assert.equal(Object.hasOwn(failed.error, 'retryable'), false);
});

test('OD192 · recovery drops unknown persisted error subject values', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await fs.mkdir(path.join(root, '.od'), { recursive: true });
  await fs.writeFile(path.join(root, '.od', 'media-tasks.json'), JSON.stringify([{
    id: 'bad-subject', projectId: 'p', status: 'failed', surface: 'image', model: 'm',
    progress: [], file: null, startedAt: 1, endedAt: 2,
    error: { message: 'refused', subject: 'future_subject', retryable: false },
  }]));
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    listarProjetos: () => [{ id: 'p' }],
  });
  const loaded = await tasks.obter('bad-subject');
  assert.equal(Object.hasOwn(loaded.error, 'subject'), false);
  assert.equal(loaded.error.retryable, false);
});

test('OD192 · recovery ignores non-boolean persisted retryable values', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await fs.mkdir(path.join(root, '.od'), { recursive: true });
  await fs.writeFile(path.join(root, '.od', 'media-tasks.json'), JSON.stringify([{
    id: 'bad-retryable', projectId: 'p', status: 'failed', surface: 'image', model: 'm',
    progress: [], file: null, startedAt: 1, endedAt: 2,
    error: { message: 'refused', code: 'safety_rejection', retryable: 'false' },
  }]));
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    listarProjetos: () => [{ id: 'p' }],
  });
  const loaded = await tasks.obter('bad-retryable');
  assert.equal(Object.hasOwn(loaded.error, 'retryable'), false);
});

test('OD192 · slow provider remains pollable and completes on later wait', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let liberar;
  const bloqueio = new Promise(resolve => { liberar = resolve; });
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    provider: async () => { await bloqueio; return { bytes: Buffer.from('ok'), mime: 'image/png' }; },
  });
  const accepted = await tasks.gerar({ project: 'p', surface: 'image', model: 'gpt-image-2' });
  const running = await tasks.esperar(accepted.taskId, { timeoutMs: 1 });
  assert.equal(running.status, 'running');
  assert.equal(running.nextSince, 1);
  liberar();
  assert.equal((await tasks.esperar(accepted.taskId, { since: 1, timeoutMs: 500 })).status, 'done');
});

test('OD192 · task listing includes persisted run ownership for progress cards', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    provider: async () => { await blocked; return { bytes: Buffer.from('x'), mime: 'image/png' }; },
  });
  const accepted = await tasks.gerar({
    project: 'p', runId: 'run-1', surface: 'image', model: 'gpt-image-2',
  });
  const listed = await tasks.listar('p');
  assert.equal(listed.length, 1);
  assert.equal(listed[0].taskId, accepted.taskId);
  assert.equal(listed[0].runId, 'run-1');
  assert.equal(listed[0].surface, 'image');
  release();
  await tasks.esperar(accepted.taskId, { timeoutMs: 500 });
});

test('OD192 · task listing hides terminal rows unless requested', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    provider: async () => ({ bytes: Buffer.from('x'), mime: 'image/png' }),
  });
  const accepted = await tasks.gerar({ project: 'p', surface: 'image', model: 'gpt-image-2' });
  await tasks.esperar(accepted.taskId, { timeoutMs: 500 });
  assert.deepEqual(await tasks.listar('p'), []);
  assert.equal((await tasks.listar('p', { includeTerminal: true })).length, 1);
});

test('OD192 · task listing keeps project rows isolated', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const roots = { p1: path.join(root, 'p1'), p2: path.join(root, 'p2') };
  await Promise.all(Object.values(roots).map(dir => fs.mkdir(dir, { recursive: true })));
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const tasks = criarCicloTarefasMidia({
    raizProjetos: id => roots[id],
    provider: async () => { await blocked; return { bytes: Buffer.from('x'), mime: 'image/png' }; },
  });
  const first = await tasks.gerar({ project: 'p1', surface: 'image', model: 'gpt-image-2' });
  const second = await tasks.gerar({ project: 'p2', surface: 'image', model: 'gpt-image-2' });
  assert.equal((await tasks.listar('p1')).length, 1);
  assert.equal((await tasks.listar('p2')).length, 1);
  release();
  await Promise.all([
    tasks.esperar(first.taskId, { timeoutMs: 500 }),
    tasks.esperar(second.taskId, { timeoutMs: 500 }),
  ]);
});

test('OD192 · task list reports N/M batch coordinates for overlapping work', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    provider: async () => { await blocked; return { bytes: Buffer.from('x'), mime: 'image/png' }; },
  });
  const first = await tasks.gerar({ project: 'p', runId: 'r', surface: 'image', model: 'gpt-image-2' });
  const second = await tasks.gerar({ project: 'p', runId: 'r', surface: 'image', model: 'gpt-image-2' });
  const listed = await tasks.listar('p');
  assert.equal(listed.length, 2);
  assert.equal(listed[0].batchId, first.taskId);
  assert.equal(listed[0].batchSize, 2);
  assert.equal(listed[1].taskId, first.taskId);
  assert.equal(listed[1].batchIndex, 1);
  assert.equal(listed.find(row => row.taskId === second.taskId).batchIndex, 2);
  release();
  await Promise.all([
    tasks.esperar(first.taskId, { timeoutMs: 500 }),
    tasks.esperar(second.taskId, { timeoutMs: 500 }),
  ]);
});

test('OD192 · multi-image references are read from the project and passed to provider', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await fs.writeFile(path.join(root, 'a.png'), 'image-a');
  await fs.writeFile(path.join(root, 'b.png'), 'image-b');
  let received;
  const tasks = criarCicloTarefasMidia({ raizProjetos: () => root, provider: async input => {
    received = input.references;
    return { bytes: Buffer.from('out'), mime: 'image/png' };
  } });
  const accepted = await tasks.gerar({
    project: 'p', surface: 'image', model: 'gpt-image-2',
    image: 'a.png', images: ['a.png', 'b.png'],
  });
  assert.equal((await tasks.esperar(accepted.taskId, { timeoutMs: 500 })).status, 'done');
  assert.deepEqual(received.map(image => image.path), ['a.png', 'b.png']);
  assert.deepEqual(received.map(image => image.bytes.toString()), ['image-a', 'image-b']);
});

test('OD192 · media validation rejects missing project, surface, and model', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const tasks = criarCicloTarefasMidia({ raizProjetos: () => root, provider: async () => assert.fail('provider called') });
  await assert.rejects(tasks.gerar({ surface: 'image', model: 'm' }), /project is required/);
  await assert.rejects(tasks.gerar({ project: 'p', surface: '3d', model: 'm' }), /surface must be/);
  await assert.rejects(tasks.gerar({ project: 'p', surface: 'image' }), /model is required/);
  await assert.rejects(tasks.gerar({ project: 'p', surface: 'image', model: 'unknown-model' }),
    error => error.code === 'MEDIA_MODEL_NOT_FOUND');
});

test('OD192 · provider selection follows the OD model registry families', () => {
  const cases = [
    ['vela/gpt-image-2', 'vela'], ['fal-ai/flux-pro', 'fal'],
    ['leonardo/phoenix', 'leonardo'], ['replicate/ideogram-v3', 'replicate'],
    ['google/imagen-4', 'google'], ['minimax/image-01', 'minimax'],
    ['grok/imagine', 'grok'], ['senseaudio/image-2', 'senseaudio'],
    ['fishaudio/speech', 'fishaudio'], ['elevenlabs/voice', 'elevenlabs'],
    ['openrouter/recraft/recraft-v3', 'openrouter'],
    ['aihubmix-dall-e-3', 'aihubmix'], ['openai/gpt-image-2', 'imagerouter'],
    ['custom-image', 'custom-image'], ['flux-1.1-pro', 'bfl'],
    ['imagen-4', 'google'], ['ideogram-v2', 'replicate'],
    ['gpt-image-2', 'openai'],
  ];
  for (const [model, provider] of cases) assert.equal(providerForModel(model), provider, model);
  assert.throws(() => providerForModel('unknown-model'), { code: 'MEDIA_MODEL_NOT_FOUND' });
});

test('OD192 · injected provider adapter receives resolved config without network', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await fs.mkdir(path.join(root, '.od'), { recursive: true });
  await fs.writeFile(path.join(root, '.od', 'media-config.json'), JSON.stringify({
    providers: { fal: { apiKey: 'fixture-key', baseUrl: 'http://fake.invalid', model: 'wire-model' } },
  }));
  let observed;
  const response = await gerarComRegistroOD({
    providerId: 'fal', projectRoot: root, model: 'catalog-model', surface: 'image', prompt: 'draw',
  }, {
    providerRegistry: {
      fal: async context => {
        observed = context;
        return { bytes: Buffer.from('fixture'), mime: 'image/png' };
      },
    },
    fetchImpl: async () => assert.fail('paid provider network must not run in tests'),
  });
  assert.equal(observed.config.apiKey, 'fixture-key');
  assert.equal(observed.config.baseUrl, 'http://fake.invalid');
  assert.equal(observed.input.model, 'catalog-model');
  assert.deepEqual(response.bytes, Buffer.from('fixture'));
});

test('OD192 · injected provider adapter errors preserve structured classification', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await fs.mkdir(path.join(root, '.od'), { recursive: true });
  await fs.writeFile(path.join(root, '.od', 'media-config.json'), JSON.stringify({
    providers: { fal: { apiKey: 'fixture-key' } },
  }));
  await assert.rejects(gerarComRegistroOD({
    providerId: 'fal', projectRoot: root, model: 'fal-ai/flux', surface: 'image',
  }, {
    providerRegistry: {
      fal: async () => { throw Object.assign(new Error('provider rejected request'), {
        code: 'SAFETY_REJECTION', status: 400, retryable: false,
      }); },
    },
  }), error => error.code === 'SAFETY_REJECTION' && error.status === 400
    && error.retryable === false);
});

test('OD192 · Grok adapter builds the OD image request and parses base64 bytes', async () => {
  let captured;
  const result = await gerarComRegistroOD({
    providerId: 'grok', projectRoot: '/tmp/project', model: 'grok-imagine-image',
    surface: 'image', prompt: 'night city', aspect: '16:9',
  }, {
    env: { OD_GROK_API_KEY: 'fixture-key' },
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return { ok: true, status: 200, json: async () => ({ data: [{ b64_json: 'cG5n' }] }) };
    },
  });
  assert.equal(captured.url, 'https://api.x.ai/v1/images/generations');
  assert.equal(captured.options.headers.authorization, 'Bearer fixture-key');
  assert.deepEqual(JSON.parse(captured.options.body), {
    model: 'grok-imagine-image', prompt: 'night city', n: 1,
    aspect_ratio: '16:9', response_format: 'b64_json',
  });
  assert.equal(result.bytes.toString(), 'png');
});

test('OD192 · Nano Banana builds the official Google request with model override', async () => {
  let captured;
  const result = await gerarComRegistroOD({
    providerId: 'nanobanana', projectRoot: '/tmp/project', model: 'catalog-model',
    surface: 'image', prompt: 'mountain', aspect: '9:16',
  }, {
    env: { OD_NANOBANANA_API_KEY: 'fixture-key' },
    providerRegistry: {},
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return {
        ok: true, status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{
          inlineData: { data: 'cG5n', mimeType: 'image/png' },
        }] } }] }),
      };
    },
  });
  assert.equal(captured.url,
    'https://generativelanguage.googleapis.com/v1beta/models/catalog-model:generateContent');
  assert.equal(captured.options.headers['x-goog-api-key'], 'fixture-key');
  assert.deepEqual(JSON.parse(captured.options.body).generationConfig, {
    responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '9:16', imageSize: '1K' },
  });
  assert.equal(result.bytes.toString(), 'png');
});

test('OD192 · MiniMax builds image reference and keeps its provider-specific base URL', async () => {
  let captured;
  const result = await gerarComRegistroOD({
    providerId: 'minimax', projectRoot: '/tmp/project', model: 'minimax-image-01',
    surface: 'image', prompt: 'portrait', aspect: '2:3',
    references: [{ mime: 'image/jpeg', bytes: Buffer.from('input'), path: 'ref.jpg' }],
  }, {
    env: { OD_MINIMAX_API_KEY: 'fixture-key', OD_MINIMAX_IMAGE_BASE_URL: 'https://fake.invalid/' },
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return { ok: true, status: 200, json: async () => ({ data: { image_base64: ['b3V0'] } }) };
    },
  });
  assert.equal(captured.url, 'https://fake.invalid/v1/image_generation');
  const body = JSON.parse(captured.options.body);
  assert.equal(body.model, 'minimax-image-01');
  assert.equal(body.aspect_ratio, '2:3');
  assert.deepEqual(body.subject_reference, [{
    type: 'character', image_file: 'data:image/jpeg;base64,aW5wdXQ=',
  }]);
  assert.equal(result.bytes.toString(), 'out');
});

test('OD192 · provider HTTP and logical errors retain retry classification', async () => {
  await assert.rejects(gerarComRegistroOD({
    providerId: 'grok', projectRoot: '/tmp/project', model: 'grok-imagine-image', surface: 'image',
  }, {
    env: { OD_GROK_API_KEY: 'fixture-key' },
    fetchImpl: async () => ({
      ok: false, status: 429, json: async () => ({ error: { code: 'rate_limited', message: 'try later' } }),
    }),
  }), error => error.code === 'rate_limited' && error.status === 429 && error.retryable);

  await assert.rejects(gerarComRegistroOD({
    providerId: 'minimax', projectRoot: '/tmp/project', model: 'image-01', surface: 'image',
  }, {
    env: { OD_MINIMAX_API_KEY: 'fixture-key' },
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({
      base_resp: { status_code: 1004, status_msg: 'bad model' },
    }) }),
  }), error => error.code === 'MINIMAX_API_ERROR' && error.retryable);
});

test('OD192 · OpenRouter dispatch strips catalog prefix and uses chat image modalities', async () => {
  let captured;
  const result = await gerarComRegistroOD({
    providerId: 'openrouter', projectRoot: '/tmp/project',
    model: 'openrouter/google/gemini-2.5-flash-image', surface: 'image',
    prompt: 'draw a mountain', aspect: '4:3',
  }, {
    env: { OD_OPENROUTER_API_KEY: 'fixture-key' },
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return {
        ok: true, status: 200,
        json: async () => ({ choices: [{ message: { images: [{
          image_url: { url: 'data:image/png;base64,cG5n' },
        }] } }] }),
      };
    },
  });
  assert.equal(captured.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.deepEqual(JSON.parse(captured.options.body), {
    model: 'google/gemini-2.5-flash-image',
    messages: [{ role: 'user', content: 'draw a mountain' }],
    modalities: ['image', 'text'], stream: false,
    image_config: { aspect_ratio: '4:3', image_size: '1K' },
  });
  assert.equal(result.bytes.toString(), 'png');
});

test('OD192 · references and outputs cannot escape the project root', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    provider: async () => ({ bytes: Buffer.from('x'), mime: 'image/png' }),
  });
  const traversal = await tasks.gerar({
    project: 'p', surface: 'image', model: 'gpt-image-2', image: '../outside.png',
  });
  assert.equal((await tasks.esperar(traversal.taskId, { timeoutMs: 500 })).error.code, 'BAD_REQUEST');
  const output = await tasks.gerar({
    project: 'p', surface: 'image', model: 'gpt-image-2', output: '../outside.png',
  });
  assert.equal((await tasks.esperar(output.taskId, { timeoutMs: 500 })).error.code, 'BAD_REQUEST');
});

test('OD192 · output collision is a task failure and preserves existing bytes', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await fs.writeFile(path.join(root, 'same.png'), 'original');
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    provider: async () => ({ bytes: Buffer.from('replacement'), mime: 'image/png' }),
  });
  const accepted = await tasks.gerar({
    project: 'p', surface: 'image', model: 'gpt-image-2', output: 'same.png',
  });
  assert.equal((await tasks.esperar(accepted.taskId, { timeoutMs: 500 })).status, 'failed');
  assert.equal(await fs.readFile(path.join(root, 'same.png'), 'utf8'), 'original');
});

test('OD192 · MCP exposes generate and poll task schemas', () => {
  const generate = DEFINICOES_FERRAMENTAS_ESTUDIO.find(tool => tool.name === 'generate_media');
  const status = DEFINICOES_FERRAMENTAS_ESTUDIO.find(tool => tool.name === 'get_media_task');
  const wait = DEFINICOES_FERRAMENTAS_ESTUDIO.find(tool => tool.name === 'wait_media_task');
  assert.deepEqual(generate.inputSchema.required, ['project', 'surface', 'model']);
  assert.deepEqual(status.inputSchema.required, ['taskId']);
  assert.deepEqual(wait.inputSchema.required, ['taskId']);
});

test('OD192 · MCP tool runs fake provider and returns readable completed task', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const estudio = { listarProjetos: () => ({ projetos: [] }), obter: () => ({ projeto: { id: 'p' } }) };
  const mcp = criarMcpEstudio({
    estudio, raizProjetos: () => root, idleMs: 0,
    catalogos: { mediaProvider: async () => ({ bytes: Buffer.from('mcp'), mime: 'image/png' }) },
  });
  const accepted = await mcp.chamar('generate_media', {
    project: 'p', surface: 'image', model: 'gpt-image-2', prompt: 'test',
  });
  const done = await mcp.chamar('wait_media_task', {
    taskId: accepted.taskId, since: 0, timeoutMs: 500,
  });
  assert.equal(done.status, 'done');
  assert.equal(await fs.readFile(path.join(root, done.file.name), 'utf8'), 'mcp');
  mcp.fechar();
});

test('OD192 · configured provider API key prefers OD env key without network', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await fs.mkdir(path.join(root, '.od'), { recursive: true });
  await fs.writeFile(path.join(root, '.od', 'media-config.json'), JSON.stringify({
    providers: { openai: { apiKey: 'stored-key', baseUrl: 'https://mock.invalid/v1' } },
  }));
  const config = await resolverConfigProvedor('openai', root, { OD_OPENAI_API_KEY: 'env-key' });
  assert.equal(config.apiKey, 'env-key');
  let request;
  const result = await gerarComRegistroOD({
    projectRoot: root, providerId: 'openai', surface: 'image', model: 'gpt-image-2', prompt: 'x',
  }, {
    env: { OD_OPENAI_API_KEY: 'env-key' },
    fetchImpl: async (url, init) => {
      request = { url, init };
      return { ok: true, json: async () => ({ data: [{ b64_json: Buffer.from('png').toString('base64') }] }) };
    },
  });
  assert.equal(request.url, 'https://mock.invalid/v1/images/generations');
  assert.equal(request.init.headers.authorization, 'Bearer env-key');
  assert.equal(JSON.parse(request.init.body).model, 'gpt-image-2');
  assert.equal(result.bytes.toString(), 'png');
});

test('OD192 · generated tasks survive MCP recreation and can be queried by task id', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const estudio = {
    listarProjetos: () => ({ projetos: [{ id: 'p' }] }),
    obter: () => ({ projeto: { id: 'p' } }),
  };
  const primeiro = criarMcpEstudio({
    estudio, raizProjetos: () => root, idleMs: 0,
    catalogos: { mediaProvider: async () => ({ bytes: Buffer.from('persist'), mime: 'image/png' }) },
  });
  const accepted = await primeiro.chamar('generate_media', {
    project: 'p', surface: 'image', model: 'gpt-image-2',
  });
  await primeiro.chamar('wait_media_task', { taskId: accepted.taskId, timeoutMs: 500 });
  primeiro.fechar();
  const segundo = criarMcpEstudio({ estudio, raizProjetos: () => root, idleMs: 0 });
  const restored = await segundo.chamar('get_media_task', { taskId: accepted.taskId });
  assert.equal(restored.status, 'done');
  assert.equal(await fs.readFile(path.join(root, restored.file.name), 'utf8'), 'persist');
  segundo.fechar();
});

test('OD192 · persisted in-flight task recovers as interrupted after restart', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const estudio = { listarProjetos: () => ({ projetos: [{ id: 'p' }] }) };
  let liberar;
  const bloqueio = new Promise(resolve => { liberar = resolve; });
  const primeiro = criarMcpEstudio({
    estudio, raizProjetos: () => root, idleMs: 0,
    catalogos: { mediaProvider: async () => {
      await bloqueio;
      return { bytes: Buffer.from('late'), mime: 'image/png' };
    } },
  });
  const accepted = await primeiro.chamar('generate_media', {
    project: 'p', surface: 'image', model: 'gpt-image-2',
  });
  const segundo = criarMcpEstudio({ estudio, raizProjetos: () => root, idleMs: 0 });
  const recovered = await segundo.chamar('get_media_task', { taskId: accepted.taskId });
  assert.equal(recovered.status, 'interrupted');
  assert.equal(recovered.error.code, 'MEDIA_TASK_INTERRUPTED');
  liberar();
  await primeiro.chamar('wait_media_task', { taskId: accepted.taskId, timeoutMs: 500 });
  primeiro.fechar();
  segundo.fechar();
});

test('OD192 · wait returns only progress after the requested sequence number', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const tasks = criarCicloTarefasMidia({
    raizProjetos: () => root,
    provider: async input => {
      input.onProgress?.('provider accepted');
      return { bytes: Buffer.from('ok'), mime: 'image/png' };
    },
  });
  const accepted = await tasks.gerar({ project: 'p', surface: 'image', model: 'gpt-image-2' });
  const done = await tasks.esperar(accepted.taskId, { since: 1, timeoutMs: 500 });
  assert.deepEqual(done.progress, ['provider accepted', 'generation completed']);
  await assert.rejects(tasks.obter('missing'), error => error.code === 'MEDIA_TASK_NOT_FOUND');
});

test('OD192 · CLI media generate waits for terminal result without network', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const estudio = {
    listarProjetos: () => ({ projetos: [{ id: 'p' }] }),
    obter: () => ({ projeto: { id: 'p' } }),
  };
  const mcp = criarMcpEstudio({
    estudio, raizProjetos: () => root, idleMs: 0,
    catalogos: { mediaProvider: async () => ({ bytes: Buffer.from('cli'), mime: 'image/png' }) },
  });
  let stdout = '';
  const code = await executarCLI([
    'media', 'generate', '--project', 'p', '--surface', 'image', '--model', 'gpt-image-2',
  ], {
    chamar: (name, args) => mcp.chamar(name, args),
    stdout: { write: text => { stdout += text; } },
    stderr: { write: () => {} },
  });
  assert.equal(code, 0);
  const result = JSON.parse(stdout);
  assert.equal(await fs.readFile(path.join(root, result.file.name), 'utf8'), 'cli');
  mcp.fechar();
});

test('OD192 · CLI media status queries task snapshot without waiting', async () => {
  let call;
  let output = '';
  const code = await executarCLI(['media', 'status', 'task-42'], {
    chamar: async (...args) => { call = args; return { taskId: 'task-42', status: 'running' }; },
    stdout: { write: text => { output += text; } },
  });
  assert.equal(code, 0);
  assert.deepEqual(call, ['get_media_task', { taskId: 'task-42' }]);
  assert.match(output, /"running"/);
});

test('OD192 · provider adapters preserve provider-specific auth and request mapping', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const cases = [
    ['volcengine', 'image', 'doubao-seedream-3-0-t2i-250415', 'Bearer volcengine-key',
      'https://mock.invalid/api/v3/images/generations'],
    ['fal', 'image', 'fal-ai/flux-pro-ultra', 'Key fal-key', 'https://mock.invalid/fal-ai/flux-pro-ultra'],
    ['leonardo', 'image', 'leonardo-phoenix', 'Bearer leo-key',
      'https://mock.invalid/api/rest/v1/generations'],
    ['elevenlabs', 'audio', 'elevenlabs-v3', 'xi-api-key:eleven-key',
      'https://mock.invalid/v1/text-to-speech/voice%201?output_format=mp3_44100_128'],
    ['senseaudio', 'image', 'senseaudio-image-2.0-260319', 'Bearer senseaudio-key',
      'https://mock.invalid/v1/image/sync'],
    ['fishaudio', 'audio', 'fish-speech-1.5', 'Bearer fishaudio-key', 'https://mock.invalid/v1/tts'],
  ];
  await fs.mkdir(path.join(root, '.od'), { recursive: true });
  await fs.writeFile(path.join(root, '.od', 'media-config.json'), JSON.stringify({
    providers: {
      volcengine: { baseUrl: 'https://mock.invalid/api/v3' },
      fal: { baseUrl: 'https://mock.invalid' },
      leonardo: { baseUrl: 'https://mock.invalid/api/rest/v1' },
      elevenlabs: { baseUrl: 'https://mock.invalid' },
      senseaudio: { baseUrl: 'https://mock.invalid' },
      fishaudio: { baseUrl: 'https://mock.invalid' },
    },
  }));
  for (const [providerId, surface, model, authorization, expectedUrl] of cases) {
    const keyName = {
      volcengine: 'OD_VOLCENGINE_API_KEY', fal: 'OD_FAL_KEY',
      leonardo: 'OD_LEONARDO_API_KEY', elevenlabs: 'OD_ELEVENLABS_API_KEY',
      senseaudio: 'OD_SENSEAUDIO_API_KEY', fishaudio: 'OD_FISHAUDIO_API_KEY',
    }[providerId];
    const requests = [];
    const responseBody = providerId === 'volcengine' ? { data: [{ b64_json: 'cG5n' }] }
      : providerId === 'fal' ? { images: [{ url: 'https://asset.invalid/image.png' }] }
        : providerId === 'leonardo' ? { sdGenerationJob: { generationId: 'g1' } }
          : providerId === 'senseaudio' ? { url: 'https://asset.invalid/image.png' }
            : null;
    const fetchImpl = async (url, init) => {
      requests.push({ url: String(url), init });
      if (String(url).includes('asset.invalid')) {
        return new Response(Buffer.from('png'), { status: 200 });
      }
      if (providerId === 'leonardo' && init?.method !== 'POST') {
        return new Response(JSON.stringify({ generations_by_pk: {
          status: 'COMPLETE', generated_images: [{ url: 'https://asset.invalid/image.png' }],
        } }), { status: 200 });
      }
      return new Response(providerId === 'elevenlabs' || providerId === 'fishaudio'
        ? Buffer.from('audio') : JSON.stringify(responseBody), { status: 200 });
    };
    const result = await gerarComRegistroOD({ projectRoot: root, providerId, surface, model,
      prompt: 'OD192 adapter', voice: 'voice 1', audioKind: 'speech',
    }, { env: { [keyName]: `${providerId === 'elevenlabs' ? 'eleven' : providerId === 'leonardo' ? 'leo' : providerId}-key`,
      OD_MEDIA_POLL_INTERVAL_MS: '0', OD_LEONARDO_MAX_POLL_MS: '100' }, fetchImpl });
    const request = requests[0];
    assert.equal(request.url, expectedUrl, providerId);
    const headers = request.init.headers;
    if (authorization.startsWith('xi-api-key:')) {
      assert.equal(headers['xi-api-key'], 'eleven-key');
      assert.equal(JSON.parse(request.init.body).model_id, 'eleven_v3');
    } else {
      assert.equal(headers.authorization, authorization, providerId);
    }
    if (providerId === 'leonardo') {
      assert.equal(requests[1].url, 'https://mock.invalid/api/rest/v1/generations/g1');
      assert.equal(requests[2].url, 'https://asset.invalid/image.png');
    }
    assert.ok(result.bytes.length > 0, providerId);
  }
});

test('OD192 · Vela uses the injected command adapter and preserves workspace inputs', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let received;
  const result = await gerarComRegistroOD({ projectRoot: root, providerId: 'vela',
    surface: 'image', model: 'vela/gpt-image-2', prompt: 'vela prompt', workspaceId: 'w-1' }, {
    env: { OD_VELA_API_KEY: 'vela-key' },
    providerRegistry: { vela: async value => {
      received = value;
      return { bytes: Buffer.from('vela-image'), mime: 'image/png', providerId: 'vela' };
    } },
  });
  assert.equal(received.config.apiKey, 'vela-key');
  assert.equal(received.input.workspaceId, 'w-1');
  assert.equal(result.bytes.toString(), 'vela-image');
});

test('OD192 · HTTP media authorization fails closed and forwards tool scope to verifier', async () => {
  const request = { headers: { authorization: 'Bearer scoped-token' } };
  const call = { ferramenta: 'generate_media', argumentos: { project: 'p1' } };
  assert.equal(await autorizarRequisicaoMidia(request, call), false);
  let verifierInput;
  const allowed = await autorizarRequisicaoMidia(request, call, async (req, requestData) => {
    verifierInput = { authorization: req.headers.authorization, ...requestData };
    return req.headers.authorization === 'Bearer scoped-token'
      && requestData.argumentos.project === 'p1';
  });
  assert.equal(allowed, true);
  assert.equal(verifierInput.authorization, 'Bearer scoped-token');
  assert.equal(verifierInput.ferramenta, 'generate_media');
  assert.equal(await autorizarRequisicaoMidia(request, call, async () => { throw new Error('bad'); }), false);
});

test('OD192 · Fal queue and Volcengine video poll with fake fetch until asset download', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await fs.mkdir(path.join(root, '.od'), { recursive: true });
  await fs.writeFile(path.join(root, '.od', 'media-config.json'), JSON.stringify({ providers: {
    fal: { baseUrl: 'https://mock.invalid' },
    volcengine: { baseUrl: 'https://mock.invalid/api/v3' },
  } }));
  const falCalls = [];
  const fal = await gerarComRegistroOD({ projectRoot: root, providerId: 'fal', surface: 'image',
    model: 'fal-ai/flux-pro-ultra', prompt: 'queue test', aspect: '16:9' }, {
    env: { OD_FAL_KEY: 'fal-key', OD_MEDIA_POLL_INTERVAL_MS: '0' },
    fetchImpl: async (url, init) => {
      falCalls.push({ url: String(url), init });
      if (init?.method === 'POST') return new Response(JSON.stringify({
        status_url: 'https://mock.invalid/status/1', response_url: 'https://mock.invalid/result/1',
      }), { status: 200 });
      if (String(url).includes('/status/')) return new Response(JSON.stringify({ status: 'COMPLETED' }), { status: 200 });
      if (String(url).includes('/result/')) return new Response(JSON.stringify({
        images: [{ url: 'https://asset.invalid/fal.png' }],
      }), { status: 200 });
      return new Response(Buffer.from('fal-video-or-image'), { status: 200 });
    },
  });
  assert.equal(fal.bytes.toString(), 'fal-video-or-image');
  assert.equal(falCalls[0].init.headers.authorization, 'Key fal-key');
  assert.equal(JSON.parse(falCalls[0].init.body).aspect_ratio, '16:9');
  assert.equal(falCalls[1].url, 'https://mock.invalid/status/1?logs=0');

  const volcCalls = [];
  const volc = await gerarComRegistroOD({ projectRoot: root, providerId: 'volcengine',
    surface: 'video', model: 'doubao-seedance-2-0-260128', prompt: 'animate', length: 6 }, {
    env: { OD_VOLCENGINE_API_KEY: 'volc-key', OD_MEDIA_POLL_INTERVAL_MS: '0',
      OD_VOLCENGINE_VIDEO_MAX_POLL_MS: '100' },
    fetchImpl: async (url, init) => {
      volcCalls.push({ url: String(url), init });
      if (init?.method === 'POST') return new Response(JSON.stringify({ id: 'volc-task-1' }), { status: 200 });
      if (String(url).includes('/tasks/')) return new Response(JSON.stringify({
        status: 'succeeded', content: { video_url: 'https://asset.invalid/volc.mp4' },
      }), { status: 200 });
      return new Response(Buffer.from('volc-video'), { status: 200 });
    },
  });
  assert.equal(volc.bytes.toString(), 'volc-video');
  assert.equal(volcCalls[0].url, 'https://mock.invalid/api/v3/contents/generations/tasks');
  assert.match(JSON.parse(volcCalls[0].init.body).content[0].text, /--duration 6/);
  assert.equal(volcCalls[1].init.headers.authorization, 'Bearer volc-key');
});

test('OD192 · ElevenLabs SFX keeps source duration bounds, model alias, and controls', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await fs.mkdir(path.join(root, '.od'), { recursive: true });
  await fs.writeFile(path.join(root, '.od', 'media-config.json'), JSON.stringify({
    providers: { elevenlabs: { baseUrl: 'https://mock.invalid' } },
  }));
  for (const [duration, expected] of [[0, 0.5], [16, 16], [120, 30]]) {
    let body;
    const result = await gerarComRegistroOD({ projectRoot: root, providerId: 'elevenlabs',
      surface: 'audio', model: 'elevenlabs-sfx', audioKind: 'sfx', prompt: 'Whoosh',
      duration, loop: true, promptInfluence: 0.72 }, {
      env: { OD_ELEVENLABS_API_KEY: 'eleven-key' },
      fetchImpl: async (_url, init) => {
        body = JSON.parse(init.body);
        return new Response(Buffer.from('mp3'), { status: 200 });
      },
    });
    assert.equal(body.model_id, 'eleven_text_to_sound_v2');
    assert.equal(body.duration_seconds, expected);
    assert.equal(body.prompt_influence, 0.72);
    assert.equal(body.loop, true);
    assert.equal(result.mime, 'audio/mpeg');
  }
});

test('OD192 · SenseAudio TTS and FishAudio model aliases map request bodies', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await fs.mkdir(path.join(root, '.od'), { recursive: true });
  await fs.writeFile(path.join(root, '.od', 'media-config.json'), JSON.stringify({ providers: {
    senseaudio: { baseUrl: 'https://mock.invalid' },
    fishaudio: { baseUrl: 'https://mock.invalid' },
  } }));
  let senseBody;
  const sense = await gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
    surface: 'audio', model: 'senseaudio-tts', prompt: 'Hello', voice: 'voice-x' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async (_url, init) => {
      senseBody = JSON.parse(init.body);
      return new Response(JSON.stringify({ data: { audio: Buffer.from('sense').toString('hex') } }),
        { status: 200 });
    },
  });
  assert.equal(senseBody.model, 'senseaudio-tts-1.5-260319');
  assert.equal(senseBody.voice_setting.voice_id, 'voice-x');
  assert.equal(sense.bytes.toString(), 'sense');

  let fishBody;
  const fish = await gerarComRegistroOD({ projectRoot: root, providerId: 'fishaudio',
    surface: 'audio', model: 'fish-speech-2', prompt: 'Hello', voice: 'voice-y' }, {
    env: { OD_FISHAUDIO_API_KEY: 'fish-key' },
    fetchImpl: async (_url, init) => {
      fishBody = JSON.parse(init.body);
      return new Response(Buffer.from('fish'), { status: 200 });
    },
  });
  assert.equal(fishBody.model, 'speech-1.6');
  assert.equal(fishBody.reference_id, 'voice-y');
  assert.equal(fish.bytes.toString(), 'fish');
});

test('OD192 · ElevenLabs speech uses voice id, wire model, and documented voice settings', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const calls = [];
  const result = await gerarComRegistroOD({ projectRoot: root, providerId: 'elevenlabs',
    surface: 'audio', model: 'elevenlabs-v3', prompt: 'Narration', voice: 'voice-123' }, {
    env: { OD_ELEVENLABS_API_KEY: 'eleven-key' },
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response(Buffer.from('mp3'), { status: 200 });
    },
  });
  assert.equal(calls[0].url,
    'https://api.elevenlabs.io/v1/text-to-speech/voice-123?output_format=mp3_44100_128');
  assert.deepEqual(calls[0].init.headers, {
    'xi-api-key': 'eleven-key', 'content-type': 'application/json',
  });
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    text: 'Narration', model_id: 'eleven_v3',
    voice_settings: { stability: 1, similarity_boost: 1, style: 0, speed: 1,
      use_speaker_boost: true },
  });
  assert.equal(result.bytes.toString(), 'mp3');
});

for (const [duration, expected] of [[0, 0.5], [16, 16], [120, 30]]) {
  test(`OD192 · ElevenLabs SFX duration ${duration} preserves the source clamp`, async t => {
    const { root, limpar } = await projetoTemporario();
    t.after(limpar);
    let requestBody;
    await gerarComRegistroOD({ projectRoot: root, providerId: 'elevenlabs', surface: 'audio',
      model: 'elevenlabs-sfx', audioKind: 'sfx', prompt: 'Whoosh', duration }, {
      env: { OD_ELEVENLABS_API_KEY: 'eleven-key' },
      fetchImpl: async (_url, init) => {
        requestBody = JSON.parse(init.body);
        return new Response(Buffer.from('mp3'), { status: 200 });
      },
    });
    assert.equal(requestBody.duration_seconds, expected);
    assert.equal(requestBody.model_id, 'eleven_text_to_sound_v2');
  });
}

test('OD192 · ElevenLabs SFX forwards loop and prompt influence controls', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let requestBody;
  await gerarComRegistroOD({ projectRoot: root, providerId: 'elevenlabs', surface: 'audio',
    model: 'elevenlabs-sfx', audioKind: 'sfx', prompt: 'Whoosh', duration: 12,
    loop: true, promptInfluence: 0.72 }, {
    env: { OD_ELEVENLABS_API_KEY: 'eleven-key' },
    fetchImpl: async (_url, init) => {
      requestBody = JSON.parse(init.body);
      return new Response(Buffer.from('mp3'), { status: 200 });
    },
  });
  assert.equal(requestBody.loop, true);
  assert.equal(requestBody.prompt_influence, 0.72);
});

for (const [prompt, errorCode] of [[' ', 'ELEVENLABS_EMPTY_PROMPT'],
  ['x'.repeat(451), 'ELEVENLABS_PROMPT_TOO_LONG']]) {
  test(`OD192 · ElevenLabs rejects invalid SFX prompt (${errorCode}) before network`, async t => {
    const { root, limpar } = await projetoTemporario();
    t.after(limpar);
    let called = false;
    await assert.rejects(gerarComRegistroOD({ projectRoot: root, providerId: 'elevenlabs',
      surface: 'audio', model: 'elevenlabs-sfx', audioKind: 'sfx', prompt }, {
      env: { OD_ELEVENLABS_API_KEY: 'eleven-key' },
      fetchImpl: async () => { called = true; return new Response(); },
    }), error => error.code === errorCode);
    assert.equal(called, false);
  });
}

test('OD192 · ElevenLabs rejects blank speech prompt before provider calls', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let called = false;
  await assert.rejects(gerarComRegistroOD({ projectRoot: root, providerId: 'elevenlabs',
    surface: 'audio', model: 'elevenlabs-v3', prompt: '   ' }, {
    env: { OD_ELEVENLABS_API_KEY: 'eleven-key' },
    fetchImpl: async () => { called = true; return new Response(); },
  }), error => error.code === 'ELEVENLABS_EMPTY_PROMPT');
  assert.equal(called, false);
});

test('OD192 · ElevenLabs defaults a missing SFX duration to five seconds', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let requestBody;
  await gerarComRegistroOD({ projectRoot: root, providerId: 'elevenlabs', surface: 'audio',
    model: 'elevenlabs-sfx', audioKind: 'sfx', prompt: 'Whoosh' }, {
    env: { OD_ELEVENLABS_API_KEY: 'eleven-key' },
    fetchImpl: async (_url, init) => {
      requestBody = JSON.parse(init.body);
      return new Response(Buffer.from('mp3'), { status: 200 });
    },
  });
  assert.equal(requestBody.duration_seconds, 5);
});

for (const [name, input, expected] of [
  ['SenseAudio default voice and TTS model', { prompt: 'Hello' },
    { voice_id: 'female_0033_b', model: 'senseaudio-tts-1.5-260319' }],
  ['SenseAudio custom voice', { prompt: 'Hello', voice: 'male_0001_a' },
    { voice_id: 'male_0001_a', model: 'senseaudio-tts-1.5-260319' }],
]) {
  test(`OD192 · ${name} maps request body and returns audio`, async t => {
    const { root, limpar } = await projetoTemporario();
    t.after(limpar);
    let requestBody;
    const result = await gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
      surface: 'audio', model: 'senseaudio-tts', ...input }, {
      env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
      fetchImpl: async (_url, init) => {
        requestBody = JSON.parse(init.body);
        return new Response(JSON.stringify({ data: { audio: '6869' } }), { status: 200 });
      },
    });
    assert.deepEqual({ voice_id: requestBody.voice_setting.voice_id, model: requestBody.model },
      expected);
    assert.equal(result.bytes.toString(), 'hi');
  });
}

test('OD192 · SenseAudio TTS uses canonical base URL when provider config omits it', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let requestUrl;
  await gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio', surface: 'audio',
    model: 'senseaudio-tts', prompt: 'Hello' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async url => {
      requestUrl = String(url);
      return new Response(JSON.stringify({ data: { audio: '6869' } }), { status: 200 });
    },
  });
  assert.equal(requestUrl, 'https://api.senseaudio.cn/v1/t2a_v2');
});

test('OD192 · SenseAudio reads OD API key when media config has no key', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let authorization;
  await gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio', surface: 'audio',
    model: 'senseaudio-tts', prompt: 'Hello' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'env-sense-key' },
    fetchImpl: async (_url, init) => {
      authorization = init.headers.authorization;
      return new Response(JSON.stringify({ data: { audio: '6869' } }), { status: 200 });
    },
  });
  assert.equal(authorization, 'Bearer env-sense-key');
});

test('OD192 · SenseAudio rejects a missing API key before provider calls', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let called = false;
  await assert.rejects(gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
    surface: 'audio', model: 'senseaudio-tts', prompt: 'Hello' }, {
    env: {}, fetchImpl: async () => { called = true; return new Response(); },
  }), error => error.code === 'MEDIA_PROVIDER_NOT_CONFIGURED');
  assert.equal(called, false);
});

test('OD192 · SenseAudio surfaces upstream logical TTS failures', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await assert.rejects(gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
    surface: 'audio', model: 'senseaudio-tts', prompt: 'Hello' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async () => new Response(JSON.stringify({ base_resp: {
      status_code: 7, status_msg: 'upstream rejected request',
    } }), { status: 200 }),
  }), error => error.code === 'SENSEAUDIO_API_ERROR'
    && error.message === 'senseaudio tts api error 7: upstream rejected request');
});

test('OD192 · SenseAudio rejects a missing audio payload', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await assert.rejects(gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
    surface: 'audio', model: 'senseaudio-tts', prompt: 'Hello' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async () => new Response(JSON.stringify({ data: {} }), { status: 200 }),
  }), error => error.code === 'MEDIA_PROVIDER_INVALID_RESPONSE');
});

test('OD192 · SenseAudio forwards status and a truncated HTTP error body', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await assert.rejects(gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
    surface: 'audio', model: 'senseaudio-tts', prompt: 'Hello' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async () => new Response('unauthorized', { status: 401 }),
  }), error => error.status === 401 && error.message === 'senseaudio tts 401: unauthorized');
});

test('OD192 · SenseAudio image maps aspect ratio and downloads the generated bytes', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const calls = [];
  const result = await gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
    surface: 'image', model: 'senseaudio-image-2.0-260319', prompt: 'Poster', aspect: '16:9' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).includes('asset.invalid')) return new Response(Buffer.from('png'));
      return new Response(JSON.stringify({ url: 'https://asset.invalid/poster.png' }));
    },
  });
  assert.equal(JSON.parse(calls[0].init.body).size, '1280x720');
  assert.equal(result.bytes.toString(), 'png');
});

test('OD192 · SenseAudio image reports provider logical failure verbatim', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await assert.rejects(gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
    surface: 'image', model: 'senseaudio-image-2.0-260319', prompt: 'Poster' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async () => new Response(JSON.stringify({ error_message: 'image rejected' })),
  }), error => error.code === 'SENSEAUDIO_API_ERROR'
    && error.message === 'senseaudio image api error: image rejected');
});

test('OD192 · SenseAudio image rejects a response without an image URL', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await assert.rejects(gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
    surface: 'image', model: 'senseaudio-image-2.0-260319', prompt: 'Poster' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async () => new Response(JSON.stringify({})),
  }), error => error.code === 'MEDIA_PROVIDER_INVALID_RESPONSE');
});

test('OD192 · SenseAudio image uses canonical base URL without provider config', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const urls = [];
  await gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio', surface: 'image',
    model: 'senseaudio-image-2.0-260319', prompt: 'Poster' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async url => {
      urls.push(String(url));
      return urls.length === 1
        ? new Response(JSON.stringify({ url: 'https://asset.invalid/poster.png' }))
        : new Response(Buffer.from('png'));
    },
  });
  assert.equal(urls[0], 'https://api.senseaudio.cn/v1/image/sync');
});

test('OD192 · SenseAudio image defaults to its square size and image prompt', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let requestBody;
  await gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio', surface: 'image',
    model: 'senseaudio-image-2.0-260319' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async (url, init) => {
      if (String(url).includes('asset.invalid')) return new Response(Buffer.from('png'));
      requestBody = JSON.parse(init.body);
      return new Response(JSON.stringify({ url: 'https://asset.invalid/default.png' }));
    },
  });
  assert.equal(requestBody.size, '1024x1024');
  assert.equal(requestBody.prompt, 'A high-quality reference image.');
});

test('OD192 · SenseAudio image reads OD API key when media config has no key', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let authorization;
  await gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio', surface: 'image',
    model: 'senseaudio-image-2.0-260319', prompt: 'Poster' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'env-sense-key' },
    fetchImpl: async (url, init) => {
      if (String(url).includes('asset.invalid')) return new Response(Buffer.from('png'));
      authorization = init.headers.authorization;
      return new Response(JSON.stringify({ url: 'https://asset.invalid/poster.png' }));
    },
  });
  assert.equal(authorization, 'Bearer env-sense-key');
});

test('OD192 · SenseAudio image requires an API key before calling the provider', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  let called = false;
  await assert.rejects(gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
    surface: 'image', model: 'senseaudio-image-2.0-260319', prompt: 'Poster' }, {
    env: {}, fetchImpl: async () => { called = true; return new Response(); },
  }), error => error.code === 'MEDIA_PROVIDER_NOT_CONFIGURED');
  assert.equal(called, false);
});

test('OD192 · SenseAudio image reports HTTP status and a truncated response body', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  await assert.rejects(gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio',
    surface: 'image', model: 'senseaudio-image-2.0-260319', prompt: 'Poster' }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async () => new Response('unauthorized', { status: 401 }),
  }), error => error.status === 401
    && error.message === 'senseaudio image 401: unauthorized');
});

test('OD192 · SenseAudio forwards the HTTP dispatcher to submit and asset download', async t => {
  const { root, limpar } = await projetoTemporario();
  t.after(limpar);
  const dispatcher = { marker: 'proxy-agent' };
  const calls = [];
  await gerarComRegistroOD({ projectRoot: root, providerId: 'senseaudio', surface: 'image',
    model: 'senseaudio-image-2.0-260319', prompt: 'Poster',
    requestInit: { dispatcher } }, {
    env: { OD_SENSEAUDIO_API_KEY: 'sense-key' },
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).includes('asset.invalid')) return new Response(Buffer.from('png'));
      return new Response(JSON.stringify({ url: 'https://asset.invalid/poster.png' }));
    },
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.dispatcher, dispatcher);
  assert.equal(calls[1].init.dispatcher, dispatcher);
});

test('OD192 · media authorization binds a valid grant to project and tool', async () => {
  const grants = new Map([['valid', { projectId: 'p1', tools: ['generate_media'] }]]);
  const verify = async (request, call) => {
    const token = request.headers.authorization?.replace(/^Bearer /, '');
    const grant = grants.get(token);
    return grant?.projectId === call.argumentos.projectId
      && grant.tools.includes(call.ferramenta);
  };
  const request = { headers: { authorization: 'Bearer valid' } };
  const call = { ferramenta: 'generate_media', argumentos: { projectId: 'p1' } };
  assert.equal(await autorizarRequisicaoMidia(request, call, verify), true);
  assert.equal(await autorizarRequisicaoMidia(request, {
    ...call, argumentos: { projectId: 'p2' },
  }, verify), false);
  assert.equal(await autorizarRequisicaoMidia(request, {
    ...call, ferramenta: 'wait_media_task',
  }, verify), false);
  assert.equal(await autorizarRequisicaoMidia({ headers: {} }, call, verify), false);
});

for (const tool of ['generate_media', 'get_media_task', 'wait_media_task']) {
  test(`OD192 · media authorization scopes ${tool} independently`, async () => {
    const request = { headers: { authorization: 'Bearer task-token' } };
    const allowed = await autorizarRequisicaoMidia(request, {
      ferramenta: tool, argumentos: { projectId: 'p1' },
    }, async (req, call) => req.headers.authorization === 'Bearer task-token'
      && call.ferramenta === tool);
    assert.equal(allowed, true);
  });
}
test('OD192 · MCP media endpoint denies invalid and expired scoped grants', async t => {
  let toolCalls = 0;
  const server = await iniciarServidorMcpEstudio({
    mcp: { listar: () => [], chamar: async () => { toolCalls += 1; return { ok: true }; } },
    autorizarMidia: async request => request.headers.authorization === 'Bearer valid-token',
  });
  t.after(server.close);
  for (const authorization of [undefined, 'Bearer expired-token']) {
    const response = await fetch(server.endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json',
        ...(authorization ? { authorization } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'generate_media', arguments: { projectId: 'p1' } } }),
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.message, 'media tool authorization failed');
  }
  assert.equal(toolCalls, 0);
});

test('OD192 · MCP media grant binds the project and tool before dispatch', async t => {
  const issued = new Map([['good', { projectId: 'p1', tools: ['generate_media'] }]]);
  const calls = [];
  const server = await iniciarServidorMcpEstudio({
    mcp: { listar: () => [], chamar: async (name, args) => {
      calls.push({ name, args });
      return { taskId: 't1' };
    } },
    autorizarMidia: async (request, call) => {
      const token = request.headers.authorization?.replace(/^Bearer /, '');
      const grant = issued.get(token);
      return grant?.projectId === call.argumentos.projectId
        && grant.tools.includes(call.ferramenta);
    },
  });
  t.after(server.close);
  for (const [token, projectId] of [['good', 'p1'], ['good', 'p2'],
    ['other', 'p1']]) {
    const response = await fetch(server.endpoint, {
      method: 'POST', headers: { authorization: `Bearer ${token}`,
        'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call',
        params: { name: 'generate_media', arguments: { projectId } } }),
    });
    assert.equal(response.status, token === 'good' && projectId === 'p1' ? 200 : 401);
  }
  assert.deepEqual(calls, [{ name: 'generate_media', args: { projectId: 'p1' } }]);
});

test('OD192 · MCP media poll tools require their own endpoint grants', async t => {
  const granted = new Set(['get_media_task']);
  const calls = [];
  const server = await iniciarServidorMcpEstudio({
    mcp: { listar: () => [], chamar: async (name, args) => {
      calls.push(name);
      return args;
    } },
    autorizarMidia: async (_request, call) => granted.has(call.ferramenta),
  });
  t.after(server.close);
  for (const name of ['generate_media', 'get_media_task', 'wait_media_task']) {
    const response = await fetch(server.endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call',
        params: { name, arguments: { projectId: 'p1', taskId: 't1' } } }),
    });
    assert.equal(response.status, name === 'get_media_task' ? 200 : 401);
  }
  assert.deepEqual(calls, ['get_media_task']);
});
