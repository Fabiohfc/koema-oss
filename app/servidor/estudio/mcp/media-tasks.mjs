import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  gerarComRegistroOD,
  providerForModel,
  resolverAliasModelo,
} from './media-provider.mjs';
import { atribuirLotesTarefasMidia } from './media-task-index.mjs';

const SUPERFICIES = new Set(['image', 'video', 'audio']);
const NEXT = new Map([
  ['MEDIA_PROVIDER_NOT_CONFIGURED', 'configure-provider'],
  ['MEDIA_PROVIDER_UNSUPPORTED', 'unsupported'],
  ['MEDIA_EXECUTION_DISABLED', 'unsupported'],
]);

function falha(code, message, status = 400, retryable = false) {
  return Object.assign(new Error(message), { code, status, retryable });
}

function proximoPasso(error) {
  if (NEXT.has(error.code)) return NEXT.get(error.code);
  if (error.status === 429 || error.status >= 500) return 'retry-later';
  if (error.code === 'safety_rejection') return 'revise-request';
  if (error.retryable === true) return 'retry-later';
  if (/timed? ?out/i.test(error.message || '')) return 'retry-later';
  return 'contact-support';
}

function caminhoSeguro(root, relative) {
  const base = path.resolve(root);
  const full = path.resolve(base, String(relative || ''));
  if (full === base || !full.startsWith(`${base}${path.sep}`)) {
    throw falha('BAD_REQUEST', 'media path must stay inside the project', 400);
  }
  return full;
}

async function verificarRealPath(root, target) {
  const realRoot = await fs.realpath(root);
  let existing = target;
  while (true) {
    try {
      const realExisting = await fs.realpath(existing);
      if (realExisting !== realRoot && !realExisting.startsWith(`${realRoot}${path.sep}`)) {
        throw falha('BAD_REQUEST', 'media path resolves outside the project', 400);
      }
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const parent = path.dirname(existing);
      if (parent === existing) throw error;
      existing = parent;
    }
  }
}

function extrairErro(error) {
  const code = typeof error?.code === 'string' && error.code.trim()
    ? error.code.trim()
    : 'MEDIA_PROVIDER_ERROR';
  const message = String(error?.message || error);
  const retryable = typeof error?.retryable === 'boolean' ? error.retryable : undefined;
  const resultado = {
    code,
    message,
    status: typeof error?.status === 'number' ? error.status : 400,
    nextStep: proximoPasso({ code, retryable, status: error?.status, message }),
  };
  if (retryable !== undefined) resultado.retryable = retryable;
  if (['prompt', 'input_image', 'output_image'].includes(error?.subject)) {
    resultado.subject = error.subject;
  }
  return resultado;
}

function normalizarErroPersistido(error) {
  if (!error || typeof error !== 'object') return error;
  const normalized = {
    message: String(error.message || ''),
    ...(typeof error.status === 'number' ? { status: error.status } : {}),
    ...(typeof error.code === 'string' ? { code: error.code } : {}),
    ...(typeof error.retryable === 'boolean' ? { retryable: error.retryable } : {}),
    ...(typeof error.nextStep === 'string' ? { nextStep: error.nextStep } : {}),
  };
  if (['prompt', 'input_image', 'output_image'].includes(error.subject)) {
    normalized.subject = error.subject;
  }
  return normalized;
}

// Porta de apps/daemon/src/media/task-store.ts:66-204 e routes/media.ts:305-448.
export function criarCicloTarefasMidia({
  raizProjetos,
  listarProjetos = () => [],
  provider,
  providerRegistry = {},
  env,
} = {}) {
  const chamarProvider = provider
    || (input => gerarComRegistroOD(input, { env, providerRegistry }));
  const tasks = new Map();
  const loadedRoots = new Set();
  const writesByFile = new Map();

  async function carregar(root) {
    if (loadedRoots.has(root)) return;
    loadedRoots.add(root);
    let rows = [];
    try {
      rows = JSON.parse(await fs.readFile(path.join(root, '.od', 'media-tasks.json'), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (!row || typeof row.id !== 'string') continue;
      row.error = normalizarErroPersistido(row.error);
      if (row.status === 'queued' || row.status === 'running') {
        row.status = 'interrupted';
        row.error = {
          code: 'MEDIA_TASK_INTERRUPTED',
          message: 'media task interrupted by process restart',
          status: 500,
          retryable: true,
          nextStep: 'retry-later',
        };
        row.endedAt = Date.now();
      }
      tasks.set(row.id, { ...row, promise: Promise.resolve() });
      if (row.status === 'interrupted') await persist(row);
    }
  }

  async function persist(task) {
    const root = path.resolve(await raizProjetos(task.projectId));
    await fs.mkdir(path.join(root, '.od'), { recursive: true, mode: 0o700 });
    const file = path.join(root, '.od', 'media-tasks.json');
    const temporary = `${file}.${task.id}.tmp`;
    const previous = writesByFile.get(file) || Promise.resolve();
    const write = previous.catch(() => {}).then(async () => {
      const rows = [...tasks.values()].filter(row => row.projectId === task.projectId)
        .map(({ promise, ...row }) => row);
      await fs.writeFile(temporary, JSON.stringify(rows), { mode: 0o600 });
      await fs.rename(temporary, file);
    });
    writesByFile.set(file, write);
    try {
      await write;
    } finally {
      if (writesByFile.get(file) === write) writesByFile.delete(file);
    }
  }

  function snapshot(task, since = 0) {
    const result = {
      taskId: task.id,
      projectId: task.projectId,
      ...(task.runId ? { runId: task.runId } : {}),
      ...(task.surface ? { surface: task.surface } : {}),
      ...(task.model ? { model: task.model } : {}),
      sequence: task.sequence,
      status: task.status,
      startedAt: task.startedAt,
      endedAt: task.endedAt,
      progress: task.progress.slice(Math.max(0, Number(since) || 0)),
      nextSince: task.progress.length,
    };
    if (task.status === 'done') result.file = task.file;
    if (task.status === 'failed' || task.status === 'interrupted') result.error = task.error;
    return result;
  }

  async function gerar(args = {}) {
    const projectId = String(args.project || args.projectId || '').trim();
    if (!projectId) throw falha('BAD_REQUEST', 'project is required');
    if (!SUPERFICIES.has(args.surface)) {
      throw falha('BAD_REQUEST', 'surface must be image, video, or audio');
    }
    if (typeof args.model !== 'string' || !args.model.trim()) {
      throw falha('BAD_REQUEST', 'model is required');
    }
    const root = path.resolve(await raizProjetos(projectId));
    await carregar(root);
    const model = await resolverAliasModelo(args.model.trim(), root, env);
    const providerId = providerForModel(model);
    const task = {
      id: randomUUID(), projectId, status: 'queued', surface: args.surface,
      model, runId: args.runId, sequence: tasks.size + 1, progress: [], file: null,
      error: null, startedAt: Date.now(), endedAt: null,
    };
    tasks.set(task.id, task);
    await persist(task);
    task.status = 'running';
    task.progress.push('generation started');
    await persist(task);
    task.promise = (async () => {
      try {
        const images = Array.isArray(args.images) ? args.images : args.image ? [args.image] : [];
        const references = [];
        for (const image of images) {
          const imagePath = caminhoSeguro(root, image);
          await verificarRealPath(root, imagePath);
          const bytes = await fs.readFile(imagePath);
          references.push({ path: String(image), bytes, mime: mimeFor(imagePath) });
        }
        const result = await chamarProvider({
          ...args,
          projectId,
          projectRoot: root,
          model,
          providerId,
          references,
          env,
          onProgress: line => task.progress.push(String(line)),
        });
        const bytes = Buffer.isBuffer(result) ? result : result?.bytes;
        if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
          throw falha('MEDIA_PROVIDER_INVALID_RESPONSE', 'provider returned no media bytes', 502, true);
        }
        const mime = result?.mime || mimeFor(result?.name || args.output || args.surface);
        const ext = extensionFor(mime, args.surface);
        const output = args.output || `media/${task.id}${ext}`;
        const destination = caminhoSeguro(root, output);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await verificarRealPath(root, path.dirname(destination));
        await fs.writeFile(destination, bytes, { flag: 'wx', mode: 0o600 });
        const stat = await fs.stat(destination);
        task.file = {
          name: path.relative(root, destination).split(path.sep).join('/'),
          mime,
          kind: args.surface,
          size: stat.size,
          mtime: stat.mtimeMs,
          providerId: result?.providerId || providerId,
          model,
        };
        task.status = 'done';
        task.progress.push('generation completed');
      } catch (error) {
        task.error = extrairErro(error);
        task.status = 'failed';
        task.progress.push('generation failed');
      } finally {
        task.endedAt = Date.now();
        await persist(task);
      }
    })();
    return { taskId: task.id, status: task.status, startedAt: task.startedAt };
  }

  async function obter(taskId, since = 0) {
    let task = tasks.get(String(taskId));
    if (!task) {
      const projects = await listarProjetos();
      for (const project of Array.isArray(projects) ? projects : projects?.projetos || []) {
        if (!project?.id) continue;
        const root = path.resolve(await raizProjetos(project.id));
        await carregar(root);
        task = tasks.get(String(taskId));
        if (task) break;
      }
    }
    if (!task) throw falha('MEDIA_TASK_NOT_FOUND', 'media task not found', 404);
    return snapshot(task, since);
  }

  async function esperar(taskId, { since = 0, timeoutMs = 25000 } = {}) {
    let task = tasks.get(String(taskId));
    if (!task) {
      await obter(taskId, since);
      task = tasks.get(String(taskId));
    }
    if (!task) throw falha('MEDIA_TASK_NOT_FOUND', 'media task not found', 404);
    if (task.status === 'queued' || task.status === 'running') {
      let timer;
      try {
        await Promise.race([
          task.promise,
          new Promise(resolve => {
            timer = setTimeout(resolve, Math.max(0, Math.min(25000, timeoutMs)));
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    } else if (task.promise) {
      await task.promise;
    }
    return snapshot(task, since);
  }

  async function listar(projectId, { includeTerminal = false } = {}) {
    const root = path.resolve(await raizProjetos(projectId));
    await carregar(root);
    const rows = [...tasks.values()].filter(task => task.projectId === projectId
      && (includeTerminal || task.status === 'queued' || task.status === 'running'));
    const batches = atribuirLotesTarefasMidia(rows.map(task => ({
      id: task.id,
      runId: task.runId,
      surface: task.surface,
      startedAt: task.startedAt,
      endedAt: task.endedAt,
      sequence: task.sequence || 0,
    })));
    return rows.sort((a, b) => b.startedAt - a.startedAt || b.sequence - a.sequence)
      .map(task => ({ ...snapshot(task), ...batches.get(task.id) }));
  }

  return { gerar, obter, esperar, listar, tasks };
}

function mimeFor(file) {
  const ext = path.extname(String(file)).toLowerCase();
  return ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg' })[ext]
    || 'application/octet-stream';
}

function extensionFor(mime, surface) {
  const ext = ({ 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp',
    'video/mp4': '.mp4', 'audio/mpeg': '.mp3', 'audio/wav': '.wav' })[mime];
  return ext || ({ image: '.png', video: '.mp4', audio: '.mp3' })[surface];
}
