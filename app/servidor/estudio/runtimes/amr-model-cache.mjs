// Porta de apps/daemon/src/runtimes/amr-model-cache.ts (Open Design @ac476788b, Apache-2.0).
import {
  getRememberedLiveModels,
  getRememberedRemoteLiveModels,
  rememberLiveModels,
  rememberRemoteLiveModels,
} from './models.mjs';

// porta de apps/daemon/src/runtimes/amr-model-cache.ts:34
// O catálogo AMR muda em dias; atualiza no máximo a cada 10 min por chave e serve o último na hora.
const DEFAULT_REMOTE_REFRESH_INTERVAL_MS = 10 * 60_000;

// porta de apps/daemon/src/runtimes/amr-model-cache.ts:42
export const AMR_DEFAULT_MODEL_CATALOG_WAIT_MS = 12_000;

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error ?? 'unknown error');
}

// porta de apps/daemon/src/runtimes/amr-model-cache.ts:48
export class AmrModelLoadingCache {
  constructor(refreshIntervalMs = DEFAULT_REMOTE_REFRESH_INTERVAL_MS) {
    this.refreshIntervalMs = refreshIntervalMs;
    this.states = new Map();
  }

  // porta de apps/daemon/src/runtimes/amr-model-cache.ts:53
  async get(cacheKey, fetchers) {
    const state = this.stateFor(cacheKey);
    const now = Date.now();
    if (state.remote) {
      const staleByAge = now - state.remote.fetchedAt >= this.refreshIntervalMs;
      if (staleByAge) this.startRefresh(state, fetchers.fetchRemote);
      return {
        source: 'remote',
        models: state.remote.models,
        refreshing: state.inFlight !== null,
        ...(state.inFlight || state.lastRemoteError ? { stale: true } : {}),
        ...(state.lastRemoteError ? { remoteError: state.lastRemoteError } : {}),
      };
    }

    const preset = await fetchers.fetchPreset();
    this.startRefresh(state, fetchers.fetchRemote);
    return {
      source: 'preset',
      models: preset,
      refreshing: state.inFlight !== null,
      ...(state.lastRemoteError ? { remoteError: state.lastRemoteError } : {}),
    };
  }

  // porta de apps/daemon/src/runtimes/amr-model-cache.ts:84
  // Com só o preset em mãos, espera até waitMs pelo catálogo do próprio chamador.
  async getAuthoritative(cacheKey, fetchers, waitMs) {
    const state = this.stateFor(cacheKey);
    const lastRefreshFailed = !state.remote && !state.inFlight && state.lastRemoteError !== null;
    const first = await this.get(cacheKey, fetchers);
    if (first.source === 'remote' || lastRefreshFailed) return first;
    const remainingMs = state.inFlightStartedAt + waitMs - Date.now();
    if (state.inFlight && remainingMs > 0) {
      let timer;
      await Promise.race([
        state.inFlight,
        new Promise((resolve) => {
          timer = setTimeout(resolve, remainingMs);
          timer.unref?.();
        }),
      ]);
      if (timer) clearTimeout(timer);
    }
    if (!state.remote) return first;
    return {
      source: 'remote',
      models: state.remote.models,
      refreshing: state.inFlight !== null,
    };
  }

  // porta de apps/daemon/src/runtimes/amr-model-cache.ts:111
  warm(cacheKey, fetchRemote) {
    this.startRefresh(this.stateFor(cacheKey), fetchRemote);
  }

  // porta de apps/daemon/src/runtimes/amr-model-cache.ts:115
  invalidate(cacheKey) {
    this.states.delete(cacheKey);
  }

  resetForTests() {
    this.states.clear();
  }

  // porta de apps/daemon/src/runtimes/amr-model-cache.ts:123
  stateFor(cacheKey) {
    const existing = this.states.get(cacheKey);
    if (existing) return existing;
    const created = {
      remote: null,
      inFlight: null,
      inFlightStartedAt: 0,
      lastRemoteError: null,
    };
    this.states.set(cacheKey, created);
    return created;
  }

  // porta de apps/daemon/src/runtimes/amr-model-cache.ts:136
  startRefresh(state, fetchRemote) {
    if (state.inFlight) return;
    state.inFlightStartedAt = Date.now();
    state.inFlight = (async () => {
      try {
        const models = await fetchRemote();
        if (models.length === 0) {
          throw new Error('AMR remote model list returned no chat models');
        }
        state.remote = { models, fetchedAt: Date.now() };
        state.lastRemoteError = null;
      } catch (error) {
        state.lastRemoteError = errorMessage(error);
      } finally {
        state.inFlight = null;
      }
    })();
  }
}

// porta de apps/daemon/src/runtimes/amr-model-cache.ts:156
export const amrModelLoadingCache = new AmrModelLoadingCache();

// porta de apps/daemon/src/runtimes/amr-model-cache.ts:164
// Catálogo remoto do chamador vence; o preset só vale enquanto nenhum remoto foi visto no escopo.
export function amrRunModels(agentId, scope, catalog) {
  const models = catalog.models ?? [];
  if (catalog.source === 'remote' && models.length > 0) {
    rememberRemoteLiveModels(agentId, models, scope);
    return models;
  }
  const remote = getRememberedRemoteLiveModels(agentId, scope);
  if (remote.length > 0) return remote;
  if (models.length > 0) {
    rememberLiveModels(agentId, models, scope);
    return models;
  }
  return getRememberedLiveModels(agentId, scope);
}
