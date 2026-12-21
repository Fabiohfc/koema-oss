// Porta de apps/daemon/src/cli.ts:2138-2287 (adaptada ao transporte MCP local).
import { readFile } from 'node:fs/promises';

const flagsTexto = new Set([
  'project', 'daemon-url', 'surface', 'model', 'prompt', 'prompt-file', 'output',
  'aspect', 'quality', 'resolution', 'voice', 'audio-kind', 'composition-dir',
  'language', 'length', 'duration', 'prompt-influence', 'workspace',
  'workspace-member', 'image',
]);
const flagsBooleanas = new Set(['help', 'h', 'loop']);
const MEDIA_HELP = 'Uso: koema-estudio media generate --surface <image|video|audio> --model <id> [opções]\n'
  + '--model    Model id from /api/media/models\n';

function analisarFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const argumento = args[i];
    if (!argumento || !argumento.startsWith('--')) continue;
    const separador = argumento.indexOf('=');
    const nome = separador >= 0 ? argumento.slice(2, separador) : argumento.slice(2);
    if (![...flagsTexto, ...flagsBooleanas].includes(nome)) {
      throw new Error(`unknown flag: --${nome}. Run with --help for the list of accepted flags.`);
    }
    if (flagsBooleanas.has(nome)) {
      flags[nome] = true;
      continue;
    }
    if (separador >= 0) {
      const valor = argumento.slice(separador + 1);
      if (nome === 'image') (flags.image ??= []).push(valor.trim());
      else flags[nome] = valor;
      continue;
    }
    if (!flagsTexto.has(nome)) continue;
    const valor = args[i + 1];
    if (valor === undefined) throw new Error(`flag --${nome} requires a value`);
    if (nome === 'image') {
      (flags.image ??= []).push(valor.trim());
    } else {
      flags[nome] = valor;
    }
    i += 1;
  }
  return flags;
}

async function lerPrompt(flags, { stdin, lerArquivo }) {
  if (flags.prompt !== undefined) return flags.prompt;
  const origem = flags['prompt-file'];
  if (!origem) return undefined;
  if (origem === '-') {
    if (typeof stdin === 'string') return stdin;
    if (stdin?.[Symbol.asyncIterator]) {
      let conteudo = '';
      for await (const parte of stdin) conteudo += parte;
      return conteudo;
    }
    throw new Error('--prompt-file - requer stdin legível');
  }
  return lerArquivo(origem, 'utf8');
}

export async function executarMediaGenerate(args, {
  chamarMcp,
  stdout = process.stdout,
  stderr = process.stderr,
  env = process.env,
  stdin = process.stdin,
  lerArquivo = readFile,
  flush = () => Promise.resolve(),
  acompanhar = false,
  limitMs = 25000,
} = {}) {
  const flags = analisarFlags(args);
  if (args[0] === 'help' || (args[0] === 'scaffold' && (flags.help || flags.h))) {
    stdout.write(MEDIA_HELP);
    return 0;
  }
  if (flags.help || flags.h) {
    stdout.write(MEDIA_HELP);
    return 0;
  }
  const projeto = flags.project || env.OD_PROJECT_ID;
  if (!projeto && !env.OD_TOOL_TOKEN) {
    throw new Error('project id required. Pass --project <id> or set OD_PROJECT_ID.');
  }
  if (!['image', 'video', 'audio'].includes(flags.surface)) {
    throw new Error('--surface must be one of: image | video | audio');
  }
  if (!flags.model) throw new Error('--model required');
  const imagens = flags.image ?? [];
  if (flags.model.startsWith('vela/') && imagens.length > 5) {
    throw new Error(`Vela media accepts at most 5 --image values; received ${imagens.length}`);
  }

  const payload = {
    project: projeto,
    surface: flags.surface,
    model: flags.model,
    prompt: await lerPrompt(flags, { stdin, lerArquivo }),
    output: flags.output,
    aspect: flags.aspect,
    quality: flags.quality,
    resolution: flags.resolution,
    voice: flags.voice,
    audioKind: flags['audio-kind'],
    compositionDir: flags['composition-dir'],
    image: imagens[0],
    images: imagens,
    language: flags.language,
  };
  if (flags.length !== undefined) payload.length = Number(flags.length);
  if (flags.duration !== undefined) payload.duration = Number(flags.duration);
  if (flags['prompt-influence'] !== undefined) {
    payload.promptInfluence = Number(flags['prompt-influence']);
  }
  if (flags.loop) payload.loop = true;
  let resultado;
  try {
    resultado = await chamarMcp('generate_media', payload);
  } catch (erro) {
    const falha = normalizarFalhaDespacho(erro);
    stderr.write(`${JSON.stringify({ error: falha })}\n`);
    await flush();
    return falha.code === 'MEDIA_DISPATCHER_UNREACHABLE' ? 3 : 4;
  }
  if (resultado?.error) {
    const falha = normalizarFalhaDespacho(resultado.error);
    stderr.write(`${JSON.stringify({ error: falha })}\n`);
    await flush();
    return 4;
  }
  if (acompanhar && resultado?.taskId) {
    resultado = await acompanharTarefa(resultado, chamarMcp, { limitMs, stdout, stderr });
    if (resultado?.error) {
      const falha = resultado.error;
      stderr.write(`task failed: ${falha.message || 'task failed'}\n`);
      stdout.write(`${JSON.stringify({
        taskId: resultado.taskId,
        status: resultado.status,
        error: falha,
      })}\n`);
      await flush();
      return Number(falha.status) || 5;
    }
    if (resultado?.status === 'done') resultado = { file: resultado.file };
  }
  stdout.write(`${JSON.stringify(resultado)}\n`);
  return 0;
}

// Porta de apps/daemon/src/cli.ts:2343-2450 e routes/media.ts:1245-1327.
export async function acompanharTarefa(aceita, chamarMcp, {
  limitMs = 25000,
  stdout = process.stdout,
  stderr = process.stderr,
  clock = Date.now,
} = {}) {
  const started = clock();
  let since = 0;
  let ultimo = aceita;
  while (clock() - started < limitMs) {
    ultimo = await chamarMcp('wait_media_task', {
      taskId: aceita.taskId,
      since,
      timeoutMs: Math.max(0, Math.min(4000, limitMs - (clock() - started))),
    });
    if (typeof ultimo.nextSince === 'number') since = ultimo.nextSince;
    for (const line of ultimo.progress || []) stderr.write(`${line}\n`);
    if (['done', 'failed'].includes(ultimo.status)) return ultimo;
  }
  return {
    taskId: aceita.taskId,
    status: ultimo?.status || 'running',
    nextSince: since,
  };
}

function normalizarFalhaDespacho(erro) {
  if (erro?.code === 'MEDIA_DISPATCHER_UNREACHABLE') {
    return {
      code: 'MEDIA_DISPATCHER_UNREACHABLE',
      message: 'local media dispatcher could not be reached',
      nextStep: 'retry-later',
    };
  }
  const code = typeof erro?.code === 'string' && erro.code.trim()
    ? erro.code
    : 'MEDIA_DISPATCH_FAILED';
  const message = code !== 'MEDIA_DISPATCH_FAILED'
    && typeof erro?.message === 'string'
    && erro.message.trim()
    ? erro.message
    : 'media dispatcher failed before generation started';
  const retryable = typeof erro?.retryable === 'boolean' ? erro.retryable : undefined;
  const nextStep = code === 'MEDIA_EXECUTION_DISABLED'
    ? 'unsupported'
    : code === 'MEDIA_DISPATCH_FAILED'
      ? 'contact-support'
      : retryable === true
        ? 'retry-later'
        : 'contact-support';
  return {
    code,
    message,
    ...(retryable === undefined ? {} : { retryable }),
    nextStep,
  };
}
