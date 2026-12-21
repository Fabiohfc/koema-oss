import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarMemoriaEstudio } from '../servidor/estudio/od/memoria.mjs';
import { criarEstudio } from '../servidor/estudio/estudio.mjs';

const assets = fileURLToPath(new URL('../servidor/estudio/od/', import.meta.url));
const temporarios = new Set();
test.after(() => { for (const dir of temporarios) fs.rmSync(dir, { recursive: true, force: true }); });
const espera = () => new Promise(resolve => setTimeout(resolve, 20));
const esperaAte = async (condicao, teto = 15000) => {
  const fim = Date.now() + teto;
  while (Date.now() < fim) {
    if (condicao()) return true;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return condicao();
};

function perfil(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od211-turno-'));
  temporarios.add(dir);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Estúdio com harness falso: cada envio abre um turno com turn.start + message.user, como harness.mjs:1615.
function estudio(t, { llm = null } = {}) {
  const dir = perfil(t);
  let n = 0;
  const sessions = new Map();
  const listeners = new Map();
  const sent = [];
  const harness = () => ({
    novaSessao: () => {
      const sessao = `s_${String(++n).padStart(16, '0')}`;
      sessions.set(sessao, []);
      return { sessao };
    },
    assinar: (sessao, fn) => { listeners.set(sessao, fn); },
    enviar: (sessao, texto, origem, options = {}) => {
      const turno = sent.filter(x => x.sessao === sessao).length + 1;
      sent.push({ sessao, texto, origem, turno, options });
      const cliente = origem?.id ? { id: origem.id, tipo: origem.tipo || '' } : undefined;
      const eventos = sessions.get(sessao);
      eventos.push({ type: 'turn.start', turn: turno, seq: eventos.length + 1, payload: cliente ? { cliente } : {} });
      eventos.push({ type: 'message.user', turn: turno, seq: eventos.length + 1, payload: { text: texto } });
      return { sessao, turno };
    },
    enviarInterno: (sessao, texto, origem, options = {}) => {
      const turno = sent.filter(x => x.sessao === sessao).length + 1;
      sent.push({ sessao, texto, origem, turno, options, interno: true });
      const eventos = sessions.get(sessao);
      eventos.push({ type: 'turn.start', turn: turno, seq: eventos.length + 1, payload: { cliente: origem } });
      eventos.push({ type: 'message.internal', turn: turno, seq: eventos.length + 1, payload: { text: texto } });
      return { sessao, turno };
    },
    desde: sessao => ({ eventos: sessions.get(sessao) || [] }),
    memoriaPara: async () => '',
  });
  const api = criarEstudio({
    raiz: path.join(dir, 'estudio'), harness, assets, llmMemoria: llm,
    agora: () => '2026-12-10T00:00:00.000Z',
  });
  const fechar = (sessao, turno, texto) => {
    const eventos = sessions.get(sessao);
    const envio = sent.find(x => x.sessao === sessao && x.turno === turno);
    if (envio?.options?.streamProtocol) {
      const protocolo = envio.options.streamProtocol();
      protocolo.push(texto);
      const { parsed } = protocolo.finish();
      envio.options.onProtocolFinish(parsed, texto, turno);
      texto = parsed.visibleText;
    }
    eventos.push({ type: 'message.end', turn: turno, seq: eventos.length + 1, payload: { text: texto } });
    const fim = { type: 'turn.end', turn: turno, seq: eventos.length + 1, payload: { reason: 'completed' } };
    eventos.push(fim);
    listeners.get(sessao)({ evento: fim });
  };
  const projetoDir = id => path.join(dir, 'estudio', 'projetos', id);
  const profileDir = path.join(dir, 'estudio', 'memoria-perfil');
  return { api, sent, fechar, projetoDir, profileDir };
}

describe('OD211 · memory-extraction-default-off.test.ts', () => {
  test('defaults chatExtractionEnabled to OFF when no config exists', t => {
    const cfg = criarMemoriaEstudio().lerConfiguracao(perfil(t));
    assert.equal(cfg.enabled, true);
    assert.equal(cfg.chatExtractionEnabled, false);
    // profileEnabled do OD não tem campo na Koema: o perfil (comporCorpo) é sempre injetado no prompt.
  });

  test('defaults chatExtractionEnabled to OFF for configs written before the flag existed', t => {
    const dir = perfil(t);
    fs.writeFileSync(path.join(dir, '.estudio-memory-config.json'), JSON.stringify({ enabled: true }));
    assert.equal(criarMemoriaEstudio().lerConfiguracao(dir).chatExtractionEnabled, false);
  });

  // OD usa extractFromMessage (pacote heurístico, aposentado); na Koema a extração de chat é extrairComLLM.
  test('writes nothing for marker-looking chat messages under the default config', async t => {
    const dir = perfil(t);
    let calls = 0;
    const memory = criarMemoriaEstudio({ llm: async () => { calls++; return [{ texto: '用户所在地：开做' }]; } });
    const changed = await memory.extrairComLLM(dir, {
      userMessage: '别问了，给我在首屏补一张决定性 hero 图，直接开做：',
      assistantMessage: 'ok',
    });
    assert.deepEqual(changed, []);
    assert.equal(calls, 0);
    assert.deepEqual(memory.ler(dir).items, []);
  });

  test('still honors an explicit opt-in', async t => {
    const dir = perfil(t);
    const memory = criarMemoriaEstudio({ llm: async () => [{
      type: 'feedback', name: '主色', description: '项目颜色偏好', body: '主色永远用品牌绿',
    }] });
    memory.salvarConfiguracao(dir, { chatExtractionEnabled: true });
    const changed = await memory.extrairComLLM(dir, { userMessage: '记住：主色永远用品牌绿', assistantMessage: '' });
    assert.ok(changed.length > 0);
  });

  test('round-trips an explicit opt-in through writeMemoryConfig', t => {
    const dir = perfil(t);
    const memory = criarMemoriaEstudio();
    memory.salvarConfiguracao(dir, { chatExtractionEnabled: true });
    assert.equal(memory.lerConfiguracao(dir).chatExtractionEnabled, true);
    memory.salvarConfiguracao(dir, { verifyEnabled: false });
    assert.equal(memory.lerConfiguracao(dir).chatExtractionEnabled, true);
    memory.salvarConfiguracao(dir, { chatExtractionEnabled: false });
    assert.equal(memory.lerConfiguracao(dir).chatExtractionEnabled, false);
  });
});

describe('OD211 · memory-llm.ts:1213 · gates de collectProposedEntries', () => {
  test('memória desligada registra skip memory-disabled com origem', async t => {
    const dir = perfil(t);
    const memory = criarMemoriaEstudio({ llm: async () => { throw new Error('não deveria chamar'); } });
    memory.salvarConfiguracao(dir, { enabled: false, chatExtractionEnabled: true });
    const origem = { projectId: 'p', conversationId: 'c', runId: 'r' };
    assert.deepEqual(await memory.extrairComLLM(dir, { userMessage: 'x' }, { extractionOrigin: origem }), []);
    const [registro] = memory.listarExtracoes(dir);
    assert.equal(registro.reason, 'memory-disabled');
    assert.deepEqual(registro.extractionOrigin, origem);
  });

  test('mensagem vazia registra skip empty-message; sem llm registra no-provider', async t => {
    const dir = perfil(t);
    const memory = criarMemoriaEstudio();
    memory.salvarConfiguracao(dir, { chatExtractionEnabled: true });
    await memory.extrairComLLM(dir, { userMessage: '   ' });
    await memory.extrairComLLM(dir, { userMessage: 'Prefer blue' });
    assert.deepEqual(memory.listarExtracoes(dir).map(r => r.reason), ['no-provider', 'empty-message']);
  });

  test('opt-in sem conversa desligada não registra nada (OD não grava skip desse gate)', async t => {
    const dir = perfil(t);
    const memory = criarMemoriaEstudio({ llm: async () => [] });
    await memory.extrairComLLM(dir, { userMessage: 'Prefer blue' });
    assert.deepEqual(memory.listarExtracoes(dir), []);
  });

  test('corrida com provider registra running → success com origem', async t => {
    const dir = perfil(t);
    const memory = criarMemoriaEstudio({ llm: async () => [{
      type: 'feedback', name: 'Cobalt headings', description: 'Project heading preference',
      body: 'Use cobalt blue headings',
    }] });
    memory.salvarConfiguracao(dir, { chatExtractionEnabled: true });
    const origem = { projectId: 'p', conversationId: 'c', runId: 'r', assistantMessageId: 'm' };
    await memory.extrairComLLM(dir, { userMessage: 'Remember cobalt' }, { extractionOrigin: origem });
    const [registro] = memory.listarExtracoes(dir);
    assert.equal(registro.phase, 'success');
    assert.equal(registro.writtenCount, 1);
    assert.deepEqual(registro.extractionOrigin, origem);
  });
});

describe('OD211 · server-memory-extraction-origin.test.ts', () => {
  test('threads the authoritative run identity to child-close extraction', async t => {
    const calls = [];
    const f = estudio(t, { llm: async contexto => { calls.push(contexto); return []; } });
    const { id, sessao } = f.api.criarProjeto({ nome: 'Origem', kind: 'prototype' });
    criarMemoriaEstudio().salvarConfiguracao(f.profileDir, { chatExtractionEnabled: true });
    await f.api.enviar({ projeto: id, texto: 'Remember: use cobalt blue for project headings' });
    f.fechar(sessao, 1, 'Lesson prepared.');
    await espera();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].extractionOrigin, {
      projectId: id, conversationId: sessao, runId: `${sessao}:1`, assistantMessageId: '3',
    });
  });

  const motivo = 'motivo: rota HTTP /api/memory/extract e pacote heurístico do OD não existem na Koema '
    + '(extração de chat só pelo fim de turno do Estúdio, testado acima)';
  test.skip(`preserves the existing explicit HTTP project/conversation fields — ${motivo}`);
  test.skip(`leaves old unscoped HTTP extraction unowned — ${motivo}`);
  test.skip(`preserves the BYOK sending draft in both HTTP phases — ${motivo}`);
});

describe('Koema · fim de turno do Estúdio dispara a extração de memória', () => {
  test('turno concluído com opt-in chama o extrator uma vez com o texto do usuário e da resposta', async t => {
    const calls = [];
    const f = estudio(t, { llm: async contexto => { calls.push(contexto); return []; } });
    const { id, sessao } = f.api.criarProjeto({ nome: 'Opt-in', kind: 'prototype' });
    criarMemoriaEstudio().salvarConfiguracao(f.profileDir, { chatExtractionEnabled: true });
    await f.api.enviar({ projeto: id, texto: 'Prefiro títulos em azul cobalto.' });
    f.fechar(sessao, 1, 'Entendido, títulos em azul cobalto.');
    await espera();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].userMessage, 'Prefiro títulos em azul cobalto.');
    assert.equal(calls[0].assistantMessage, 'Entendido, títulos em azul cobalto.');
  });

  test('com a configuração padrão o extrator não é chamado', async t => {
    let calls = 0;
    const f = estudio(t, { llm: async () => { calls++; return []; } });
    const { id, sessao } = f.api.criarProjeto({ nome: 'Padrão', kind: 'prototype' });
    await f.api.enviar({ projeto: id, texto: 'Prefiro títulos em azul cobalto.' });
    f.fechar(sessao, 1, 'Ok.');
    await espera();
    assert.equal(calls, 0);
  });

  test('turno de automação fica fora e falha do extrator não trava a continuação', async t => {
    const calls = [];
    const f = estudio(t, { llm: async contexto => { calls.push(contexto); throw new Error('provider offline'); } });
    const { id, sessao } = f.api.criarProjeto({ nome: 'Auto', kind: 'prototype' });
    criarMemoriaEstudio().salvarConfiguracao(f.profileDir, { chatExtractionEnabled: true });
    // como na tela real: o pedido do usuário chega com o cliente da tela e tipo 'automação' (r40)
    await f.api.enviar({ projeto: id, texto: 'Crie um protótipo.', origem: { id: 'tela-r40', tipo: 'automação' } });
    const key = /<od-production-ready key="([a-f0-9]{16})" \/>/.exec(
      f.sent[0].options.clientSystemPrompt,
    )[1];
    f.fechar(sessao, 1, `Plano pronto.\n<od-production-ready key="${key}" />`);
    assert.ok(await esperaAte(() => f.sent.length === 2), 'a continuação do plano deve ser enviada');
    assert.equal(f.sent.length, 2, 'a continuação automática segue mesmo com o extrator falhando');
    assert.equal(f.sent[1].origem.id, 'continua_auto');
    f.fechar(sessao, 2, 'Produção concluída.');
    assert.ok(await esperaAte(() => calls.length === 1), 'a extração do turno de chat deve terminar');
    assert.equal(calls.length, 1, 'só o turno do usuário vai ao extrator');
  });
  test('memória extraída entra no system do turno seguinte mesmo sem casar com o pedido (r41)', async t => {
    const f = estudio(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Casa', kind: 'prototype' });
    criarMemoriaEstudio().salvarEntrada(f.profileDir, {
      type: 'feedback', name: 'Rodapé', description: 'Regra de apresentação.',
      body: 'Rodapé durável: Feito no ensaio do Estúdio.',
    });
    await f.api.enviar({ projeto: id, texto: 'Agora crie outra peça para esta cafeteria.' });
    assert.match(f.api.sistemaDaSessao(sessao), /Rodapé durável: Feito no ensaio do Estúdio\./);
  });
  test('limpar por ids apaga só os ids pedidos e preserva o resto (auditor hostil 10/12)', t => {
    const dir = perfil(t), m = criarMemoriaEstudio();
    m.adicionar(dir, { texto: 'Nota A do ensaio.' }); m.adicionar(dir, { texto: 'Nota B do ensaio.' });
    const [a] = m.ler(dir).items;
    assert.deepEqual(m.limpar(dir, { ids: [a.id] }), { removidos: 1, restantes: 1 });
    assert.deepEqual(m.ler(dir).items.map(i => i.texto), ['Nota B do ensaio.']);
  });
});
