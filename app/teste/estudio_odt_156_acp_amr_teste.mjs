// Porta de apps/daemon/tests/amr-acp-integration.test.ts (Open Design @ac476788b, Apache-2.0).
// Testes do OD portados: mesmos casos, entradas e expectativas; vitest -> node:test via fixtures/od_vitest_compat.mjs.
/**
 * Integration coverage for the AMR (vela) ACP runtime def.
 *
 * Spawns the fake vela stub at tests/fixtures/fake-vela.mjs (which speaks
 * just enough ACP JSON-RPC to drive one turn) and verifies the daemon's
 * `attachAcpSession` + `detectAcpModels` can walk through initialize →
 * session/new → session/set_model → session/prompt without hand-stubbing
 * the child stream.
 *
 * The runtime def itself (apps/daemon/src/runtimes/defs/amr.ts) is a pure
 * data record, so this test also pins the contract the def declares:
 *   - id, bin, streamFormat are stable for downstream consumers
 *   - buildArgs() emits the vela invocation shape the docs describe
 *   - AMR authoritative models come from `vela model list --format json`, not stale static ids.
 */

import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from './fixtures/od_vitest_compat.mjs';

import { attachAcpSession, detectAcpModels } from '../servidor/estudio/runtimes/protocolos/acp.mjs';
import { acpTelemetryToolCallId } from '../servidor/estudio/runtimes/protocolos/acp/updates.mjs';
import { DEFAULT_AMR_RECHARGE_URL,
  classifyAmrAccountFailure,
} from '../servidor/estudio/nucleo/vela-errors.mjs';
import { runFakeVela } from './fixtures/fake_vela_em_memoria.mjs';
import { executarModuloEmMemoria, executarScriptEmMemoria } from './fixtures/od_processo_em_memoria.mjs';
// As describes `AMR runtime def` e `AMR model loading cache` deste arquivo do OD exercitam
// defs/amr.ts, amr-model-cache.ts, models.ts e registry.ts: foram portadas na linha OD149, em
// teste/estudio_odt_149_amr_teste.mjs.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE_VELA = path.join(HERE, 'fixtures', 'fake-vela.mjs');

// Infra Koema: o OD sobe o fake vela / o script como processo real; aqui o mesmo código roda em
// memória (fixtures/od_processo_em_memoria.mjs) porque teste da Koema não sobe processo.
function spawnFakeVela(env = {}) {
  return executarModuloEmMemoria(runFakeVela, { env: { ...process.env, ...env } });
}

function spawnFixtureScript(source) {
  return executarScriptEmMemoria(source, { env: process.env });
}

// Mesmo papel do `spawn` que detectAcpModels usa no OD, mas devolvendo o filho em memória.
function spawnEmMemoria(bin, args, options) {
  if (bin === process.execPath && args[0] === FAKE_VELA) {
    return executarModuloEmMemoria(runFakeVela, { env: options?.env ?? {}, argv: args.slice(1) });
  }
  throw new Error(`spawn inesperado em teste: ${bin} ${args.join(' ')}`);
}

function spawnAcpUpdateFixture(updates, usage = {}) {
  return spawnFixtureScript(`
    const updates = ${JSON.stringify(updates)};
    const usage = ${JSON.stringify(usage)};
    function write(obj) { process.stdout.write(JSON.stringify(obj) + '\\n'); }
    process.stdin.setEncoding('utf8');
    let buffer = '';
    process.stdin.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\\n');
      buffer = lines.pop() || '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          write({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
        } else if (msg.method === 'session/new') {
          write({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 's1', models: { currentModelId: null, availableModels: [] } } });
        } else if (msg.method === 'session/set_model' || msg.method === 'session/set_config_option') {
          write({ jsonrpc: '2.0', id: msg.id, result: {} });
        } else if (msg.method === 'session/prompt') {
          for (const update of updates) {
            write({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1', update } });
          }
          write({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn', usage } });
        } else if (msg.method === 'session/cancel') {
          write({ jsonrpc: '2.0', id: msg.id, result: {} });
        }
      }
    });
    process.stdin.on('end', () => process.exit(0));
  `);
}

function spawnAcpStderrRetryFixture(stderrChunks) {
  return spawnFixtureScript(`
    const stderrChunks = ${JSON.stringify(
      typeof stderrChunks === 'string' ? [stderrChunks] : stderrChunks,
    )};
    function write(obj) { process.stdout.write(JSON.stringify(obj) + '\\n'); }
    process.stdin.setEncoding('utf8');
    let buffer = '';
    process.stdin.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\\n');
      buffer = lines.pop() || '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          write({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
        } else if (msg.method === 'session/new') {
          write({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 's1', models: { currentModelId: null, availableModels: [] } } });
        } else if (msg.method === 'session/set_model' || msg.method === 'session/set_config_option') {
          write({ jsonrpc: '2.0', id: msg.id, result: {} });
        } else if (msg.method === 'session/prompt') {
          stderrChunks.forEach((stderrChunk, index) => {
            setTimeout(() => {
              process.stderr.write(stderrChunk);
              if (index === stderrChunks.length - 1) {
                process.stderr.write('\\n');
                setTimeout(() => process.exit(0), 25);
              }
            }, index * 5);
          });
        } else if (msg.method === 'session/cancel') {
          write({ jsonrpc: '2.0', id: msg.id, result: {} });
        }
      }
    });
    process.stdin.on('end', () => process.exit(0));
  `);
}

async function waitForExit(child) {
  if (child.exitCode !== null) return;
  await new Promise((resolve) => {
    child.once('close', () => resolve());
    child.once('exit', () => resolve());
  });
}

describe('AMR ACP transport — end-to-end against fake vela stub', () => {
  it('drives a complete turn: initialize → session/new → session/set_model → session/prompt', async () => {
    const child = spawnFakeVela({
      FAKE_VELA_TEXT: 'Hello from AMR.',
      FAKE_VELA_THOUGHT: 'thinking-chunk',
    });
    const events = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        // Pass a real model id so attachAcpSession sends session/set_model
        // before session/prompt, matching the real vela contract the AMR
        // runtime def encodes.
        model: 'deepseek-v3.2',
        mcpServers: [],
        send: (event, payload) => {
          events.push({ event, payload });
        },
      });

      // attachAcpSession owns the stdin lifecycle: it sends initialize on
      // construction and ends stdin after session/prompt completes. We just
      // wait for the child to exit on its own.
      await waitForExit(child);
      expect(session.hasFatalError()).toBe(false);
      expect(session.completedSuccessfully()).toBe(true);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const textDeltas = events
      .filter((e) => {
        const payload = e.payload ;
        return e.event === 'agent' && payload.type === 'text_delta';
      })
      .map((e) => (e.payload ).delta);

    expect(textDeltas.join('')).toBe('Hello from AMR.');

    const thinkingDeltas = events
      .filter((e) => {
        const payload = e.payload ;
        return e.event === 'agent' && payload.type === 'thinking_delta';
      })
      .map((e) => (e.payload ).delta);
    expect(thinkingDeltas.join('')).toBe('thinking-chunk');
  });

  it('resumes a prior session via session/load and captures the durable handle', async () => {
    const child = spawnFakeVela({ FAKE_VELA_TEXT: 'Resumed.' });
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'continue',
        cwd: process.cwd(),
        model: 'deepseek-v3.2',
        // A stored durable handle drives session/load instead of session/new.
        resumeSessionId: 'oc-prev-handle',
        mcpServers: [],
        send: () => {},
      });
      await waitForExit(child);
      expect(session.hasFatalError()).toBe(false);
      expect(session.completedSuccessfully()).toBe(true);
      // The fake echoes the requested handle back as the durable id; the daemon
      // would persist this to resume again next turn.
      expect(session.getDurableSessionId()).toBe('oc-prev-handle');
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }
  });

  it('surfaces resume_failed (no completion) when the resumed session is gone', async () => {
    const child = spawnFakeVela({ FAKE_VELA_RESUME_FAILED: '1' });
    const events = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'continue',
        cwd: process.cwd(),
        model: 'deepseek-v3.2',
        resumeSessionId: 'oc-gone',
        mcpServers: [],
        send: (event, payload) => events.push({ event, payload }),
      });
      await waitForExit(child);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }
    // The structured resume_failed marker reaches the host (the daemon matches
    // it on stdout to clear the stale handle and reseed). It must never look
    // like a successful turn.
    expect(JSON.stringify(events)).toContain('resume_failed');
  });

  it('regression: stub mirrors real vela by rejecting session/prompt before session/set_model', async () => {
    const child = spawnFakeVela({ FAKE_VELA_TEXT: 'unused' });
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        // model === 'default' triggers the daemon to skip session/set_model.
        // Against a vela-faithful stub that should surface as a fatal error,
        // not a silent success — otherwise this same call path would also
        // silently fail against a real vela in production.
        model: 'default',
        mcpServers: [],
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(session.hasFatalError()).toBe(true);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    expect(errors.length).toBeGreaterThan(0);
    const message = String(
      (errors[0]?.payload )?.message ?? '',
    );
    expect(message.toLowerCase()).toContain('session/set_model');
  });

  it('detectAcpModels surfaces availableModels from the vela ACP session/new response', async () => {
    const result = await detectAcpModels({
      bin: process.execPath,
      args: [FAKE_VELA],
      env: process.env,
      timeoutMs: 10_000,
      spawnProcess: spawnEmMemoria,
      defaultModelOption: { id: 'deepseek-v3.2', label: 'deepseek-v3.2 (default)' },
    });
    const ids = (result || []).map((m) => m.id);
    expect(ids).toContain('deepseek-v3.2');
    expect(ids).toContain('openai/gpt-5.4-mini');
    expect(ids).toContain('anthropic/claude-3.7-sonnet');
  });

  it('surfaces session/new JSON-RPC errors as fatal daemon events', async () => {
    const child = spawnFakeVela({
      FAKE_VELA_SESSION_NEW_ERROR: 'forced session/new failure',
    });
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'deepseek-v3.2',
        mcpServers: [],
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const message = String(
      (errors[0]?.payload )?.message ?? '',
    );
    expect(message).toContain('forced session/new failure');
  });

  it('surfaces unrecoverable session/set_model failures as fatal daemon events', async () => {
    const child = spawnFakeVela({
      FAKE_VELA_SET_MODEL_ERROR: 'forced session/set_model failure',
    });
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'deepseek-v3.2',
        mcpServers: [],
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const message = String(
      (errors[0]?.payload )?.message ?? '',
    );
    expect(message).toContain('forced session/set_model failure');
  });

  it('surfaces session/prompt JSON-RPC errors as fatal daemon events', async () => {
    const child = spawnFakeVela({
      FAKE_VELA_PROMPT_ERROR: 'forced session/prompt failure',
    });
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'deepseek-v3.2',
        mcpServers: [],
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const message = String(
      (errors[0]?.payload )?.message ?? '',
    );
    expect(message).toContain('forced session/prompt failure');
  });

  it('maps ACP model-not-found prompt errors to AMR_MODEL_UNAVAILABLE', async () => {
    const child = spawnFakeVela({
      FAKE_VELA_PROMPT_ERROR: 'Model not found: vela/gpt-5.4-mini.',
    });
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'gpt-5.4-mini',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const payload = errors[0]?.payload ;
    expect(String(payload?.message ?? '')).toContain('Model not found');
    expect(payload?.error?.code).toBe('AMR_MODEL_UNAVAILABLE');
  });

  it('keeps ACP insufficient-balance prompt errors classifiable as AMR recharge failures', async () => {
    const child = spawnFakeVela({
      FAKE_VELA_PROMPT_ERROR:
        'HTTP 429: {"error":{"code":"insufficient_balance","message":"insufficient wallet balance"}}',
    });
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'claude-opus-4-6',
        mcpServers: [],
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const message = String(
      (errors[0]?.payload )?.message ?? '',
    );
    expect(message).toContain('insufficient_balance');
    expect(classifyAmrAccountFailure(message)).toMatchObject({
      code: 'AMR_INSUFFICIENT_BALANCE',
      action: 'recharge',
      actionUrl: DEFAULT_AMR_RECHARGE_URL,
    });
  });

  it('promotes ACP retry status insufficient-balance updates to AMR recharge failures', async () => {
    const child = spawnAcpUpdateFixture([
      {
        sessionUpdate: 'status',
        type: 'retry',
        status: 'retry',
        message: '[code=insufficient_balance] insufficient wallet balance',
      },
    ]);
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'claude-opus-4-6',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const payload = errors[0]?.payload ;
    expect(payload?.error?.code).toBe('AMR_INSUFFICIENT_BALANCE');
    expect(payload?.error?.retryable).toBe(false);
    expect(payload?.error?.details).toMatchObject({
      kind: 'amr_account',
      action: 'recharge',
      actionUrl: DEFAULT_AMR_RECHARGE_URL,
    });
    expect(String(payload?.message ?? '')).toContain('AMR Cloud reported insufficient balance');
  });

  it('promotes structured manual-topup recovery retry updates to AMR recharge failures', async () => {
    const child = spawnAcpUpdateFixture([
      {
        sessionUpdate: 'status',
        type: 'retry',
        status: 'retry',
        recovery: {
          status: 'waiting_payment',
          manualTopupRequired: true,
          pauseReason: 'insufficient_balance',
          error: {
            code: 'insufficient_balance',
            message: 'insufficient wallet balance',
          },
        },
      },
    ]);
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'claude-opus-4-6',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const payload = errors[0]?.payload ;
    expect(payload?.error?.code).toBe('AMR_INSUFFICIENT_BALANCE');
    expect(payload?.error?.retryable).toBe(false);
    expect(payload?.error?.details).toMatchObject({
      kind: 'amr_account',
      action: 'recharge',
      actionUrl: DEFAULT_AMR_RECHARGE_URL,
      promoted_by: 'open_design_acp_retry_status',
    });
    expect(String(payload?.message ?? '')).toContain('AMR Cloud reported insufficient balance');
  });

  it('promotes OpenCode stderr retry status insufficient-balance logs to AMR recharge failures', async () => {
    const child = spawnAcpStderrRetryFixture(
      'opencode_event_stream_failure: phase=event_stream session=ses_123 error="{\\"id\\":\\"evt_123'
        + '\\",\\"properties\\":{\\"sessionID\\":\\"ses_123\\",\\"status\\":{\\"attempt\\":1,\\"message\\":\\"[code'
        + '=insufficient_balance] insufficient wallet balance\\",\\"next\\":1782915664490,\\"type\\":\\"ret'
        + 'ry\\"}},\\"type\\":\\"session.status\\"}"',
    );
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'claude-opus-4-6',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const payload = errors[0]?.payload ;
    expect(payload?.error?.code).toBe('AMR_INSUFFICIENT_BALANCE');
    expect(payload?.error?.retryable).toBe(false);
    expect(payload?.error?.details).toMatchObject({
      kind: 'amr_account',
      action: 'recharge',
      actionUrl: DEFAULT_AMR_RECHARGE_URL,
      promoted_by: 'open_design_acp_stderr_retry_status',
    });
    expect(String(payload?.message ?? '')).toContain('AMR Cloud reported insufficient balance');
  });

  it('promotes OpenCode stderr retry status when the balance log is split across chunks', async () => {
    const child = spawnAcpStderrRetryFixture([
      'opencode_event_stream_failure: phase=event_stream session=ses_123 error="{\\"id\\":\\"evt_123'
        + '\\",\\"properties\\":{\\"sessionID\\":\\"ses_123\\",\\"status\\":{\\"attempt\\":1,\\"message\\":\\"[code'
        + '=',
      'insufficient_balance] insufficient wallet balance\\",\\"next\\":1782915664490,\\"type\\":\\"retry\\"}},\\"type\\":\\"session.status\\"}"',
    ]);
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'claude-opus-4-6',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const payload = errors[0]?.payload ;
    expect(payload?.error?.code).toBe('AMR_INSUFFICIENT_BALANCE');
    expect(payload?.error?.retryable).toBe(false);
    expect(payload?.error?.details).toMatchObject({
      kind: 'amr_account',
      action: 'recharge',
      actionUrl: DEFAULT_AMR_RECHARGE_URL,
      promoted_by: 'open_design_acp_stderr_retry_status',
    });
  });

  it('allows non-AMR ACP completions that produce no assistant text', async () => {
    const child = spawnFakeVela({ FAKE_VELA_TEXT: '' });
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'glm-5',
        mcpServers: [],
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(false);
      expect(session.completedSuccessfully()).toBe(true);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    expect(errors).toHaveLength(0);
  });

  it('maps AMR empty-text completions to AMR_MODEL_UNAVAILABLE', async () => {
    const child = spawnAcpUpdateFixture([], {
      inputTokens: 12,
      outputTokens: 0,
      totalTokens: 12,
    });
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'glm-5',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const payload = errors[0]?.payload ;
    const message = String(
      payload?.message ?? '',
    );
    expect(message).toContain('without producing any assistant text');
    expect(payload?.error?.code).toBe('AMR_MODEL_UNAVAILABLE');
  });

  it('fails AMR turns that report activity but produce no visible text or concrete tool event', async () => {
    const child = spawnAcpUpdateFixture(
      [
        {
          sessionUpdate: 'tool_call',
          toolCallId: 'call_1',
          title: 'Thinking',
          status: 'pending',
        },
        {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'call_1',
          title: 'Thinking',
          status: 'completed',
        },
      ],
      { inputTokens: 75_734, outputTokens: 5_071, totalTokens: 80_805 },
    );
    const errors = [];
    const agentEvents = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Generate a test',
        cwd: process.cwd(),
        model: 'step-3.7-flash',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
          if (event === 'agent') agentEvents.push(payload);
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const payload = errors[0]?.payload ;
    expect(String(payload?.message ?? '')).toContain('did not produce visible assistant text');
    expect(payload?.error?.code).toBe('AGENT_EXECUTION_FAILED');
    expect(payload?.error?.retryable).toBe(true);
    expect(payload?.error?.details).toMatchObject({
      kind: 'acp_no_visible_output',
      output_tokens: 5_071,
      raw_tool_update_seen: true,
    });
    expect(agentEvents).toContainEqual(
      expect.objectContaining({
        type: 'diagnostic',
        name: 'acp_raw_event_shape',
        shape: expect.objectContaining({
          sessionUpdate: 'tool_call',
          hasToolCallId: true,
          titlePresent: true,
        }),
      }),
    );
    expect(agentEvents).not.toContainEqual(expect.objectContaining({ type: 'tool_use' }));
  });

  it('fails AMR turns when think-only tool completes via status-only frame (no title)', async () => {
    // Sticky thinkOnly: pending title "Thinking" then terminal status-only must
    // not emit tool_use and must still take the no-visible-output failure path.
    const child = spawnAcpUpdateFixture(
      [
        {
          sessionUpdate: 'tool_call',
          toolCallId: 'call_think',
          title: 'Thinking',
          status: 'pending',
        },
        {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'call_think',
          status: 'completed',
        },
      ],
      { inputTokens: 10, outputTokens: 100, totalTokens: 110 },
    );
    const errors = [];
    const agentEvents = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Generate a test',
        cwd: process.cwd(),
        model: 'step-3.7-flash',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
          if (event === 'agent') agentEvents.push(payload);
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const payload = errors[0]?.payload ;
    expect(String(payload?.message ?? '')).toContain('did not produce visible assistant text');
    expect(payload?.error?.code).toBe('AGENT_EXECUTION_FAILED');
    expect(payload?.error?.retryable).toBe(true);
    expect(agentEvents).not.toContainEqual(expect.objectContaining({ type: 'tool_use' }));
    expect(agentEvents).not.toContainEqual(expect.objectContaining({ type: 'tool_result' }));
  });

  it('accepts ACP message chunks that carry text outside content.text', async () => {
    const child = spawnAcpUpdateFixture([
      {
        sessionUpdate: 'agent_message_chunk',
        content: [{ type: 'text', text: 'Hello ' }],
      },
      {
        sessionUpdate: 'agent_message_chunk',
        delta: 'world',
      },
    ], { inputTokens: 1, outputTokens: 2, totalTokens: 3 });
    const text = [];
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'step-3.7-flash',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'error') errors.push(payload);
          if (
            event === 'agent' &&
            typeof (payload ).delta === 'string' &&
            (payload ).type === 'text_delta'
          ) {
            text.push((payload ).delta);
          }
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(false);
      expect(session.completedSuccessfully()).toBe(true);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    expect(errors).toHaveLength(0);
    expect(text.join('')).toBe('Hello world');
  });

  it('records suppressed artifact echo after an ACP artifact write without claiming visible streaming', async () => {
    const child = spawnAcpUpdateFixture([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'write_1',
        title: 'Write index.html',
        status: 'pending',
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'write_1',
        title: 'Write index.html',
        status: 'completed',
        locations: [{ path: 'index.html' }],
      },
      {
        sessionUpdate: 'agent_message_chunk',
        content: {
          type: 'text',
          text: '<artifact identifier="page" type="text/html"><!doctype html><html></html></artifact>',
        },
      },
    ], { inputTokens: 1, outputTokens: 50, totalTokens: 51 });
    const agentEvents = [];
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Build a page',
        cwd: process.cwd(),
        model: 'step-3.7-flash',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'agent') agentEvents.push(payload);
          if (event === 'error') errors.push(payload);
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(false);
      expect(session.completedSuccessfully()).toBe(true);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    expect(errors).toHaveLength(0);
    expect(agentEvents).toContainEqual(
      expect.objectContaining({
        type: 'tool_use',
        id: acpTelemetryToolCallId('write_1'),
        name: 'Write',
        input: { file_path: 'index.html' },
      }),
    );
    expect(agentEvents).toContainEqual(
      expect.objectContaining({
        type: 'diagnostic',
        name: 'acp_artifact_text_suppression',
        reason: 'artifact_echo',
        suppressedChars: expect.any(Number),
        openedBlocks: 1,
        closedBlocks: 1,
      }),
    );
    expect(agentEvents).toContainEqual(
      expect.objectContaining({
        type: 'diagnostic',
        name: 'unexpected_text_artifact_in_filesystem_run',
        suppressedChars: expect.any(Number),
        openedBlocks: 1,
        closedBlocks: 1,
      }),
    );
    expect(agentEvents).toContainEqual(
      expect.objectContaining({
        type: 'diagnostic',
        name: 'acp_artifact_text_suppression_summary',
        suppressedChars: expect.any(Number),
        openedBlocks: 1,
        closedBlocks: 1,
      }),
    );
    expect(agentEvents).not.toContainEqual(expect.objectContaining({ type: 'text_delta' }));
    expect(agentEvents).not.toContainEqual(
      expect.objectContaining({ type: 'status', label: 'streaming' }),
    );
  });

  it('suppresses XML tool-call text that AMR emits as an assistant message chunk', async () => {
    const child = spawnAcpUpdateFixture([
      {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: '<od-card type="task-brief">ok</od-card>' },
      },
      {
        sessionUpdate: 'agent_message_chunk',
        content: {
          type: 'text',
          text: '<edit>\n<parameter=filePath>/tmp/index.html</parameter>\n',
        },
      },
      {
        sessionUpdate: 'agent_message_chunk',
        content: {
          type: 'text',
          text: '<parameter=newString><section>new</section></parameter>\n',
        },
      },
      {
        sessionUpdate: 'agent_message_chunk',
        content: {
          type: 'text',
          text: '<parameter=oldString><section>old</section></parameter>\n</function>\n</tool_call>',
        },
      },
    ], { inputTokens: 1, outputTokens: 50, totalTokens: 51 });
    const agentEvents = [];
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Edit a page',
        cwd: process.cwd(),
        model: 'step-3.7-flash',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => {
          if (event === 'agent') agentEvents.push(payload);
          if (event === 'error') errors.push(payload);
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(false);
      expect(session.completedSuccessfully()).toBe(true);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    expect(errors).toHaveLength(0);
    const visibleText = agentEvents
      .filter((event) =>
        typeof event === 'object' &&
        event !== null &&
        (event ).type === 'text_delta' &&
        typeof (event ).delta === 'string',
      )
      .map((event) => event.delta)
      .join('');
    expect(visibleText).toBe('<od-card type="task-brief">ok</od-card>');
    expect(visibleText).not.toContain('<edit>');
    expect(visibleText).not.toContain('<parameter=');
    expect(agentEvents).toContainEqual(
      expect.objectContaining({
        type: 'diagnostic',
        name: 'acp_tool_call_text_suppression',
        reason: 'tool_call_xml',
        suppressedChars: expect.any(Number),
        openedBlocks: 1,
        closedBlocks: 1,
      }),
    );
    expect(agentEvents).toContainEqual(
      expect.objectContaining({
        type: 'diagnostic',
        name: 'acp_tool_call_text_suppression_summary',
        suppressedChars: expect.any(Number),
        openedBlocks: 1,
        closedBlocks: 1,
      }),
    );
  });

  it('surfaces an actionable error when the ACP child exits before initialize completes', async () => {
    const child = spawnFixtureScript(
      "process.stdout.write('not-json\\n'); setTimeout(() => process.exit(0), 20);",
    );
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'deepseek-v3.2',
        mcpServers: [],
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const message = String(
      (errors[0]?.payload )?.message ?? '',
    );
    expect(message).toContain('ACP session exited before completion');
  });

  it('times out silent ACP children instead of hanging forever', async () => {
    const child = spawnFixtureScript(
      'setTimeout(() => process.exit(0), 200);',
    );
    const errors = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Say hello',
        cwd: process.cwd(),
        model: 'deepseek-v3.2',
        mcpServers: [],
        stageTimeoutMs: 25,
        send: (event, payload) => {
          if (event === 'error') errors.push({ event, payload });
        },
      });

      await waitForExit(child);
      expect(session.hasFatalError()).toBe(true);
      expect(session.completedSuccessfully()).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const message = String(
      (errors[0]?.payload )?.message ?? '',
    );
    expect(message).toContain('timed out');
  });
});
