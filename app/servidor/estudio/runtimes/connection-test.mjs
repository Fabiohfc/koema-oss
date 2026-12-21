// Porta de apps/daemon/src/connectionTest.ts (Open Design @ac476788b, Apache-2.0) — só o lado do
// agente local (testAgentConnection e o que ele chama). O lado BYOK (testProviderConnection, DNS,
// proxy, undici) não entra: nenhum teste da OD149 o exercita.
// Trazidos junto, por serem o caminho do teste: app-config.ts (AGENT_CLI_ENV_KEYS,
// validateAgentCliEnv, agentCliEnvForAgent), runtimes/prompt-file.ts, chat-run-lifecycle.ts
// (agentStdinPromptPayload), runtimes/amr-model-probe.ts (buildAmrModelCacheKey) e
// packages/platform/src/command.ts (createCommandInvocation).
// Dependências de outras linhas ainda não portadas entram por `deps` (2º argumento):
// createCopilotStreamHandler, createJsonEventStreamHandler,
// diagnoseClaudeCliFailure e readVelaCredentialRevision. Ver os `shortcut:` abaixo.
import { spawn } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git as gitPorta } from '../../git/git.mjs';
import { getAgentDef } from './registry.mjs';
import { applyAgentLaunchEnv, resolveAgentLaunch } from './launch.mjs';
import { spawnEnvForAgent } from './index.mjs';
import { attachAcpSession } from './protocolos/acp/index.mjs';
import { attachPiRpcSession } from './protocolos/pi-rpc.mjs';
import { attachDshProfileSession } from './protocolos/dsh-profile.mjs';
import { createClaudeStreamHandler } from './protocolos/claude-stream.mjs';
import {
  antigravityAuthGuidance,
  antigravityQuotaGuidance,
  classifyAgentAuthFailure,
  classifyAgentServiceFailure,
  cursorAuthGuidance,
  normalizeDeepSeekHarnessFailure,
  probeAgentAuthStatus,
} from '../nucleo/auth.mjs';
import { loadMmdRouteLaunchEnv } from './mmd-routes.mjs';
import { resolveAmrProfile } from '../nucleo/vela-profile.mjs';
import { amrModelLoadingCache } from './amr-model-cache.mjs';
import { fetchVelaPresetModels, fetchVelaRemoteModelsWithRetry } from './amr.mjs';
import {
  getRememberedLiveModels,
  preferFreshLiveModels,
  resolveDefaultModelFromOptions,
  resolveModelForAgent,
} from './models.mjs';

// shortcut: módulos de outras linhas ainda não portados; ao portá-los, troque estes padrões
// pelos imports reais. Um stream sem handler lança (vira agent_spawn_failed com o motivo);
// sem diagnoseClaudeCliFailure o claude cai no detalhe genérico de saída; sem
// readVelaCredentialRevision o AMR fica no modelo resolvido (o mesmo ramo do catch do OD).
const notPorted = (name) => () => {
  throw new Error(`${name} is not ported to Koema yet`);
};
const DEFAULT_DEPS = {
  createClaudeStreamHandler,
  createCopilotStreamHandler: notPorted('createCopilotStreamHandler'),
  createJsonEventStreamHandler: notPorted('createJsonEventStreamHandler'),
  diagnoseClaudeCliFailure: () => null,
  readVelaCredentialRevision: notPorted('readVelaCredentialRevision'),
};

// porta de apps/daemon/src/app-config.ts:205
const AGENT_CLI_ENV_KEYS = new Map([
  ['amr', new Set([
    'VELA_BIN',
    'VELA_API_URL',
    'VELA_LINK_URL',
    'VELA_RUNTIME_KEY',
    'VELA_OPENCODE_BIN',
    'OPEN_DESIGN_AMR_PROFILE',
    'OPENCODE_TEST_HOME',
  ])],
  ['aider', new Set(['AIDER_BIN'])],
  ['claude', new Set([
    'CLAUDE_CONFIG_DIR', 'CLAUDE_BIN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'MMD_MODEL_ROUTES_FILE',
  ])],
  ['codex', new Set(['CODEX_HOME', 'CODEX_BIN', 'OPENAI_BASE_URL', 'CODEX_API_KEY', 'OPENAI_API_KEY'])],
  ['copilot', new Set(['COPILOT_BIN'])],
  ['cursor-agent', new Set(['CURSOR_AGENT_BIN'])],
  ['deepseek', new Set(['DEEPSEEK_BIN'])],
  ['devin', new Set(['DEVIN_BIN'])],
  ['mimo', new Set(['MIMO_BIN'])],
  ['hermes', new Set(['HERMES_BIN'])],
  ['kimi', new Set(['KIMI_BIN'])],
  ['kiro', new Set(['KIRO_BIN'])],
  ['kilo', new Set(['KILO_BIN'])],
  ['opencode', new Set(['OPENCODE_BIN'])],
  ['pi', new Set(['PI_BIN', 'PI_CODING_AGENT_DIR'])],
  ['qoder', new Set(['QODER_BIN'])],
  ['qwen', new Set(['QWEN_BIN'])],
  ['trae-cli', new Set(['TRAE_CLI_BIN'])],
  ['vibe', new Set(['VIBE_BIN'])],
]);

// porta de apps/daemon/src/app-config.ts:279
export function validateAgentCliEnv(raw) {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const result = Object.create(null);
  for (const [agentId, value] of Object.entries(raw)) {
    if (agentId === '__proto__' || agentId === 'constructor') continue;
    const allowed = AGENT_CLI_ENV_KEYS.get(agentId);
    if (!allowed || typeof value !== 'object' || value === null || Array.isArray(value)) {
      continue;
    }
    const env = Object.create(null);
    for (const [envKey, envValue] of Object.entries(value)) {
      if (!allowed.has(envKey)) continue;
      if (typeof envValue !== 'string') continue;
      const trimmed = envValue.trim();
      if (!trimmed) continue;
      env[envKey] = trimmed;
    }
    if (Object.keys(env).length > 0) result[agentId] = env;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

// porta de apps/daemon/src/app-config.ts:402
export function agentCliEnvForAgent(prefs, agentId) {
  if (!prefs || typeof agentId !== 'string') return {};
  const env = prefs[agentId === 'byok-opencode' ? 'opencode' : agentId];
  if (!env || typeof env !== 'object' || Array.isArray(env)) return {};
  return { ...env };
}

// porta de apps/daemon/src/runtimes/prompt-file.ts:11
export async function preparePromptFileForAgent(def, prompt, label) {
  if (!def?.promptViaFile) return null;

  const safeLabel = label.replace(/[^a-zA-Z0-9_.-]/g, '-').slice(0, 80) || 'prompt';
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `od-${def.id}-${safeLabel}-`));
  const filePath = path.join(dir, 'prompt.md');
  await fsp.writeFile(filePath, prompt, { encoding: 'utf8', mode: 0o600 });

  return {
    path: filePath,
    cleanup: async () => {
      await fsp.rm(dir, { recursive: true, force: true });
    },
  };
}

// porta de apps/daemon/src/runtimes/chat-run-lifecycle.ts:247
function agentStdinPromptPayload(def, prompt) {
  return def.encodeStdinPrompt ? def.encodeStdinPrompt(prompt) : prompt;
}

// porta de apps/daemon/src/runtimes/amr-model-probe.ts:23
function buildAmrModelCacheKey({ launchPath, env, credentialRevision }) {
  return JSON.stringify({
    launchPath,
    home: env.HOME ?? env.USERPROFILE ?? '',
    openDesignAmrProfile: env.OPEN_DESIGN_AMR_PROFILE ?? '',
    velaProfile: env.VELA_PROFILE ?? '',
    velaLinkUrl: env.VELA_LINK_URL ?? '',
    velaRuntimeKey: env.VELA_RUNTIME_KEY ?? '',
    velaOpencodeBin: env.VELA_OPENCODE_BIN ?? '',
    credentialRevision,
  });
}

// porta de packages/platform/src/command.ts:45
function quoteWindowsCommandArg(value) {
  if (!/[\s"&<>|^%]/.test(value)) return value;
  const escaped = value.replace(/"/g, '""').replace(/%/g, '"^%"');
  return `"${escaped}"`;
}

// porta de packages/platform/src/command.ts:65
function buildCmdShimInvocation(command, args, env) {
  const inner = [command, ...args].map(quoteWindowsCommandArg).join(' ');
  return {
    args: ['/d', '/s', '/c', `"${inner}"`],
    command: env.ComSpec ?? process.env.ComSpec ?? 'cmd.exe',
    windowsVerbatimArguments: true,
  };
}

// porta de packages/platform/src/command.ts:85
export function createCommandInvocation({ args = [], command, env = process.env }) {
  if (process.platform === 'win32' && /\.(bat|cmd)$/i.test(command)) {
    return buildCmdShimInvocation(command, args, env);
  }
  return { args, command };
}

// porta de apps/daemon/src/connectionTest.ts:405
const DEFAULT_AGENT_TIMEOUT_MS = 45_000;
// porta de apps/daemon/src/connectionTest.ts:406
const AGENT_STDOUT_DRAIN_MS = 25;
// porta de apps/daemon/src/connectionTest.ts:413
const MAX_CONNECTION_TEST_TIMEOUT_MS = 2_147_483_647;

// porta de apps/daemon/src/connectionTest.ts:415
export function resolveConnectionTestTimeoutMs(key, fallback, env = process.env) {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_CONNECTION_TEST_TIMEOUT_MS) {
    console.warn(
      `connection-test: ignoring ${key}=${JSON.stringify(raw)} (must be a positive integer between 1 and `
        + `${MAX_CONNECTION_TEST_TIMEOUT_MS} ms); using ${fallback}ms`,
    );
    return fallback;
  }
  return n;
}

// porta de apps/daemon/src/connectionTest.ts:439
function agentTimeoutMs() {
  return resolveConnectionTestTimeoutMs(
    'OD_CONNECTION_TEST_AGENT_TIMEOUT_MS',
    DEFAULT_AGENT_TIMEOUT_MS,
  );
}

// porta de apps/daemon/src/connectionTest.ts:775
const AGENT_COMPLETION_DEBOUNCE_MS = 500;
// porta de apps/daemon/src/connectionTest.ts:776
const AGENT_KILL_GRACE_MS = 2_000;
// porta de apps/daemon/src/connectionTest.ts:779
const SAMPLE_MAX_CHARS = 120;
// porta de apps/daemon/src/connectionTest.ts:784
const SMOKE_PROMPT = 'Reply with only: ok';

// porta de apps/daemon/src/connectionTest.ts:786
function formatPromptForAgentStdin(def, prompt) {
  const promptInputFormat = def.promptInputFormat ?? 'text';
  if (promptInputFormat === 'stream-json') {
    return `${JSON.stringify({
      type: 'user',
      message: {
        role: 'user',
        content: [{ type: 'text', text: prompt }],
      },
    })}\n`;
  }
  return agentStdinPromptPayload(def, prompt);
}

// porta de apps/daemon/src/connectionTest.ts:803
function codexExecutableGuidance(agentId, configuredOverridePath, pathResolvedPath) {
  if (
    agentId !== 'codex' ||
    !configuredOverridePath ||
    !pathResolvedPath ||
    configuredOverridePath === pathResolvedPath
  ) {
    return '';
  }
  return ` Configured Codex path failed: ${configuredOverridePath}. OpenDesign also detected a PATH Codex CLI at `
    + `${pathResolvedPath}. Update CODEX_BIN or clear the custom path to use the detected binary.`;
}

// porta de apps/daemon/src/connectionTest.ts:819
function codexExecutableFallbackSuccessDetail(configuredOverridePath, pathResolvedPath) {
  return `Configured Codex path failed: ${configuredOverridePath}. This test succeeded with the PATH Codex CLI at `
    + `${pathResolvedPath}. Update CODEX_BIN or clear the custom path to use the detected binary.`;
}

// porta de apps/daemon/src/connectionTest.ts:826
function codexConfiguredPathSuccessDetail(configuredOverridePath) {
  return `This test used the configured Codex path: ${configuredOverridePath}.`;
}

// porta de apps/daemon/src/connectionTest.ts:832
function codexInvalidConfiguredPathFallbackDetail(configuredValue, pathResolvedPath) {
  return `Configured Codex path is invalid or not executable: ${configuredValue}. This test used the PATH Codex CLI at `
    + `${pathResolvedPath}. Update CODEX_BIN or clear the custom path to use the detected binary.`;
}

// porta de apps/daemon/src/connectionTest.ts:839
function stripCodexBinOverride(prefs) {
  if (!prefs?.codex?.CODEX_BIN) return prefs;
  const nextCodex = { ...prefs.codex };
  delete nextCodex.CODEX_BIN;
  const next = {
    ...prefs,
    codex: nextCodex,
  };
  if (Object.keys(nextCodex).length === 0) delete next.codex;
  return Object.keys(next).length > 0 ? next : undefined;
}

// porta de apps/daemon/src/connectionTest.ts:857
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// porta de apps/daemon/src/connectionTest.ts:861
export function redactSecrets(text, exactSecrets = []) {
  if (typeof text !== 'string' || text.length === 0) return '';
  let redacted = text
    .replace(/Bearer\s+[A-Za-z0-9_\-.+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/(x-api-key|api-key|x-goog-api-key)\s*[:=]\s*[^\s,;"']+/gi, '$1: [REDACTED]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]');
  for (const secret of exactSecrets) {
    if (typeof secret !== 'string' || secret.length === 0) continue;
    redacted = redacted.replace(new RegExp(escapeRegExp(secret), 'g'), '[REDACTED]');
  }
  return redacted;
}

// porta de apps/daemon/src/connectionTest.ts:889
function truncateSample(text) {
  if (typeof text !== 'string') return '';
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (trimmed.length <= SAMPLE_MAX_CHARS) return trimmed;
  return `${trimmed.slice(0, SAMPLE_MAX_CHARS - 1)}…`;
}

// porta de apps/daemon/src/connectionTest.ts:896
export function isSmokeOkReply(text) {
  return typeof text === 'string' && text.trim().toLowerCase() === 'ok';
}

// porta de apps/daemon/src/connectionTest.ts:900
function isLikelyModelErrorText(text) {
  if (/no (?:available )?endpoints? found for\b/i.test(text)) return true;
  return (
    /model/i.test(text) &&
    /(not found|not exist|does not exist|unknown|invalid|unsupported|not supported|not have access|no access|issue with the selected model)/i
      .test(text)
  );
}

// porta de apps/daemon/src/connectionTest.ts:935
function smokeFailureDetail(sample) {
  return sample
    ? `Expected smoke test reply "ok"; got "${sample}"`
    : 'Provider returned a 2xx response without assistant text';
}

// porta de apps/daemon/src/connectionTest.ts:1896
function isTerminalCompletionStopReason(value) {
  return typeof value === 'string' && value.length > 0 && value !== 'tool_use';
}

// porta de apps/daemon/src/connectionTest.ts:1900
function parseClaudeResultFrame(stdout) {
  let parsed = null;
  for (const line of stdout.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj.type !== 'result') continue;
      parsed = {
        resultText: typeof obj.result === 'string' ? obj.result.trim() : '',
        stopReason:
          (typeof obj.stop_reason === 'string' && obj.stop_reason) ||
          (typeof obj.terminal_reason === 'string' && obj.terminal_reason) ||
          null,
        isError: Boolean(obj.is_error),
        subtype: typeof obj.subtype === 'string' ? obj.subtype : null,
      };
    } catch {
      // Non-JSON stdout falls back to the normal diagnostic path.
    }
  }
  return parsed;
}

// porta de apps/daemon/src/connectionTest.ts:1934
export function createAgentSink() {
  let buffer = '';
  let stderrTail = '';
  let rawStdout = '';
  let rawStdoutTail = '';
  let resolvedModel = null;
  let terminalCompletionSeen = false;
  let debounceTimer = null;
  let resolveResult;
  let resolveStreamError;
  let settled = false;
  let streamErrorSettled = false;
  const result = new Promise((resolve) => {
    resolveResult = (value) => {
      if (settled) return;
      settled = true;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      resolve(value);
    };
  });
  const streamError = new Promise((resolve) => {
    resolveStreamError = (error) => {
      if (streamErrorSettled) return;
      streamErrorSettled = true;
      resolve(error);
    };
  });

  const publishStreamError = (error) => {
    resolveStreamError(error);
    resolveResult({ kind: 'streamError', error });
  };

  const scheduleTextResolution = () => {
    if (settled || buffer.trim().length === 0) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      resolveResult({ kind: 'text', text: buffer });
    }, AGENT_COMPLETION_DEBOUNCE_MS);
    debounceTimer.unref?.();
  };

  const consumeText = (text) => {
    if (typeof text !== 'string' || text.length === 0) return;
    buffer += text;
    scheduleTextResolution();
  };

  const appendRawStdout = (chunk) => {
    if (typeof chunk === 'string' && chunk.length > 0) {
      rawStdout = (rawStdout + chunk).slice(-16_384);
      rawStdoutTail = (rawStdoutTail + chunk).slice(-400);
    }
  };

  const send = (event, payload) => {
    const data = payload ?? {};
    if (event === 'error') {
      const message =
        typeof data.message === 'string'
          ? data.message
          : typeof data.error?.message === 'string'
            ? data.error.message
            : 'agent stream error';
      publishStreamError(new Error(message));
      return;
    }
    if (event === 'agent') {
      const type = data.type;
      if (type === 'error') {
        const message =
          typeof data.message === 'string' ? data.message : 'agent stream error';
        publishStreamError(new Error(message));
        return;
      }
      if (
        type === 'status' &&
        data.label === 'initializing' &&
        typeof data.model === 'string' &&
        data.model.trim()
      ) {
        resolvedModel = data.model.trim();
      }
      const delta = data.delta;
      const text = data.text;
      if (type === 'text_delta' && typeof delta === 'string') {
        consumeText(delta);
      } else if (type === 'text' && typeof text === 'string') {
        consumeText(text);
      } else if (
        (type === 'turn_end' || type === 'usage') &&
        isTerminalCompletionStopReason(data.stopReason)
      ) {
        terminalCompletionSeen = true;
      }
      return;
    }
    if (event === 'stdout') {
      const chunk = data.chunk;
      if (typeof chunk === 'string') {
        appendRawStdout(chunk);
        consumeText(chunk);
      }
      return;
    }
    if (event === 'stderr') {
      const chunk = data.chunk;
      if (typeof chunk === 'string') {
        stderrTail = (stderrTail + chunk).slice(-400);
      }
      return;
    }
    // Ignore 'start', 'status', 'end', 'tool_use', 'thinking', etc. —
    // they don't carry assistant prose.
  };

  return {
    send,
    result,
    streamError,
    getText: () => buffer,
    getStderrTail: () => stderrTail,
    appendRawStdout,
    getRawStdout: () => rawStdout,
    getRawStdoutTail: () => rawStdoutTail,
    getResolvedModel: () => resolvedModel,
    sawTerminalCompletion: () => terminalCompletionSeen,
    dispose: () => {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    },
  };
}

// porta de apps/daemon/src/connectionTest.ts:2073
function extractOpenCodeTextFromRawStdout(stdout) {
  const text = [];
  for (const line of stdout.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && parsed.type === 'text') {
        const part = parsed.part;
        if (part && typeof part === 'object' && typeof part.text === 'string') {
          text.push(part.text);
        }
      }
    } catch {
      // Non-JSON stdout is handled by the normal diagnostics path.
    }
  }
  return text.join('');
}

// porta de apps/daemon/src/connectionTest.ts:2101
const OPENCODE_OUTDATED_CLI_DETAIL =
  'OpenCode CLI appears to be outdated or incompatible with this connection test. Update it with '
    + '`npm i -g opencode-ai@latest`, then retry the OpenCode connection test.';
// porta de apps/daemon/src/connectionTest.ts:2103
const OPENCODE_PROVIDER_CONNECTIVITY_DETAIL_MAX_LENGTH = 240;

// porta de apps/daemon/src/connectionTest.ts:2105
function openCodeOutdatedCliDetail(output) {
  const value = output.toLowerCase();
  const looksLikeOpenCodeHelp =
    /\bopencode\b/u.test(value) && /\b(?:usage|commands|options):/u.test(value);
  const looksLikeUnsupportedArgs =
    /\b(?:unknown option|unknown argument|unexpected argument|unrecognized option|invalid option|incompatible opencode args)\b/u
      .test(value);

  return looksLikeOpenCodeHelp || looksLikeUnsupportedArgs
    ? OPENCODE_OUTDATED_CLI_DETAIL
    : null;
}

// porta de apps/daemon/src/connectionTest.ts:2117
function openCodeProviderConnectivityDetail(output) {
  for (const rawLine of output.split(/\r?\n/u)) {
    const line = rawLine.replace(/\s+/gu, ' ').trim();
    if (!line) continue;
    const match = /\bCannot connect to API:[^"'`\r\n]+/iu.exec(line) ??
      /\bUnable to connect[^"'`\r\n]+/iu.exec(line) ??
      /\bWas there a typo in the url or port\?/iu.exec(line);
    if (!match) continue;
    const detail = match[0].trim();
    const boundedDetail = detail.length > OPENCODE_PROVIDER_CONNECTIVITY_DETAIL_MAX_LENGTH
      ? `${detail.slice(0, OPENCODE_PROVIDER_CONNECTIVITY_DETAIL_MAX_LENGTH - 3).trimEnd()}...`
      : detail;
    return `OpenCode reported a provider connectivity failure before the connection test timed out: ${boundedDetail}`;
  }
  return null;
}

// porta de apps/daemon/src/connectionTest.ts:2142
function attachAgentStreamHandlers(
  def,
  child,
  prompt,
  cwd,
  model,
  modelEnv,
  liveModelScope,
  send,
  appendRawStdout,
  deps,
) {
  let acpSession = null;
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  if (def.streamFormat === 'claude-stream-json') {
    const claude = deps.createClaudeStreamHandler((ev) => {
      const data = ev ?? {};
      // Terminal result-frame errors are already classified by this sink's own
      // result-frame parse (#4501) with the accurate `output_parse` phase;
      // forwarding the parser's error event would race it into the generic
      // spawn-phase stream-error path first.
      if (data.type === 'error' && data.terminal === true) return;
      send('agent', ev);
    });
    child.stdout?.on('data', (chunk) => {
      appendRawStdout?.(chunk);
      claude.feed(chunk);
    });
    child.on('close', () => claude.flush());
  } else if (def.streamFormat === 'copilot-stream-json') {
    const copilot = deps.createCopilotStreamHandler((ev) => send('agent', ev));
    child.stdout?.on('data', (chunk) => copilot.feed(chunk));
    child.on('close', () => copilot.flush());
  } else if (def.streamFormat === 'pi-rpc') {
    acpSession = attachPiRpcSession({
      child,
      prompt,
      cwd,
      model: model ?? null,
      send,
      imagePaths: [],
    });
  } else if (def.streamFormat === 'acp-json-rpc') {
    acpSession = attachAcpSession({
      child,
      prompt,
      cwd,
      // Same substitution as the chat-run path in server.ts: omitted models can
      // resolve to a concrete fallback, while an explicit 'default' is preserved
      // so ACP runtimes can use their upstream configured default.
      model: resolveModelForAgent(def, model ?? null, modelEnv, liveModelScope),
      mcpServers: [],
      send,
    });
  } else if (def.streamFormat === 'dsh-profile-jsonl') {
    acpSession = attachDshProfileSession({
      child,
      requestId: `connection-test-${Date.now()}`,
      prompt,
      cwd,
      model: model ?? null,
      send: (event, payload) => {
        if (event !== 'error') {
          send(event, payload);
          return;
        }
        const failure = normalizeDeepSeekHarnessFailure(payload);
        send('error', {
          message: failure.message,
          error: {
            code: failure.code,
            message: failure.message,
            retryable: failure.authRequired,
          },
        });
      },
    });
  } else if (def.streamFormat === 'json-event-stream') {
    const handler = deps.createJsonEventStreamHandler(
      def.eventParser || def.id,
      (ev) => {
        const data = ev ?? {};
        if (data.type === 'error') {
          send('error', {
            message:
              typeof data.message === 'string'
                ? data.message
                : 'agent stream error',
          });
          return;
        }
        send('agent', ev);
      },
    );
    child.stdout?.on('data', (chunk) => {
      appendRawStdout?.(chunk);
      handler.feed(chunk);
    });
    child.on('close', () => handler.flush());
  } else {
    child.stdout?.on('data', (chunk) => send('stdout', { chunk }));
  }
  child.stderr?.on('data', (chunk) => send('stderr', { chunk }));
  return { child, acpSession };
}

// porta de apps/daemon/src/connectionTest.ts:2256
function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

// porta de apps/daemon/src/connectionTest.ts:2281
async function prepareOpenCodeConnectionTestCwd(tempDir) {
  await fsp.writeFile(
    path.join(tempDir, 'README.md'),
    'OpenDesign OpenCode connection test.\n',
    'utf8',
  );
  try {
    await gitPorta(tempDir, ['init']);
  } catch {
    // OpenCode responds more reliably inside a git worktree, but a missing or
    // misconfigured local git binary must not sink an otherwise healthy CLI.
  }
}

// porta de apps/daemon/src/connectionTest.ts:2295
async function resolveConnectionTestModelForAgent(def, requestedModel, env, liveModelScope, launchPath, deps) {
  const resolved = resolveModelForAgent(def, requestedModel, env, liveModelScope);
  if (def.id !== 'amr' || resolved !== 'default' || !launchPath) return resolved;

  try {
    const cacheKey = buildAmrModelCacheKey({
      launchPath,
      env,
      credentialRevision: deps.readVelaCredentialRevision(env),
    });
    const catalog = await amrModelLoadingCache.get(cacheKey, {
      fetchPreset: () => fetchVelaPresetModels(launchPath, env),
      fetchRemote: () => fetchVelaRemoteModelsWithRetry(launchPath, env),
    });
    const liveModels = preferFreshLiveModels(
      catalog.models ?? [],
      getRememberedLiveModels(def.id, liveModelScope),
    );
    return resolveDefaultModelFromOptions(liveModels) ?? resolved;
  } catch {
    return resolved;
  }
}

// porta de apps/daemon/src/connectionTest.ts:2325
async function testAgentConnectionInternal(input, deps) {
  const start = Date.now();
  let model =
    typeof input.model === 'string' && input.model.trim()
      ? input.model.trim()
      : 'default';
  const def = getAgentDef(input.agentId);
  if (!def) {
    return {
      ok: false,
      kind: 'agent_not_installed',
      latencyMs: Date.now() - start,
      model,
      agentName: input.agentId,
      detail: `Unknown agent id: ${input.agentId}`,
      diagnostics: { phase: 'binary_resolution' },
    };
  }
  const configuredAgentEnv = agentCliEnvForAgent(
    validateAgentCliEnv(input.agentCliEnv),
    input.agentId,
  );
  const executableResolution = resolveAgentLaunch(def, configuredAgentEnv);
  const resolvedBin = executableResolution.selectedPath;
  if (!resolvedBin || !executableResolution.launchPath) {
    return {
      ok: false,
      kind: 'agent_not_installed',
      latencyMs: Date.now() - start,
      model,
      agentName: def.name,
      diagnostics: { phase: 'binary_resolution' },
    };
  }

  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'od-conn-test-'));
  // Antigravity's print mode is silent on stdout/stderr for both missing-auth and
  // quota-exhausted failures; its `--log-file` is the only place they surface (#4281).
  const antigravityLogFilePath =
    def.id === 'antigravity'
      ? path.join(tempDir, 'agy-connection-test.log')
      : null;
  let child = null;
  let childExit = null;
  let childClosed = false;
  let promptFile = null;
  let timer = null;
  let abortHandler = null;
  const sink = createAgentSink();
  let providerConnectivitySettled = false;
  let resolveProviderConnectivity;
  const providerConnectivity = new Promise((resolve) => {
    resolveProviderConnectivity = resolve;
  });
  const sendAgentEvent = (event, payload) => {
    sink.send(event, payload);
    if (
      providerConnectivitySettled ||
      input.agentId !== 'opencode' ||
      event !== 'stderr'
    ) {
      return;
    }
    const detail = openCodeProviderConnectivityDetail(sink.getStderrTail());
    if (!detail) return;
    providerConnectivitySettled = true;
    resolveProviderConnectivity({ kind: 'providerConnectivity', detail });
  };

  // Phase tracker for structured diagnostics (#2248): binary_resolution → spawn →
  // connection_smoke_test → output_parse.
  let phase = 'binary_resolution';
  const buildDiagnostics = (overrides = {}) => {
    const rawStderr = sink.getStderrTail().trim();
    const rawStdout = sink.getRawStdoutTail().trim();
    return {
      phase,
      ...(executableResolution.launchPath
        ? { binaryPath: executableResolution.launchPath }
        : {}),
      ...(rawStderr ? { stderrTail: redactSecrets(rawStderr) } : {}),
      ...(rawStdout ? { stdoutTail: redactSecrets(rawStdout) } : {}),
      ...overrides,
    };
  };

  const resultFromAgentText = (text, exit) => {
    const latencyMs = Date.now() - start;
    const rawSample = truncateSample(text);
    const sample = redactSecrets(rawSample);
    const resolvedModel = sink.getResolvedModel();
    if (rawSample && isLikelyModelErrorText(rawSample)) {
      const detail = redactSecrets(smokeFailureDetail(rawSample));
      console.warn(
        `[test:agent] ${def.name} → not_found_model: ${detail}`,
      );
      return {
        ok: false,
        kind: 'not_found_model',
        latencyMs,
        model,
        agentName: def.name,
        detail,
        diagnostics: buildDiagnostics({
          phase: 'output_parse',
          ...(exit ? { exitCode: exit.code, signal: exit.signal } : {}),
        }),
      };
    }
    if (!isSmokeOkReply(text)) {
      console.warn(
        `[test:agent] ${def.name} → connected_unexpected_sample: ${sample}`,
      );
    }
    console.log(`[test:agent] ${def.name} → ok in ${(latencyMs / 1000).toFixed(1)}s`);
    // Pass through the real exit code/signal when known; synthesize exitCode 0 only
    // when no exit context is available.
    return {
      ok: true,
      kind: 'success',
      latencyMs,
      model,
      ...(resolvedModel ? { resolvedModel } : {}),
      agentName: def.name,
      sample,
      diagnostics: buildDiagnostics(
        exit
          ? { phase: 'connection_smoke_test', exitCode: exit.code, signal: exit.signal }
          : { phase: 'connection_smoke_test', exitCode: 0 },
      ),
    };
  };

  const resultFromStreamError = (error) => {
    const latencyMs = Date.now() - start;
    const detail = redactSecrets(
      error instanceof Error ? error.message : String(error),
    );
    const auth = classifyAgentAuthFailure(input.agentId, detail);
    if (auth?.status === 'missing') {
      console.warn(`[test:agent] ${def.name} → auth_required: ${detail}`);
      return {
        ok: false,
        kind: 'agent_auth_required',
        latencyMs,
        model,
        agentName: def.name,
        detail: auth.message ?? cursorAuthGuidance(),
        diagnostics: buildDiagnostics(),
      };
    }
    if (detail && isLikelyModelErrorText(detail)) {
      console.warn(
        `[test:agent] ${def.name} → not_found_model: ${detail}`,
      );
      return {
        ok: false,
        kind: 'not_found_model',
        latencyMs,
        model,
        agentName: def.name,
        detail,
        diagnostics: buildDiagnostics({ phase: 'output_parse' }),
      };
    }
    console.warn(
      `[test:agent] ${def.name} → stream_error: ${detail}`,
    );
    return {
      ok: false,
      kind: 'agent_spawn_failed',
      latencyMs,
      model,
      agentName: def.name,
      detail,
      diagnostics: buildDiagnostics(),
    };
  };

  const resultFromProviderConnectivity = (providerDetail, exit) => {
    const detail = redactSecrets(providerDetail);
    console.warn(`[test:agent] ${def.name} → upstream_unavailable: ${detail}`);
    return {
      ok: false,
      kind: 'upstream_unavailable',
      latencyMs: Date.now() - start,
      model,
      agentName: def.name,
      detail,
      diagnostics: buildDiagnostics({
        phase: 'connection_smoke_test',
        ...(exit ? { exitCode: exit.code, signal: exit.signal } : {}),
      }),
    };
  };

  const resultFromCancellation = (kind) => {
    if (kind === 'timeout' && input.agentId === 'opencode') {
      const rawDetail = `${sink.getStderrTail()}\n${sink.getRawStdoutTail()}`;
      const providerDetail = openCodeProviderConnectivityDetail(rawDetail);
      if (providerDetail) {
        return resultFromProviderConnectivity(providerDetail);
      }
    }
    const latencyMs = Date.now() - start;
    console.warn(`[test:agent] ${def.name} → ${kind} in ${(latencyMs / 1000).toFixed(1)}s`);
    return {
      ok: false,
      kind: 'timeout',
      latencyMs,
      model,
      agentName: def.name,
      diagnostics: buildDiagnostics(),
    };
  };

  try {
    if (input.agentId === 'opencode' || input.agentId === 'mimo') {
      if (input.agentId === 'opencode') await prepareOpenCodeConnectionTestCwd(tempDir);
    }
    let args;
    try {
      promptFile = await preparePromptFileForAgent(def, SMOKE_PROMPT, 'connection-test');
      args = def.buildArgs(
        SMOKE_PROMPT,
        [],
        [],
        {
          model: input.model ?? null,
          // A one-off OPENCODE_BIN test may point at a different version: keep the
          // base model but do not forward a variant never probed on that executable.
          reasoning:
            input.agentId === 'opencode' && executableResolution.configuredOverridePath
              ? null
              : input.reasoning ?? null,
          serviceTier: input.serviceTier ?? null,
        },
        {
          cwd: tempDir,
          ...(promptFile ? { promptFilePath: promptFile.path } : {}),
          ...(antigravityLogFilePath
            ? { agentLogFilePath: antigravityLogFilePath }
            : {}),
        },
      );
      // `opencode run --pure` keeps the smoke test isolated from user plugins.
      if ((input.agentId === 'opencode' || input.agentId === 'mimo') && !args.includes('--pure')) {
        args.push('--pure');
      }
      if ((input.agentId === 'opencode' || input.agentId === 'mimo') && !args.includes('--title')) {
        args.push('--title', 'Connection test');
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      // buildArgs runs after binary resolution but before spawn: phase is still
      // 'binary_resolution'.
      return {
        ok: false,
        kind: 'agent_spawn_failed',
        latencyMs: Date.now() - start,
        model,
        agentName: def.name,
        detail: redactSecrets(detail),
        diagnostics: buildDiagnostics(),
      };
    }
    const stdinMode =
      def.promptViaStdin || def.streamFormat === 'acp-json-rpc' || def.streamFormat === 'dsh-profile-jsonl'
        ? 'pipe'
        : 'ignore';
    const baseEnv = spawnEnvForAgent(
      input.agentId,
      {
        ...process.env,
        ...(def.env || {}),
      },
      configuredAgentEnv,
      undefined,
      { resolvedBin: executableResolution.selectedPath },
    );
    const liveModelScope = input.agentId === 'amr' ? resolveAmrProfile(baseEnv) : null;
    const mmdRouteLaunchEnv = input.agentId === 'claude'
      ? await loadMmdRouteLaunchEnv(
          {
            ...process.env,
            ...(def.env || {}),
            ...configuredAgentEnv,
          },
          model,
        ).catch(() => null)
      : null;
    const env = applyAgentLaunchEnv({
      ...baseEnv,
      ...(mmdRouteLaunchEnv || {}),
    }, executableResolution);
    model = await resolveConnectionTestModelForAgent(
      def,
      model,
      env,
      liveModelScope,
      executableResolution.launchPath,
      deps,
    ) ?? model;
    const auth = await probeAgentAuthStatus(def, executableResolution.launchPath, env);
    if (auth?.status === 'missing') {
      // Preflight probe runs before the smoke spawn: fold what the probe captured
      // into the diagnostics block (the sink is still empty here).
      const probeOverrides = {};
      if (auth.stdoutTail) probeOverrides.stdoutTail = redactSecrets(auth.stdoutTail);
      if (auth.stderrTail) probeOverrides.stderrTail = redactSecrets(auth.stderrTail);
      if (auth.exitCode !== undefined) probeOverrides.exitCode = auth.exitCode;
      if (auth.signal !== undefined) probeOverrides.signal = auth.signal;
      return {
        ok: false,
        kind: 'agent_auth_required',
        latencyMs: Date.now() - start,
        model,
        agentName: def.name,
        detail: auth.message ?? cursorAuthGuidance(),
        diagnostics: buildDiagnostics(probeOverrides),
      };
    }
    const invocation = createCommandInvocation({
      command: executableResolution.launchPath,
      args,
      env,
    });
    // Any failure from here on belongs to the 'spawn' phase.
    phase = 'spawn';
    child = spawn(invocation.command, invocation.args, {
      env,
      stdio: [stdinMode, 'pipe', 'pipe'],
      cwd: tempDir,
      shell: false,
      windowsVerbatimArguments: invocation.windowsVerbatimArguments,
    });
    childExit = new Promise((resolve) => {
      child.once('error', (err) => {
        childClosed = true;
        resolve({ kind: 'spawnError', error: err });
      });
      child.once('close', (code, signal) => {
        childClosed = true;
        resolve({ kind: 'exit', code, signal });
      });
    });

    const { acpSession } = attachAgentStreamHandlers(
      def,
      child,
      SMOKE_PROMPT,
      tempDir,
      model,
      env,
      liveModelScope,
      sendAgentEvent,
      sink.appendRawStdout,
      deps,
    );

    const resultFromChildExit = async (winner) => {
      if (winner.kind === 'spawnError') {
        const latencyMs = Date.now() - start;
        const detail = redactSecrets(winner.error.message);
        const guidance = redactSecrets(
          `${codexExecutableGuidance(
            input.agentId,
            executableResolution.configuredOverridePath,
            executableResolution.pathResolvedPath,
          )}${executableResolution.diagnostic ? ` ${executableResolution.diagnostic}` : ''}`,
        );
        const errnoCode = winner.error.code;
        const isMissing = errnoCode === 'ENOENT';
        console.warn(
          `[test:agent] ${def.name} → spawn_failed: ${detail}${guidance}`,
        );
        return {
          ok: false,
          kind: isMissing ? 'agent_not_installed' : 'agent_spawn_failed',
          latencyMs,
          model,
          agentName: def.name,
          detail: `${detail}${guidance}`,
          diagnostics: buildDiagnostics({
            phase: isMissing ? 'binary_resolution' : 'spawn',
          }),
        };
      }

      // On Windows, short-lived JSON-stream CLIs can deliver close before all stdout.
      await delay(AGENT_STDOUT_DRAIN_MS);
      const latencyMs = Date.now() - start;
      if (input.agentId === 'opencode') {
        const providerDetail = openCodeProviderConnectivityDetail(
          `${sink.getStderrTail()}\n${sink.getRawStdoutTail()}`,
        );
        if (providerDetail) {
          return resultFromProviderConnectivity(providerDetail, {
            code: winner.code,
            signal: winner.signal,
          });
        }
      }
      const buffered = sink.getText().trim();
      const claudeResult = input.agentId === 'claude'
        ? parseClaudeResultFrame(sink.getRawStdout())
        : null;
      const claudeReportedSuccess =
        !!claudeResult &&
        !claudeResult.isError &&
        claudeResult.subtype === 'success';
      const claudeLateExitOne =
        input.agentId === 'claude' &&
        winner.code === 1 &&
        winner.signal === null;
      const parsedClaudeResultText =
        claudeReportedSuccess ? claudeResult.resultText.trim() : '';
      const visibleText = buffered || parsedClaudeResultText;
      // ACP forced shutdown after a clean prompt completion (SIGTERM or code 130)
      // trusts the ACP-level success signal (#1265 / #1286).
      const acpCleanCompletion =
        typeof acpSession?.completedSuccessfully === 'function' &&
        acpSession.completedSuccessfully();
      const acpForcedShutdown =
        acpCleanCompletion &&
        (
          (winner.code === null && winner.signal === 'SIGTERM') ||
          (winner.code === 130 && winner.signal === null)
        );
      const claudeCompletedTurn =
        claudeLateExitOne &&
        claudeReportedSuccess &&
        (
          sink.sawTerminalCompletion() ||
          (
            isTerminalCompletionStopReason(claudeResult.stopReason)
          )
        );
      const exitedCleanly =
        (winner.code === 0 && !winner.signal) || acpForcedShutdown || claudeCompletedTurn;
      if (visibleText) {
        const rawSample = truncateSample(visibleText);
        const exitInfo = { code: winner.code, signal: winner.signal };
        if (rawSample && isLikelyModelErrorText(rawSample)) {
          return resultFromAgentText(visibleText, exitInfo);
        }
        if (exitedCleanly) return resultFromAgentText(visibleText, exitInfo);
      }
      const stderrTail = sink.getStderrTail().trim();
      const rawStdoutTail = sink.getRawStdoutTail().trim();
      if ((input.agentId === 'opencode' || input.agentId === 'mimo') && exitedCleanly && rawStdoutTail) {
        const recoveredText = extractOpenCodeTextFromRawStdout(rawStdoutTail).trim();
        if (recoveredText) {
          return resultFromAgentText(recoveredText, {
            code: winner.code,
            signal: winner.signal,
          });
        }
      }
      // Antigravity print-mode empty-output guard (#4281): fold agy's `--log-file`
      // tail into the classifier input and route to auth / quota guidance.
      if (input.agentId === 'antigravity' && !visibleText) {
        let combinedDetail = `${stderrTail}\n${rawStdoutTail}`;
        if (antigravityLogFilePath) {
          try {
            const logContent = await fsp.readFile(antigravityLogFilePath, 'utf8');
            // Keep the last 8 KB — quota / auth lines land near the tail.
            combinedDetail = `${combinedDetail}\n${logContent.slice(-8192)}`;
          } catch {
            // Missing log file is fine — fall through to the clean-exit auth fallback.
          }
        }
        const antigravityAuth = classifyAgentAuthFailure('antigravity', combinedDetail);
        const serviceFailure = classifyAgentServiceFailure(combinedDetail);
        // A silent clean agy exit almost always means missing OAuth.
        const isAuth =
          antigravityAuth?.status === 'missing' ||
          serviceFailure === 'AGENT_AUTH_REQUIRED' ||
          (!antigravityAuth && !serviceFailure && exitedCleanly);
        if (isAuth) {
          console.warn(
            `[test:agent] ${def.name} → auth_required (silent exit ${winner.code ?? 'null'})`,
          );
          return {
            ok: false,
            kind: 'agent_auth_required',
            latencyMs,
            model,
            agentName: def.name,
            detail: antigravityAuth?.message ?? antigravityAuthGuidance(),
            diagnostics: buildDiagnostics({
              phase: 'connection_smoke_test',
              exitCode: winner.code,
              signal: winner.signal,
            }),
          };
        }
        if (serviceFailure === 'RATE_LIMITED') {
          console.warn(
            `[test:agent] ${def.name} → rate_limited (silent exit ${winner.code ?? 'null'})`,
          );
          return {
            ok: false,
            kind: 'rate_limited',
            latencyMs,
            model,
            agentName: def.name,
            detail: antigravityQuotaGuidance(),
            diagnostics: buildDiagnostics({
              phase: 'connection_smoke_test',
              exitCode: winner.code,
              signal: winner.signal,
            }),
          };
        }
        // UPSTREAM_UNAVAILABLE or a non-clean exit falls through to the generic path.
      }
      const acpFatal = Boolean(acpSession?.hasFatalError?.());
      const rawDetail = [
        winner.code != null ? `exit ${winner.code}` : null,
        winner.signal ? `signal ${winner.signal}` : null,
        stderrTail ? `stderr: ${stderrTail.slice(-200)}` : null,
        rawStdoutTail || buffered
          ? `stdout: ${(rawStdoutTail || buffered).slice(-200)}`
          : null,
      ]
        .filter(Boolean)
        .join(' · ');
      if (input.agentId === 'opencode') {
        const outdatedCliDetail = openCodeOutdatedCliDetail(rawDetail);
        if (outdatedCliDetail) {
          console.warn(
            `[test:agent] ${def.name} → outdated_cli: ${redactSecrets(rawDetail)}`,
          );
          return {
            ok: false,
            kind: 'agent_spawn_failed',
            latencyMs,
            model,
            agentName: def.name,
            detail: outdatedCliDetail,
            diagnostics: buildDiagnostics({
              phase: 'spawn',
              exitCode: winner.code,
              signal: winner.signal,
            }),
          };
        }
      }
      const auth = classifyAgentAuthFailure(input.agentId, rawDetail);
      if (auth?.status === 'missing') {
        console.warn(`[test:agent] ${def.name} → auth_required: ${redactSecrets(rawDetail)}`);
        return {
          ok: false,
          kind: 'agent_auth_required',
          latencyMs,
          model,
          agentName: def.name,
          detail: auth.message ?? cursorAuthGuidance(),
          diagnostics: buildDiagnostics({
            phase: 'connection_smoke_test',
            exitCode: winner.code,
            signal: winner.signal,
          }),
        };
      }
      const claudeDiagnostic = deps.diagnoseClaudeCliFailure({
        agentId: input.agentId,
        exitCode: winner.code,
        signal: winner.signal,
        stderrTail,
        stdoutTail: sink.getRawStdout() || rawStdoutTail || visibleText,
        env,
        resolvedBin: executableResolution.selectedPath,
      });
      if (claudeDiagnostic) {
        console.warn(
          `[test:agent] ${def.name} → claude_diagnostic: ${claudeDiagnostic.detail}`,
        );
        return {
          ok: false,
          kind: 'agent_spawn_failed',
          latencyMs,
          model,
          agentName: def.name,
          detail: claudeDiagnostic.detail,
          diagnostics: buildDiagnostics({
            phase: 'spawn',
            exitCode: winner.code,
            signal: winner.signal,
          }),
        };
      }
      const detail = redactSecrets(
        rawDetail,
      );
      const guidance = redactSecrets(
        `${codexExecutableGuidance(
          input.agentId,
          executableResolution.configuredOverridePath,
          executableResolution.pathResolvedPath,
        )}${executableResolution.diagnostic ? ` ${executableResolution.diagnostic}` : ''}`,
      );
      const label = buffered ? 'exit_failed' : 'no_text';
      console.warn(
        `[test:agent] ${def.name} → ${label} (${detail || 'no detail'}${guidance})`,
      );
      return {
        ok: false,
        kind: acpFatal || !exitedCleanly ? 'agent_spawn_failed' : 'unknown',
        latencyMs,
        model,
        agentName: def.name,
        detail:
          `${detail || 'Agent exited without producing assistant text'}${guidance}`,
        diagnostics: buildDiagnostics({
          phase: buffered ? 'output_parse' : 'spawn',
          exitCode: winner.code,
          signal: winner.signal,
        }),
      };
    };

    if (
      def.promptViaStdin &&
      child.stdin &&
      def.streamFormat !== 'pi-rpc' &&
      def.streamFormat !== 'dsh-profile-jsonl'
    ) {
      child.stdin.on('error', (err) => {
        if (err.code !== 'EPIPE') {
          sink.send('error', {
            message: `stdin: ${err.message}`,
          });
        }
      });
      child.stdin.end(formatPromptForAgentStdin(def, SMOKE_PROMPT), 'utf8');
    }
    const cancellationPromise = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ kind: 'timeout' }), agentTimeoutMs());
      abortHandler = () => resolve({ kind: 'aborted' });
      if (input.signal?.aborted) {
        abortHandler();
      } else {
        input.signal?.addEventListener('abort', abortHandler, { once: true });
      }
    });
    const streamError = sink.streamError.then((error) => ({
      kind: 'streamError',
      error,
    }));

    const winner = await Promise.race([
      sink.result,
      childExit,
      cancellationPromise,
      providerConnectivity,
    ]);

    if (winner.kind === 'text') {
      const completion = await Promise.race([
        streamError,
        childExit,
        cancellationPromise,
        providerConnectivity,
      ]);
      if (completion.kind === 'streamError') {
        return resultFromStreamError(completion.error);
      }
      if (completion.kind === 'providerConnectivity') {
        return resultFromProviderConnectivity(completion.detail);
      }
      if (completion.kind === 'timeout' || completion.kind === 'aborted') {
        return resultFromCancellation(completion.kind);
      }
      return await resultFromChildExit(completion);
    }
    if (winner.kind === 'streamError') {
      return resultFromStreamError(winner.error);
    }
    if (winner.kind === 'providerConnectivity') {
      return resultFromProviderConnectivity(winner.detail);
    }
    if (winner.kind === 'timeout' || winner.kind === 'aborted') {
      return resultFromCancellation(winner.kind);
    }
    return await resultFromChildExit(winner);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    // Outer catch: stamp the phase observed when the failure happened.
    return {
      ok: false,
      kind: 'agent_spawn_failed',
      latencyMs: Date.now() - start,
      model,
      agentName: def.name,
      detail: redactSecrets(detail),
      diagnostics: buildDiagnostics(),
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (abortHandler) {
      input.signal?.removeEventListener('abort', abortHandler);
    }
    sink.dispose();
    if (child && !childClosed) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Already gone — nothing to do.
      }
      const closedAfterTerm = childExit
        ? await Promise.race([
            childExit.then(() => true),
            delay(AGENT_KILL_GRACE_MS).then(() => false),
          ])
        : false;
      if (!closedAfterTerm && !childClosed) {
        try {
          child.kill('SIGKILL');
        } catch {
          // Already gone — nothing to do.
        }
        if (childExit) {
          await Promise.race([
            childExit.catch(() => null),
            delay(AGENT_KILL_GRACE_MS),
          ]);
        }
      }
    }
    await fsp
      .rm(tempDir, { recursive: true, force: true })
      .catch(() => {
        // Best-effort cleanup; the OS reaps /tmp eventually.
      });
    await promptFile?.cleanup().catch(() => {
      // Best-effort cleanup; the OS reaps /tmp eventually.
    });
  }
}

// porta de apps/daemon/src/connectionTest.ts:3149
// Infra Koema: `deps` (opcional) injeta os módulos de outras linhas ainda não portados.
export async function testAgentConnection(input, deps = {}) {
  const resolvedDeps = { ...DEFAULT_DEPS, ...deps };
  const primaryResult = await testAgentConnectionInternal(input, resolvedDeps);
  const validatedPrefs = validateAgentCliEnv(input.agentCliEnv);
  const configuredCodexBin = validatedPrefs?.codex?.CODEX_BIN?.trim() || '';
  const configuredAgentEnv = agentCliEnvForAgent(validatedPrefs, input.agentId);
  const def = getAgentDef(input.agentId);
  const executableResolution = def
    ? resolveAgentLaunch(def, configuredAgentEnv)
    : {
        configuredOverridePath: null,
        pathResolvedPath: null,
        selectedPath: null,
        launchPath: null,
        launchKind: 'selected',
        childPathPrepend: [],
        diagnostic: null,
      };
  if (
    input.agentId === 'codex' &&
    primaryResult.ok &&
    configuredCodexBin
  ) {
    if (executableResolution.configuredOverridePath) {
      return {
        ...primaryResult,
        configuredExecutablePath: executableResolution.configuredOverridePath,
        usedExecutablePath: executableResolution.launchPath ?? executableResolution.configuredOverridePath,
        usedExecutableSource: 'configured',
        ...(executableResolution.pathResolvedPath
          ? { detectedExecutablePath: executableResolution.pathResolvedPath }
          : {}),
        detail: redactSecrets(
          codexConfiguredPathSuccessDetail(
            executableResolution.configuredOverridePath,
          ),
        ),
      };
    }
    if (executableResolution.pathResolvedPath) {
      return {
        ...primaryResult,
        configuredExecutablePath: configuredCodexBin,
        detectedExecutablePath: executableResolution.pathResolvedPath,
        usedExecutablePath: executableResolution.launchPath ?? executableResolution.pathResolvedPath,
        usedExecutableSource: 'fallback_invalid',
        detail: redactSecrets(
          codexInvalidConfiguredPathFallbackDetail(
            configuredCodexBin,
            executableResolution.pathResolvedPath,
          ),
        ),
      };
    }
  }
  if (
    input.agentId !== 'codex' ||
    primaryResult.ok ||
    !new Set(['agent_spawn_failed', 'agent_not_installed', 'unknown']).has(primaryResult.kind) ||
    !executableResolution.configuredOverridePath ||
    !executableResolution.pathResolvedPath ||
    executableResolution.configuredOverridePath === executableResolution.pathResolvedPath
  ) {
    return primaryResult;
  }
  const fallbackResult = await testAgentConnectionInternal(
    {
      ...input,
      agentCliEnv: stripCodexBinOverride(validatedPrefs),
    },
    resolvedDeps,
  );
  if (!fallbackResult.ok) {
    return primaryResult;
  }
  return {
    ...fallbackResult,
    configuredExecutablePath: executableResolution.configuredOverridePath,
    detectedExecutablePath: executableResolution.pathResolvedPath,
    usedExecutablePath: executableResolution.launchPath ?? executableResolution.pathResolvedPath,
    usedExecutableSource: 'fallback_failed',
    detail: redactSecrets(
      codexExecutableFallbackSuccessDetail(
        executableResolution.configuredOverridePath,
        executableResolution.pathResolvedPath,
      ),
    ),
  };
}
