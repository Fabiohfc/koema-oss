// Porta de apps/daemon/src/memory-connectors.ts (suggestMemoryFromConnectors /
// extractMemoryFromConnectors) e do que elas chamam em tools/connectors.ts
// (listConnectorTools) e connectors/catalog.ts (defineConnectorTool, safety).
// O serviço de conectores é injetado (`options.service`, mesma forma do
// ConnectorService do OD: listFastDefinitions, listConnectorStatuses, getStatus,
// execute). Sem serviço, nenhum conector está conectado e nada é lido.
// O dataDir do OD é o diretório do perfil do projeto no Estúdio.
import { extractWithLLM, suggestWithLLM } from './memoria-llm.mjs';

const DEFAULT_CONNECTOR_MEMORY_QUERY = '设计思路 设计偏好 UI UX 视觉风格 品牌 logo 设计系统 OpenDesign';
const CONNECTOR_MEMORY_QUERY_VARIANTS = [
  '设计思路',
  '设计偏好',
  'UI UX',
  '视觉风格',
  '品牌 logo',
  '黑色 logo 深色主题',
  '设计系统',
  '组件 布局 交互',
  '用户路径 工作流',
  '产品设计',
  'design preferences',
  'UI preferences',
  'visual references',
  'brand guidelines',
  'design system',
  'components',
  'layout',
  'interaction',
  'product design',
  'OpenDesign',
];
const CONNECTOR_MEMORY_PROJECT_ID = 'memory-connectors';
const MAX_CONNECTORS_PER_RUN = 5;
const MAX_READ_ATTEMPTS_PER_CONNECTOR = 14;
const MAX_READ_ATTEMPTS_PER_TOOL = 4;
const MAX_OUTPUT_CHARS_PER_SOURCE = 6000;
const MAX_TOTAL_CONTEXT_CHARS = 24_000;
const MAX_NOTION_PAGE_BODY_READS = 3;
const DIGEST_MAX_ITEMS = 12;
const DIGEST_MAX_LABELS = 4;
const DIGEST_MAX_SNIPPETS = 2;

const NOTION_PAGE_BODY_TOOL_NAMES = [
  'notion.notion_get_page_markdown',
  'notion.notion_fetch_all_block_contents',
  'notion.notion_fetch_block_contents',
  'notion.notion_get_page',
];

// porta de apps/daemon/src/memory-connectors.ts:61
const CONNECTOR_MEMORY_SYSTEM_PROMPT = [
  "You are a design-memory extractor for OpenDesign connected-app context.",
  "",
  "You will receive compacted read-only data from apps such as Notion, Figma, Linear, Google Drive, "
    + "GitHub, and Slack. Propose only durable memories that would improve future OpenDesign design work.",
  "",
  "A fact is worth remembering when ALL of these are true:",
  "- It is about design: visual taste, UI/UX preferences, brand/design-system context, reusable assets "
    + "or references, product/design decisions, target audience, interface flows, components, layout, "
    + "typography, color, accessibility, or recurring design workflow.",
  "- It will plausibly remain useful for at least a week.",
  "- It would change how OpenDesign creates, critiques, edits, or explains future design artifacts.",
  "",
  "Do NOT save:",
  "- Generic connector/read summaries, source counts, notifications, repo issue lists, PR/task status, "
    + "raw search results, raw messages, raw document dumps, or short-lived todo churn.",
  "- Meta language about extraction or saving, including phrases like \"OpenDesign read X\", \"Found N "
    + "readable items\", \"Summary from X\", \"context summary\", or \"Save this if it should be reused\".",
  "- Non-design facts that might be useful to a generic assistant but would not affect design output.",
  "- Secrets, access tokens, private credentials, or sensitive personal content.",
  "- Anything already captured in existing memory.",
  "",
  "Output STRICT JSON in this exact shape — nothing else, no prose, no markdown fences:",
  "{",
  "  \"entries\": [",
  "    { \"type\": \"user|feedback|project|reference\", \"name\": \"short title (≤ 60 chars)\", \"description\": "
    + "\"one-line summary (≤ 140 chars)\", \"body\": \"the actual remembered fact, 1-3 sentences\" }",
  "  ]",
  "}",
  "",
  "Return {\"entries\": []} when the content is not clearly design-relevant. Never",
  "invent a memory just because a connector returned readable data. The body must",
  "be the remembered fact itself, not an explanation of how it was found.",
  "",
  "Type rules:",
  "- user: who they are, role, expertise, long-term goals",
  "- feedback: preferences about how OpenDesign should work or answer",
  "- project: ongoing initiatives, decisions, constraints, or priorities",
  "- reference: stable pointers to external apps, repos, docs, channels, boards, dashboards",
].join('\n');

// porta de apps/daemon/src/memory-connectors.ts:94
const CONNECTOR_MEMORY_META_PATTERNS = [
  /\bsave this\b/i,
  /\bshould be reused as context\b/i,
  /\bopendesign read\b/i,
  /\bfound \d+ readable items?\b/i,
  /\bfound readable content\b/i,
  /\bsummary from\b/i,
  /\bcontext summary\b/i,
  /\bconnector findings?\b/i,
  /\bconnected-?app content\b/i,
  /\breview before saving\b/i,
  /\bvia list notifications\b/i,
];

// porta de apps/daemon/src/memory-connectors.ts:108
const CONNECTOR_DESIGN_MEMORY_PATTERNS = [
  /\bopen[- ]?design\b/i,
  /\bdesign(?:er|ing)?\b/i,
  /\bui\b/i,
  /\bux\b/i,
  /\bvisual\b/i,
  /\bbrand\b/i,
  /\btypography\b/i,
  /\bfont\b/i,
  /\bcolor\b/i,
  /\bpalette\b/i,
  /\blayout\b/i,
  /\bcomponent\b/i,
  /\binteraction\b/i,
  /\bprototype\b/i,
  /\bfigma\b/i,
  /\bwireframe\b/i,
  /\bmockup\b/i,
  /\bcanvas\b/i,
  /\basset\b/i,
  /\bicon\b/i,
  /\blogo\b/i,
  /\btheme\b/i,
  /\bdark mode\b/i,
  /\bdensity\b/i,
  /\baccessibility\b/i,
  /\bhandoff\b/i,
  /\bdesign system\b/i,
  /设计/,
  /界面/,
  /视觉/,
  /品牌/,
  /字体/,
  /颜色/,
  /配色/,
  /布局/,
  /组件/,
  /交互/,
  /原型/,
  /画布/,
  /素材/,
  /图标/,
  /页面/,
  /网站/,
  /信息密度/,
  /深色/,
  /主题/,
  /用户路径/,
  /工作流/,
  /风格/,
  /参考/,
  /设计系统/,
];

// porta de apps/daemon/src/connectors/service.ts (ConnectorServiceError) — erro com `details`
// que serviços injetados podem lançar; connectorErrorMessage lê `details.error`.
export class ConnectorServiceError extends Error {
  constructor(message, details = undefined) {
    super(message);
    this.name = 'ConnectorServiceError';
    this.details = details;
  }
}

// Serviço padrão do Estúdio: nenhum conector configurado.
const SERVICO_SEM_CONECTORES = Object.freeze({
  listFastDefinitions: () => [],
  listConnectorStatuses: () => ({}),
  getStatus: () => ({ status: 'available' }),
  execute: async () => {
    throw new ConnectorServiceError('connector service is not configured');
  },
});

// ---------------------------------------------------------------------------
// connectors/catalog.ts — classificação de segurança e detalhe do conector.

const destructiveHintPattern =
  /(?:^|[._:\-/\s])(?:destructive|destroy|drop|truncate|purge|erase|wipe|remove-all|remove_all|revoke|reset)(?:$|[._:\-/\s])/i;
const writeHintPattern = /(?:^|[._:\-/\s])(?:write|create|update|delete|admin|send|post|manage)(?:$|[._:\-/\s])/i;
const readOnlyHintPattern =
  /(?:^|[._:\-/\s])(?:read|readonly|read-only|read_only|get|list|search|fetch|view|query|inspect|summary|status)(?:$|[._:\-/\s])/i;

// porta de apps/daemon/src/connectors/catalog.ts:128
function connectorToolSafetyHaystack(input) {
  return [input.name, input.title, input.description, ...(input.requiredScopes ?? [])]
    .filter((value) => typeof value === 'string' && value.length > 0)
    .join(' ');
}

// porta de apps/daemon/src/connectors/catalog.ts:134
function connectorToolPrimarySafetyHaystack(input) {
  return [input.name, input.title, ...(input.requiredScopes ?? [])]
    .filter((value) => typeof value === 'string' && value.length > 0)
    .join(' ');
}

// porta de apps/daemon/src/connectors/catalog.ts:141
export function classifyConnectorToolSafety(input) {
  const haystack = connectorToolSafetyHaystack(input);
  if (destructiveHintPattern.test(haystack)) {
    return {
      sideEffect: 'destructive',
      approval: 'disabled',
      reason: 'Tool name, scope, or description contains destructive hints; destructive tools are not refreshable.',
    };
  }
  const primaryHaystack = connectorToolPrimarySafetyHaystack(input);
  if (writeHintPattern.test(primaryHaystack)) {
    return {
      sideEffect: 'write',
      approval: 'confirm',
      reason: 'Tool name or required scope indicates write-capable behavior; explicit confirmation is required.',
    };
  }
  if (readOnlyHintPattern.test(primaryHaystack)) {
    return { sideEffect: 'read', approval: 'auto', reason: 'Tool name or scope indicates explicit read-only behavior.' };
  }
  if (writeHintPattern.test(input.description ?? '')) {
    return {
      sideEffect: 'write',
      approval: 'confirm',
      reason: 'Tool description indicates write-capable behavior; explicit confirmation is required.',
    };
  }
  if (readOnlyHintPattern.test(input.description ?? '')) {
    return { sideEffect: 'read', approval: 'auto', reason: 'Tool description indicates explicit read-only behavior.' };
  }
  return {
    sideEffect: 'write',
    approval: 'confirm',
    reason: 'Tool safety could not be proven read-only; defaulting to confirmation-required write policy.',
  };
}

// porta de apps/daemon/src/connectors/catalog.ts:190
export function defineConnectorTool(tool) {
  const safety = tool.safety ?? classifyConnectorToolSafety(tool);
  return {
    ...tool,
    safety,
    refreshEligible: tool.refreshEligible ?? (safety.sideEffect === 'read' && safety.approval === 'auto'),
  };
}

// porta de apps/daemon/src/connectors/catalog.ts:216
function toolDefinitionToDetail(tool) {
  const clone = (value) => JSON.parse(JSON.stringify(value));
  return {
    name: tool.name,
    title: tool.title,
    ...(tool.description === undefined ? {} : { description: tool.description }),
    ...(tool.inputSchemaJson === undefined ? {} : { inputSchemaJson: clone(tool.inputSchemaJson) }),
    ...(tool.outputSchemaJson === undefined ? {} : { outputSchemaJson: clone(tool.outputSchemaJson) }),
    safety: { ...tool.safety },
    refreshEligible: tool.refreshEligible,
    ...(tool.curation === undefined
      ? {}
      : {
        curation: {
          ...(tool.curation.useCases === undefined ? {} : { useCases: [...tool.curation.useCases] }),
          ...(tool.curation.reason === undefined ? {} : { reason: tool.curation.reason }),
        },
      }),
  };
}

// porta de apps/daemon/src/connectors/catalog.ts:231
function connectorDefinitionToDetail(definition) {
  return {
    id: definition.id,
    name: definition.name,
    provider: definition.provider,
    category: definition.category,
    ...(definition.description === undefined ? {} : { description: definition.description }),
    status: definition.disabled ? 'disabled' : 'available',
    tools: definition.tools.map((tool) => toolDefinitionToDetail(tool)),
    allowedToolNames: [...definition.allowedToolNames],
    curatedToolNames: [...(definition.curatedToolNames ?? definition.allowedToolNames)],
    ...(definition.toolCount === undefined ? {} : { toolCount: definition.toolCount }),
    ...(definition.minimumApproval === undefined ? {} : { minimumApproval: definition.minimumApproval }),
  };
}

// ---------------------------------------------------------------------------
// tools/connectors.ts — superfície read-only listável para o agente.

// porta de apps/daemon/src/tools/connectors.ts:12
function approvalRank(approval) {
  if (approval === 'auto') return 0;
  if (approval === 'confirm') return 1;
  return 2;
}

// porta de apps/daemon/src/tools/connectors.ts:25
function stricterApproval(left, right) {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return approvalRank(left) >= approvalRank(right) ? left : right;
}

// porta de apps/daemon/src/tools/connectors.ts:34
function runtimeSafetyForTool(tool) {
  const classified = classifyConnectorToolSafety(tool);
  if (classified.sideEffect !== 'read' || classified.approval !== 'auto') return classified;
  return tool.safety;
}

// porta de apps/daemon/src/tools/connectors.ts:40
function isAgentPreviewListableTool(definition, tool) {
  if (!definition.allowedToolNames.includes(tool.name)) return false;
  const catalogTool = definition.tools.find((candidate) => candidate.name === tool.name);
  if (!catalogTool) return false;
  const runtimeSafety = runtimeSafetyForTool(catalogTool);
  const effectiveApproval = stricterApproval(
    stricterApproval(definition.minimumApproval, catalogTool.safety.approval),
    runtimeSafety.approval,
  );
  return runtimeSafety.sideEffect === 'read' && effectiveApproval === 'auto';
}

// porta de apps/daemon/src/tools/connectors.ts:51
function matchesConnectorToolUseCase(tool, useCase) {
  if (useCase === undefined) return true;
  return tool.curation?.useCases?.includes(useCase) ?? false;
}

// porta de apps/daemon/src/tools/connectors.ts:56
function connectorNeedsHydratedDiscovery(definition) {
  if (!definition) return true;
  if (definition.tools.length === 0) return true;
  return definition.toolCount !== undefined && definition.tools.length < definition.toolCount;
}

const AGENT_CONNECTOR_TOOL_HYDRATION_LIMIT = 1000;

// porta de apps/daemon/src/tools/connectors.ts:64 — o grant só identifica a leitura; o serviço revalida.
async function listConnectorTools({ service, useCase }) {
  const fastDefinitions = service.listFastDefinitions();
  const fastDefinitionsById = new Map(fastDefinitions.map((definition) => [definition.id, definition]));
  const connectedStatusIds = Object.entries(service.listConnectorStatuses())
    .filter(([, status]) => status.status === 'connected')
    .map(([connectorId]) => connectorId);
  const needingDiscovery = connectedStatusIds
    .filter((connectorId) => connectorNeedsHydratedDiscovery(fastDefinitionsById.get(connectorId)));
  let definitions = fastDefinitions;
  if (needingDiscovery.length > 0) {
    const targeted = await Promise.all(needingDiscovery.map(async (connectorId) => (
      fastDefinitionsById.get(connectorId)
        ? await service.getPreviewDefinition?.(connectorId, { toolsLimit: AGENT_CONNECTOR_TOOL_HYDRATION_LIMIT })
        : await service.getHydratedDefinition?.(connectorId)
    )));
    const targetedById = new Map(targeted
      .filter((definition) => definition !== undefined)
      .map((definition) => [definition.id, definition]));
    definitions = fastDefinitions.map((definition) => targetedById.get(definition.id) ?? definition);
    for (const definition of targetedById.values()) {
      if (!fastDefinitionsById.has(definition.id)) definitions.push(definition);
    }
  }
  const entries = definitions.map((definition) => {
    const detail = connectorDefinitionToDetail(definition);
    const status = service.getStatus(definition);
    return {
      definition,
      connector: {
        ...detail,
        status: status.status,
        ...(status.accountLabel === undefined ? {} : { accountLabel: status.accountLabel }),
        ...(status.lastError === undefined ? {} : { lastError: status.lastError }),
      },
    };
  });
  return entries
    .filter(({ connector }) => connector.status === 'connected')
    .map(({ definition, connector }) => ({
      ...connector,
      tools: connector.tools
        .filter((tool) => isAgentPreviewListableTool(definition, tool))
        .filter((tool) => matchesConnectorToolUseCase(tool, useCase))
        .sort((left, right) => {
          const leftReadOnly = left.safety.sideEffect === 'read' && left.safety.approval === 'auto';
          const rightReadOnly = right.safety.sideEffect === 'read' && right.safety.approval === 'auto';
          if (leftReadOnly === rightReadOnly) return 0;
          return leftReadOnly ? -1 : 1;
        }),
    }))
    .filter((connector) => connector.tools.length > 0);
}

// ---------------------------------------------------------------------------
// memory-connectors.ts

// porta de apps/daemon/src/memory-connectors.ts:227
function createGrant(projectId) {
  const issuedAt = new Date();
  return {
    token: 'memory-connectors',
    runId: `memory-connectors-${issuedAt.getTime()}`,
    projectId,
    allowedEndpoints: [],
    allowedOperations: [],
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + 5 * 60_000).toISOString(),
  };
}

// porta de apps/daemon/src/memory-connectors.ts:240
function normalizeConnectorIds(ids) {
  if (!Array.isArray(ids)) return null;
  const normalized = ids
    .filter((id) => typeof id === 'string')
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 12);
  return normalized.length > 0 ? new Set(normalized) : null;
}

// porta de apps/daemon/src/memory-connectors.ts:250
function isSchemaObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// porta de apps/daemon/src/memory-connectors.ts:254
function schemaProperties(schema) {
  if (!schema || !isSchemaObject(schema.properties)) return {};
  const props = {};
  for (const [key, value] of Object.entries(schema.properties)) {
    if (isSchemaObject(value)) props[key] = value;
  }
  return props;
}

// porta de apps/daemon/src/memory-connectors.ts:263
function schemaRequired(schema) {
  if (!schema || !Array.isArray(schema.required)) return [];
  return schema.required.filter((name) => typeof name === 'string');
}

// porta de apps/daemon/src/memory-connectors.ts:268
function propertyType(schema) {
  const raw = schema?.type;
  return typeof raw === 'string' ? raw : '';
}

// porta de apps/daemon/src/memory-connectors.ts:273
function fieldLooksLikeId(name) {
  const lower = name.toLowerCase();
  return lower.endsWith('_id')
    || lower.endsWith('id')
    || lower.includes('database')
    || lower.includes('channel')
    || lower.includes('file')
    || lower === 'repo'
    || lower === 'owner'
    || lower.includes('issue_number');
}

// porta de apps/daemon/src/memory-connectors.ts:287
function dateString(daysAgo, withTime) {
  const date = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return withTime ? date.toISOString() : date.toISOString().slice(0, 10);
}

// porta de apps/daemon/src/memory-connectors.ts:292
function guessFieldValue(name, schema, query) {
  const lower = name.toLowerCase();
  const type = propertyType(schema);
  if (type === 'string' || type === '') {
    if (lower === 'query' || lower === 'q' || lower.includes('search') || lower.includes('keyword')
      || lower.includes('term') || lower.includes('text')) {
      return query;
    }
    if (lower === 'direction') return 'descending';
    if (lower === 'timestamp') return 'last_edited_time';
    if (lower === 'filter_value') return 'page';
    if (lower === 'filter_property') return 'object';
    if (lower.includes('start') || lower.includes('since') || lower.includes('after') || lower.includes('from')
      || lower === 'timemin') {
      return dateString(30, true);
    }
    if (lower.includes('end') || lower.includes('until') || lower.includes('before') || lower === 'timemax') {
      return new Date().toISOString();
    }
    if (lower === 'date' || lower.includes('day')) return dateString(0, false);
    if (fieldLooksLikeId(name)) return undefined;
  }
  if (type === 'number' || type === 'integer') {
    if (lower.includes('page_size')) return 25;
    if (lower.includes('limit') || lower.includes('count') || lower.includes('size') || lower.includes('page')
      || lower.includes('per_page') || lower === 'first' || lower === 'top') {
      return 5;
    }
    if (lower.includes('issue_number')) return undefined;
  }
  if (type === 'boolean') {
    if (lower.includes('include') || lower.includes('archived')) return false;
    return false;
  }
  return undefined;
}

// porta de apps/daemon/src/memory-connectors.ts:356
function buildToolInput(tool, query) {
  const schema = tool.inputSchemaJson;
  const props = schemaProperties(schema);
  const required = schemaRequired(schema);
  const input = {};
  for (const field of required) {
    const value = guessFieldValue(field, props[field], query);
    if (value === undefined) return null;
    input[field] = value;
  }
  for (const field of Object.keys(props)) {
    if (Object.prototype.hasOwnProperty.call(input, field)) continue;
    const lower = field.toLowerCase();
    const value = guessFieldValue(field, props[field], query);
    if (value === undefined) continue;
    if (lower.includes('query') || lower === 'q' || lower.includes('search') || lower.includes('limit')
      || lower.includes('count') || lower.includes('page_size') || lower.includes('per_page')
      || lower.includes('since') || lower.includes('after') || lower.includes('start') || lower.includes('until')
      || lower.includes('before') || lower.includes('end') || lower === 'direction' || lower === 'timestamp'
      || lower === 'filter_value' || lower === 'filter_property') {
      input[field] = value;
    }
  }
  return input;
}

// porta de apps/daemon/src/memory-connectors.ts:402
function buildQueryVariants(query) {
  const variants = [query, ...CONNECTOR_MEMORY_QUERY_VARIANTS]
    .map((value) => value.trim())
    .filter(Boolean);
  const seen = new Set();
  return variants.filter((value) => {
    const key = value.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// porta de apps/daemon/src/memory-connectors.ts:418
function toolSupportsEmptyQueryFallback(tool) {
  const props = schemaProperties(tool.inputSchemaJson);
  const querySchema = props.query;
  if (querySchema && querySchema.default === '') return true;
  const haystack = [tool.name, tool.title, tool.description ?? '', querySchema?.description]
    .filter((value) => typeof value === 'string')
    .join('\n');
  return /\bempty query\b/i.test(haystack)
    || /\blist all accessible\b/i.test(haystack)
    || /空查询/.test(haystack);
}

// porta de apps/daemon/src/memory-connectors.ts:433
function buildToolInputs(tool, query) {
  const inputs = [];
  const seen = new Set();
  const variants = buildQueryVariants(query);
  if (toolSupportsEmptyQueryFallback(tool) && !variants.includes('')) {
    variants.splice(Math.min(3, variants.length), 0, '');
  }
  for (const variant of variants) {
    const input = buildToolInput(tool, variant);
    if (!input) continue;
    const key = JSON.stringify(input);
    if (seen.has(key)) continue;
    seen.add(key);
    inputs.push(input);
  }
  return inputs;
}

// porta de apps/daemon/src/memory-connectors.ts:454
function shouldTryNextConnectorTool(err) {
  const message = err instanceof Error ? err.message : String(err);
  return /\btool\b.+\bnot found\b/i.test(message)
    || /\bconnector tool\b.+\bnot found\b/i.test(message);
}

// porta de apps/daemon/src/memory-connectors.ts:460
function errorDetailMessage(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, 180) : null;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const message = errorDetailMessage(item);
      if (message) return message;
    }
    return null;
  }
  for (const key of ['message', 'error', 'detail', 'description', 'reason']) {
    const message = errorDetailMessage(value[key]);
    if (message) return message;
  }
  try {
    const serialized = JSON.stringify(value);
    return serialized.length > 0 ? serialized.slice(0, 180) : null;
  } catch {
    return null;
  }
}

// porta de apps/daemon/src/memory-connectors.ts:486
function connectorErrorMessage(err) {
  const message = err instanceof Error ? err.message : String(err);
  if (!(err instanceof ConnectorServiceError)) return message;
  const detailMessage = errorDetailMessage(err.details?.error);
  if (!detailMessage || message.includes(detailMessage)) return message;
  return `${message}: ${detailMessage}`;
}

// porta de apps/daemon/src/memory-connectors.ts:494
function looksLikeToolSlug(value) {
  const trimmed = value.trim();
  return /^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/i.test(trimmed)
    || /^[A-Z][A-Z0-9_]*(?:\.[A-Z0-9_]+)*$/.test(trimmed);
}

// porta de apps/daemon/src/memory-connectors.ts:500
function outputSummaryLooksLowInfo(summary, response) {
  const trimmed = summary.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (lower === response.toolName.toLowerCase()) return true;
  if (looksLikeToolSlug(trimmed)) return true;
  if (/^(ok|success|done|completed|read completed)\.?$/i.test(trimmed)) return true;
  return false;
}

// porta de apps/daemon/src/memory-connectors.ts:513
function hasReadableValue(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number' || typeof value === 'boolean') return true;
  if (Array.isArray(value)) return value.some(hasReadableValue);
  return Object.values(value).some(hasReadableValue);
}

// porta de apps/daemon/src/memory-connectors.ts:521
function responseHasReadableContent(response) {
  if (hasReadableValue(response.output)) return true;
  const summary = response.outputSummary?.trim().toLowerCase() ?? '';
  if (!summary) return false;
  if (outputSummaryLooksLowInfo(summary, response)) return false;
  if (/^(no results?|none|empty|not found|0 results?)/i.test(summary)) return false;
  return true;
}

// porta de apps/daemon/src/memory-connectors.ts:530
function responseLooksDesignRelevant(connector, tool, response) {
  const text = [
    connector.name,
    tool.title,
    tool.description ?? '',
    response.outputSummary ?? '',
    compactOutput(response.output, 4000),
  ].join('\n');
  return CONNECTOR_DESIGN_MEMORY_PATTERNS.some((pattern) => pattern.test(text));
}

// porta de apps/daemon/src/memory-connectors.ts:545
function toolScore(tool) {
  const haystack = `${tool.name} ${tool.title} ${tool.description ?? ''}`.toLowerCase();
  let score = 0;
  if (tool.curation?.useCases?.includes('personal_daily_digest')) score += 50;
  if (/\b(search|recent|list|query|find)\b/.test(haystack)) score += 20;
  if (/\b(notification|event|issue|task|message|document|file|comment|pull|repo)\b/.test(haystack)) score += 12;
  if (/\b(get|fetch)\b/.test(haystack)) score += 4;
  if (schemaRequired(tool.inputSchemaJson).some(fieldLooksLikeId)) score -= 25;
  return score;
}

// porta de apps/daemon/src/memory-connectors.ts:556
function uniqueByToolName(tools) {
  const seen = new Set();
  const unique = [];
  for (const tool of tools) {
    if (seen.has(tool.name)) continue;
    seen.add(tool.name);
    unique.push(tool);
  }
  return unique;
}

// porta de apps/daemon/src/memory-connectors.ts:567
function mergeConnectorLists(curated, fallback) {
  const byId = new Map();
  for (const connector of fallback) {
    byId.set(connector.id, { connector, tools: [...connector.tools], allTools: [...connector.tools] });
  }
  for (const connector of curated) {
    const existing = byId.get(connector.id);
    const tools = uniqueByToolName([...connector.tools, ...(existing?.allTools ?? [])]);
    byId.set(connector.id, { connector: existing?.connector ?? connector, tools, allTools: tools });
  }
  return [...byId.values()].map((entry) => ({
    connector: entry.connector,
    allTools: uniqueByToolName(entry.allTools),
    tools: uniqueByToolName(entry.tools)
      .filter((tool) => buildToolInput(tool, DEFAULT_CONNECTOR_MEMORY_QUERY))
      .sort((left, right) => toolScore(right) - toolScore(left)),
  })).filter((entry) => entry.tools.length > 0);
}

// porta de apps/daemon/src/memory-connectors.ts:593
function compactOutput(value, cap = MAX_OUTPUT_CHARS_PER_SOURCE) {
  let raw;
  try {
    raw = JSON.stringify(value, null, 2);
  } catch {
    raw = String(value);
  }
  if (raw === undefined) raw = String(value);
  if (raw.length <= cap) return raw;
  return `${raw.slice(0, cap - 80)}\n... [truncated ${raw.length - cap + 80} chars]`;
}

// porta de apps/daemon/src/memory-connectors.ts:605
function cleanedDigestText(value) {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  if (looksLikeToolSlug(cleaned)) return null;
  if (/^https?:\/\//i.test(cleaned)) return null;
  if (cleaned.length < 3) return null;
  return cleaned.length <= 120 ? cleaned : `${cleaned.slice(0, 117).trim()}...`;
}

// porta de apps/daemon/src/memory-connectors.ts:614
function addUniqueDigestText(values, value, limit) {
  if (values.length >= limit) return;
  const cleaned = cleanedDigestText(value);
  if (!cleaned) return;
  const key = cleaned.toLowerCase();
  if (values.some((existing) => existing.toLowerCase() === key)) return;
  values.push(cleaned);
}

// porta de apps/daemon/src/memory-connectors.ts:623
function isLabelKey(key) {
  return /^(title|name|subject|heading|label|display_name)$/i.test(key);
}

// porta de apps/daemon/src/memory-connectors.ts:627
function isSnippetKey(key) {
  return /^(summary|description|text|plain_text|content|body|message|markdown|data)$/i.test(key);
}

// porta de apps/daemon/src/memory-connectors.ts:631
function collectOutputDigest(value, digest, depth = 0) {
  if (value === null || value === undefined || depth > 5) return;
  if (typeof value === 'string') {
    addUniqueDigestText(digest.snippets, value, DIGEST_MAX_SNIPPETS);
    return;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return;
  if (Array.isArray(value)) {
    const readableItems = value.filter(hasReadableValue);
    digest.itemCount = Math.max(digest.itemCount, readableItems.length);
    for (const item of readableItems.slice(0, DIGEST_MAX_ITEMS)) {
      collectOutputDigest(item, digest, depth + 1);
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (typeof child === 'string') {
      if (isLabelKey(key)) {
        addUniqueDigestText(digest.labels, child, DIGEST_MAX_LABELS);
      } else if (isSnippetKey(key)) {
        addUniqueDigestText(digest.snippets, child, DIGEST_MAX_SNIPPETS);
      }
    }
  }
  for (const child of Object.values(value)) {
    if (typeof child === 'object' && child !== null) collectOutputDigest(child, digest, depth + 1);
  }
}

// porta de apps/daemon/src/memory-connectors.ts:666
function digestConnectorOutput(response) {
  const digest = { itemCount: 0, labels: [], snippets: [] };
  collectOutputDigest(response.output, digest);
  return digest;
}

// porta de apps/daemon/src/memory-connectors.ts:672
function derivedOutputSummary(connector, tool, response) {
  const digest = digestConnectorOutput(response);
  const countPrefix = digest.itemCount > 0
    ? `Found ${digest.itemCount} readable item${digest.itemCount === 1 ? '' : 's'}`
    : 'Found readable content';
  const sourceLabel = connector.name || 'connected app';
  let examples = '';
  if (digest.labels.length > 0) examples = `: ${digest.labels.slice(0, 3).join(', ')}`;
  else if (digest.snippets.length > 0) examples = `: ${digest.snippets[0]}`;
  const summary = `${countPrefix} from ${sourceLabel}${examples}.`;
  if (summary.length <= 240) return summary;
  const fallback = `${countPrefix} from ${sourceLabel} via ${tool.title}.`;
  return fallback.slice(0, 240);
}

// porta de apps/daemon/src/memory-connectors.ts:693
function resultSummary(connector, tool, response) {
  if (typeof response.outputSummary === 'string' && response.outputSummary.trim()
    && !outputSummaryLooksLowInfo(response.outputSummary, response)) {
    return response.outputSummary.trim().slice(0, 240);
  }
  return derivedOutputSummary(connector, tool, response);
}

// porta de apps/daemon/src/memory-connectors.ts:708
function trimmedString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

const NOTION_UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32}/i;

// porta de apps/daemon/src/memory-connectors.ts:714
function notionIdFromString(value) {
  if (!value) return undefined;
  return value.match(NOTION_UUID_PATTERN)?.[0];
}

// porta de apps/daemon/src/memory-connectors.ts:719
function compactDigestSource(value) {
  return compactOutput(value, 1200);
}

// porta de apps/daemon/src/memory-connectors.ts:723
function addLikelyTitleText(values, value) {
  if (values.length >= 6 || value === undefined) return;
  const cleaned = cleanedDigestText(value);
  if (!cleaned) return;
  const key = cleaned.toLowerCase();
  if (values.some((existing) => existing.toLowerCase() === key)) return;
  values.push(cleaned);
}

// porta de apps/daemon/src/memory-connectors.ts:732
function collectLikelyTitleTexts(value, values, parentKey = '', depth = 0) {
  if (value === null || value === undefined || values.length >= 6 || depth > 6) return;
  if (typeof value === 'string') {
    if (isLabelKey(parentKey) || parentKey === 'plain_text' || parentKey === 'text' || parentKey === 'content') {
      addLikelyTitleText(values, value);
    }
    return;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return;
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 16)) {
      collectLikelyTitleTexts(item, values, parentKey, depth + 1);
      if (values.length >= 6) return;
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (typeof child === 'string') {
      if (isLabelKey(key) || key === 'plain_text' || (parentKey === 'title' && (key === 'content' || key === 'text'))) {
        addLikelyTitleText(values, child);
      }
    } else {
      collectLikelyTitleTexts(child, values, key.toLowerCase(), depth + 1);
    }
    if (values.length >= 6) return;
  }
}

// porta de apps/daemon/src/memory-connectors.ts:774
function titleFromNotionObject(value) {
  const properties = isSchemaObject(value.properties) ? value.properties : undefined;
  if (properties) {
    for (const property of Object.values(properties)) {
      if (!isSchemaObject(property)) continue;
      if (trimmedString(property.type)?.toLowerCase() !== 'title') continue;
      const titleValues = [];
      collectLikelyTitleTexts(property.title, titleValues, 'title');
      if (titleValues[0]) return titleValues[0];
    }
    for (const [key, property] of Object.entries(properties)) {
      if (!/^(title|name|名称|名字|标题)$/i.test(key) || !isSchemaObject(property)) continue;
      const titleValues = [];
      collectLikelyTitleTexts(property, titleValues, 'title');
      if (titleValues[0]) return titleValues[0];
    }
  }
  const directTitle = trimmedString(value.title)
    ?? trimmedString(value.name)
    ?? trimmedString(value.display_name)
    ?? trimmedString(value.label);
  if (directTitle) return directTitle;
  if (properties) {
    const propertyValues = [];
    collectLikelyTitleTexts(properties, propertyValues);
    if (propertyValues[0]) return propertyValues[0];
  }
  const values = [];
  collectLikelyTitleTexts(value, values);
  return values[0];
}

// porta de apps/daemon/src/memory-connectors.ts:807
function stringFieldFromObject(value, fieldNames) {
  for (const fieldName of fieldNames) {
    const direct = trimmedString(value[fieldName]);
    if (direct) return direct;
  }
  return undefined;
}

// porta de apps/daemon/src/memory-connectors.ts:815
function notionPageUrlFromObject(value) {
  const direct = stringFieldFromObject(value, ['url', 'public_url', 'publicUrl', 'page_url', 'pageUrl']);
  if (direct && /notion\.(?:so|site)\//i.test(direct)) return direct;
  return undefined;
}

// porta de apps/daemon/src/memory-connectors.ts:821
function notionPageIdFromObject(value) {
  const direct = stringFieldFromObject(value, ['page_id', 'pageId', 'id', 'block_id', 'blockId']);
  const directId = notionIdFromString(direct);
  if (directId) return directId;
  return notionIdFromString(notionPageUrlFromObject(value));
}

// porta de apps/daemon/src/memory-connectors.ts:828
function looksLikeNotionPageObject(value) {
  const objectType = trimmedString(value.object)?.toLowerCase();
  if (objectType === 'database') return false;
  if (objectType === 'page') return true;
  if (notionPageUrlFromObject(value)) return true;
  return notionPageIdFromObject(value) !== undefined && (
    isSchemaObject(value.properties)
    || isSchemaObject(value.parent)
    || trimmedString(value.created_time) !== null
    || trimmedString(value.last_edited_time) !== null
  );
}

// porta de apps/daemon/src/memory-connectors.ts:841
function scoreNotionPageCandidate(candidate, source, query) {
  const haystack = [candidate.title ?? '', candidate.pageUrl ?? '', compactDigestSource(source)].join('\n');
  let score = 0;
  if (candidate.title) score += 12;
  if (candidate.pageId) score += 4;
  if (candidate.pageUrl) score += 2;
  if (/设计思路/.test(haystack)) score += 45;
  if (CONNECTOR_DESIGN_MEMORY_PATTERNS.some((pattern) => pattern.test(haystack))) score += 28;
  for (const token of query.split(/\s+/).map((part) => part.trim()).filter((part) => part.length >= 2)) {
    if (haystack.toLowerCase().includes(token.toLowerCase())) score += 6;
  }
  return score;
}

// porta de apps/daemon/src/memory-connectors.ts:859
function collectNotionPageCandidates(value, query, candidates, depth = 0) {
  if (value === null || value === undefined || depth > 7) return;
  if (Array.isArray(value)) {
    for (const item of value) collectNotionPageCandidates(item, query, candidates, depth + 1);
    return;
  }
  if (typeof value !== 'object') return;
  if (looksLikeNotionPageObject(value)) {
    const pageId = notionPageIdFromObject(value);
    const pageUrl = notionPageUrlFromObject(value);
    const title = titleFromNotionObject(value);
    const candidate = {
      ...(pageId === undefined ? {} : { pageId }),
      ...(pageUrl === undefined ? {} : { pageUrl }),
      ...(title === undefined ? {} : { title }),
    };
    if (candidate.pageId || candidate.pageUrl) {
      candidates.push({ ...candidate, score: scoreNotionPageCandidate(candidate, value, query) });
    }
  }
  for (const child of Object.values(value)) {
    if (typeof child === 'object' && child !== null) {
      collectNotionPageCandidates(child, query, candidates, depth + 1);
    }
  }
}

// porta de apps/daemon/src/memory-connectors.ts:894
function extractNotionPageCandidates(value, query) {
  const candidates = [];
  collectNotionPageCandidates(value, query, candidates);
  const byKey = new Map();
  for (const candidate of candidates) {
    const key = candidate.pageId ?? candidate.pageUrl;
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing || candidate.score > existing.score) byKey.set(key, candidate);
  }
  return [...byKey.values()]
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, MAX_NOTION_PAGE_BODY_READS);
}

// porta de apps/daemon/src/memory-connectors.ts:910
function isNotionSearchTool(tool) {
  const haystack = `${tool.name} ${tool.title}`.toLowerCase();
  return haystack.includes('notion') && haystack.includes('search');
}

// porta de apps/daemon/src/memory-connectors.ts:915
function buildNotionPageReadInput(tool, candidate) {
  const props = schemaProperties(tool.inputSchemaJson);
  const required = schemaRequired(tool.inputSchemaJson);
  const input = {};
  const valueForField = (field) => {
    const lower = field.toLowerCase();
    if (lower === 'page_id' || lower === 'pageid' || lower === 'block_id' || lower === 'blockid') {
      return candidate.pageId ?? notionIdFromString(candidate.pageUrl);
    }
    if (lower === 'page_url' || lower === 'pageurl' || lower === 'url') return candidate.pageUrl;
    return undefined;
  };
  for (const field of required) {
    const value = valueForField(field);
    if (value === undefined) return null;
    input[field] = value;
  }
  for (const field of Object.keys(props)) {
    if (Object.prototype.hasOwnProperty.call(input, field)) continue;
    const lower = field.toLowerCase();
    const value = valueForField(field);
    if (value !== undefined) {
      input[field] = value;
      continue;
    }
    if (lower === 'include_transcript') input[field] = false;
    if (lower === 'recursive') input[field] = true;
    if (lower === 'page_size') input[field] = 100;
    if (lower === 'max_depth') input[field] = 6;
    if (lower === 'max_blocks') input[field] = 500;
  }
  return Object.keys(input).length > 0 ? input : null;
}

function executeContext(options, projectId) {
  return {
    projectsRoot: options.projectsRoot,
    projectId,
    purpose: 'agent_preview',
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  };
}

function executeRequest(connector, toolName, input) {
  return {
    connectorId: connector.id,
    toolName,
    input,
    ...(connector.accountLabel === undefined ? {} : { expectedAccountLabel: connector.accountLabel }),
  };
}

// porta de apps/daemon/src/memory-connectors.ts:958
async function maybeEnrichNotionSearchResponse(input) {
  if (input.connector.id !== 'notion' || !isNotionSearchTool(input.searchTool)) return input.response;
  const candidates = extractNotionPageCandidates(input.response.output, input.query);
  if (candidates.length === 0) return input.response;
  const bodyTools = NOTION_PAGE_BODY_TOOL_NAMES
    .map((toolName) => input.allTools.find((tool) => tool.name === toolName))
    .filter((tool) => tool !== undefined);
  if (bodyTools.length === 0) return input.response;

  const openedPages = [];
  let attempts = 0;
  for (const candidate of candidates) {
    for (const bodyTool of bodyTools) {
      if (attempts >= MAX_READ_ATTEMPTS_PER_CONNECTOR) break;
      const pageInput = buildNotionPageReadInput(bodyTool, candidate);
      if (!pageInput) continue;
      attempts += 1;
      try {
        const pageResponse = await input.service.execute(
          executeRequest(input.connector, bodyTool.name, pageInput),
          executeContext(input, input.projectId),
        );
        if (!responseHasReadableContent(pageResponse)) continue;
        openedPages.push({
          ...(candidate.title === undefined ? {} : { title: candidate.title }),
          ...(candidate.pageId === undefined ? {} : { pageId: candidate.pageId }),
          ...(candidate.pageUrl === undefined ? {} : { pageUrl: candidate.pageUrl }),
          toolName: bodyTool.name,
          toolTitle: bodyTool.title,
          summary: resultSummary(input.connector, bodyTool, pageResponse),
          content: pageResponse.output,
        });
        break;
      } catch {
        continue;
      }
    }
    if (attempts >= MAX_READ_ATTEMPTS_PER_CONNECTOR) break;
  }
  if (openedPages.length === 0) return input.response;

  const openedLabels = openedPages
    .map((page) => page.title ?? page.pageUrl ?? page.pageId)
    .filter((value) => typeof value === 'string' && value.trim().length > 0)
    .slice(0, 3);
  const baseSummary = resultSummary(input.connector, input.searchTool, input.response).replace(/\.$/, '');
  return {
    ...input.response,
    outputSummary: `${baseSummary}. Read page content: ${openedLabels.join(', ')}.`,
    output: { openedPages, searchResults: input.response.output },
    metadata: {
      ...(input.response.metadata ?? {}),
      notionOpenedPageCount: openedPages.length,
      notionPageReadToolNames: [...new Set(openedPages.map((page) => page.toolName))],
    },
  };
}

// porta de apps/daemon/src/memory-connectors.ts:1055
function appendContextBlock(blocks, connector, tool, response) {
  const summary = resultSummary(connector, tool, response);
  const block = [
    `### ${connector.name}`,
    connector.accountLabel ? `Account: ${connector.accountLabel}` : '',
    `Tool: ${tool.title} (${tool.name})`,
    `Summary: ${summary}`,
    '',
    compactOutput(response.output),
  ].filter(Boolean).join('\n');
  const nextLength = blocks.join('\n\n').length + block.length;
  if (nextLength > MAX_TOTAL_CONTEXT_CHARS) return false;
  blocks.push(block);
  return true;
}

// porta de apps/daemon/src/memory-connectors.ts:1076
function appendConnectorReadSuccess(blocks, connectors, success) {
  if (!appendContextBlock(blocks, success.connector, success.tool, success.response)) return false;
  connectors.push({
    connectorId: success.connector.id,
    connectorName: success.connector.name,
    ...(success.connector.accountLabel === undefined ? {} : { accountLabel: success.connector.accountLabel }),
    status: 'succeeded',
    toolName: success.tool.name,
    toolTitle: success.tool.title,
    summary: resultSummary(success.connector, success.tool, success.response),
  });
  return true;
}

// porta de apps/daemon/src/memory-connectors.ts:1096
async function readConnectorMemoryContext(options) {
  const service = options.service ?? SERVICO_SEM_CONECTORES;
  const projectId = options.projectId?.trim() || CONNECTOR_MEMORY_PROJECT_ID;
  const grant = createGrant(projectId);
  const query = options.query?.trim().slice(0, 240) || DEFAULT_CONNECTOR_MEMORY_QUERY;
  const selectedIds = normalizeConnectorIds(options.connectorIds);

  const [curated, fallback] = await Promise.all([
    listConnectorTools({ grant, service, useCase: 'personal_daily_digest' }),
    listConnectorTools({ grant, service }),
  ]);
  const candidates = mergeConnectorLists(curated, fallback)
    .filter((entry) => selectedIds === null || selectedIds.has(entry.connector.id))
    .slice(0, MAX_CONNECTORS_PER_RUN);
  const connectors = [];
  const contextBlocks = [];
  const limitMessage = 'Readable content exceeded the connector memory context limit.';

  for (const { connector, tools, allTools } of candidates) {
    let completed = false;
    let lastError = '';
    let attempts = 0;
    let fallbackSuccess = null;
    for (const tool of tools) {
      if (attempts >= MAX_READ_ATTEMPTS_PER_CONNECTOR) break;
      let toolAttempts = 0;
      const inputs = buildToolInputs(tool, query);
      if (inputs.length === 0) continue;
      for (const input of inputs) {
        if (attempts >= MAX_READ_ATTEMPTS_PER_CONNECTOR) break;
        if (toolAttempts >= MAX_READ_ATTEMPTS_PER_TOOL) break;
        attempts += 1;
        toolAttempts += 1;
        try {
          const response = await service.execute(
            executeRequest(connector, tool.name, input),
            executeContext(options, projectId),
          );
          if (!responseHasReadableContent(response)) {
            lastError = 'No readable content found for this query.';
            continue;
          }
          const enrichedResponse = await maybeEnrichNotionSearchResponse({
            service,
            projectsRoot: options.projectsRoot,
            projectId,
            ...(options.signal === undefined ? {} : { signal: options.signal }),
            connector,
            allTools,
            searchTool: tool,
            query,
            response,
          });
          const success = { connector, tool, response: enrichedResponse };
          if (!responseLooksDesignRelevant(connector, tool, enrichedResponse)) {
            fallbackSuccess ??= success;
            lastError = 'Readable content found, but it did not look design-related.';
            continue;
          }
          if (!appendConnectorReadSuccess(contextBlocks, connectors, success)) {
            lastError = limitMessage;
            break;
          }
          completed = true;
          break;
        } catch (err) {
          lastError = connectorErrorMessage(err);
          if (shouldTryNextConnectorTool(err)) break;
        }
      }
      if (completed) break;
    }
    if (!completed && fallbackSuccess) {
      if (appendConnectorReadSuccess(contextBlocks, connectors, fallbackSuccess)) completed = true;
      else lastError = limitMessage;
    }
    if (!completed) {
      connectors.push({
        connectorId: connector.id,
        connectorName: connector.name,
        ...(connector.accountLabel === undefined ? {} : { accountLabel: connector.accountLabel }),
        status: 'failed',
        summary: 'No safe connector read completed.',
        ...(lastError ? { error: lastError.slice(0, 240) } : {}),
      });
    }
  }

  if (candidates.length === 0 && selectedIds !== null) {
    for (const connectorId of selectedIds) {
      connectors.push({
        connectorId,
        connectorName: connectorId,
        status: 'skipped',
        summary: 'Connector is not connected or has no approved read tools.',
      });
    }
  }

  const connectorContext = contextBlocks.join('\n\n');
  return { connectors, connectorContext, contextBytes: Buffer.byteLength(connectorContext, 'utf8') };
}

// porta de apps/daemon/src/memory-connectors.ts:1229
function suggestionIdFor(draft, index) {
  const base = `${draft.type}-${draft.name}-${index + 1}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return base || `connector_suggestion_${index + 1}`;
}

// porta de apps/daemon/src/memory-connectors.ts:1238
function suggestionSourceFrom(connectors) {
  const succeeded = connectors.filter((connector) => connector.status === 'succeeded');
  if (succeeded.length !== 1) return { kind: 'connector' };
  const connector = succeeded[0];
  return {
    kind: 'connector',
    connectorId: connector.connectorId,
    connectorName: connector.connectorName,
    ...(connector.accountLabel === undefined ? {} : { accountLabel: connector.accountLabel }),
    ...(connector.toolName === undefined ? {} : { toolName: connector.toolName }),
    ...(connector.toolTitle === undefined ? {} : { toolTitle: connector.toolTitle }),
  };
}

// porta de apps/daemon/src/memory-connectors.ts:1255
function isDesignMemoryDraft(draft) {
  const text = [draft.name, draft.description, draft.body].join('\n').trim();
  if (!text) return false;
  if (CONNECTOR_MEMORY_META_PATTERNS.some((pattern) => pattern.test(text))) return false;
  return CONNECTOR_DESIGN_MEMORY_PATTERNS.some((pattern) => pattern.test(text));
}

function llmOptions(dataDir, options) {
  if (!options.memoria) throw new TypeError('memória do Estúdio (options.memoria) é obrigatória');
  return {
    projectRoot: options.projectRoot,
    chatAgentId: options.chatAgentId ?? null,
    chatModel: options.chatModel ?? null,
    kind: 'connector',
    source: 'connector',
    systemPrompt: CONNECTOR_MEMORY_SYSTEM_PROMPT,
    candidateFilter: isDesignMemoryDraft,
    localCliRunner: options.localCliRunner,
    memoria: options.memoria,
    fetch: options.fetch,
    env: options.env,
    spawn: options.spawn,
  };
}

function searchHint(options) {
  return options.query?.trim().slice(0, 240) || DEFAULT_CONNECTOR_MEMORY_QUERY;
}

// porta de apps/daemon/src/memory-connectors.ts:1268
export async function suggestMemoryFromConnectors(dataDir, options) {
  const context = await readConnectorMemoryContext(options);
  if (!context.connectorContext.trim()) {
    return { suggestions: [], attemptedLLM: false, connectors: context.connectors, contextBytes: 0 };
  }
  const drafts = await suggestWithLLM(
    dataDir,
    {
      userMessage: `Suggest durable OpenDesign memories from connected apps. Search hint: ${searchHint(options)}`,
      assistantMessage: context.connectorContext,
    },
    llmOptions(dataDir, options),
  );
  const source = suggestionSourceFrom(context.connectors);
  const suggestions = drafts
    .filter(isDesignMemoryDraft)
    .map((draft, index) => ({ id: suggestionIdFor(draft, index), ...draft, source }));
  return { suggestions, attemptedLLM: true, connectors: context.connectors, contextBytes: context.contextBytes };
}

// porta de apps/daemon/src/memory-connectors.ts:1317
export async function extractMemoryFromConnectors(dataDir, options) {
  const context = await readConnectorMemoryContext(options);
  if (!context.connectorContext.trim()) {
    return { changed: [], attemptedLLM: false, connectors: context.connectors, contextBytes: 0 };
  }
  const changed = await extractWithLLM(
    dataDir,
    {
      userMessage: `Extract durable OpenDesign memory from connected apps. Search hint: ${searchHint(options)}`,
      assistantMessage: context.connectorContext,
    },
    llmOptions(dataDir, options),
  );
  return { changed, attemptedLLM: true, connectors: context.connectors, contextBytes: context.contextBytes };
}
