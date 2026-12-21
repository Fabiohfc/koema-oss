// Porta de packages/contracts/src/plugins/strategy-v2.ts e de
// packages/plugin-runtime/src/strategy-package.ts (OpenDesign, Apache-2.0).
// Os schemas zod do OD viram validadores explícitos: a Koema não declara zod como
// dependência; cada regra (strict, enum, regex, superRefine) está reproduzida abaixo.
import { createHash } from 'node:crypto';

// porta de packages/contracts/src/plugins/strategy-v2.ts:3
export const OD_NEXT_STRATEGY_ID = 'od-next-strategy';
// porta de packages/contracts/src/plugins/strategy-v2.ts:4
export const OD_NEXT_PROMPT_RECIPE_ID = 'od-next-plan-build-v2';
// porta de packages/contracts/src/plugins/strategy-v2.ts:5
export const OD_NEXT_APPLIED_STRATEGY_SCHEMA = 'open-design.applied-strategy/v2';

// porta de packages/contracts/src/plugins/strategy-v2.ts:25 (`generic` excluído no perfil selecionado)
const SELECTABLE_TASK_TYPES = new Set(['prototype', 'ppt', 'marketing', 'hyperframes', 'discovery', 'motion-design']);
const SHA256 = /^[a-f0-9]{64}$/;
const EXECUTION_INTENTS = ['produce', 'plan_only'];
const SETTLEMENT_REASONS = ['question', 'continued', 'ended'];
const OUTPUT_KINDS = new Set(['html', 'image', 'video', 'audio', 'document', 'presentation', 'pdf', 'text']);
const DELIVERY_STATES = new Set(['answer', 'waiting', 'pending', 'delivered', 'incomplete', 'unknown']);
const PRODUCTION_SIGNALS = new Set(['accepted', 'missing', 'rejected', 'non_terminal']);
const PHYSICAL_STATUSES = new Set(['succeeded', 'failed', 'canceled']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(value, keys) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

// porta de packages/contracts/src/plugins/strategy-v2.ts:61 (relativeAssetPathSchema)
function relativeAssetPath(value) {
  return nonEmptyString(value) && value.startsWith('./') && !value.includes('..');
}

// porta de packages/contracts/src/plugins/strategy-v2.ts:172 (StrategyAssetDigestV2Schema, strict)
function assetDigest(value) {
  if (!isPlainObject(value) || !hasOnlyKeys(value, ['path', 'sha256'])) return null;
  if (!relativeAssetPath(value.path) || typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) return null;
  return { path: value.path, sha256: value.sha256 };
}

// porta de packages/contracts/src/plugins/strategy-v2.ts:177 (SelectedStrategyTaskProfileV2Schema, strict)
function selectedTaskProfile(value) {
  if (!isPlainObject(value) || !hasOnlyKeys(value, ['taskType', 'version', 'path', 'sha256'])) return null;
  if (!SELECTABLE_TASK_TYPES.has(value.taskType) || !nonEmptyString(value.version)) return null;
  if (!relativeAssetPath(value.path) || typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) return null;
  return { taskType: value.taskType, version: value.version, path: value.path, sha256: value.sha256 };
}

const BINDING_KEYS = [
  'schema', 'id', 'version', 'packageHash', 'assetDigests',
  'selectedTaskProfile', 'taskProfileVersions', 'promptRecipe',
];

// porta de packages/contracts/src/plugins/strategy-v2.ts:184 (AppliedStrategyBindingV2Schema.safeParse)
// Devolve { success, data } como o safeParse do zod; a saída segue a ordem de chaves do schema.
export function safeParseAppliedStrategyBindingV2(value) {
  const fail = { success: false };
  if (!isPlainObject(value) || !hasOnlyKeys(value, BINDING_KEYS)) return fail;
  if (value.schema !== OD_NEXT_APPLIED_STRATEGY_SCHEMA || value.id !== OD_NEXT_STRATEGY_ID) return fail;
  if (!nonEmptyString(value.version)) return fail;
  if (typeof value.packageHash !== 'string' || !SHA256.test(value.packageHash)) return fail;
  if (!Array.isArray(value.assetDigests) || value.assetDigests.length === 0) return fail;
  const assetDigests = value.assetDigests.map(assetDigest);
  if (assetDigests.some((digest) => digest === null)) return fail;
  const profile = selectedTaskProfile(value.selectedTaskProfile);
  if (!profile) return fail;
  const versions = value.taskProfileVersions;
  if (!Array.isArray(versions) || versions.length === 0 || !versions.every(nonEmptyString)) return fail;
  if (value.promptRecipe !== OD_NEXT_PROMPT_RECIPE_ID) return fail;
  // superRefine: caminhos únicos, em ordem estável, perfil selecionado no rol e versão registrada.
  const paths = assetDigests.map((asset) => asset.path);
  if (new Set(paths).size !== paths.length) return fail;
  const sortedPaths = [...paths].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  if (paths.some((path, index) => path !== sortedPaths[index])) return fail;
  const selectedDigest = assetDigests.find((asset) => asset.path === profile.path);
  if (selectedDigest?.sha256 !== profile.sha256) return fail;
  if (!versions.includes(profile.version)) return fail;
  return {
    success: true,
    data: {
      schema: value.schema,
      id: value.id,
      version: value.version,
      packageHash: value.packageHash,
      assetDigests,
      selectedTaskProfile: profile,
      taskProfileVersions: [...versions],
      promptRecipe: value.promptRecipe,
    },
  };
}

// porta de packages/contracts/src/plugins/strategy-v2.ts:256 (StrategyExecutionIntentV2Schema.parse)
export function parseStrategyExecutionIntentV2(value) {
  if (EXECUTION_INTENTS.includes(value)) return value;
  throw new TypeError('Invalid strategy execution intent.');
}

// porta de packages/contracts/src/plugins/strategy-v2.ts:336 (StrategySettlementReasonV2Schema.parse)
export function parseStrategySettlementReasonV2(value) {
  if (SETTLEMENT_REASONS.includes(value)) return value;
  throw new TypeError('Invalid strategy settlement reason.');
}

const FACT_CHECKS = {
  physicalStatus: (value) => PHYSICAL_STATUSES.has(value),
  deliverableValid: (value) => typeof value === 'boolean',
  truncated: (value) => typeof value === 'boolean',
  todoUnfinished: (value) => typeof value === 'boolean',
  askedUserQuestion: (value) => typeof value === 'boolean',
  productionReady: (value) => typeof value === 'boolean',
  emptyReply: (value) => typeof value === 'boolean',
  executionIntent: (value) => EXECUTION_INTENTS.includes(value),
  outputGoal: (value) => Array.isArray(value) && value.length <= 8 && value.every((kind) => OUTPUT_KINDS.has(kind)),
  deliveryState: (value) => DELIVERY_STATES.has(value),
  productionSignal: (value) => PRODUCTION_SIGNALS.has(value),
  hostDeliveryFailure: (value) => typeof value === 'boolean',
};

// porta de packages/contracts/src/plugins/strategy-v2.ts:350 (StrategySettlementFactsV2Schema.parse, strict)
// Fatos históricos desconhecidos ficam ausentes; chave extra ou valor inválido falha.
export function parseStrategySettlementFactsV2(value) {
  if (!isPlainObject(value)) throw new TypeError('Strategy settlement facts must be an object.');
  const facts = {};
  for (const [key, fact] of Object.entries(value)) {
    const check = FACT_CHECKS[key];
    if (!check) throw new TypeError(`Unrecognized strategy settlement fact: ${key}.`);
    if (fact === undefined) continue;
    if (!check(fact)) throw new TypeError(`Invalid strategy settlement fact: ${key}.`);
    facts[key] = Array.isArray(fact) ? [...fact] : fact;
  }
  return facts;
}

// porta de packages/contracts/src/plugins/strategy-v2.ts:367
// Lê motivos antigos sem voltar a gravar categorias sobrepostas.
export function normalizeStrategySettlementReason(value) {
  if (value === 'production_ready') return 'continued';
  if (['deliverable_valid', 'plan_only', 'truncated', 'todo_unfinished', 'text_only',
    'empty_reply', 'run_failed', 'canceled', 'interrupted'].includes(String(value))) return 'ended';
  return parseStrategySettlementReasonV2(value);
}

const STRATEGY_PACKAGE_IDENTITY_SCHEMA = 'open-design.strategy-package-identity/v1';

// porta de packages/plugin-runtime/src/strategy-package.ts:26
export function normalizeStrategyAssetPath(input) {
  if (typeof input !== 'string' || input.length === 0 || input.includes('\0')) {
    throw new Error('Strategy asset path must be a non-empty relative path.');
  }
  if (input.includes('\\')) {
    throw new Error('Strategy asset path must use POSIX separators; backslashes are not allowed.');
  }
  if (input.startsWith('/') || /^[A-Za-z]:/.test(input)) {
    throw new Error('Strategy asset path must be relative to the plugin root.');
  }
  const parts = [];
  for (const part of input.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      throw new Error('Strategy asset path may not traverse outside the plugin root.');
    }
    parts.push(part);
  }
  if (parts.length === 0) {
    throw new Error('Strategy asset path must identify a file below the plugin root.');
  }
  return `./${parts.join('/')}`;
}

// porta de packages/plugin-runtime/src/strategy-package.ts:86
export function strategyPackageHashFromDigests(input) {
  if (input.length === 0) {
    throw new Error('Strategy package digest roster must not be empty.');
  }
  const seen = new Set();
  const assets = input.map((asset) => {
    const normalizedPath = normalizeStrategyAssetPath(asset.path);
    if (seen.has(normalizedPath)) {
      throw new Error(`Duplicate strategy asset digest path: ${normalizedPath}`);
    }
    seen.add(normalizedPath);
    if (!SHA256.test(asset.sha256)) {
      throw new Error(`Invalid SHA-256 digest for strategy asset ${normalizedPath}.`);
    }
    return { path: normalizedPath, sha256: asset.sha256 };
  }).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const canonical = JSON.stringify({ schema: STRATEGY_PACKAGE_IDENTITY_SCHEMA, assets });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
