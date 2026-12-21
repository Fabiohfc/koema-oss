// Porta de apps/daemon/src/runtimes/models.ts (Open Design @ac476788b, Apache-2.0).
// Cache por agente/escopo da última lista de modelos ao vivo e validação do modelo escolhido.

// porta de apps/daemon/src/runtimes/models.ts:3
export const DEFAULT_MODEL_OPTION = {
  id: 'default',
  label: 'Default (CLI config)',
};

// porta de apps/daemon/src/runtimes/models.ts:13-18
const liveModelOrder = new Map();
const liveModelCache = new Map();
// A lista remota (do próprio chamador) por escopo; o preset compartilhado nunca a desloca.
const remoteLiveModelOrder = new Map();

// porta de apps/daemon/src/runtimes/models.ts:20
function liveModelCacheKey(agentId, scope) {
  const trimmedScope = typeof scope === 'string' ? scope.trim() : '';
  return trimmedScope ? `${agentId}\0${trimmedScope}` : agentId;
}

// porta de apps/daemon/src/runtimes/models.ts:25
export function resetLiveModelsForTests() {
  liveModelOrder.clear();
  liveModelCache.clear();
  remoteLiveModelOrder.clear();
}

// porta de apps/daemon/src/runtimes/models.ts:31
export function rememberRemoteLiveModels(agentId, models, scope) {
  rememberLiveModels(agentId, models, scope);
  const key = liveModelCacheKey(agentId, scope);
  remoteLiveModelOrder.set(key, liveModelOrder.get(key) ?? []);
}

// porta de apps/daemon/src/runtimes/models.ts:36
export function getRememberedRemoteLiveModels(agentId, scope) {
  return remoteLiveModelOrder.get(liveModelCacheKey(agentId, scope)) ?? [];
}

// porta de apps/daemon/src/runtimes/models.ts:40
export function rememberLiveModels(agentId, models, scope) {
  if (!Array.isArray(models)) return;
  const remembered = models.filter((model) => model != null && typeof model.id === 'string');
  const key = liveModelCacheKey(agentId, scope);
  liveModelCache.set(key, new Map(remembered.map((model) => [model.id, model])));
  liveModelOrder.set(key, remembered);
}

// porta de apps/daemon/src/runtimes/models.ts:54
export function resolveDefaultModelFromOptions(models) {
  const candidates = models.filter((model) => model?.id && model.enabled !== false);
  const defaultModel = candidates.find((model) => model.default === true);
  return defaultModel?.id ?? candidates[0]?.id ?? null;
}

// porta de apps/daemon/src/runtimes/models.ts:62
export function getRememberedLiveModels(agentId, scope) {
  return liveModelOrder.get(liveModelCacheKey(agentId, scope)) ?? [];
}

// porta de apps/daemon/src/runtimes/models.ts:66
export function preferFreshLiveModels(freshModels, rememberedModels) {
  return freshModels.length > 0 ? freshModels : rememberedModels;
}

// porta de apps/daemon/src/runtimes/models.ts:73
function findFallbackModel(def, modelId) {
  if (!Array.isArray(def.fallbackModels)) return null;
  return def.fallbackModels.find((model) => model.id === modelId) ?? null;
}

function cloneModelOptions(options) {
  return options.map((option) => ({ ...option }));
}

function cloneStringOptions(options) {
  return [...options];
}

// porta de apps/daemon/src/runtimes/models.ts:89
function mergeMissingFallbackModelMetadata(model, fallback) {
  if (!fallback) return model;
  const fallbackSpeedTiers = fallback.additionalSpeedTiers;
  const fallbackServiceTiers = fallback.serviceTierOptions;
  const fallbackReasoningOptions = fallback.reasoningOptions;
  const needsSpeedTiers =
    (!model.additionalSpeedTiers || model.additionalSpeedTiers.length === 0) &&
    Array.isArray(fallbackSpeedTiers) &&
    fallbackSpeedTiers.length > 0;
  const needsServiceTiers =
    (!model.serviceTierOptions || model.serviceTierOptions.length === 0) &&
    Array.isArray(fallbackServiceTiers) &&
    fallbackServiceTiers.length > 0;
  const needsReasoningOptions =
    (!model.reasoningOptions || model.reasoningOptions.length === 0) &&
    Array.isArray(fallbackReasoningOptions) &&
    fallbackReasoningOptions.length > 0;
  if (!needsSpeedTiers && !needsServiceTiers && !needsReasoningOptions) return model;
  return {
    ...model,
    ...(needsSpeedTiers ? { additionalSpeedTiers: cloneStringOptions(fallbackSpeedTiers) } : {}),
    ...(needsServiceTiers ? { serviceTierOptions: cloneModelOptions(fallbackServiceTiers) } : {}),
    ...(needsReasoningOptions ? { reasoningOptions: cloneModelOptions(fallbackReasoningOptions) } : {}),
  };
}

// porta de apps/daemon/src/runtimes/models.ts:124
export function mergeFallbackModelMetadata(def, models) {
  if (!Array.isArray(def.fallbackModels) || def.fallbackModels.length === 0) {
    return models;
  }
  return models.map((model) => mergeMissingFallbackModelMetadata(model, findFallbackModel(def, model.id)));
}

// porta de apps/daemon/src/runtimes/models.ts:136
export function findKnownModel(def, modelId, scope) {
  if (!modelId) return null;
  const live = liveModelCache.get(liveModelCacheKey(def.id, scope));
  const liveModel = live?.get(modelId);
  const fallbackModel = findFallbackModel(def, modelId);
  if (liveModel) {
    return mergeMissingFallbackModelMetadata(liveModel, fallbackModel);
  }
  return fallbackModel;
}

// porta de apps/daemon/src/runtimes/models.ts:151
export function isKnownModel(def, modelId, scope) {
  return Boolean(findKnownModel(def, modelId, scope));
}

// porta de apps/daemon/src/runtimes/models.ts:159
export function isKnownServiceTier(def, modelId, serviceTier, scope) {
  if (!serviceTier || serviceTier === 'default') return false;
  const model = findKnownModel(def, modelId, scope);
  return Boolean(model?.serviceTierOptions?.some((tier) => tier.id === serviceTier));
}

// porta de apps/daemon/src/runtimes/models.ts:172
export function isKnownReasoningEffort(def, modelId, reasoningEffort, scope) {
  if (!reasoningEffort) return false;
  const modelOptions = findKnownModel(def, modelId, scope)?.reasoningOptions;
  if (Array.isArray(modelOptions)) {
    return modelOptions.some((option) => option.id === reasoningEffort);
  }
  return Boolean(def.reasoningOptions?.some((option) => option.id === reasoningEffort));
}

// porta de apps/daemon/src/runtimes/models.ts:186
export function resolveModelForServiceTier(def, modelId, serviceTier, scope) {
  if (!serviceTier || serviceTier === 'default') return modelId ?? null;
  if (isKnownServiceTier(def, modelId, serviceTier, scope)) return modelId ?? null;
  if (modelId && modelId !== 'default') return modelId;
  const candidates = [
    ...getRememberedLiveModels(def.id, scope),
    ...(Array.isArray(def.fallbackModels) ? def.fallbackModels : []),
  ];
  const seen = new Set();
  for (const candidate of candidates) {
    if (!candidate?.id || candidate.id === 'default' || seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    if (isKnownServiceTier(def, candidate.id, serviceTier, scope)) return candidate.id;
  }
  return modelId ?? null;
}

// porta de apps/daemon/src/runtimes/models.ts:216
// Adaptadores sem DEFAULT_MODEL_OPTION (ex.: AMR) recebem o primeiro modelo concreto ao vivo/fallback.
export function resolveModelForAgent(def, resolved, env = process.env, liveModelScope) {
  if (resolved && resolved !== 'default') return resolved;
  if (resolved === 'default') return resolved;
  if (def.defaultModelEnvVar) {
    const raw = env[def.defaultModelEnvVar];
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  const fallbacks = Array.isArray(def.fallbackModels) ? def.fallbackModels : [];
  if (fallbacks.some((model) => model.id === 'default')) return resolved;
  const liveModels = getRememberedLiveModels(def.id, liveModelScope);
  const defaultLive = resolveDefaultModelFromOptions(liveModels);
  if (defaultLive) return defaultLive;
  if (fallbacks.length === 0) return resolved;
  return resolveDefaultModelFromOptions(fallbacks) ?? resolved;
}

// porta de apps/daemon/src/runtimes/models.ts:246
// Recusa id que poderia ser lido como flag pelo CLI ou que tenha espaço/controle.
export function sanitizeCustomModel(id) {
  if (typeof id !== 'string') return null;
  const trimmed = id.trim();
  if (trimmed.length === 0 || trimmed.length > 200) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/.test(trimmed)) return null;
  return trimmed;
}
