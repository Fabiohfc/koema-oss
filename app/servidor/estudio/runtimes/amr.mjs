// Porta de apps/daemon/src/runtimes/defs/amr.ts (Open Design @ac476788b, Apache-2.0).
// AMR é o modo ACP stdio do CLI vela (`vela agent run`). O catálogo de modelos vem de
// `vela model list --all --format json`; ids públicos são normalizados para o slug do ACP.
// Infra Koema: as funções que sobem o vela aceitam `execFileImpl` (execFile falso nos testes).
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execAgentFile } from './invocation.mjs';

// porta de apps/daemon/src/runtimes/defs/amr.ts:8-9
const AMR_MODELS_TIMEOUT_MS = 10_000;
const AMR_MODELS_RETRY_DELAYS_MS = [250, 750];

// porta de apps/daemon/src/runtimes/defs/amr.ts:15
// deepseek-v4.1-flash na frente: é o modelo de chat que todo plano (inclusive free) pode usar.
const PREFERRED_AMR_CHAT_MODEL_ORDER = [
  'deepseek-v4.1-flash',
  'deepseek-v4-flash',
  'deepseek-v4-pro',
];

const PREFERRED_AMR_CHAT_MODEL_RANK = new Map(
  PREFERRED_AMR_CHAT_MODEL_ORDER.map((id, index) => [id, index]),
);
const OPENCODE_MODEL_PRICE_PROVIDER_PRIORITY = [
  'opencode',
  'opencode-go',
  'openrouter',
];

// porta de apps/daemon/src/runtimes/defs/amr.ts:52
export function normalizeVelaModelId(rawId) {
  const trimmed = rawId.trim();
  if (!trimmed) return null;
  const withoutProvider = trimmed.startsWith('vela/')
    ? trimmed.slice('vela/'.length)
    : trimmed;
  const withoutPrefix = withoutProvider.startsWith('public_model_')
    ? withoutProvider.slice('public_model_'.length)
    : withoutProvider;
  if (!withoutPrefix) return null;
  if (/^deepseek_v3_2$/i.test(withoutPrefix)) return 'deepseek-v3.2';
  if (/^deepseek-v3-2$/i.test(withoutPrefix)) return 'deepseek-v3.2';
  if (/^kimi_k2_6$/i.test(withoutPrefix)) return 'kimi-k2.6';
  if (/^kimi_k2_7_code$/i.test(withoutPrefix)) return 'kimi-k2.7-code';
  if (/^glm_5_1$/i.test(withoutPrefix)) return 'glm-5.1';
  if (/^glm_5$/i.test(withoutPrefix)) return 'glm-5';
  const versioned = normalizeKnownVelaVersionId(withoutPrefix);
  if (versioned) return versioned;
  return withoutPrefix.replace(/_/g, '-');
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:73
function normalizeKnownVelaVersionId(rawId) {
  const claude = /^claude[_-](haiku|opus|sonnet)[_-](\d+)[_-](\d+)(.*)$/i.exec(rawId);
  if (claude) {
    const [, family, major, minor, suffix = ''] = claude;
    if (!family || !major || !minor) return null;
    return `claude-${family.toLowerCase()}-${major}.${minor}${suffix.replace(/_/g, '-')}`;
  }

  const gpt = /^gpt_(\d+)_(\d+)(.*)$/i.exec(rawId);
  if (gpt) {
    const [, major, minor, suffix = ''] = gpt;
    if (!major || !minor) return null;
    return `gpt-${major}.${minor}${suffix.replace(/_/g, '-')}`;
  }

  const gemini = /^gemini_(\d+)_(\d+)(.*)$/i.exec(rawId);
  if (gemini) {
    const [, major, minor, suffix = ''] = gemini;
    if (!major || !minor) return null;
    return `gemini-${major}.${minor}${suffix.replace(/_/g, '-')}`;
  }

  const minimax = /^minimax_m(\d+)_(\d+)(.*)$/i.exec(rawId);
  if (minimax) {
    const [, major, minor, suffix = ''] = minimax;
    if (!major || !minor) return null;
    return `minimax-m${major}.${minor}${suffix.replace(/_/g, '-')}`;
  }

  return null;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:105
// Guarda temporária: o runtime AMR só dirige chat; modelos de imagem/vídeo ficam fora.
export function isVelaChatCapableModelId(modelId) {
  const id = (normalizeVelaModelId(modelId) ?? modelId.trim()).toLowerCase();
  if (id.startsWith('gpt-image-')) return false;
  if (id.startsWith('nano-banana-')) return false;
  if (id.startsWith('seedream-')) return false;
  if (id.startsWith('seedance-')) return false;
  if (id.startsWith('doubao-seedance-')) return false;
  if (id.startsWith('veo-')) return false;
  if (id.startsWith('imagen-')) return false;
  return true;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:120
export function parseVelaModels(stdout) {
  const seen = new Set();
  const models = [];
  for (const line of String(stdout || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const [rawId] = trimmed.split(/\s+/);
    if (!rawId) continue;
    const id = normalizeVelaModelId(rawId);
    if (!id || seen.has(id) || !isVelaChatCapableModelId(id)) continue;
    seen.add(id);
    models.push({ id, label: id });
  }
  return orderAmrChatModels(models);
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:136
export function parseVelaModelJson(stdout, expectedSource) {
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    throw new Error(`Invalid vela model JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid vela model JSON: expected object');
  }
  const source = parsed.source;
  if (source !== expectedSource) {
    throw new Error(`Invalid vela model JSON source: expected ${expectedSource}, got ${String(source)}`);
  }
  const data = parsed.data;
  if (!Array.isArray(data)) {
    throw new Error('Invalid vela model JSON: expected data array');
  }
  const seen = new Set();
  const models = [];
  for (const item of data) {
    const rawId = item && typeof item === 'object' ? item.id : null;
    const id = typeof rawId === 'string' ? (normalizeVelaModelId(rawId) ?? '') : '';
    if (!id || seen.has(id) || !isVelaChatCapableModelId(id)) continue;
    seen.add(id);
    models.push(withVelaModelPriceFields({ id, label: id }, item));
  }
  return orderAmrChatModels(models);
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:171
function withVelaModelPriceFields(model, item) {
  const enabled = extractOptionalBoolean(item, ['enabled']);
  const isDefault = extractOptionalBoolean(item, ['default']);
  const inputPriceUsdPerMillion = extractInputPriceUsdPerMillion(item);
  const outputPriceUsdPerMillion = extractOutputPriceUsdPerMillion(item);
  const metadata = withPriceDerivedCostMetadata(
    extractModelMetadata(item),
    inputPriceUsdPerMillion,
  );
  if (
    enabled === undefined &&
    isDefault === undefined &&
    inputPriceUsdPerMillion === undefined &&
    outputPriceUsdPerMillion === undefined &&
    metadata === null
  ) {
    return model;
  }
  return {
    ...model,
    ...(enabled === undefined ? {} : { enabled }),
    ...(isDefault === undefined ? {} : { default: isDefault }),
    ...(inputPriceUsdPerMillion === undefined ? {} : { inputPriceUsdPerMillion }),
    ...(outputPriceUsdPerMillion === undefined ? {} : { outputPriceUsdPerMillion }),
    ...(metadata === null ? {} : { metadata }),
  };
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:202
function extractModelMetadata(item) {
  if (!isRecord(item)) return null;
  const metadata = isRecord(item.metadata) ? item.metadata : item;
  const cost = parseModelCost(metadata.cost);
  const capability = parseModelCapability(metadata.capability);
  const contextWindowTokens = firstPositiveInteger([
    metadata.contextWindowTokens,
    metadata.context_window_tokens,
    item.contextWindowTokens,
    item.context_window_tokens,
    item.contextLength,
    item.context_length,
  ]);
  if (!cost && !capability && !contextWindowTokens) return null;
  return {
    ...(cost ? { cost } : {}),
    ...(capability ? { capability } : {}),
    ...(contextWindowTokens ? { contextWindowTokens } : {}),
  };
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:223
function firstPositiveInteger(values) {
  for (const value of values) {
    if (
      typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value > 0 &&
      value <= 1_000_000_000
    ) {
      return value;
    }
  }
  return null;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:237
function withPriceDerivedCostMetadata(metadata, inputPriceUsdPerMillion) {
  if (metadata?.cost || inputPriceUsdPerMillion === undefined) return metadata;
  return {
    ...(metadata ?? {}),
    cost: modelCostFromInputPrice(inputPriceUsdPerMillion),
  };
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:248
function modelCostFromInputPrice(inputPriceUsdPerMillion) {
  if (inputPriceUsdPerMillion <= 0.5) return 'low';
  if (inputPriceUsdPerMillion <= 1) return 'medium';
  if (inputPriceUsdPerMillion <= 4) return 'high';
  return 'very_high';
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:255
function parseModelCost(value) {
  return value === 'low' ||
    value === 'medium' ||
    value === 'high' ||
    value === 'very_high'
    ? value
    : null;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:264
function parseModelCapability(value) {
  return value === 'standard' ||
    value === 'advanced' ||
    value === 'best_quality'
    ? value
    : null;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:272
function extractOptionalBoolean(item, keys) {
  if (!isRecord(item)) return undefined;
  for (const key of keys) {
    const value = item[key];
    if (typeof value === 'boolean') return value;
  }
  return undefined;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:284
function extractInputPriceUsdPerMillion(item) {
  if (!isRecord(item)) return undefined;
  const direct = firstFinitePrice([
    item.inputPriceUsdPerMillion,
    item.input_price_usd_per_million,
    item.inputPricePerMillion,
    item.input_price_per_million,
    item.promptPriceUsdPerMillion,
    item.prompt_price_usd_per_million,
  ]);
  if (direct !== undefined) return direct;
  const nested = firstFinitePrice([
    isRecord(item.cost) ? item.cost.input : undefined,
    isRecord(item.pricing) ? item.pricing.input : undefined,
    isRecord(item.price) ? item.price.input : undefined,
  ]);
  if (nested !== undefined) return nested;
  return perTokenToPerMillion(firstFinitePrice([
    item.input_cost_per_token,
    item.prompt_cost_per_token,
    isRecord(item.cost) ? item.cost.input_cost_per_token : undefined,
    isRecord(item.pricing) ? item.pricing.input_cost_per_token : undefined,
  ]));
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:309
function extractOutputPriceUsdPerMillion(item) {
  if (!isRecord(item)) return undefined;
  const direct = firstFinitePrice([
    item.outputPriceUsdPerMillion,
    item.output_price_usd_per_million,
    item.outputPricePerMillion,
    item.output_price_per_million,
    item.completionPriceUsdPerMillion,
    item.completion_price_usd_per_million,
  ]);
  if (direct !== undefined) return direct;
  const nested = firstFinitePrice([
    isRecord(item.cost) ? item.cost.output : undefined,
    isRecord(item.pricing) ? item.pricing.output : undefined,
    isRecord(item.price) ? item.price.output : undefined,
  ]);
  if (nested !== undefined) return nested;
  return perTokenToPerMillion(firstFinitePrice([
    item.output_cost_per_token,
    item.completion_cost_per_token,
    isRecord(item.cost) ? item.cost.output_cost_per_token : undefined,
    isRecord(item.pricing) ? item.pricing.output_cost_per_token : undefined,
  ]));
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:338
function firstFinitePrice(values) {
  for (const value of values) {
    const price = finitePrice(value);
    if (price !== undefined) return price;
  }
  return undefined;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:346
function finitePrice(value) {
  const price =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value.trim())
        : NaN;
  return Number.isFinite(price) && price >= 0 ? price : undefined;
}

function perTokenToPerMillion(value) {
  return value === undefined ? undefined : value * 1_000_000;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:365
function enrichVelaModelsFromOpenCodeCatalog(models, env) {
  if (models.every((model) => model.inputPriceUsdPerMillion !== undefined)) {
    return models;
  }
  const catalog = readOpenCodeModelCatalog(env);
  if (!catalog) return models;
  return models.map((model) => {
    if (model.inputPriceUsdPerMillion !== undefined) return model;
    const price = lookupOpenCodeModelPrice(catalog, model.id);
    if (!price) return model;
    const metadata = {
      ...(price.metadata ?? {}),
      ...(model.metadata ?? {}),
    };
    return {
      ...model,
      ...price,
      ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
    };
  });
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:390
function readOpenCodeModelCatalog(env) {
  for (const filePath of openCodeModelCatalogPaths(env)) {
    if (!existsSync(filePath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      if (isRecord(parsed)) return parsed;
    } catch {
      continue;
    }
  }
  return null;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:403
function openCodeModelCatalogPaths(env) {
  const homes = new Set();
  const configuredHome = env.OPENCODE_TEST_HOME?.trim();
  if (configuredHome) homes.add(configuredHome);

  if (!isTestProcess()) {
    const home = env.HOME?.trim() || os.homedir();
    if (home) homes.add(path.join(home, '.amr', 'opencode-cache'));
  }

  return Array.from(homes, (home) => path.join(home, 'opencode', 'models.json'));
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:416
// Infra Koema: além de NODE_ENV/VITEST do OD, reconhece o executor `node --test` (NODE_TEST_CONTEXT).
function isTestProcess() {
  return process.env.NODE_ENV === 'test' ||
    process.env.VITEST === 'true' ||
    Boolean(process.env.NODE_TEST_CONTEXT);
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:420
function lookupOpenCodeModelPrice(catalog, modelId) {
  for (const providerId of OPENCODE_MODEL_PRICE_PROVIDER_PRIORITY) {
    const provider = catalog[providerId];
    const match = provider?.models
      ? lookupProviderModel(provider.models, modelId)
      : null;
    if (match) return match;
  }
  return null;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:437
function lookupProviderModel(models, modelId) {
  const lookupKeys = openCodeModelLookupKeys(modelId);
  for (const key of lookupKeys) {
    const model = models[key];
    const price = openCodeModelPrice(model);
    if (price) return price;
  }

  for (const [key, model] of Object.entries(models)) {
    const record = isRecord(model) ? model : {};
    const id = typeof record.id === 'string' ? record.id : key;
    const suffix = id.split('/').pop() ?? id;
    if (!lookupKeys.includes(suffix)) continue;
    const price = openCodeModelPrice(model);
    if (price) return price;
  }

  return null;
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:463
function openCodeModelLookupKeys(modelId) {
  const keys = new Set([modelId]);
  keys.add(modelId.replace(/-(\d+)\.(\d+)(?=$|-)/g, '-$1-$2'));
  if (modelId.endsWith('-preview')) keys.add(modelId.slice(0, -'-preview'.length));
  if (modelId.startsWith('gemini-')) {
    keys.add(`google/${modelId}`);
    if (modelId.endsWith('-preview')) {
      keys.add(`google/${modelId}`);
      keys.add(`google/${modelId.slice(0, -'-preview'.length)}`);
    }
  }
  if (modelId.startsWith('glm-')) keys.add(`z-ai/${modelId}`);
  if (modelId.startsWith('kimi-')) keys.add(`moonshotai/${modelId}`);
  if (modelId.startsWith('minimax-')) keys.add(`minimax/${modelId}`);
  if (modelId.startsWith('mimo-')) keys.add(`xiaomi/${modelId}`);
  if (modelId.startsWith('claude-')) {
    keys.add(`anthropic/${modelId}`);
    keys.add(`anthropic/${modelId.replace(/-(\d+)\.(\d+)(?=$|-)/g, '-$1-$2')}`);
  }
  if (modelId.startsWith('gpt-')) keys.add(`openai/${modelId}`);
  return Array.from(keys);
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:486
function openCodeModelPrice(model) {
  if (!isRecord(model)) return null;
  const inputPriceUsdPerMillion = extractInputPriceUsdPerMillion(model);
  if (inputPriceUsdPerMillion === undefined) return null;
  const outputPriceUsdPerMillion = extractOutputPriceUsdPerMillion(model);
  const metadata = withPriceDerivedCostMetadata(
    extractModelMetadata(model),
    inputPriceUsdPerMillion,
  );
  return {
    inputPriceUsdPerMillion,
    ...(outputPriceUsdPerMillion === undefined ? {} : { outputPriceUsdPerMillion }),
    ...(metadata === null ? {} : { metadata }),
  };
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:507
function orderAmrChatModels(models) {
  return models
    .map((model, index) => ({ model, index }))
    .sort((a, b) => {
      const aRank = PREFERRED_AMR_CHAT_MODEL_RANK.get(a.model.id) ?? Number.MAX_SAFE_INTEGER;
      const bRank = PREFERRED_AMR_CHAT_MODEL_RANK.get(b.model.id) ?? Number.MAX_SAFE_INTEGER;
      if (aRank !== bRank) return aRank - bRank;
      if (aRank !== Number.MAX_SAFE_INTEGER) return a.index - b.index;
      return a.model.id.localeCompare(b.model.id) || a.index - b.index;
    })
    .map(({ model }) => model);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function velaModelsErrorMessage(error) {
  if (error instanceof Error) return error.message;
  return String(error ?? '');
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:533
function isRetriableVelaModelsError(error) {
  const message = velaModelsErrorMessage(error).toLowerCase();
  return [
    'deadline exceeded',
    'timed out',
    'timeout',
    'temporarily unavailable',
    'temporary failure',
    'econnreset',
    'econnrefused',
    'enotfound',
    '502',
    '503',
    '504',
  ].some((pattern) => message.includes(pattern));
}

const velaExecOptions = (env) => ({ env, timeout: AMR_MODELS_TIMEOUT_MS, maxBuffer: 1024 * 1024 });

// porta de apps/daemon/src/runtimes/defs/amr.ts:550
async function fetchVelaModelsWithRetry(resolvedBin, env, execFileImpl) {
  let lastError = null;
  for (let attempt = 0; attempt <= AMR_MODELS_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const { stdout } = await execAgentFile(resolvedBin, ['models'], velaExecOptions(env), execFileImpl);
      return parseVelaModels(String(stdout));
    } catch (error) {
      lastError = error;
      if (attempt === AMR_MODELS_RETRY_DELAYS_MS.length || !isRetriableVelaModelsError(error)) {
        throw error;
      }
      await sleep(AMR_MODELS_RETRY_DELAYS_MS[attempt] ?? 0);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(velaModelsErrorMessage(lastError));
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:577
export async function fetchVelaPresetModels(resolvedBin, env, execFileImpl) {
  const args = ['model', 'preset', '--format', 'json'];
  const { stdout } = await execAgentFile(resolvedBin, args, velaExecOptions(env), execFileImpl);
  return enrichVelaModelsFromOpenCodeCatalog(parseVelaModelJson(String(stdout), 'preset'), env);
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:592
export async function fetchVelaRemoteModelsWithRetry(resolvedBin, env, execFileImpl) {
  const args = ['model', 'list', '--all', '--format', 'json'];
  let lastError = null;
  for (let attempt = 0; attempt <= AMR_MODELS_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const { stdout } = await execAgentFile(resolvedBin, args, velaExecOptions(env), execFileImpl);
      return enrichVelaModelsFromOpenCodeCatalog(parseVelaModelJson(String(stdout), 'remote'), env);
    } catch (error) {
      lastError = error;
      if (attempt === AMR_MODELS_RETRY_DELAYS_MS.length || !isRetriableVelaModelsError(error)) {
        throw error;
      }
      await sleep(AMR_MODELS_RETRY_DELAYS_MS[attempt] ?? 0);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(velaModelsErrorMessage(lastError));
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:636
// Saldo e plano pela mesma CLI do catálogo; resumo sem membershipTier significa plano free.
export async function fetchVelaBillingSummary(resolvedBin, env, execFileImpl) {
  const args = ['billing', 'summary', '--format', 'json'];
  const { stdout } = await execAgentFile(resolvedBin, args, velaExecOptions(env), execFileImpl);
  const data = JSON.parse(String(stdout));
  const balanceUsd =
    typeof data.balanceUsd === 'string'
      ? data.balanceUsd
      : typeof data.totalAvailableCreditsUsd === 'string'
        ? data.totalAvailableCreditsUsd
        : null;
  const tier =
    typeof data.membershipTier === 'string' && data.membershipTier.trim()
      ? data.membershipTier.trim()
      : 'free';
  return { plan: tier, balanceUsd };
}

// porta de apps/daemon/src/runtimes/defs/amr.ts:671
export const amrAgentDef = {
  id: 'amr',
  name: 'AMR',
  bin: 'vela',
  versionArgs: ['--version'],
  fetchModels: fetchVelaRemoteModelsWithRetry,
  // Falha fechada sem catálogo ao vivo: fallback estático deixaria escolher modelo recusado.
  fallbackModels: [],
  buildArgs: () => ['agent', 'run'],
  streamFormat: 'acp-json-rpc',
  resumesSessionViaAcpLoad: true,
  supportsCustomModel: false,
  supportsImagePaths: true,
  defaultModelEnvVar: 'VELA_DEFAULT_MODEL',
  inactivityTimeoutMs: 30 * 60 * 1000,
  firstOutputTimeoutMs: 2 * 60 * 1000,
};
