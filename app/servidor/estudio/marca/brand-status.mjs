// Porta das funções de leitura que as rotas de marca (OD067, apps/daemon/src/brand-routes.ts) usam: lista/detalhe
// /remoção/logo da marca (brands/index.ts, brands/store.ts) e a reconciliação do status da marca com as corridas do
// projeto de extração (brand-routes.ts:736-980). O banco SQLite do OD é o estado do Estúdio (projetos-db.mjs).
import fs from 'node:fs';
import path from 'node:path';

import {
  getProject,
  listConversationsAwaitingInput,
  listFirstConversationRunStatuses,
  listLatestConversationRunStatuses,
  listLatestProjectRunStatuses,
  listLatestRunStatuses,
  listProjectsAwaitingInput,
} from './projetos-db.mjs';
import { deleteDraftUserDesignSystem } from './start-extraction.mjs';
import { deleteBrandDir, isValidBrandId, patchMeta, readBrand, readBrandDetail, readMeta, resolveBrandFile } from './store.mjs';

const LOGO_EXT_PRIORITY = ['.svg', '.png', '.webp', '.jpg', '.jpeg', '.gif', '.ico'];

// porta de apps/daemon/src/brands/store.ts:200
export function listBrandIds(brandsRoot) {
  let entries;
  try {
    entries = fs.readdirSync(brandsRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  const ids = entries.filter(e => e.isDirectory() && isValidBrandId(e.name)).map(e => e.name);
  const mtime = id => {
    try {
      return fs.statSync(path.join(brandsRoot, id)).mtimeMs;
    } catch {
      return 0;
    }
  };
  return ids.sort((a, b) => mtime(b) - mtime(a));
}

// porta de apps/daemon/src/brands/index.ts:2235
export function listBrandSummaries(brandsRoot) {
  const out = [];
  for (const id of listBrandIds(brandsRoot)) {
    const meta = readMeta(brandsRoot, id);
    if (!meta) continue;
    out.push({ meta, brand: readBrand(brandsRoot, id) });
  }
  return out;
}

// porta de apps/daemon/src/brands/index.ts:2260 — o sistema `user:<id>` vai para a lixeira do Estúdio (ONDA_2).
export async function removeBrand(brandsRoot, userDesignSystemsRoot, id, removeDesignSystem = deleteDraftUserDesignSystem) {
  const meta = readMeta(brandsRoot, id);
  if (meta?.designSystemId) {
    try {
      await removeDesignSystem(userDesignSystemsRoot, meta.designSystemId);
    } catch {
      // Best-effort — still remove the brand dir below.
    }
  }
  return deleteBrandDir(brandsRoot, id);
}

// porta de apps/daemon/src/brands/index.ts:2284
export function resolveBrandLogoPath(brandsRoot, id) {
  const brand = readBrand(brandsRoot, id);
  const primary = brand?.logo?.primary;
  if (primary) {
    const rel = primary.replace(/^\.?\/+/, '').split('/').filter(Boolean);
    const abs = resolveBrandFile(brandsRoot, id, rel);
    if (abs && isFile(abs)) return abs;
  }
  const logosDir = resolveBrandFile(brandsRoot, id, ['logos']);
  if (!logosDir) return null;
  let names;
  try {
    names = fs.readdirSync(logosDir);
  } catch {
    return null;
  }
  const pick = names
    .filter(n => isFile(path.join(logosDir, n)))
    .sort((a, b) => extRank(a) - extRank(b) || a.localeCompare(b))[0];
  return pick ? path.join(logosDir, pick) : null;
}

// porta de apps/daemon/src/brand-routes.ts:736
export function createBrandStatusContext(deps) {
  const latestByProject = new Map(listLatestProjectRunStatuses(deps.db));
  const latestByConversation = new Map(listLatestConversationRunStatuses(deps.db));
  const firstByConversation = new Map(listFirstConversationRunStatuses(deps.db));
  const latestByRun = new Map(listLatestRunStatuses(deps.db));
  const fromRun = (run, updatedAt) => ({
    value: normalizeBrandRunStatus(run.status),
    updatedAt,
    runId: run.id,
    error: run.error ?? null,
    errorCode: run.errorCode ?? null,
  });
  for (const run of deps.runs?.list() ?? []) {
    if (!run.projectId) continue;
    const existing = latestByProject.get(run.projectId);
    const updatedAt = Number(run.updatedAt ?? 0);
    if (existing && updatedAt <= Number(existing.updatedAt ?? 0)) continue;
    latestByProject.set(run.projectId, fromRun(run, updatedAt));
  }
  for (const run of deps.runs?.list() ?? []) {
    if (!run.conversationId) continue;
    const existing = latestByConversation.get(run.conversationId);
    const updatedAt = Number(run.updatedAt ?? 0);
    if (existing && updatedAt <= Number(existing.updatedAt ?? 0)) continue;
    latestByConversation.set(run.conversationId, fromRun(run, updatedAt));
    const existingByRun = latestByRun.get(run.id);
    if (!existingByRun || updatedAt > Number(existingByRun.updatedAt ?? 0)) {
      latestByRun.set(run.id, fromRun(run, updatedAt));
    }
  }
  return {
    latestByProject,
    latestByConversation,
    firstByConversation,
    latestByRun,
    awaitingInput: listProjectsAwaitingInput(deps.db),
    awaitingInputByConversation: listConversationsAwaitingInput(deps.db),
  };
}

// porta de apps/daemon/src/brand-routes.ts:799
export function reconcileBrandSummaryStatus(brandsRoot, summary, context) {
  return { ...summary, meta: reconcileBrandMetaStatus(brandsRoot, summary.meta, context) };
}

// porta de apps/daemon/src/brand-routes.ts:810
export function reconcileBrandDetailStatus(brandsRoot, detail, context) {
  return { ...detail, meta: reconcileBrandMetaStatus(brandsRoot, detail.meta, context) };
}

// porta de apps/daemon/src/brand-routes.ts:821
function reconcileBrandMetaStatus(brandsRoot, meta, context) {
  if (!meta.projectId) return meta;
  let nextMeta = meta;
  const extractionRunId = resolveExtractionRunId(meta, context);
  if (extractionRunId && !meta.extractionRunId) {
    nextMeta = patchMeta(brandsRoot, meta.id, { extractionRunId }) ?? { ...meta, extractionRunId };
  }
  const status = extractionRunId
    ? context.latestByRun.get(extractionRunId)
    : meta.extractionConversationId
      ? context.latestByConversation.get(meta.extractionConversationId)
      : context.latestByProject.get(meta.projectId);
  if (status && (status.value === 'failed' || status.value === 'canceled')) {
    const error = terminalBrandRunError(nextMeta, status);
    if (!shouldReconcileTerminalBrandRun(nextMeta, status)) return nextMeta;
    const terminalPatch = { status: 'failed', error, extractionTerminalError: error };
    if (status.runId) terminalPatch.extractionTerminalRunId = status.runId;
    if (extractionRunId) terminalPatch.extractionRunId = extractionRunId;
    return patchMeta(brandsRoot, meta.id, terminalPatch) ?? {
      ...nextMeta,
      status: 'failed',
      error,
      extractionTerminalError: error,
      ...(status.runId ? { extractionTerminalRunId: status.runId } : {}),
      ...(extractionRunId ? { extractionRunId } : {}),
    };
  }
  if (nextMeta.status !== 'extracting') return nextMeta;
  // Pausa num question form (barreira anti-bot / pergunta): needs_input SEM persistir — responder retoma a extração.
  const isAwaitingInput = nextMeta.extractionConversationId
    ? context.awaitingInputByConversation.has(nextMeta.extractionConversationId)
    : context.awaitingInput.has(meta.projectId);
  if (isAwaitingInput) return { ...nextMeta, status: 'needs_input' };
  return nextMeta;
}

// porta de apps/daemon/src/brand-routes.ts:869
function resolveExtractionRunId(meta, context) {
  if (meta.extractionRunId) return meta.extractionRunId;
  if (!meta.extractionConversationId) return undefined;
  return context.firstByConversation.get(meta.extractionConversationId)?.runId;
}

// porta de apps/daemon/src/brand-routes.ts:875
function terminalBrandRunError(meta, status) {
  return (
    status.error
    ?? (status.runId && meta.extractionTerminalRunId === status.runId ? meta.extractionTerminalError : undefined)
    ?? (status.value === 'canceled'
      ? 'Brand extraction was canceled.'
      : 'Brand extraction failed in the backing project.')
  );
}

// porta de apps/daemon/src/brand-routes.ts:887
function shouldReconcileTerminalBrandRun(meta, status) {
  if (meta.status === 'extracting') return true;
  return Boolean(meta.status === 'ready' && status.runId && meta.extractionTerminalRunId === status.runId);
}

// porta de apps/daemon/src/brand-routes.ts:896
function normalizeBrandRunStatus(status) {
  if (status === 'starting' || status === 'queued') return 'running';
  if (status === 'cancelled') return 'canceled';
  return status;
}

// porta de apps/daemon/src/brand-routes.ts:902 — o projeto do Estúdio mora em `<projectsRoot>/<projectId>`
// (sem raiz externa/sandbox: resolveProjectDir de projects.ts:129 reduzido ao caso que a Koema tem).
export function resolveBackingProjectLogoPath(deps, id) {
  const detail = readBrandDetail(deps.brandsRoot, id);
  const projectId = detail?.meta.projectId;
  if (!projectId) return null;
  const project = getProject(deps.db, projectId);
  if (!project) return null;
  const base = path.resolve(deps.projectsRoot);
  const projectRoot = path.resolve(base, projectId);
  if (path.dirname(projectRoot) !== base) throw new Error('invalid project id');
  const primary = detail.brand?.logo?.primary;
  if (primary) {
    const abs = resolveProjectLogoFile(projectRoot, primary);
    if (abs) return abs;
  }
  const logosDir = resolveProjectLogoDirectory(projectRoot, 'logos');
  if (!logosDir) return null;
  let names;
  try {
    names = fs.readdirSync(logosDir);
  } catch {
    return null;
  }
  const pick = names
    .filter(name => isKnownLogoFile(path.join(logosDir, name)))
    .sort((a, b) => extRank(a) - extRank(b) || a.localeCompare(b))[0];
  return pick ? path.join(logosDir, pick) : null;
}

// porta de apps/daemon/src/brand-routes.ts:932
function resolveProjectLogoFile(projectRoot, relPath) {
  const abs = resolveProjectLogoPath(projectRoot, relPath);
  return abs && isKnownLogoFile(abs) ? abs : null;
}

// porta de apps/daemon/src/brand-routes.ts:937
function resolveProjectLogoDirectory(projectRoot, relPath) {
  const abs = resolveProjectLogoPath(projectRoot, relPath);
  return abs && isDirectory(abs) ? abs : null;
}

// porta de apps/daemon/src/brand-routes.ts:942
function resolveProjectLogoPath(projectRoot, relPath) {
  const segments = relPath.replace(/^\.?\/+/, '').split('/').filter(Boolean);
  if (
    segments.length === 0
    || segments.some(segment => segment === '..' || segment.includes('\\') || segment.includes('\0'))
    || segments[0] !== 'logos'
  ) {
    return null;
  }
  const root = path.resolve(projectRoot);
  const abs = path.resolve(root, ...segments);
  if (abs !== root && !abs.startsWith(`${root}${path.sep}`)) return null;
  return abs;
}

// porta de apps/daemon/src/brand-routes.ts:957
function extRank(name) {
  const i = LOGO_EXT_PRIORITY.indexOf(path.extname(name).toLowerCase());
  return i === -1 ? LOGO_EXT_PRIORITY.length : i;
}

// porta de apps/daemon/src/brand-routes.ts:962
function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

// porta de apps/daemon/src/brand-routes.ts:970
function isKnownLogoFile(p) {
  return extRank(p) < LOGO_EXT_PRIORITY.length && isFile(p);
}

// porta de apps/daemon/src/brand-routes.ts:974
function isDirectory(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}
