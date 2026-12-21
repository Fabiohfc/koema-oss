// Porta de apps/daemon/src/runtimes/mmd-routes.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_MODEL_OPTION, sanitizeCustomModel } from './models.mjs';

// porta de apps/daemon/src/runtimes/mmd-routes.ts:7
const DEFAULT_MMD_MODEL_ROUTES_FILE = join('.config', 'mms', 'model-routes.json');
// porta de apps/daemon/src/runtimes/mmd-routes.ts:8
const MMD_MODEL_ROUTES_FILE_ENV = 'MMD_MODEL_ROUTES_FILE';

// porta de apps/daemon/src/runtimes/mmd-routes.ts:15
function stringEnv(env, key) {
  const value = env[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

// porta de apps/daemon/src/runtimes/mmd-routes.ts:22
function resolveHome(env) {
  return stringEnv(env, 'HOME') ?? homedir() ?? null;
}

// porta de apps/daemon/src/runtimes/mmd-routes.ts:26
function expandRoutesFileOverride(raw, env) {
  if (raw === '~') return resolveHome(env);
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    const home = resolveHome(env);
    return home ? join(home, raw.slice(2)) : null;
  }
  return raw;
}

// porta de apps/daemon/src/runtimes/mmd-routes.ts:35
export function resolveMmdRoutesFile(env) {
  const override = stringEnv(env, MMD_MODEL_ROUTES_FILE_ENV);
  if (override) return expandRoutesFileOverride(override, env);

  const home = resolveHome(env);
  if (!home) return null;
  return join(home, DEFAULT_MMD_MODEL_ROUTES_FILE);
}

// porta de apps/daemon/src/runtimes/mmd-routes.ts:44
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// porta de apps/daemon/src/runtimes/mmd-routes.ts:48
export function parseMmdRouteModelIds(raw) {
  if (!isRecord(raw) || !isRecord(raw.routes)) return [];

  const seen = new Set();
  const ids = [];
  for (const rawId of Object.keys(raw.routes)) {
    const id = sanitizeCustomModel(rawId);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

// porta de apps/daemon/src/runtimes/mmd-routes.ts:62
export function resolveMmdRouteLaunchEnv(
  raw,
  modelId,
) {
  const id = sanitizeCustomModel(modelId);
  if (!id || !isRecord(raw) || !isRecord(raw.routes)) return null;

  const route = raw.routes[id];
  if (!isRecord(route) || !isRecord(route.primary)) return null;

  const baseUrl = typeof route.primary.anthropic_base_url === 'string'
    ? route.primary.anthropic_base_url.trim()
    : '';
  if (!baseUrl) return null;

  const apiKey = typeof route.primary.api_key === 'string'
    ? route.primary.api_key.trim()
    : '';
  return {
    ANTHROPIC_BASE_URL: baseUrl,
    ...(apiKey ? { ANTHROPIC_AUTH_TOKEN: apiKey } : {}),
  };
}

// porta de apps/daemon/src/runtimes/mmd-routes.ts:86
function addModel(
  out,
  seen,
  option,
) {
  const id = sanitizeCustomModel(option.id);
  if (!id || seen.has(id)) return;
  seen.add(id);
  const label = typeof option.label === 'string' && option.label.trim().length > 0
    ? option.label
    : id;
  out.push({ id, label });
}

// porta de apps/daemon/src/runtimes/mmd-routes.ts:100
export function mergeMmdRouteModels(
  routeIds,
  fallbackModels,
) {
  const out = [];
  const seen = new Set();

  addModel(out, seen, DEFAULT_MODEL_OPTION);
  for (const routeId of routeIds) {
    addModel(out, seen, { id: routeId, label: routeId });
  }
  for (const model of fallbackModels) {
    addModel(out, seen, model);
  }

  return out;
}

// porta de apps/daemon/src/runtimes/mmd-routes.ts:118
export async function loadMmdRouteModels(
  env,
  fallbackModels,
) {
  const routesFile = resolveMmdRoutesFile(env);
  if (!routesFile) return null;

  let text;
  try {
    text = await readFile(routesFile, 'utf8');
  } catch {
    return null;
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  const routeIds = parseMmdRouteModelIds(parsed);
  if (routeIds.length === 0) return null;
  return mergeMmdRouteModels(routeIds, fallbackModels);
}

// porta de apps/daemon/src/runtimes/mmd-routes.ts:144
export async function loadMmdRouteLaunchEnv(
  env,
  modelId,
) {
  const routesFile = resolveMmdRoutesFile(env);
  if (!routesFile) return null;

  let text;
  try {
    text = await readFile(routesFile, 'utf8');
  } catch {
    return null;
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  return resolveMmdRouteLaunchEnv(parsed, modelId);
}
