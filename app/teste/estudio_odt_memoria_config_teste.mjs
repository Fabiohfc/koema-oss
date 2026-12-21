// Porta de apps/daemon/tests/routes/memory-config.test.ts e dos casos de config de tests/routes/memory.test.ts
// (OD @ac476788b) para a rota do Estúdio (/api/k/estudio/memoria/config) e para o "Same as chat" da extração.
// Infra traduzida: express/fetch → handlers capturados do roteador da Koema (GET = leitura, PATCH = POST escrita);
// RUNTIME_DATA_DIR → store global de perfil do Estúdio; status 400 → Recusa(400). Sem rede: fetch falso.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarMemoriaEstudio } from '../servidor/estudio/od/memoria.mjs';
import { criarLlmDeChat } from '../servidor/estudio/od/memoria-llm.mjs';
import { criarEstudio, registrarEstudio } from '../servidor/estudio/estudio.mjs';

const assets = fileURLToPath(new URL('../servidor/estudio/od/', import.meta.url));
const espera = () => new Promise(resolve => setTimeout(resolve, 20));
const esperaAte = async (condicao, teto = 1000) => {
  const fim = Date.now() + teto;
  while (Date.now() < fim) {
    if (condicao()) return true;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return condicao();
};

function estudio(t, { llm = null } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'od-memcfg-'))); // macOS: /var é link e o Estúdio recusa raiz com link
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let n = 0;
  const sessions = new Map();
  const listeners = new Map();
  const harness = () => ({
    novaSessao: () => {
      const sessao = `s_${String(++n).padStart(16, '0')}`;
      sessions.set(sessao, []);
      return { sessao };
    },
    assinar: (sessao, fn) => { listeners.set(sessao, fn); },
    enviar: (sessao, texto) => {
      const eventos = sessions.get(sessao);
      const turno = eventos.filter(e => e.type === 'turn.start').length + 1;
      eventos.push({ type: 'turn.start', turn: turno, seq: eventos.length + 1, payload: {} });
      eventos.push({ type: 'message.user', turn: turno, seq: eventos.length + 1, payload: { text: texto } });
      return { sessao, turno };
    },
    desde: sessao => ({ eventos: sessions.get(sessao) || [] }),
    memoriaPara: async () => '',
  });
  const api = criarEstudio({ raiz: path.join(dir, 'estudio'), harness, assets, llmMemoria: llm });
  const rotas = {};
  registrarEstudio({
    escrita: (p, fn) => { rotas[`POST ${p}`] = fn; },
    leitura: (p, fn) => { rotas[`GET ${p}`] = fn; },
  }, api);
  const { id, sessao } = api.criarProjeto({ nome: 'Config', kind: 'prototype' });
  const projetoDir = path.join(dir, 'estudio', 'memoria-perfil');
  // PATCH do OD = POST da Koema; status 200 = sem Recusa.
  const patchConfig = async body => {
    try {
      return { status: 200, json: await rotas['POST /api/k/estudio/memoria/config']({ projeto: id, ...body }) };
    } catch (e) {
      return { status: e.status, json: { error: e.message } };
    }
  };
  const getMemory = () => rotas['GET /api/k/estudio/memoria/config'](new URLSearchParams({ projeto: id }));
  const memoria = criarMemoriaEstudio();
  const writeMemoryConfig = patch => memoria.salvarConfiguracao(projetoDir, patch);
  const readStoredExtraction = () => JSON.parse(
    fs.readFileSync(path.join(projetoDir, '.estudio-memory-config.json'), 'utf8')).extraction ?? null;
  const fechar = (turno, texto) => {
    const eventos = sessions.get(sessao);
    eventos.push({ type: 'message.end', turn: turno, seq: eventos.length + 1, payload: { text: texto } });
    const fim = { type: 'turn.end', turn: turno, seq: eventos.length + 1, payload: { reason: 'completed' } };
    eventos.push(fim);
    listeners.get(sessao)({ evento: fim });
  };
  return { api, id, projetoDir, patchConfig, getMemory, writeMemoryConfig, readStoredExtraction, fechar };
}

const OPENAI = { provider: 'openai', model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com' };

describe('memory-config.test.ts · PATCH /api/memory/config apiKey three-state handling', () => {
  test('preserves stored apiKey when the patch omits the field entirely', async t => {
    const f = estudio(t);
    f.writeMemoryConfig({ extraction: { ...OPENAI, apiKey: 'sk-stored-secret' } });
    const res = await f.patchConfig({ extraction: { ...OPENAI } });
    assert.equal(res.status, 200);
    assert.equal(f.readStoredExtraction()?.apiKey, 'sk-stored-secret');
  });

  test('clears the stored apiKey when the patch sends an explicit empty string', async t => {
    const f = estudio(t);
    f.writeMemoryConfig({ extraction: { ...OPENAI, apiKey: 'sk-stored-secret' } });
    const res = await f.patchConfig({ extraction: { ...OPENAI, apiKey: '' } });
    assert.equal(res.status, 200);
    assert.equal(f.readStoredExtraction()?.apiKey ?? '', '');
  });

  test('replaces the stored apiKey when the patch sends a new value', async t => {
    const f = estudio(t);
    f.writeMemoryConfig({ extraction: { ...OPENAI, apiKey: 'sk-old-secret' } });
    const res = await f.patchConfig({ extraction: { ...OPENAI, apiKey: 'sk-new-secret' } });
    assert.equal(res.status, 200);
    assert.equal(f.readStoredExtraction()?.apiKey, 'sk-new-secret');
  });

  test('does not reuse the stored apiKey when the provider changes', async t => {
    const f = estudio(t);
    f.writeMemoryConfig({ extraction: { ...OPENAI, apiKey: 'sk-openai-secret' } });
    const res = await f.patchConfig({
      extraction: { provider: 'anthropic', model: 'claude-haiku-4-5', baseUrl: 'https://api.anthropic.com' },
    });
    assert.equal(res.status, 200);
    const extraction = f.readStoredExtraction();
    assert.equal(extraction?.provider, 'anthropic');
    assert.equal(extraction?.apiKey ?? '', '');
  });

  test('clears the extraction override when the patch sends extraction: null', async t => {
    const f = estudio(t);
    f.writeMemoryConfig({ extraction: { ...OPENAI, apiKey: 'sk-stored-secret' } });
    const res = await f.patchConfig({ extraction: null });
    assert.equal(res.status, 200);
    assert.equal(f.readStoredExtraction(), null);
  });

  const AZURE = { provider: 'azure', model: 'gpt-4.1-mini', baseUrl: 'https://example.openai.azure.com' };

  test('preserves the stored azure apiVersion when the patch omits the field', async t => {
    const f = estudio(t);
    f.writeMemoryConfig({ extraction: { ...AZURE, apiKey: 'azure-secret', apiVersion: '2025-01-01-preview' } });
    const res = await f.patchConfig({ extraction: { ...AZURE } });
    assert.equal(res.status, 200);
    const extraction = f.readStoredExtraction();
    assert.equal(extraction?.provider, 'azure');
    assert.equal(extraction?.apiVersion, '2025-01-01-preview');
  });

  test('clears the stored azure apiVersion when the patch sends an explicit empty string', async t => {
    const f = estudio(t);
    f.writeMemoryConfig({ extraction: { ...AZURE, apiKey: 'azure-secret', apiVersion: '2025-01-01-preview' } });
    const res = await f.patchConfig({ extraction: { ...AZURE, apiVersion: '' } });
    assert.equal(res.status, 200);
    const extraction = f.readStoredExtraction();
    assert.equal(extraction?.provider, 'azure');
    assert.equal(extraction?.apiVersion ?? '', '');
  });

  test('updates the enabled flag independently of extraction settings', async t => {
    const f = estudio(t);
    f.writeMemoryConfig({ enabled: true, extraction: { ...OPENAI, apiKey: 'sk-stored-secret' } });
    const res = await f.patchConfig({ enabled: false });
    assert.equal(res.status, 200);
    assert.equal(res.json.enabled, false);
    assert.equal(res.json.extraction.provider, 'openai');
    assert.equal(res.json.extraction.apiKeyConfigured, true);
    assert.equal(f.readStoredExtraction()?.provider, 'openai');
  });

  test('returns a masked extraction config without leaking the apiKey on GET /api/memory', async t => {
    const f = estudio(t);
    f.writeMemoryConfig({ extraction: { ...AZURE, apiKey: 'azure-secret-1234', apiVersion: '2025-01-01-preview' } });
    const json = f.getMemory();
    assert.deepEqual(json.extraction, {
      ...AZURE,
      apiVersion: '2025-01-01-preview',
      apiKeyTail: '1234',
      apiKeyConfigured: true,
    });
    assert.equal('apiKey' in json.extraction, false);
  });
});

describe('routes/memory.ts:244 · provider inválido', () => {
  // Caso escrito a partir do código (o OD não tem teste): provider fora da lista → 400 'invalid extraction provider'.
  test('rejects an unknown extraction provider with 400 and keeps the stored config', async t => {
    const f = estudio(t);
    f.writeMemoryConfig({ extraction: { ...OPENAI, apiKey: 'sk-stored-secret' } });
    const res = await f.patchConfig({ extraction: { provider: 'mistral' } });
    assert.equal(res.status, 400);
    assert.equal(res.json.error, 'invalid extraction provider');
    assert.equal(f.readStoredExtraction()?.apiKey, 'sk-stored-secret');
  });

  test('ignores non-boolean flags and a non-object extraction (route leaves them untouched)', async t => {
    const f = estudio(t);
    const res = await f.patchConfig({ enabled: 'no', chatExtractionEnabled: 1, extraction: 'openai' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, {
      enabled: true, profileEnabled: true, chatExtractionEnabled: false, extraction: null,
    });
  });
});

describe('memory.test.ts · chat learning gated by PATCH /api/memory/config', () => {
  test('does not extract chat memories when chat learning is disabled', async t => {
    let calls = 0;
    const f = estudio(t, { llm: async () => {
      calls++;
      return [{ type: 'feedback', name: 'Dark demos', description: 'UI example preference',
        body: 'prefer dark mode for UI examples' }];
    } });
    const res = await f.patchConfig({ chatExtractionEnabled: false });
    assert.equal(res.status, 200);
    await f.api.enviar({ projeto: f.id, texto: 'Remember: prefer dark mode for UI examples.' });
    f.fechar(1, 'Ok.');
    await espera();
    assert.equal(calls, 0);
    assert.deepEqual(f.api.memoria(f.id).items, []);
  });

  test('opting in through the route makes the turn-end hook extract', async t => {
    let calls = 0;
    const f = estudio(t, { llm: async () => {
      calls++;
      return [{ type: 'feedback', name: 'Dark demos', description: 'UI example preference',
        body: 'prefer dark mode for UI examples' }];
    } });
    const res = await f.patchConfig({ chatExtractionEnabled: true });
    assert.equal(res.json.chatExtractionEnabled, true);
    await f.api.enviar({ projeto: f.id, texto: 'Remember: prefer dark mode for UI examples.' });
    f.fechar(1, 'I will keep future demos darker.');
    await espera();
    assert.equal(calls, 1);
    const memory = criarMemoriaEstudio();
    assert.ok(await esperaAte(() => memory.listarEntradas(f.projetoDir).length === 1));
    const [entry] = memory.listarEntradas(f.projetoDir);
    assert.equal(memory.lerEntrada(f.projetoDir, entry.id).body,
      'prefer dark mode for UI examples');
  });
});

// "Same as chat" (server.ts:15140 + memory-llm.ts pickProvider) através de criarLlmDeChat.
function fetchFalso(resposta) {
  const chamadas = [];
  const fetch = async (url, init) => {
    chamadas.push({ url: String(url), init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(resposta) } }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
  return { fetch, chamadas };
}

const LOCAL = { provider: 'openai', baseUrl: 'http://127.0.0.1:8091', model: 'heretic-27b', requiresApiKey: false };
const UMA = { entries: [{ type: 'feedback', name: 'Dark demos', description: 'd', body: 'Prefers dark mode for demos.' }] };

describe('memory-llm.ts pickProvider · Same as chat no Estúdio', () => {
  test('uses the chat endpoint and model, keyless, and records the provider on the attempt', async t => {
    const { fetch, chamadas } = fetchFalso(UMA);
    const llm = criarLlmDeChat({ chatProvider: async () => LOCAL, fetch, env: {} });
    const f = estudio(t);
    // O registro de tentativas vive na instância do store: chama extrairComLLM como o gancho de fim de turno chama.
    const memoria = criarMemoriaEstudio({ llm });
    await f.patchConfig({ chatExtractionEnabled: true });
    await memoria.extrairComLLM(f.projetoDir, {
      userMessage: 'Remember that I prefer dark mode for demos.',
      assistantMessage: 'I will keep future demos darker and quieter.',
    }, { conversationId: 'c1' });
    assert.equal(chamadas.length, 1);
    assert.equal(chamadas[0].url, 'http://127.0.0.1:8091/v1/chat/completions');
    assert.equal(chamadas[0].body.model, 'heretic-27b');
    assert.equal(chamadas[0].init.headers.authorization, undefined);
    assert.match(chamadas[0].body.messages[0].content, /^You are a memory extractor for a personal AI design assistant\./);
    assert.match(chamadas[0].body.messages[1].content, /## User message\nRemember that I prefer dark mode/);
    const [entry] = memoria.listarEntradas(f.projetoDir);
    assert.equal(memoria.lerEntrada(f.projetoDir, entry.id).body, 'Prefers dark mode for demos.');
    const [registro] = memoria.listarExtracoes(f.projetoDir);
    assert.equal(registro.phase, 'success');
    assert.deepEqual(registro.provider, { kind: 'openai', model: 'heretic-27b', credentialSource: 'chat-byok' });
  });

  test('an explicit memory-config provider wins over Same as chat', async t => {
    const { fetch, chamadas } = fetchFalso({ entries: [] });
    const llm = criarLlmDeChat({ chatProvider: async () => LOCAL, fetch, env: {} });
    const f = estudio(t, { llm });
    await f.patchConfig({
      chatExtractionEnabled: true,
      extraction: { provider: 'openai', model: 'gpt-5-mini', baseUrl: 'https://proxy.example/v1', apiKey: 'sk-test' },
    });
    await f.api.enviar({ projeto: f.id, texto: 'Remember: cobalt headings.' });
    f.fechar(1, 'Ok.');
    await espera();
    assert.equal(chamadas.length, 1);
    assert.equal(chamadas[0].url, 'https://proxy.example/v1/chat/completions');
    assert.equal(chamadas[0].body.model, 'gpt-5-mini');
    assert.equal(chamadas[0].init.headers.authorization, 'Bearer sk-test');
  });

  test('no chat engine and no env key records the no-provider skip without calling anything', async t => {
    const { fetch, chamadas } = fetchFalso(UMA);
    const llm = criarLlmDeChat({ chatProvider: async () => null, fetch, env: {} });
    const f = estudio(t);
    const memoria = criarMemoriaEstudio({ llm });
    await f.patchConfig({ chatExtractionEnabled: true });
    await memoria.extrairComLLM(f.projetoDir, { userMessage: 'Remember: cobalt headings.' }, { conversationId: 'c1' });
    assert.equal(chamadas.length, 0);
    const [registro] = memoria.listarExtracoes(f.projetoDir);
    assert.equal(registro.phase, 'skipped');
    assert.equal(registro.reason, 'no-provider');
  });

  test('the post-run project extraction task is not answered by the chat extractor', async () => {
    const llm = criarLlmDeChat({ chatProvider: LOCAL, fetch: () => assert.fail('sem rede'), env: {} });
    assert.equal(await llm({ tarefa: 'extract_project_memory' }), null);
  });
});
