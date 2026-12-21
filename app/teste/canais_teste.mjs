// Teste dos canais Telegram, Slack e Discord (onda 18): servidor falso local, sem rede real.
// Telegram: leitor por arquivo de estado + envio simulado. Slack/Discord: desligados de fábrica, token via cofre de memória.
// Rodar: node teste/canais_teste.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as TG from '../servidor/canais/telegram.mjs';
import * as CON from '../servidor/canais/conectores.mjs';
import { cofreDeMemoria } from '../servidor/fontes/cofre.mjs';
import { ligarCanal, desligarCanal } from '../servidor/conectores/rotas.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

const AGORA = Date.parse('2026-11-16T12:00:00Z');
const H = 3_600_000;
const DIR_BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-canais-'));
const ENV_CANAIS = {
    slack: process.env.KOEMA_CANAL_SLACK_LIGADO,
    discord: process.env.KOEMA_CANAL_DISCORD_LIGADO,
};

function limpa() { fs.rmSync(DIR_BASE, { recursive: true, force: true }); }
test.after(() => {
    limpa();
    for (const [nome, valor] of Object.entries(ENV_CANAIS)) {
        const chave = `KOEMA_CANAL_${nome.toUpperCase()}_LIGADO`;
        if (valor === undefined) delete process.env[chave];
        else process.env[chave] = valor;
    }
});

// ── Telegram: leitor por arquivo de estado ─────────────────────────────────────────────────────────────────
test('telegram: lista mensagens do arquivo de estado, filtra janela e ignora minhas', async () => {
    const dir = path.join(DIR_BASE, 'tg-lista');
    fs.mkdirSync(dir, { recursive: true });
    const arqEstado = path.join(dir, 'inbox.json');
    const mensagens = [
        { id: 'tg_1', texto: 'Preciso do relatório', nome: 'Ana', quando: AGORA - 1 * H, chat: 'chat_ana' },
        { id: 'tg_2', texto: 'Ok, enviado', minha: true, quando: AGORA - 2 * H, chat: 'chat_beto' },
        { id: 'tg_3', texto: 'Quando entrega?', nome: 'Caio', quando: AGORA - 3 * H, chat: 'chat_caio' },
        { id: 'tg_4', texto: 'Antiga', nome: 'Dora', quando: AGORA - 10 * 86_400_000, chat: 'chat_dora' },
    ];
    fs.writeFileSync(arqEstado, JSON.stringify({ mensagens }));
    const leitor = TG.leitorTelegram({ arqEstado, urlLeitura: null });
    const r = await leitor.listar({ agora: AGORA, janelaDias: 7 });
    assert.equal(r.ok, true);
    assert.equal(r.itens.length, 2);
    assert.equal(r.itens[0].canal, 'telegram');
    assert.equal(r.itens[0].nome, 'Ana');
    assert.equal(r.itens[1].nome, 'Caio');
    assert.equal(r.contagem.sem_resposta, 2);
});

test('telegram: endpoint HTTP tem prioridade sobre arquivo', async () => {
    const dir = path.join(DIR_BASE, 'tg-http');
    fs.mkdirSync(dir, { recursive: true });
    const arqEstado = path.join(dir, 'inbox.json');
    fs.writeFileSync(arqEstado, JSON.stringify({ mensagens: [{ id: 'arq', texto: 'do arquivo', quando: AGORA }] }));
    const http = await import('node:http');
    const server = http.createServer((_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ mensagens: [{ id: 'http_1', texto: 'do http', nome: 'HTTP', quando: AGORA - H, chat: 'c1' }] }));
    });
    await new Promise((ok) => server.listen(8802, '127.0.0.1', ok));
    try {
        const leitor = TG.leitorTelegram({ urlLeitura: 'http://127.0.0.1:8802/mensagens', arqEstado });
        const r = await leitor.listar({ agora: AGORA });
        assert.equal(r.ok, true);
        assert.equal(r.itens.length, 1);
        assert.equal(r.itens[0].id, 'http_1');
    } finally {
        server.close();
    }
});

test('telegram: serviço inexistente retorna 503 sem erro bruto', async () => {
    const leitor = TG.leitorTelegram({ urlLeitura: null, arqEstado: '/caminho/que/nao/existe/inbox.json' });
    const r = await leitor.listar({ agora: AGORA });
    assert.equal(r.ok, false);
    assert.equal(r.status, 503);
    assert.match(r.motivo, /não encontrado/);
    assert.ok(!/\/caminho|ENOENT/.test(r.motivo), 'sem caminho absoluto no motivo');
});

// ── Telegram: fluxo completo de resposta ───────────────────────────────────────────────────────────────────
test('telegram: pedir → preparar → enviar com confirmação; recusa sem confirmação', async () => {
    const dir = path.join(DIR_BASE, 'tg-fluxo');
    const envios = [];
    const canal = TG.criarCanalTelegram({
        dir,
        leitor: { listar: async () => ({ ok: true, status: 200, itens: [
            { id: 'm1', nome: 'Ana', texto: 'Oi', quando: AGORA - H, canal: 'telegram', chat: 'c_ana', tipo: 'texto' },
        ], parcial: false, contagem: { total: 1, sem_resposta: 1, estacionadas: 0, falhas: 0 } }) },
        enviarServico: async (c) => { envios.push(c); return { enviado: true, chat: c.chat, texto: c.texto }; },
        agora: () => AGORA,
        cacheMs: 0,
    });
    const lista = await canal.listar();
    assert.equal(lista.itens.length, 1);
    const pedido = await canal.pedir({ chat: 'c_ana' });
    assert.equal(pedido.ok, true);
    assert.match(pedido.pedido.pergunta, /Telegram/);
    const previa = await canal.preparar({ pedido: pedido.pedido.id, texto: 'mando hoje' });
    assert.equal(previa.texto_final, 'Koema aqui: mando hoje');
    // Sem confirmação
    const semConf = await canal.enviar({ pedido: pedido.pedido.id, chat: 'c_ana', texto: previa.texto_final });
    assert.equal(semConf.ok, false);
    assert.match(semConf.erro, /sem confirmação/);
    // Com confirmação (mesma instância, mesmo pedido)
    const ok = await canal.enviar({ pedido: pedido.pedido.id, chat: 'c_ana', texto: previa.texto_final, confirmar: true });
    assert.equal(ok.enviado, true);
    assert.equal(envios.length, 1);
    assert.equal(envios[0].texto, 'Koema aqui: mando hoje');
    // Registro gravado
    const reg = fs.readFileSync(path.join(dir, 'envios.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(reg.length, 1);
    assert.equal(reg[0].canal, 'telegram');
    assert.equal(reg[0].ok, true);
});

// ── Slack/Discord: desligados de fábrica ───────────────────────────────────────────────────────────────────
test('slack/discord: desligados de fábrica retornam 503 com motivo claro', async () => {
    delete process.env.KOEMA_CANAL_SLACK_LIGADO;
    delete process.env.KOEMA_CANAL_DISCORD_LIGADO;
    const cofre = cofreDeMemoria();
    // D683: sem env var e sem preferência (não passada aqui) = desligado; a frase agora cobre as duas formas de ligar.
    const rs = await CON.slack.listar({ cofre, agora: AGORA });
    assert.equal(rs.ok, false);
    assert.equal(rs.status, 503);
    assert.match(rs.motivo, /desligado/);
    const rd = await CON.discord.listar({ cofre, agora: AGORA });
    assert.equal(rd.ok, false);
    assert.match(rd.motivo, /desligado/);
});

test('slack: ligado mas sem token no cofre retorna 503', async () => {
    process.env.KOEMA_CANAL_SLACK_LIGADO = '1';
    const cofre = cofreDeMemoria();
    const r = await CON.slack.listar({ cofre, agora: AGORA });
    assert.equal(r.ok, false);
    assert.match(r.motivo, /token não está no cofre/);
    delete process.env.KOEMA_CANAL_SLACK_LIGADO;
});

test('slack: ligado com token no cofre tenta API e falha sem rede ou com erro legível', async () => {
    process.env.KOEMA_CANAL_SLACK_LIGADO = '1';
    const cofre = cofreDeMemoria();
    await cofre.guardar('slack', 'xoxb-falso-token');
    const r = await CON.slack.listar({ cofre, agora: AGORA });
    // Pode falhar (sem rede) ou retornar itens vazios se a API responder algo inesperado;
    // o importante é não lançar exceção e ter motivo legível quando falhar
    if (!r.ok) {
        assert.equal(r.status, 503);
        assert.match(r.motivo, /não respondeu|desligado|token/);
    } else {
        // Se por algum motivo a chamada passar (ex.: proxy local), aceita sem itens
        assert.ok(Array.isArray(r.itens));
    }
    delete process.env.KOEMA_CANAL_SLACK_LIGADO;
});

test('discord: estado mostra desligado sem token', async () => {
    delete process.env.KOEMA_CANAL_DISCORD_LIGADO;
    const cofre = cofreDeMemoria();
    const est = await CON.discord.estado({ cofre });
    assert.equal(est.ligado, false);
    assert.match(est.motivo, /desligado/);
});

// ── Agregador ──────────────────────────────────────────────────────────────────────────────────────────────
test('listarTodos: agrega canais e lista motivos dos desligados', async () => {
    delete process.env.KOEMA_CANAL_SLACK_LIGADO;
    delete process.env.KOEMA_CANAL_DISCORD_LIGADO;
    const cofre = cofreDeMemoria();
    const r = await CON.listarTodos({ conectores: [CON.slack, CON.discord], cofre, agora: AGORA });
    assert.equal(r.ok, true);
    assert.equal(r.itens.length, 0);
    assert.equal(r.motivos_desligados.length, 2);
    assert.ok(r.motivos_desligados.some((m) => m.includes('slack')));
    assert.ok(r.motivos_desligados.some((m) => m.includes('discord')));
});

// ── D683: botão liga/desliga por preferência em arquivo (sem variável de ambiente, sem reiniciar) ────────────
test('D683 criarPrefCanais: nasce tudo desligado (sem arquivo), grava e persiste em disco', async () => {
  const dir = path.join(DIR_BASE, 'd683-pref'); fs.mkdirSync(dir, { recursive: true });
  const arquivo = path.join(dir, 'canais_prefs.json');
  const pref1 = CON.criarPrefCanais({ arquivo });
  assert.deepEqual(pref1.ler(), { slack: false, discord: false }, 'sem arquivo = tudo desligado (padrão de fábrica)');
  pref1.gravar('slack', true);
  assert.equal(pref1.ligado('slack'), true);
  assert.equal(pref1.ligado('discord'), false, 'desligar/ligar um canal não mexe no outro');
  // outra instância, mesmo arquivo: lê o que foi gravado (persistiu de verdade, não só em memória)
  const pref2 = CON.criarPrefCanais({ arquivo });
  assert.deepEqual(pref2.ler(), { slack: true, discord: false });
});

test('D683 estado(): a preferência em arquivo liga o canal tanto quanto a variável de ambiente (OU lógico)', async () => {
  delete process.env.KOEMA_CANAL_SLACK_LIGADO;
  const dir = path.join(DIR_BASE, 'd683-estado'); fs.mkdirSync(dir, { recursive: true });
  const pref = CON.criarPrefCanais({ arquivo: path.join(dir, 'p.json') });
  const cofre = cofreDeMemoria();
  // sem env var e sem preferência: desligado
  let est = await CON.slack.estado({ cofre, preferencia: pref });
  assert.equal(est.ligado, false);
  // só a preferência (sem token ainda): continua desligado, motivo é falta de token
  pref.gravar('slack', true);
  est = await CON.slack.estado({ cofre, preferencia: pref });
  assert.equal(est.ligado, false);
  assert.match(est.motivo, /token não está no cofre/);
  // com token: ligado, só pela preferência (sem env var nenhuma)
  await cofre.guardar('slack', 'xoxb-token-de-teste');
  est = await CON.slack.estado({ cofre, preferencia: pref });
  assert.equal(est.ligado, true);
});

test('D683 ligarCanal: sem token no cofre, recusa (400) ANTES de pedir confirmação se o token não vier junto', async () => {
  const dir = path.join(DIR_BASE, 'd683-ligar-sem-token'); fs.mkdirSync(dir, { recursive: true });
  const pref = CON.criarPrefCanais({ arquivo: path.join(dir, 'p.json') });
  const cofre = cofreDeMemoria();
  await assert.rejects(() => ligarCanal({ id: 'slack' }, { preferencia: pref, cofre }), (e) => e.status === 400);
  await assert.rejects(() => ligarCanal({ id: 'slack', token: 'curto' }, { preferencia: pref, cofre }), (e) => e.status === 400, 'token curto demais');
  await assert.rejects(() => ligarCanal({ id: 'slack', token: 'tem espaço no meio' }, { preferencia: pref, cofre }), (e) => e.status === 400, 'token com espaço');
  assert.equal(pref.ligado('slack'), false, 'nada foi ligado');
});

test('D683 ligarCanal: COM token novo — pede confirmação, guarda no cofre certo e liga a preferência', async () => {
  const dir = path.join(DIR_BASE, 'd683-ligar-com-token'); fs.mkdirSync(dir, { recursive: true });
  const pref = CON.criarPrefCanais({ arquivo: path.join(dir, 'p.json') });
  const cofre = cofreDeMemoria();
  const r = await confirmaPelaTela((c) => ligarCanal(c, { preferencia: pref, cofre }), { id: 'discord', token: 'token-do-bot-discord-123' });
  assert.equal(r.ligado, true);
  assert.equal(pref.ligado('discord'), true);
  const guardado = await cofre.ler('discord');
  assert.equal(guardado.ok, true); assert.equal(guardado.segredo, 'token-do-bot-discord-123');
  // o canal de verdade (CON.discord) agora relata ligado, pela MESMA preferência e pelo MESMO cofre
  const est = await CON.discord.estado({ cofre, preferencia: pref });
  assert.equal(est.ligado, true);
});

test('D683 ligarCanal: token JÁ no cofre — não pede token de novo (nem olha corpo.token), só liga a preferência', async () => {
  const dir = path.join(DIR_BASE, 'd683-ligar-ja-tem'); fs.mkdirSync(dir, { recursive: true });
  const pref = CON.criarPrefCanais({ arquivo: path.join(dir, 'p.json') });
  const cofre = cofreDeMemoria();
  await cofre.guardar('slack', 'xoxb-ja-estava-aqui');
  const r = await confirmaPelaTela((c) => ligarCanal(c, { preferencia: pref, cofre }), { id: 'slack' }); // sem token no corpo
  assert.equal(r.ligado, true);
  const guardado = await cofre.ler('slack');
  assert.equal(guardado.segredo, 'xoxb-ja-estava-aqui', 'o token antigo não foi trocado');
});

test('D683 desligarCanal: liga, desliga, e o token continua no cofre (desligar não apaga)', async () => {
  const dir = path.join(DIR_BASE, 'd683-desligar'); fs.mkdirSync(dir, { recursive: true });
  const pref = CON.criarPrefCanais({ arquivo: path.join(dir, 'p.json') });
  const cofre = cofreDeMemoria();
  await confirmaPelaTela((c) => ligarCanal(c, { preferencia: pref, cofre }), { id: 'slack', token: 'xoxb-para-desligar-depois' });
  assert.equal(pref.ligado('slack'), true);
  const r = await confirmaPelaTela((c) => desligarCanal(c, { preferencia: pref }), { id: 'slack' });
  assert.equal(r.ligado, false);
  assert.equal(pref.ligado('slack'), false);
  const guardado = await cofre.ler('slack');
  assert.equal(guardado.ok, true, 'token continua no cofre depois de desligar');
});

test('D683 ligarCanal/desligarCanal: canal desconhecido (400); sem preferência configurada (503)', async () => {
  const dir = path.join(DIR_BASE, 'd683-erros'); fs.mkdirSync(dir, { recursive: true });
  const pref = CON.criarPrefCanais({ arquivo: path.join(dir, 'p.json') });
  await assert.rejects(() => ligarCanal({ id: 'telegram', confirmado: true }, { preferencia: pref }), (e) => e.status === 400);
  await assert.rejects(() => desligarCanal({ id: 'nao-existe', confirmado: true }, { preferencia: pref }), (e) => e.status === 400);
  await assert.rejects(() => ligarCanal({ id: 'slack', token: 'xoxb-qualquer', confirmado: true }, {}), (e) => e.status === 503);
  await assert.rejects(() => desligarCanal({ id: 'slack', confirmado: true }, {}), (e) => e.status === 503);
});

limpa();
// D1041 · conversa cuja última mensagem é minha some da lista; envio vai ao serviço local (só JSON, motivo volta)
test('telegram: resposta minha mais nova encerra a conversa; envio pelo serviço local', async () => {
    const dir = path.join(DIR_BASE, 'tg-respondido');
    fs.mkdirSync(dir, { recursive: true });
    const arqEstado = path.join(dir, 'inbox.json');
    fs.writeFileSync(arqEstado, JSON.stringify({ mensagens: [
        { id: 'tg_9', texto: 'Koema aqui: feito', minha: true, quando: AGORA - 1 * H, chat: 'c1' },
        { id: 'tg_8', texto: 'faz isso', quando: AGORA - 2 * H, chat: 'c1' },
        { id: 'tg_7', texto: 'e aquilo?', quando: AGORA - 3 * H, chat: 'c2' },
    ] }));
    const r = await TG.leitorTelegram({ arqEstado, urlLeitura: null }).listar({ agora: AGORA });
    assert.deepEqual(r.itens.map((i) => i.id), ['tg_7']);
    const http = await import('node:http');
    const vistos = [];
    const server = http.createServer((req, res) => {
        let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
            vistos.push({ tipo: req.headers['content-type'], corpo: JSON.parse(b) });
            const ok = JSON.parse(b).chat === 'c2';
            res.writeHead(ok ? 200 : 403, { 'content-type': 'application/json' });
            res.end(JSON.stringify(ok ? { enviado: true } : { enviado: false, motivo: 'so o chat do dono' }));
        });
    });
    await new Promise((ok) => server.listen(8803, '127.0.0.1', ok));
    try {
        const env = TG.enviarTelegramServico('http://127.0.0.1:8803/enviar');
        assert.deepEqual(await env({ chat: 'c2', texto: 'Koema aqui: oi' }), { enviado: true, motivo: null });
        assert.deepEqual(await env({ chat: 'outro', texto: 'x' }), { enviado: false, motivo: 'so o chat do dono' });
        assert.equal(vistos[0].tipo, 'application/json');
        assert.deepEqual(vistos[0].corpo, { chat: 'c2', texto: 'Koema aqui: oi' });
    } finally { server.close(); }
});
