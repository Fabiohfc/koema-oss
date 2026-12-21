// OD149 · AGENT_DEFS e catálogo AMR.
// Porta das describes `AMR runtime def` e `AMR model loading cache` de
// apps/daemon/tests/amr-acp-integration.test.ts (Open Design @ac476788b, Apache-2.0), que exercitam
// runtimes/defs/amr.ts, amr-model-cache.ts, models.ts e registry.ts. Mesmos casos, entradas e
// expectativas; vitest -> node:test via fixtures/od_vitest_compat.mjs. As demais describes do
// arquivo (transporte ACP) estão em estudio_odt_156_acp_amr_teste.mjs (linha OD156).
//
// Infra Koema: o OD executa `fake-vela.mjs` (e o wrapper de retry gravado em disco) como processo
// real via execFile; aqui o mesmo código roda em memória por um execFile falso injetado em
// fetchModels/fetchVelaPresetModels (terceiro argumento), porque teste da Koema não sobe processo.
import * as fs from 'node:fs';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from './fixtures/od_vitest_compat.mjs';

import { attachAcpSession } from '../servidor/estudio/runtimes/protocolos/acp.mjs';
import { getAgentDef } from '../servidor/estudio/runtimes/index.mjs';
import {
  amrAgentDef,
  fetchVelaPresetModels,
  normalizeVelaModelId,
  parseVelaModelJson,
  parseVelaModels,
} from '../servidor/estudio/runtimes/amr.mjs';
import { AmrModelLoadingCache, amrRunModels } from '../servidor/estudio/runtimes/amr-model-cache.mjs';
import { getRememberedLiveModels, resetLiveModelsForTests } from '../servidor/estudio/runtimes/models.mjs';
import { runFakeVela } from './fixtures/fake_vela_em_memoria.mjs';
import { criarProcessoEmMemoria, executarModuloEmMemoria } from './fixtures/od_processo_em_memoria.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE_VELA = path.join(HERE, 'fixtures', 'fake-vela.mjs');

function spawnFakeVela(env = {}) {
  return executarModuloEmMemoria(runFakeVela, { env: { ...process.env, ...env } });
}

// `spawn(process.execPath, [fake-vela, ...args])` de dentro do wrapper de retry, em memória.
function spawnNodeEmMemoria(bin, args, options = {}) {
  if (bin === process.execPath && args[0] === FAKE_VELA) {
    return executarModuloEmMemoria(runFakeVela, { env: options.env ?? {}, argv: args.slice(1) });
  }
  throw new Error(`spawn inesperado em teste: ${bin} ${args.join(' ')}`);
}

// Roda um script `#!/usr/bin/env node` (CommonJS) gravado pelo teste, com require restrito.
function executarScriptNodeEmMemoria(source, { env, argv }) {
  const { child, proc, relogio } = criarProcessoEmMemoria({ env, argv });
  const modulos = { 'node:fs': fs, 'node:child_process': { spawn: spawnNodeEmMemoria } };
  const require = (nome) => {
    if (!(nome in modulos)) throw new Error(`require inesperado em teste: ${nome}`);
    return modulos[nome];
  };
  const corpo = source.replace(/^#!.*\n/, '');
  const run = new Function('require', 'process', 'setTimeout', 'clearTimeout', corpo);
  setImmediate(() => {
    try {
      run(require, proc, relogio.setTimeout, relogio.clearTimeout);
    } catch (error) {
      child.stderr.write(`${error?.stack ?? error}\n`);
      proc.exit(1);
    }
  });
  return child;
}

// execFile falso com o mesmo contrato do node: callback(erro, stdout, stderr); código ≠ 0 vira
// erro "Command failed: ...\n<stderr>", como child_process.execFile faz.
function execFileEmMemoria(command, args, options, callback) {
  const env = options?.env ?? {};
  const child = command === FAKE_VELA
    ? executarModuloEmMemoria(runFakeVela, { env, argv: args })
    : executarScriptNodeEmMemoria(readFileSync(command, 'utf8'), { env, argv: args });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += String(chunk); });
  child.stderr.on('data', (chunk) => { stderr += String(chunk); });
  child.stdin.end();
  child.once('close', (code, signal) => {
    if (code === 0) {
      callback(null, stdout, stderr);
      return;
    }
    const error = new Error(`Command failed: ${command} ${args.join(' ')}\n${stderr}`);
    error.code = code;
    error.signal = signal;
    callback(error, stdout, stderr);
  });
}

async function waitForExit(child) {
  if (child.exitCode !== null) return;
  await new Promise((resolve) => {
    child.once('close', () => resolve());
    child.once('exit', () => resolve());
  });
}

describe('AMR runtime def', () => {
  it('is registered with the expected ACP wiring', () => {
    const def = getAgentDef('amr');
    expect(def).toBeTruthy();
    expect(def?.id).toBe('amr');
    expect(def?.name).toBe('AMR');
    expect(def?.bin).toBe('vela');
    expect(def?.streamFormat).toBe('acp-json-rpc');
  });

  it('builds the documented `vela agent run` argv', () => {
    expect(amrAgentDef.buildArgs()).toEqual(['agent', 'run']);
  });

  it('fails closed instead of exposing static stale fallback models', () => {
    // Real vela rejects session/prompt without a prior session/set_model,
    // and attachAcpSession skips set_model whenever model === 'default'.
    // AMR must rely on the live `vela models` catalog so stale defaults like
    // gpt-5.4-mini cannot be offered after link stops accepting them.
    const ids = amrAgentDef.fallbackModels.map((m) => m.id);
    expect(ids).not.toContain('default');
    expect(ids).not.toContain('gpt-5.4-mini');
    expect(ids).toEqual([]);
  });

  it('normalizes Vela public model ids to link-canonical ACP model ids', () => {
    expect(normalizeVelaModelId('public_model_deepseek_v3_2')).toBe('deepseek-v3.2');
    expect(normalizeVelaModelId('public_model_kimi_k2_6')).toBe('kimi-k2.6');
    expect(normalizeVelaModelId('public_model_kimi_k2_7_code')).toBe('kimi-k2.7-code');
    expect(normalizeVelaModelId('public_model_gemini_2_5_flash')).toBe('gemini-2.5-flash');
    expect(normalizeVelaModelId('public_model_gemini_3_1_flash_lite_preview')).toBe(
      'gemini-3.1-flash-lite-preview',
    );
    expect(normalizeVelaModelId('public_model_gemini_3_1_pro_preview')).toBe(
      'gemini-3.1-pro-preview',
    );
    expect(normalizeVelaModelId('public_model_claude_haiku_4_5')).toBe('claude-haiku-4.5');
    expect(normalizeVelaModelId('public_model_claude_opus_4_6')).toBe('claude-opus-4.6');
    expect(normalizeVelaModelId('vela/claude-sonnet-4-7')).toBe('claude-sonnet-4.7');
    expect(normalizeVelaModelId('public_model_gpt_5_4')).toBe('gpt-5.4');
    expect(normalizeVelaModelId('public_model_gpt_5_4_mini')).toBe('gpt-5.4-mini');
    expect(normalizeVelaModelId('public_model_minimax_m2_7')).toBe('minimax-m2.7');
    expect(normalizeVelaModelId('public_model_glm_5_1')).toBe('glm-5.1');
    expect(normalizeVelaModelId('public_model_glm_5')).toBe('glm-5');
    expect(normalizeVelaModelId('public_model_qwen3_235b_a22b')).toBe('qwen3-235b-a22b');
    expect(normalizeVelaModelId('deepseek-v3.2')).toBe('deepseek-v3.2');
    expect(normalizeVelaModelId('vela/deepseek-v3.2')).toBe('deepseek-v3.2');
    expect(normalizeVelaModelId('deepseek-v3-2')).toBe('deepseek-v3.2');
    expect(normalizeVelaModelId('vela/deepseek-v3-2')).toBe('deepseek-v3.2');
  });

  it('parses `vela models` output with fast chat defaults and plain canonical labels', () => {
    const models = parseVelaModels([
      'public_model_claude_opus_4_6  vela',
      'public_model_deepseek_v3_2    vela',
      'public_model_deepseek_v4_flash    vela',
      'public_model_glm_5_1          vela',
      'public_model_claude_opus_4_6  vela',
      'public_model_gpt_image_2      vela',
      'public_model_nano_banana_2    vela',
      'public_model_nano_banana_2_lite vela',
      'public_model_seedream_5_0     vela',
      'public_model_seedream_5_0_pro vela',
      'vela/kimi-k2.6                vela',
      'public_model_seedance_2       vela',
      'public_model_deepseek_v3_2    vela',
      '',
    ].join('\n'));
    expect(models).toEqual([
      { id: 'deepseek-v4-flash', label: 'deepseek-v4-flash' },
      { id: 'claude-opus-4.6', label: 'claude-opus-4.6' },
      { id: 'deepseek-v3.2', label: 'deepseek-v3.2' },
      { id: 'glm-5.1', label: 'glm-5.1' },
      { id: 'kimi-k2.6', label: 'kimi-k2.6' },
    ]);
    expect(models.every((model) => !model.label.includes('vela/'))).toBe(true);
    expect(models.map((model) => model.id)).not.toContain('gpt-image-2');
    expect(models.map((model) => model.id)).not.toContain('nano-banana-2');
    expect(models.map((model) => model.id)).not.toContain('nano-banana-2-lite');
    expect(models.map((model) => model.id)).not.toContain('seedream-5-0');
    expect(models.map((model) => model.id)).not.toContain('seedream-5-0-pro');
    expect(models.map((model) => model.id)).not.toContain('seedance-2');
  });

  it('orders the model every plan can use ahead of other DeepSeek defaults', () => {
    const models = parseVelaModelJson(JSON.stringify({
      source: 'preset',
      data: [{ id: 'deepseek-v4-flash' }, { id: 'deepseek-v4-pro' }, { id: 'deepseek-v4.1-flash' }],
    }), 'preset');
    expect(models.map((model) => model.id)).toEqual(['deepseek-v4.1-flash', 'deepseek-v4-flash', 'deepseek-v4-pro']);
  });

  it('parses Vela JSON catalog ids through normalizeVelaModelId on the live AMR path', () => {
    const models = parseVelaModelJson(JSON.stringify({
      source: 'remote',
      data: [
        { id: 'public_model_kimi_k2_7_code', enabled: false },
        { id: 'public_model_deepseek_v3_2' },
        {
          id: 'deepseek-v4-flash',
          enabled: true,
          default: true,
          cost: { input: 0.14, output: 0.28 },
          metadata: {
            cost: 'low',
            capability: 'standard',
            contextWindowTokens: 200_000,
          },
        },
        { id: 'gpt-image-2' },
        { id: 'nano-banana-2' },
        { id: 'nano-banana-2-lite' },
        { id: 'seedream-5.0' },
        { id: 'seedream-5.0-pro' },
        { id: 'deepseek-v4-flash' },
      ],
    }), 'remote');
    expect(models).toEqual([
      {
        id: 'deepseek-v4-flash',
        label: 'deepseek-v4-flash',
        enabled: true,
        default: true,
        inputPriceUsdPerMillion: 0.14,
        outputPriceUsdPerMillion: 0.28,
        metadata: {
          cost: 'low',
          capability: 'standard',
          contextWindowTokens: 200_000,
        },
      },
      { id: 'deepseek-v3.2', label: 'deepseek-v3.2' },
      { id: 'kimi-k2.7-code', label: 'kimi-k2.7-code', enabled: false },
    ]);
    expect(models.map((m) => m.id)).not.toContain('gpt-image-2');
    expect(models.map((m) => m.id)).not.toContain('nano-banana-2');
    expect(models.map((m) => m.id)).not.toContain('nano-banana-2-lite');
    expect(models.map((m) => m.id)).not.toContain('seedream-5.0');
    expect(models.map((m) => m.id)).not.toContain('seedream-5.0-pro');
    expect(models.map((m) => m.id)).not.toContain('public_model_kimi_k2_7_code');
    expect(() => parseVelaModelJson(JSON.stringify({ source: 'preset', data: [] }), 'remote'))
      .toThrow(/expected remote/);
  });

  it('enriches Vela models from the AMR OpenCode model-price cache', async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'od-amr-model-prices-'));
    try {
      const cacheDir = path.join(tempDir, 'opencode');
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(
        path.join(cacheDir, 'models.json'),
        JSON.stringify({
          opencode: {
            models: {
              'claude-fable-5': {
                id: 'claude-fable-5',
                cost: { input: 10, output: 50 },
              },
              'claude-opus-4-6': {
                id: 'claude-opus-4-6',
                cost: { input: 5, output: 25 },
              },
            },
          },
          'opencode-go': {
            models: {
              'mimo-v2.5-pro': {
                id: 'mimo-v2.5-pro',
                cost: { input: 1.74, output: 3.48 },
              },
            },
          },
          openrouter: {
            models: {
              'google/gemini-3-flash-preview': {
                id: 'google/gemini-3-flash-preview',
                cost: { input: 0.5, output: 3 },
              },
            },
          },
        }),
        'utf8',
      );
      const models = await amrAgentDef.fetchModels?.(FAKE_VELA, {
        ...process.env,
        OPENCODE_TEST_HOME: tempDir,
        FAKE_VELA_MODEL_LIST_JSON: JSON.stringify({
          source: 'remote',
          data: [
            { id: 'claude-fable-5', metadata: { cost: 'medium', capability: 'best_quality' } },
            { id: 'claude-opus-4.6' },
            { id: 'mimo-v2.5-pro' },
            { id: 'gemini-3-flash-preview' },
          ],
        }),
      }, execFileEmMemoria);

      expect(models).toEqual([
        {
          id: 'claude-fable-5',
          label: 'claude-fable-5',
          inputPriceUsdPerMillion: 10,
          outputPriceUsdPerMillion: 50,
          metadata: { cost: 'medium', capability: 'best_quality' },
        },
        {
          id: 'claude-opus-4.6',
          label: 'claude-opus-4.6',
          inputPriceUsdPerMillion: 5,
          outputPriceUsdPerMillion: 25,
          metadata: { cost: 'very_high' },
        },
        {
          id: 'gemini-3-flash-preview',
          label: 'gemini-3-flash-preview',
          inputPriceUsdPerMillion: 0.5,
          outputPriceUsdPerMillion: 3,
          metadata: { cost: 'low' },
        },
        {
          id: 'mimo-v2.5-pro',
          label: 'mimo-v2.5-pro',
          inputPriceUsdPerMillion: 1.74,
          outputPriceUsdPerMillion: 3.48,
          metadata: { cost: 'high' },
        },
      ]);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('fetches AMR preset models from `vela model preset --format json`', async () => {
    const models = await fetchVelaPresetModels(FAKE_VELA, process.env, execFileEmMemoria);
    expect(models).toEqual([
      { id: 'deepseek-v4-flash', label: 'deepseek-v4-flash' },
      { id: 'deepseek-v3.2', label: 'deepseek-v3.2' },
      { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash' },
      { id: 'glm-5.1', label: 'glm-5.1' },
    ]);
  });

  it('fetches AMR authoritative models from `vela model list --format json`', async () => {
    const models = await amrAgentDef.fetchModels?.(FAKE_VELA, process.env, execFileEmMemoria);
    expect(models).toEqual([
      { id: 'deepseek-v4-flash', label: 'deepseek-v4-flash' },
      { id: 'deepseek-v4-pro', label: 'deepseek-v4-pro' },
      { id: 'deepseek-v3.2', label: 'deepseek-v3.2' },
      { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash' },
      { id: 'gemini-3.1-flash-lite-preview', label: 'gemini-3.1-flash-lite-preview' },
      { id: 'gemini-3.1-pro-preview', label: 'gemini-3.1-pro-preview' },
      { id: 'glm-5', label: 'glm-5' },
      { id: 'glm-5.1', label: 'glm-5.1' },
      { id: 'gpt-5.4', label: 'gpt-5.4' },
      { id: 'gpt-5.4-mini', label: 'gpt-5.4-mini' },
      { id: 'kimi-k2.6', label: 'kimi-k2.6' },
      { id: 'minimax-m2.7', label: 'minimax-m2.7' },
      { id: 'qwen3-235b-a22b', label: 'qwen3-235b-a22b' },
    ]);
  });

  it('regression #4410: normalizes kimi_k2_7_code from live catalog and routes it via session/set_model', async () => {
    const rawListJson = JSON.stringify({
      source: 'remote',
      data: [
        { id: 'public_model_kimi_k2_7_code' },
        { id: 'deepseek-v4-flash' },
      ],
    });

    // Step 1: live catalog path normalizes the raw id to the canonical form.
    const models = await amrAgentDef.fetchModels?.(FAKE_VELA, {
      ...process.env,
      FAKE_VELA_MODEL_LIST_JSON: rawListJson,
    }, execFileEmMemoria);
    const ids = (models ?? []).map((m) => m.id);
    expect(ids).toContain('kimi-k2.7-code');
    expect(ids).not.toContain('public_model_kimi_k2_7_code');
    expect(ids).not.toContain('kimi-k2-7-code');

    // Step 2: the normalized id survives the full ACP session/set_model flow.
    const child = spawnFakeVela({
      FAKE_VELA_TEXT: 'K2.7 response.',
      FAKE_VELA_MODEL_LIST_JSON: rawListJson,
    });
    const events = [];
    try {
      const session = attachAcpSession({
        child: child ,
        prompt: 'Hello',
        cwd: process.cwd(),
        model: 'kimi-k2.7-code',
        mcpServers: [],
        modelUnavailableErrorCode: 'AMR_MODEL_UNAVAILABLE',
        send: (event, payload) => events.push({ event, payload }),
      });
      await waitForExit(child);
      expect(session.hasFatalError()).toBe(false);
      expect(session.completedSuccessfully()).toBe(true);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }

    const textDeltas = events
      .filter((e) => e.event === 'agent' && (e.payload ).type === 'text_delta')
      .map((e) => (e.payload ).delta);
    expect(textDeltas.join('')).toBe('K2.7 response.');
  });

  it('retries transient `vela model list --format json` failures before succeeding', async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'od-amr-retry-'));
    const stateFile = path.join(tempDir, 'retry-state.json');
    const wrapperPath = path.join(tempDir, 'vela-wrapper');
    const wrapperSource = `#!/usr/bin/env node
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { spawn } = require('node:child_process');
const stateFile = process.env.RETRY_STATE_FILE;
const fakeVela = process.env.FAKE_VELA_PATH;
const args = process.argv.slice(2);
if (args[0] === 'model' && args[1] === 'list') {
  const state = stateFile && existsSync(stateFile)
    ? JSON.parse(readFileSync(stateFile, 'utf8'))
    : { attempts: 0 };
  state.attempts += 1;
  if (stateFile) writeFileSync(stateFile, JSON.stringify(state), 'utf8');
  if (state.attempts < 3) {
    process.stderr.write('Get "https://amr-link.open-design.ai/v1/models": context deadline exceeded\\n');
    process.exit(1);
  }
}
const child = spawn(process.execPath, [fakeVela, ...args], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: process.env,
});
let stdout = '';
let stderr = '';
child.stdout.on('data', (chunk) => { stdout += String(chunk); });
child.stderr.on('data', (chunk) => { stderr += String(chunk); });
child.on('exit', (code) => {
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exit(code ?? 0);
});
`;
    writeFileSync(wrapperPath, wrapperSource, 'utf8');
    chmodSync(wrapperPath, 0o755);
    try {
      const models = await amrAgentDef.fetchModels?.(
        wrapperPath,
        {
          ...process.env,
          FAKE_VELA_PATH: FAKE_VELA,
          RETRY_STATE_FILE: stateFile,
        },
        execFileEmMemoria,
      );
      expect(models?.[0]?.id).toBe('deepseek-v4-flash');
      expect(existsSync(stateFile)).toBe(true);
      const attempts = JSON.parse(readFileSync(stateFile, 'utf8')) ;
      expect(attempts.attempts).toBe(3);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('does not retry credential failures from `vela model list --format json`', async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'od-amr-invalid-key-'));
    const stateFile = path.join(tempDir, 'invalid-key-state.json');
    const wrapperPath = path.join(tempDir, 'vela-wrapper');
    const wrapperSource = `#!/usr/bin/env node
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const stateFile = process.env.RETRY_STATE_FILE;
const args = process.argv.slice(2);
if (args[0] === 'model' && args[1] === 'list') {
  const state = stateFile && existsSync(stateFile)
    ? JSON.parse(readFileSync(stateFile, 'utf8'))
    : { attempts: 0 };
  state.attempts += 1;
  if (stateFile) writeFileSync(stateFile, JSON.stringify(state), 'utf8');
  process.stderr.write('Error: list Link models: API request failed with status 401: invalid_api_key\\n');
  process.exit(1);
}
process.stderr.write('unexpected argv: ' + args.join(' ') + '\\n');
process.exit(2);
`;
    writeFileSync(wrapperPath, wrapperSource, 'utf8');
    chmodSync(wrapperPath, 0o755);
    try {
      await expect(amrAgentDef.fetchModels?.(
        wrapperPath,
        {
          ...process.env,
          RETRY_STATE_FILE: stateFile,
        },
        execFileEmMemoria,
      )).rejects.toThrow(/invalid_api_key/);
      expect(existsSync(stateFile)).toBe(true);
      const attempts = JSON.parse(readFileSync(stateFile, 'utf8')) ;
      expect(attempts.attempts).toBe(1);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('AMR model loading cache', () => {
  it('waits for the caller catalog instead of settling for the preset when asked', async () => {
    const cache = new AmrModelLoadingCache(1_000);
    const fetchers = {
      fetchPreset: async () => [{ id: 'deepseek-v4-flash', label: 'deepseek-v4-flash' }],
      fetchRemote: async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return [{ id: 'deepseek-v4.1-flash', label: 'deepseek-v4.1-flash', default: true }];
      },
    };
    const catalog = await cache.getAuthoritative('vela:local', fetchers, 1_000);
    expect(catalog.source).toBe('remote');
    expect(catalog.models?.map((m) => m.id)).toEqual(['deepseek-v4.1-flash']);
  });

  it('falls back to the preset once the caller catalog wait runs out', async () => {
    // Infra Koema: o timer de espera do porte é unref() como no OD; o worker do vitest segue vivo,
    // o node:test não. Este handle só mantém o laço de eventos aberto durante a espera.
    const keepAlive = setInterval(() => {}, 1_000);
    try {
      const cache = new AmrModelLoadingCache(1_000);
      const catalog = await cache.getAuthoritative('vela:local', {
        fetchPreset: async () => [{ id: 'preset-a', label: 'preset-a' }],
        fetchRemote: () => new Promise(() => {}),
      }, 20);
      expect(catalog.source).toBe('preset');
    } finally {
      clearInterval(keepAlive);
    }
  });

  it('prefers a remembered caller catalog over a later preset seed', () => {
    resetLiveModelsForTests();
    try {
      const preset = { source: 'preset' , models: [{ id: 'deepseek-v4-flash', label: 'deepseek-v4-flash' }] };
      expect(amrRunModels('amr', 'scope', preset).map((m) => m.id)).toEqual(['deepseek-v4-flash']);
      expect(getRememberedLiveModels('amr', 'scope').map((m) => m.id)).toEqual(['deepseek-v4-flash']);

      const remote = { source: 'remote' , models: [{ id: 'deepseek-v4.1-flash', label: 'deepseek-v4.1-flash', default: true }] };
      amrRunModels('amr', 'scope', remote);
      expect(amrRunModels('amr', 'scope', preset).map((m) => m.id)).toEqual(['deepseek-v4.1-flash']);
    } finally {
      resetLiveModelsForTests();
    }
  });

  it('returns preset immediately, coalesces remote refreshes, then serves remote', async () => {
    const cache = new AmrModelLoadingCache(1_000);
    let remoteCalls = 0;
    const releaseRemote = [];
    const fetchRemote = async () => {
      remoteCalls += 1;
      await new Promise((resolve) => {
        releaseRemote.push(resolve);
      });
      return [{ id: 'deepseek-v4-flash', label: 'deepseek-v4-flash' }];
    };

    const first = await cache.get('vela:local', {
      fetchPreset: async () => [{ id: 'preset-a', label: 'preset-a' }],
      fetchRemote,
    });
    const second = await cache.get('vela:local', {
      fetchPreset: async () => [{ id: 'preset-b', label: 'preset-b' }],
      fetchRemote,
    });
    expect(first).toMatchObject({ source: 'preset', refreshing: true });
    expect(second).toMatchObject({ source: 'preset', refreshing: true });
    expect(remoteCalls).toBe(1);

    releaseRemote[0]?.();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const remote = await cache.get('vela:local', {
      fetchPreset: async () => {
        throw new Error('preset should not be required after remote cache exists');
      },
      fetchRemote,
    });
    expect(remote).toMatchObject({
      source: 'remote',
      refreshing: false,
      models: [{ id: 'deepseek-v4-flash', label: 'deepseek-v4-flash' }],
    });
  });

  it('keeps stale remote rows when a later refresh fails', async () => {
    const cache = new AmrModelLoadingCache(0);
    cache.warm('vela:local', async () => [{ id: 'deepseek-v3.2', label: 'deepseek-v3.2' }]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const stale = await cache.get('vela:local', {
      fetchPreset: async () => [{ id: 'preset-a', label: 'preset-a' }],
      fetchRemote: async () => {
        throw new Error('remote unavailable');
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const afterFailure = await cache.get('vela:local', {
      fetchPreset: async () => [{ id: 'preset-a', label: 'preset-a' }],
      fetchRemote: async () => {
        throw new Error('remote unavailable');
      },
    });
    expect(stale.source).toBe('remote');
    expect(afterFailure).toMatchObject({
      source: 'remote',
      stale: true,
      remoteError: 'remote unavailable',
      models: [{ id: 'deepseek-v3.2', label: 'deepseek-v3.2' }],
    });
  });

  it('surfaces stale remote auth failures without dropping the last usable model list', async () => {
    const cache = new AmrModelLoadingCache(0);
    cache.warm('vela:prod', async () => [{ id: 'gemini-3-flash-preview', label: 'gemini-3-flash-preview' }]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const stale = await cache.get('vela:prod', {
      fetchPreset: async () => [{ id: 'deepseek-v4-flash', label: 'deepseek-v4-flash' }],
      fetchRemote: async () => {
        throw new Error('API request failed with status 401: invalid_api_key');
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const afterFailure = await cache.get('vela:prod', {
      fetchPreset: async () => [{ id: 'deepseek-v4-flash', label: 'deepseek-v4-flash' }],
      fetchRemote: async () => {
        throw new Error('API request failed with status 401: invalid_api_key');
      },
    });

    expect(stale.models).toEqual([
      { id: 'gemini-3-flash-preview', label: 'gemini-3-flash-preview' },
    ]);
    expect(afterFailure).toMatchObject({
      source: 'remote',
      stale: true,
      remoteError: 'API request failed with status 401: invalid_api_key',
      models: [{ id: 'gemini-3-flash-preview', label: 'gemini-3-flash-preview' }],
    });
  });

  it('keeps remote catalogs isolated per resolved Vela environment', async () => {
    const cache = new AmrModelLoadingCache(60_000);
    cache.warm('vela:local', async () => [{ id: 'remote-local', label: 'remote-local' }]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const otherEnv = await cache.get('vela:prod', {
      fetchPreset: async () => [{ id: 'preset-prod', label: 'preset-prod' }],
      fetchRemote: async () => [{ id: 'remote-prod', label: 'remote-prod' }],
    });

    expect(otherEnv).toMatchObject({
      source: 'preset',
      models: [{ id: 'preset-prod', label: 'preset-prod' }],
      refreshing: true,
    });
  });

  it('drops a cached remote catalog for a single environment when invalidated', async () => {
    const cache = new AmrModelLoadingCache(60_000);
    cache.warm('vela:local', async () => [{ id: 'locked-old', label: 'locked-old', enabled: false }]);
    cache.warm('vela:prod', async () => [{ id: 'remote-prod', label: 'remote-prod' }]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    cache.invalidate('vela:local');

    const local = await cache.get('vela:local', {
      fetchPreset: async () => [{ id: 'preset-local', label: 'preset-local' }],
      fetchRemote: async () => [{ id: 'remote-local-new', label: 'remote-local-new', enabled: true }],
    });
    const prod = await cache.get('vela:prod', {
      fetchPreset: async () => {
        throw new Error('prod preset should not be required');
      },
      fetchRemote: async () => [{ id: 'remote-prod-new', label: 'remote-prod-new' }],
    });

    expect(local).toMatchObject({
      source: 'preset',
      models: [{ id: 'preset-local', label: 'preset-local' }],
      refreshing: true,
    });
    expect(prod).toMatchObject({
      source: 'remote',
      models: [{ id: 'remote-prod', label: 'remote-prod' }],
    });
  });
});
