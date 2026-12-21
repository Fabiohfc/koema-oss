// Porta do caminho de extração LLM de apps/daemon/src/memory-llm.ts usado por
// memory-connectors.ts (suggestWithLLM / extractWithLLM com kind 'connector').
// O store é o perfil do Estúdio (criarMemoriaEstudio), recebido em `options.memoria`.
// Infra injetável: `fetch` (HTTP do provedor), `localCliRunner` (CLI de chat),
// `spawn` e `env` (CLI real). Nada aqui lê ~/.koema nem fala com a porta 3030.
import { spawn as spawnPadrao } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MEMORY_TYPES = ['profile', 'user', 'feedback', 'project', 'reference', 'rule'];

// porta de apps/daemon/src/memory-llm.ts:154
const PROVIDER_DEFAULTS = {
  anthropic: { model: 'claude-haiku-4-5', baseUrl: 'https://api.anthropic.com' },
  openai: { model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com' },
  azure: { model: 'gpt-4o-mini', baseUrl: '', apiVersion: '2024-10-21' },
  google: { model: 'gemini-3.5-flash', baseUrl: 'https://generativelanguage.googleapis.com' },
  ollama: { model: 'gemma3:4b', baseUrl: 'https://ollama.com' },
  senseaudio: { model: 'senseaudio-s2-flash', baseUrl: 'https://api.senseaudio.cn' },
  aihubmix: { model: 'gpt-4o-mini', baseUrl: 'https://aihubmix.com/v1' },
};

const FETCH_TIMEOUT_MS = 30_000;
const LOCAL_CLI_TIMEOUT_MS = 60_000;

// porta de apps/daemon/src/memory-llm.ts:235
function envKeyFor(provider, env) {
  if (provider === 'anthropic') return env.ANTHROPIC_API_KEY?.trim() || '';
  if (provider === 'openai') return env.OPENAI_API_KEY?.trim() || '';
  if (provider === 'azure') return env.AZURE_OPENAI_API_KEY?.trim() || env.AZURE_API_KEY?.trim() || '';
  if (provider === 'google') return env.GOOGLE_API_KEY?.trim() || env.GEMINI_API_KEY?.trim() || '';
  if (provider === 'ollama') return env.OLLAMA_API_KEY?.trim() || '';
  if (provider === 'senseaudio') return env.OD_SENSEAUDIO_API_KEY?.trim() || env.SENSEAUDIO_API_KEY?.trim() || '';
  if (provider === 'aihubmix') return env.OD_AIHUBMIX_API_KEY?.trim() || env.AIHUBMIX_API_KEY?.trim() || '';
  return '';
}

const OPENAI_WIRE_AGENTS = new Set([
  'codex', 'opencode', 'qwen', 'deepseek', 'kimi', 'copilot', 'pi', 'kiro', 'kilo',
  'vibe', 'devin', 'hermes', 'cursor-agent', 'qoder',
]);

// porta de apps/daemon/src/memory-llm.ts:281
function chatProtocolFromAgentId(agentId) {
  if (!agentId || typeof agentId !== 'string') return null;
  const id = agentId.trim().toLowerCase();
  if (id === 'claude') return 'anthropic';
  if (id === 'gemini') return 'google';
  if (OPENAI_WIRE_AGENTS.has(id)) return 'openai';
  return null;
}

// porta de apps/daemon/src/memory-llm.ts:310
function canUseLocalCliForMemory(agentId, provider) {
  if (agentId === 'claude' && provider === 'anthropic') return true;
  if (agentId === 'codex' && provider === 'openai') return true;
  if (agentId === 'opencode' && provider === 'openai') return true;
  return false;
}

// porta de apps/daemon/src/memory-llm.ts:319
function localCliProviderFor(agentId, provider, model) {
  if (!canUseLocalCliForMemory(agentId, provider)) return null;
  return {
    kind: provider,
    model: (typeof model === 'string' && model.trim()) || 'default',
    baseUrl: 'local-cli',
    apiVersion: '',
    credentialSource: 'chat-cli',
    transport: 'chat-cli',
    agentId,
  };
}

// porta de apps/daemon/src/memory-llm.ts:434
// shortcut: os ramos de media-config do OD (resolveProviderConfig / fallbacks de mídia) não existem
// no Estúdio — a Koema não tem Settings → Media providers; portar se esse cadastro chegar.
function pickProvider(config, chatAgentId, chatProvider, chatModel, env) {
  const chatProtocol = chatProtocolFromAgentId(chatAgentId);
  const normalizedChatAgentId = typeof chatAgentId === 'string' ? chatAgentId.trim().toLowerCase() : '';
  const override = config?.extraction?.provider ? config.extraction : null;
  if (override) {
    const defaults = PROVIDER_DEFAULTS[override.provider];
    const explicitKey = typeof override.apiKey === 'string' && override.apiKey.trim() ? override.apiKey.trim() : '';
    const envKey = envKeyFor(override.provider, env);
    const resolvedKey = explicitKey || envKey;
    const credentialSource = explicitKey ? 'memory-config' : (envKey ? 'env' : null);
    if (!resolvedKey) {
      return localCliProviderFor(normalizedChatAgentId, override.provider, override.model);
    }
    const baseUrl = (typeof override.baseUrl === 'string' && override.baseUrl.trim()) || defaults.baseUrl;
    if (override.provider === 'azure' && !baseUrl) return null;
    return {
      kind: override.provider,
      apiKey: resolvedKey,
      model: (typeof override.model === 'string' && override.model.trim()) || defaults.model,
      baseUrl,
      apiVersion: override.provider === 'azure'
        ? (typeof override.apiVersion === 'string' && override.apiVersion.trim()) || PROVIDER_DEFAULTS.azure.apiVersion
        : '',
      credentialSource,
    };
  }

  const envOverrideModel = (env.OD_MEMORY_MODEL || '').trim();
  if (chatProtocol) {
    const localCliProvider = localCliProviderFor(normalizedChatAgentId, chatProtocol, env.OD_MEMORY_MODEL || chatModel);
    if (localCliProvider) return localCliProvider;
    const envKey = envKeyFor(chatProtocol, env);
    if (envKey) {
      const defaults = PROVIDER_DEFAULTS[chatProtocol];
      return {
        kind: chatProtocol,
        apiKey: envKey,
        model: envOverrideModel || defaults.model,
        baseUrl: (chatProtocol === 'anthropic' && env.ANTHROPIC_BASE_URL)
          || (chatProtocol === 'openai' && env.OPENAI_BASE_URL)
          || defaults.baseUrl,
        apiVersion: chatProtocol === 'azure' ? defaults.apiVersion : '',
        credentialSource: 'env',
      };
    }
    return null;
  }

  if (chatProvider && chatProvider.provider && PROVIDER_DEFAULTS[chatProvider.provider]) {
    const apiKey = typeof chatProvider.apiKey === 'string' ? chatProvider.apiKey.trim() : '';
    const allowKeyless = chatProvider.requiresApiKey === false;
    if (apiKey || allowKeyless) {
      const defaults = PROVIDER_DEFAULTS[chatProvider.provider];
      const baseUrl = (typeof chatProvider.baseUrl === 'string' && chatProvider.baseUrl.trim()) || defaults.baseUrl;
      if (chatProvider.provider !== 'azure' || baseUrl) {
        const explicitModel = typeof chatProvider.model === 'string' && chatProvider.model.trim()
          ? chatProvider.model.trim()
          : '';
        return {
          kind: chatProvider.provider,
          apiKey,
          model: envOverrideModel || explicitModel || defaults.model,
          baseUrl,
          apiVersion: chatProvider.provider === 'azure'
            ? (typeof chatProvider.apiVersion === 'string' && chatProvider.apiVersion.trim())
              || PROVIDER_DEFAULTS.azure.apiVersion
            : '',
          credentialSource: 'chat-byok',
          ...(allowKeyless ? { requiresApiKey: false } : {}),
        };
      }
    }
  }

  if (env.ANTHROPIC_API_KEY) {
    return {
      kind: 'anthropic',
      apiKey: env.ANTHROPIC_API_KEY,
      model: envOverrideModel || PROVIDER_DEFAULTS.anthropic.model,
      baseUrl: env.ANTHROPIC_BASE_URL || PROVIDER_DEFAULTS.anthropic.baseUrl,
      credentialSource: 'env',
    };
  }
  if (env.OPENAI_API_KEY) {
    return {
      kind: 'openai',
      apiKey: env.OPENAI_API_KEY,
      model: envOverrideModel || PROVIDER_DEFAULTS.openai.model,
      baseUrl: env.OPENAI_BASE_URL || PROVIDER_DEFAULTS.openai.baseUrl,
      credentialSource: 'env',
    };
  }
  return null;
}

// porta de apps/daemon/src/memory-llm.ts:677
function renderUserPayload({ userMessage, assistantMessage, currentMemory }) {
  const parts = [];
  parts.push('## Existing memory');
  parts.push(currentMemory && currentMemory.trim().length > 0 ? currentMemory : '(empty)');
  parts.push('');
  parts.push('## User message');
  parts.push(String(userMessage || '').slice(0, 4000));
  if (assistantMessage && assistantMessage.trim().length > 0) {
    parts.push('');
    parts.push('## Assistant reply');
    parts.push(String(assistantMessage).slice(0, 4000));
  }
  parts.push('');
  parts.push('Return ONLY the JSON object described in the system prompt — no prose, no fences.');
  return parts.join('\n');
}

// porta de apps/daemon/src/memory-llm.ts:714
function appendVersionedApiPath(baseUrl, suffix) {
  const url = new URL(baseUrl);
  const pathname = url.pathname.replace(/\/+$/, '');
  url.pathname = /\/v\d+(\/|$)/.test(pathname) ? `${pathname}${suffix}` : `${pathname}/v1${suffix}`;
  return url.toString();
}

// porta de apps/daemon/src/memory-llm.ts:726
function withTimeout(ms) {
  return AbortSignal.timeout(ms);
}

// porta de apps/daemon/src/memory-llm.ts:746
function describeFetchError(err) {
  const head = err?.message || String(err);
  const cause = err?.cause;
  if (!cause) return head;
  const codeRaw = cause.code ? String(cause.code) : '';
  const msgRaw = cause.message && cause.message !== head ? String(cause.message) : '';
  let detail = '';
  if (codeRaw && msgRaw) {
    const m = msgRaw.toLowerCase();
    detail = m.includes(codeRaw.toLowerCase()) ? codeRaw : `${codeRaw}: ${msgRaw}`;
  } else {
    detail = codeRaw || msgRaw;
  }
  if (!detail && Array.isArray(cause.errors)) {
    for (const inner of cause.errors) {
      const candidate = (inner?.code ? String(inner.code) : '') || (inner?.message ? String(inner.message) : '');
      if (candidate) {
        detail = candidate;
        break;
      }
    }
  }
  return detail ? `${head} (${detail})` : head;
}

async function postJson(fetchImpl, url, init, label) {
  let resp;
  try {
    resp = await fetchImpl(url, { method: 'POST', ...init, signal: withTimeout(FETCH_TIMEOUT_MS) });
  } catch (err) {
    throw new Error(describeFetchError(err));
  }
  if (!resp.ok) {
    throw new Error(`${label} ${resp.status}: ${await resp.text().catch(() => '')}`);
  }
  return resp.json();
}

// porta de apps/daemon/src/memory-llm.ts:781
async function callAnthropic(fetchImpl, provider, system, user) {
  const json = await postJson(fetchImpl, appendVersionedApiPath(provider.baseUrl, '/messages'), {
    headers: {
      'content-type': 'application/json',
      'x-api-key': provider.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: provider.model,
      max_tokens: 1024,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  }, 'anthropic');
  const block = (json?.content || []).find((b) => b?.type === 'text');
  return block?.text ?? '';
}

// porta de apps/daemon/src/memory-llm.ts:810
// shortcut: o header APP-Code do AIHubMix (atribuição do OD) não é enviado; a Koema não tem código próprio.
async function callOpenAI(fetchImpl, provider, system, user) {
  const json = await postJson(fetchImpl, appendVersionedApiPath(provider.baseUrl, '/chat/completions'), {
    headers: {
      'content-type': 'application/json',
      ...(provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: provider.model,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  }, 'openai');
  return json?.choices?.[0]?.message?.content ?? '';
}

// porta de apps/daemon/src/memory-llm.ts:859
async function callAzure(fetchImpl, provider, system, user) {
  const base = String(provider.baseUrl || '').replace(/\/+$/, '');
  const deployment = encodeURIComponent(provider.model);
  const apiVersion = encodeURIComponent(provider.apiVersion || PROVIDER_DEFAULTS.azure.apiVersion);
  const url = `${base}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`;
  const json = await postJson(fetchImpl, url, {
    headers: { 'content-type': 'application/json', 'api-key': provider.apiKey },
    body: JSON.stringify({
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  }, 'azure');
  return json?.choices?.[0]?.message?.content ?? '';
}

// porta de apps/daemon/src/memory-llm.ts:898
async function callGoogle(fetchImpl, provider, system, user) {
  const base = String(provider.baseUrl || '').replace(/\/+$/, '');
  const model = encodeURIComponent(provider.model);
  const url = `${base}/v1beta/models/${model}:generateContent?key=${encodeURIComponent(provider.apiKey)}`;
  const json = await postJson(fetchImpl, url, {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { role: 'system', parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { responseMimeType: 'application/json' },
    }),
  }, 'google');
  const parts = json?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) return parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('');
  return '';
}

function erroDoEvento(obj, padrao) {
  const raw = obj.error ?? obj.message;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (raw && typeof raw === 'object' && typeof raw.message === 'string' && raw.message.trim()) return raw.message.trim();
  return padrao;
}

// porta de apps/daemon/src/memory-llm.ts:930 — extractJsonEventText, com o recorte de
// runtimes/json-event-stream.ts que interessa aqui: text_delta e error de codex/opencode.
function extractJsonEventText(kind, raw, agentName) {
  const deltas = [];
  let previousWasAgentMessage = false;
  let lastEndedWithNewline = false;
  for (const line of String(raw).split(/\r?\n/)) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    if (!obj || typeof obj !== 'object') continue;
    if (obj.type === 'error' || (kind === 'codex' && obj.type === 'turn.failed')) {
      const padrao = kind === 'codex' ? 'Codex error' : 'OpenCode error';
      throw new Error(`${agentName} CLI error: ${erroDoEvento(obj, padrao)}`);
    }
    if (kind === 'codex' && obj.type === 'item.completed' && obj.item?.type === 'agent_message'
      && typeof obj.item.text === 'string' && obj.item.text.length > 0) {
      const text = obj.item.text;
      const needsBoundary = previousWasAgentMessage && !lastEndedWithNewline && !text.startsWith('\n');
      deltas.push(needsBoundary ? `\n${text}` : text);
      previousWasAgentMessage = true;
      lastEndedWithNewline = text.endsWith('\n');
    }
    if (kind === 'opencode' && obj.type === 'text' && typeof obj.part?.text === 'string' && obj.part.text.length > 0) {
      deltas.push(obj.part.text);
    }
  }
  return deltas.join('').trim();
}

// porta de runtimes/defs/{claude,codex,opencode}.ts — bin, fallbackBins e nome exibido.
const LOCAL_CLI_AGENTS = {
  claude: { id: 'claude', name: 'Claude Code', bins: ['claude'] },
  codex: { id: 'codex', name: 'Codex', bins: ['codex'] },
  opencode: { id: 'opencode', name: 'OpenCode', bins: ['opencode-cli', 'opencode'] },
};

// porta de runtimes/launch (resolveAgentLaunch) — primeiro executável encontrado no PATH.
function resolveLaunchPath(bins, env) {
  const dirs = String(env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const bin of bins) {
    for (const dir of dirs) {
      const candidate = path.join(dir, bin);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // próximo diretório
      }
    }
  }
  return null;
}

// porta de runtimes/defs/codex.ts:327 (buildArgs, turno novo) e runtimes/defs/opencode.ts:138.
// shortcut: sem os `-c shell_environment_policy/*` do Codex nem `--variant`/bypass de permissão do
// OpenCode — o extrator é sem ferramentas; portar se a memória passar a usar tools.
function buildLocalCliArgs(agentId, model, cwd, env) {
  if (agentId === 'claude') {
    const args = ['-p', '--input-format', 'text', '--output-format', 'text'];
    if (model && model !== 'default') args.push('--model', model);
    return args;
  }
  if (agentId === 'codex') {
    const danger = env.OD_CODEX_SANDBOX?.trim() === 'danger-full-access'
      || process.platform === 'win32'
      || Boolean(env.WSL_DISTRO_NAME?.trim());
    const sandbox = danger
      ? ['--sandbox', 'danger-full-access']
      : ['--sandbox', 'workspace-write', '-c', 'sandbox_workspace_write.network_access=true'];
    const args = ['exec', '--json', '--skip-git-repo-check', ...sandbox];
    args.push('-c', 'model_reasoning_summary="detailed"');
    args.push('-c', 'tools.update_plan.enabled=true');
    if (cwd) args.push('-C', cwd);
    if (model && model !== 'default') args.push('--model', model);
    return args;
  }
  const args = ['run', '--format', 'json'];
  if (cwd) args.push('--dir', cwd);
  if (model && model !== 'default') args.push('-m', model);
  return args;
}

// porta de apps/daemon/src/memory-llm.ts:952
async function callLocalCli(provider, system, user, options) {
  if (typeof options?.localCliRunner === 'function') {
    return options.localCliRunner({
      agentId: provider.agentId,
      model: provider.model,
      system,
      user,
      projectRoot: options?.projectRoot ?? null,
      dataDir: options?.dataDir ?? null,
    });
  }
  const def = LOCAL_CLI_AGENTS[provider.agentId];
  if (!def) throw new Error(`Local CLI agent "${provider.agentId}" is not installed`);
  const env = options.env;
  const launchPath = resolveLaunchPath(def.bins, env);
  if (!launchPath) throw new Error(`${def.name} CLI is not installed or not on PATH`);

  const cwd = typeof options?.projectRoot === 'string' && options.projectRoot.trim() ? options.projectRoot : os.tmpdir();
  const prompt = [
    system,
    '',
    'You are running as a background memory extractor. Do not use tools. Return strict JSON only.',
    '',
    user,
  ].join('\n');
  const args = buildLocalCliArgs(provider.agentId, provider.model, cwd, env);
  const parseStdout = provider.agentId === 'claude'
    ? (raw) => raw.trim()
    : (raw) => extractJsonEventText(def.id, raw, def.name);
  const spawn = options.spawn || spawnPadrao;

  return await new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let closed = false;
    const child = spawn(launchPath, args, { env, stdio: ['pipe', 'pipe', 'pipe'], cwd, shell: false });
    const finish = (err, text) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (err) reject(err);
      else resolve(text);
    };
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      setTimeout(() => {
        if (!closed) child.kill('SIGKILL');
      }, 2_000).unref?.();
      finish(new Error(`${def.name} CLI timed out after ${Math.round(LOCAL_CLI_TIMEOUT_MS / 1000)}s`));
    }, LOCAL_CLI_TIMEOUT_MS);
    timeout.unref?.();
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout = `${stdout}${chunk}`.slice(-64_000);
    });
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-8_000);
    });
    child.once('error', (err) => finish(err));
    child.once('close', (code, signal) => {
      closed = true;
      if (code === 0) {
        let text = '';
        try {
          text = parseStdout(stdout);
        } catch (err) {
          finish(err);
          return;
        }
        if (text) {
          finish(null, text);
          return;
        }
      }
      const detail = (stderr.trim() || stdout.trim() || 'no output').slice(0, 1000);
      const status = signal ? `signal ${signal}` : `exit ${code}`;
      finish(new Error(`${def.name} CLI ${status}: ${detail}`));
    });
    child.stdin.on('error', (err) => {
      if (err.code !== 'EPIPE') finish(err);
    });
    child.stdin.end(prompt);
  });
}

// porta de apps/daemon/src/memory-llm.ts:1118
function parseEntries(rawText) {
  if (typeof rawText !== 'string') return [];
  let text = rawText.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    const match = /\{[\s\S]*\}/.exec(text);
    if (!match) return [];
    try {
      parsed = JSON.parse(match[0]);
    } catch {
      return [];
    }
  }
  const list = Array.isArray(parsed?.entries) ? parsed.entries : [];
  const validTypes = new Set(MEMORY_TYPES);
  return list
    .filter((e) => e && typeof e === 'object' && validTypes.has(e.type)
      && typeof e.name === 'string' && e.name.trim().length > 0
      && typeof e.body === 'string' && e.body.trim().length > 0)
    .slice(0, 6);
}

// porta de apps/daemon/src/memory-llm.ts:1156
function alreadyKnown(existing, candidate) {
  const candKey = `${candidate.type}::${candidate.name.toLowerCase().trim()}`;
  return existing.some((e) => `${e.type}::${String(e.name).toLowerCase().trim()}` === candKey);
}

// porta de apps/daemon/src/memory-llm.ts:1164
function toMemoryDraft(candidate) {
  return {
    type: candidate.type,
    name: String(candidate.name).trim().slice(0, 80),
    description: String(candidate.description || '').trim().slice(0, 200),
    body: String(candidate.body).trim(),
  };
}

// porta de apps/daemon/src/memory-llm.ts:1314 — despacho por transporte/protocolo do provider escolhido.
async function chamarProvedor(provider, system, user, ctx) {
  if (provider.transport === 'chat-cli') {
    return callLocalCli(provider, system, user, {
      dataDir: ctx.dataDir ?? null,
      projectRoot: ctx.projectRoot ?? null,
      localCliRunner: ctx.localCliRunner,
      env: ctx.env,
      spawn: ctx.spawn,
    });
  }
  if (provider.kind === 'anthropic') return callAnthropic(ctx.fetchImpl, provider, system, user);
  if (provider.kind === 'azure') return callAzure(ctx.fetchImpl, provider, system, user);
  if (provider.kind === 'google') return callGoogle(ctx.fetchImpl, provider, system, user);
  return callOpenAI(ctx.fetchImpl, provider, system, user);
}

// porta de apps/daemon/src/memory-llm.ts:1213 — só o caminho sem dedupe de turno de chat
// (kind 'llm' + conversationId vive em memoria.mjs:extrairComLLM, OD212).
async function collectProposedEntries(dataDir, input, options) {
  const memoria = options.memoria;
  const env = options.env || process.env;
  const fetchImpl = options.fetch || globalThis.fetch;
  const projectRoot = options?.projectRoot ?? null;
  const extractionKind = options?.kind ?? 'llm';
  const systemPrompt = typeof options?.systemPrompt === 'string' ? options.systemPrompt.trim() : '';
  if (!systemPrompt) throw new TypeError('systemPrompt é obrigatório no caminho de conectores');
  const userMessage = String(input?.userMessage || '').trim();

  const cfg = memoria.lerConfiguracao(dataDir);
  if (!cfg.enabled) {
    memoria.registrarPuloExtracao(dataDir, { userMessage, reason: 'memory-disabled', kind: extractionKind });
    return { status: 'skipped', attemptId: null, proposed: [], existingEntries: [] };
  }
  if (extractionKind !== 'connector' && !cfg.chatExtractionEnabled) {
    return { status: 'skipped', attemptId: null, proposed: [], existingEntries: [] };
  }
  if (userMessage.length === 0) {
    memoria.registrarPuloExtracao(dataDir, { userMessage, reason: 'empty-message', kind: extractionKind });
    return { status: 'skipped', attemptId: null, proposed: [], existingEntries: [] };
  }

  const provider = pickProvider(cfg, options?.chatAgentId ?? null, options?.chatProvider ?? null,
    options?.chatModel ?? null, env);
  if (!provider) {
    memoria.registrarPuloExtracao(dataDir, { userMessage, reason: 'no-provider', kind: extractionKind });
    return { status: 'skipped', attemptId: null, proposed: [], existingEntries: [] };
  }

  const attemptId = memoria.iniciarExtracao(dataDir, { userMessage, kind: extractionKind });
  memoria.atualizarExtracao(dataDir, attemptId, {
    provider: { kind: provider.kind, model: provider.model, credentialSource: provider.credentialSource },
  });

  let currentMemory = '';
  let existingEntries = [];
  try {
    currentMemory = memoria.comporCorpo(dataDir);
    existingEntries = memoria.listarEntradas(dataDir);
  } catch {
    // Store novo — segue com contexto vazio.
  }

  const userPayload = renderUserPayload({ userMessage, assistantMessage: input?.assistantMessage, currentMemory });
  const falhou = (err) => {
    // markFailed: o corte de 240 com reticências (trimError) fica em memoria.mjs:atualizarExtracao.
    memoria.atualizarExtracao(dataDir, attemptId, { phase: 'failed', error: err?.message ?? err });
    return { status: 'failed', attemptId, proposed: [], existingEntries };
  };

  let raw = '';
  try {
    raw = await chamarProvedor(provider, systemPrompt, userPayload, {
      fetchImpl,
      dataDir,
      projectRoot,
      localCliRunner: options?.localCliRunner,
      env,
      spawn: options?.spawn,
    });
  } catch (err) {
    console.warn(`[memory-llm] ${provider.kind} call failed`, err?.message ?? err);
    return falhou(err);
  }

  let proposed;
  try {
    proposed = parseEntries(raw);
    if (typeof options?.candidateFilter === 'function') {
      proposed = proposed.filter((candidate) => {
        try {
          return options.candidateFilter(candidate);
        } catch {
          return false;
        }
      });
    }
  } catch (err) {
    return falhou(err);
  }
  memoria.atualizarExtracao(dataDir, attemptId, { proposedCount: proposed.length });
  return { status: 'ok', attemptId, proposed, existingEntries };
}

// porta de apps/daemon/src/memory-llm.ts:1368
export async function suggestWithLLM(dataDir, input, options) {
  const result = await collectProposedEntries(dataDir, input, options);
  if (result.status !== 'ok') return [];
  const suggestions = result.proposed
    .filter((cand) => !alreadyKnown(result.existingEntries, cand))
    .map(toMemoryDraft);
  options.memoria.atualizarExtracao(dataDir, result.attemptId, { phase: 'success', writtenCount: 0, writtenIds: [] });
  return suggestions;
}

// porta de apps/daemon/src/memory-llm.ts:1453
export async function extractWithLLM(dataDir, input, options) {
  const memoria = options.memoria;
  const changeSource = options?.source ?? 'llm';
  const result = await collectProposedEntries(dataDir, input, options);
  if (result.status !== 'ok') return [];
  const { attemptId, proposed, existingEntries } = result;
  if (proposed.length === 0) {
    memoria.atualizarExtracao(dataDir, attemptId, { phase: 'success', writtenCount: 0, writtenIds: [] });
    return [];
  }
  const written = [];
  for (const cand of proposed) {
    if (alreadyKnown(existingEntries, cand)) continue;
    try {
      const entry = memoria.salvarEntrada(dataDir, toMemoryDraft(cand), { silent: true, source: changeSource });
      written.push({
        id: entry.id,
        name: entry.name,
        description: entry.description,
        type: entry.type,
        updatedAt: entry.updatedAt,
      });
    } catch (err) {
      console.warn('[memory-llm] write failed', err?.message ?? err);
    }
  }
  if (written.length > 0) {
    memoria.notificarExtracao({ count: written.length, source: changeSource });
  }
  memoria.atualizarExtracao(dataDir, attemptId, {
    phase: 'success',
    writtenCount: written.length,
    writtenIds: written.map((e) => e.id).slice(0, 12),
  });
  return written;
}

// porta de apps/daemon/src/memory-llm.ts:81 — prompt do extrator de turno de chat.
const SYSTEM_PROMPT = `You are a memory extractor for a personal AI design assistant.

Given the user's most recent message (and optionally the assistant's reply), plus a snapshot of the existing memory store, \
decide whether ANYTHING in this turn is worth remembering across future conversations.

A fact is worth remembering when ALL of these are true:
- It's about the user, their preferences, their tools, their ongoing work, OR a stable reference \
(a Linear board id, a Slack channel, a teammate name).
- It will plausibly still be true in a week.
- It would change how an assistant responds in a later, unrelated chat.

A fact is NOT worth remembering when ANY of these is true:
- It's a transient state (current task, what file they're editing right now).
- It's already captured in the existing memory.
- It's just the user asking a question or describing a one-off bug.
- It's something the assistant said about itself.
- It's a code snippet, an output, or a paste.

Output STRICT JSON in this exact shape — nothing else, no prose, no markdown fences:
{
  "entries": [
    { "type": "user|feedback|project|reference", "name": "short title (≤ 60 chars)", \
"description": "one-line summary (≤ 140 chars)", "body": "the actual remembered fact, 1-3 sentences" }
  ]
}

If there's nothing worth remembering, return: {"entries": []}

Type rules:
- user: who they are, role, expertise, long-term goals
- feedback: corrections / preferences about how to work ("don't add comments unless asked")
- project: ongoing initiatives, deadlines, why-decisions; usually time-bounded
- reference: pointers to external systems (Linear projects, Slack channels, dashboards)`;

// porta de apps/daemon/src/memory-llm.ts:1213-1340 (ramo de chat, kind 'llm') como o `llm` injetável de
// memoria.mjs:extrairComLLM. Os gates, a tentativa e a gravação ficam lá; aqui só pickProvider + chamada + parse.
// `chatProvider` é o "Same as chat" de server.ts:15140 (memoryChatProvider): objeto ou função (async) que o devolve.
export function criarLlmDeChat({
  chatProvider = null,
  chatAgentId = null,
  chatModel = null,
  fetch: fetchImpl = globalThis.fetch,
  env = process.env,
  localCliRunner,
  spawn,
  projectRoot = null,
} = {}) {
  const provedor = async (config) => {
    const chat = typeof chatProvider === 'function' ? await chatProvider() : chatProvider;
    return pickProvider(config, chatAgentId, chat ?? null, chatModel, env);
  };
  const llm = async (pedido) => {
    // extrairPosCorrida também chama o llm ('extract_project_memory'); OD não tem esse caminho por LLM.
    if (pedido?.tarefa !== 'extract_memory') return null;
    const provider = pedido.provedor ?? await provedor(pedido.configuracao);
    if (!provider) throw new Error('no-provider');
    const userPayload = renderUserPayload({
      userMessage: pedido.userMessage,
      assistantMessage: pedido.assistantMessage,
      currentMemory: pedido.memoriaAtual,
    });
    const raw = await chamarProvedor(provider, SYSTEM_PROMPT, userPayload, {
      fetchImpl,
      env,
      localCliRunner,
      spawn,
      projectRoot,
    });
    // porta de apps/daemon/src/memory-llm.ts:1453 — preservar type/name/description/body do OD.
    return parseEntries(raw).map(toMemoryDraft);
  };
  llm.provedor = provedor;
  return llm;
}
