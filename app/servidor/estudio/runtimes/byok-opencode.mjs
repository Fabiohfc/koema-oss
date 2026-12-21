// Porta de apps/daemon/src/runtimes/byok-opencode.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.

// porta de apps/daemon/src/runtimes/byok-opencode.ts:3
export const BYOK_OPENCODE_AGENT_ID = 'byok-opencode';
// porta de apps/daemon/src/runtimes/byok-opencode.ts:4
export const BYOK_OPENCODE_PROVIDER_ID = 'open-design-byok';
// porta de apps/daemon/src/runtimes/byok-opencode.ts:5
export const BYOK_OPENCODE_API_KEY_ENV = 'OPEN_DESIGN_BYOK_API_KEY';
// porta de apps/daemon/src/runtimes/byok-opencode.ts:6
export const BYOK_OPENCODE_PROVIDER_REQUIRED_MESSAGE =
  'BYOK OpenCode requires a complete provider configuration for this run.';
// porta de apps/daemon/src/runtimes/byok-opencode.ts:8
const DEFAULT_CONTEXT_TOKEN_LIMIT = 128_000;
// porta de apps/daemon/src/runtimes/byok-opencode.ts:9
const DEFAULT_OUTPUT_TOKEN_LIMIT = 16_384;

// porta de apps/daemon/src/runtimes/byok-opencode.ts:11
const DEFAULT_BASE_URL_BY_PROTOCOL = {
  anthropic: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
  azure: '',
  google: 'https://generativelanguage.googleapis.com/v1beta',
  ollama: 'https://ollama.com',
  senseaudio: 'https://api.senseaudio.cn',
  aihubmix: 'https://aihubmix.com/v1',
};

// porta de apps/daemon/src/runtimes/byok-opencode.ts:35
export function opencodeByokModelId(model) {
  const trimmed = typeof model === 'string' ? model.trim() : '';
  if (!trimmed || trimmed.toLowerCase() === 'default') return null;
  if (trimmed.startsWith(`${BYOK_OPENCODE_PROVIDER_ID}/`)) return trimmed;
  return `${BYOK_OPENCODE_PROVIDER_ID}/${trimmed}`;
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:42
export function buildOpenCodeByokProviderConfig(
  provider,
  model,
) {
  if (!provider || typeof provider !== 'object') return null;
  const protocol = provider.protocol;
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_BASE_URL_BY_PROTOCOL, protocol)) {
    return null;
  }
  const apiKey = typeof provider.apiKey === 'string' ? provider.apiKey.trim() : '';
  const rawModel = typeof model === 'string' ? model.trim() : '';
  const defaultBaseUrl = DEFAULT_BASE_URL_BY_PROTOCOL[protocol];
  const baseUrl = normalizeProviderBaseUrl(
    protocol,
    typeof provider.baseUrl === 'string' && provider.baseUrl.trim()
      ? provider.baseUrl.trim()
      : defaultBaseUrl,
  );
  const needsApiKey = requiresApiKey(provider, baseUrl);
  if (needsApiKey && !apiKey) return null;
  if (!rawModel || rawModel.toLowerCase() === 'default') return null;
  if (!baseUrl) return null;

  const modelId = opencodeByokModelId(rawModel);
  if (!modelId) return null;

  const providerEntry = buildProviderEntry(
    protocol,
    baseUrl,
    provider.apiVersion,
    needsApiKey,
  );
  const config = {
    provider: {
      [BYOK_OPENCODE_PROVIDER_ID]: {
        name: 'OpenDesign BYOK',
        ...providerEntry,
        models: {
          [rawModel]: {
            name: rawModel,
            // BYOK capability is unknown, not text-only. Allow OpenCode to
            // forward images (including later Read tool results) and let the
            // configured endpoint validate them. This run-scoped transport
            // policy is not a persisted claim about the model's capabilities.
            modalities: { input: ['text', 'image'], output: ['text'] },
            limit: {
              context: DEFAULT_CONTEXT_TOKEN_LIMIT,
              output: DEFAULT_OUTPUT_TOKEN_LIMIT,
            },
          },
        },
      },
    },
  };

  return {
    providerId: BYOK_OPENCODE_PROVIDER_ID,
    modelId,
    env: needsApiKey ? { [BYOK_OPENCODE_API_KEY_ENV]: apiKey } : {},
    config,
  };
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:105
function normalizeProviderBaseUrl(
  protocol,
  baseUrl,
) {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return trimmed;
  if (protocol === 'anthropic' && !hasVersionedApiPath(trimmed)) {
    return appendVersionedApiPath(trimmed);
  }
  if (protocol === 'openai' && isExactOrigin(trimmed, 'https://api.openai.com')) {
    return 'https://api.openai.com/v1';
  }
  if (protocol === 'google' && isExactOrigin(trimmed, 'https://generativelanguage.googleapis.com')) {
    return 'https://generativelanguage.googleapis.com/v1beta';
  }
  if (protocol === 'ollama') {
    if (isExactOrigin(trimmed, 'https://ollama.com')) return 'https://ollama.com/v1';
    if (isLocalOllamaOriginPath(trimmed)) return `${trimmed}/v1`;
    if (trimmed.endsWith('/api')) return `${trimmed.slice(0, -4)}/v1`;
  }
  return trimmed;
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:128
function requiresApiKey(
  provider,
  baseUrl,
) {
  const protocol = provider.protocol;
  if (provider.requiresApiKey === false) return false;
  return protocol !== 'ollama' || !isLocalOllamaBaseUrl(baseUrl);
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:137
function isLocalOllamaBaseUrl(value) {
  try {
    const parsed = new URL(value);
    const hostname = parsed.hostname.toLowerCase();
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  } catch {
    return false;
  }
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:147
function isLocalOllamaOriginPath(value) {
  try {
    const parsed = new URL(value);
    return (
      isLocalOllamaBaseUrl(value) &&
      (parsed.pathname === '' || parsed.pathname === '/')
    );
  } catch {
    return false;
  }
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:159
function isExactOrigin(value, origin) {
  try {
    const parsed = new URL(value);
    return parsed.origin === origin && (parsed.pathname === '' || parsed.pathname === '/');
  } catch {
    return value === origin;
  }
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:168
function isRealOpenAIHost(baseUrl) {
  if (!baseUrl) return true;
  try {
    return new URL(baseUrl).hostname === 'api.openai.com';
  } catch {
    return true;
  }
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:177
function buildProviderEntry(
  protocol,
  baseUrl,
  apiVersion,
  includeApiKey,
) {
  const apiKeyOption = includeApiKey
    ? { apiKey: `{env:${BYOK_OPENCODE_API_KEY_ENV}}` }
    : {};
  const usesAzureOpenAICompatiblePath =
    protocol === 'azure' && /\/openai\/v\d+(?:$|\/)/.test(safeUrlPathname(baseUrl));
  switch (protocol) {
    case 'anthropic':
      return {
        npm: '@ai-sdk/anthropic',
        options: {
          ...apiKeyOption,
          ...(baseUrl ? { baseURL: baseUrl } : {}),
        },
      };
    case 'azure':
      return {
        npm: '@ai-sdk/azure',
        options: {
          ...apiKeyOption,
          ...(baseUrl ? { baseURL: baseUrl } : {}),
          ...(usesAzureOpenAICompatiblePath
            ? {}
            : { useDeploymentBasedUrls: true }),
          ...apiVersionOption(apiVersion, usesAzureOpenAICompatiblePath),
        },
      };
    case 'google':
      return {
        npm: '@ai-sdk/google',
        options: {
          ...apiKeyOption,
          ...(baseUrl ? { baseURL: baseUrl } : {}),
        },
      };
    case 'ollama':
      return {
        npm: '@ai-sdk/openai-compatible',
        options: {
          baseURL: baseUrl,
          ...apiKeyOption,
        },
      };
    case 'openai':
      // Real OpenAI speaks the Responses API via @ai-sdk/openai. Every other
      // host under the "openai" protocol (DeepSeek, vLLM, etc.) only serves
      // /chat/completions, so route it through @ai-sdk/openai-compatible.
      if (isRealOpenAIHost(baseUrl)) {
        return {
          npm: '@ai-sdk/openai',
          options: {
            ...apiKeyOption,
            ...(baseUrl ? { baseURL: baseUrl } : {}),
          },
        };
      }
      return {
        npm: '@ai-sdk/openai-compatible',
        options: {
          baseURL: baseUrl,
          ...apiKeyOption,
        },
      };
    case 'senseaudio':
    case 'aihubmix':
      return {
        npm: '@ai-sdk/openai-compatible',
        options: {
          baseURL: baseUrl,
          ...apiKeyOption,
        },
      };
  }
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:257
function safeUrlPathname(value) {
  try {
    return new URL(value).pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:265
function hasVersionedApiPath(value) {
  return /\/v\d+(?:\/|$)/.test(safeUrlPathname(value));
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:269
function appendVersionedApiPath(value) {
  try {
    const url = new URL(value);
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/v1`;
    return url.toString();
  } catch {
    return `${value}/v1`;
  }
}

// porta de apps/daemon/src/runtimes/byok-opencode.ts:279
function apiVersionOption(
  apiVersion,
  omitWhenBlank,
) {
  const trimmed = apiVersion?.trim() ?? '';
  if (trimmed) return { apiVersion: trimmed };
  return omitWhenBlank ? {} : { apiVersion: '2024-10-21' };
}
