// r24 (B) · porta ocupada por outro programa ou por um Koema de OUTRA versão: o app sobe o seu em outra porta, e o aperto de mão
// (versão do app + id da partida) faz a tela e o app recusarem um servidor errado, com frase de leigo. Servidores falsos em 127.0.0.1.
// Rodar: node --test teste/r24_porta_aperto_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { decideConvivencia, identidadeDoServidor, servidorCerto, ROTA_IDENTIDADE, FRASE_OUTRO_KOEMA, ehInstancia } from '../servidor/plataforma/identidade.mjs';
import { portaLivre } from '../servidor/plataforma/portas.mjs';
import { carregarTs } from './_carregar_ts.mjs';
import { sobe } from './_servidor_vivo.mjs';

const ID = (c) => c.repeat(32), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'r24-porta-')); after(() => fs.rmSync(TMP, { recursive: true, force: true }));
// servidor falso "Koema" de outra versão (ou antigo, sem a rota de identidade), no estilo do servidor de teste r20 que ficou vivo no maquina-b
const falsoKoema = (versao) => new Promise((ok) => { const s = http.createServer((req, res) => {
  if (req.url === ROTA_IDENTIDADE && versao) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ app: 'koema', versao_app: versao, instancia: ID('a') })); }
  if (req.url === '/') { res.writeHead(200); return res.end('<meta name="koema-token" content="' + '0'.repeat(64) + '">'); }
  res.writeHead(404); res.end('{}'); });
  s.listen(0, '127.0.0.1', () => ok({ s, porta: s.address().port, fecha: () => new Promise((f) => { s.closeAllConnections(); s.close(f); }) })); });

test('decideConvivencia: só aproveita Koema da MESMA versão; antigo (sem aperto de mão) e outra versão são ignorados', () => {
  const v = '1.1.8', ok = { app: 'koema', versao_app: v, instancia: ID('b') };
  assert.equal(decideConvivencia({ quemResponde: 'nada', resposta: null, versaoApp: v }), 'livre');
  assert.equal(decideConvivencia({ quemResponde: 'outro', resposta: null, versaoApp: v }), 'outra_porta');
  assert.equal(decideConvivencia({ quemResponde: 'koema', resposta: ok, versaoApp: v }), 'usar_este');
  assert.equal(decideConvivencia({ quemResponde: 'koema', resposta: { ...ok, versao_app: '1.1.4' }, versaoApp: v }), 'outra_porta');
  assert.equal(decideConvivencia({ quemResponde: 'koema', resposta: null, versaoApp: v }), 'outra_porta', 'servidor r20 sem a rota nova');
  assert.equal(decideConvivencia({ quemResponde: 'koema', resposta: { ...ok, instancia: 'curto' }, versaoApp: v }), 'outra_porta');
  assert.equal(decideConvivencia({ quemResponde: 'koema', resposta: ok, versaoApp: v, instanciaNossa: ID('b') }), 'nosso');
  assert.equal(decideConvivencia({ quemResponde: 'koema', resposta: ok, versaoApp: '', instanciaNossa: null }), 'outra_porta', 'sem versão do app não aproveita ninguém');
});

test('servidorCerto (tela): recusa só quando as duas versões são conhecidas e diferem', () => {
  assert.equal(servidorCerto({ versaoDaPagina: '1.1.8', agora: { versao_app: '1.1.8' } }), true);
  assert.equal(servidorCerto({ versaoDaPagina: '1.1.8', agora: { versao_app: '0.9.0' } }), false);
  assert.equal(servidorCerto({ versaoDaPagina: '', agora: { versao_app: '0.9.0' } }), true);
  assert.equal(servidorCerto({ versaoDaPagina: '1.1.8', agora: null }), true);
});

test('porta de sempre ocupada por um Koema de outra versão: a próxima livre é escolhida e a 3030 do outro não é usada', async () => {
  const velho = await falsoKoema('1.1.4');
  try {
    const resp = await (await fetch(`http://127.0.0.1:${velho.porta}${ROTA_IDENTIDADE}`)).json();
    assert.equal(decideConvivencia({ quemResponde: 'koema', resposta: resp, versaoApp: '1.1.8' }), 'outra_porta');
    const { porta, preferida } = await portaLivre(velho.porta); assert.equal(preferida, false); assert.notEqual(porta, velho.porta);
    const ant = await falsoKoema(null); // servidor antigo: nenhuma rota de identidade
    assert.equal((await fetch(`http://127.0.0.1:${ant.porta}${ROTA_IDENTIDADE}`)).status, 404); await ant.fecha();
  } finally { await velho.fecha(); }
});

test('servidor real: /identidade-koema sem token devolve só versão e id da partida; a instância ditada pelo app vale; HTML traz a versão', async () => {
  const dist = path.join(TMP, 'dist'); fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><meta name="koema-token" content="__KOEMA_TOKEN__"><meta name="koema-versao" content="__KOEMA_VERSAO__">');
  const s = await sobe({ ensaio: true, amb: { KOEMA_APP_VERSAO: '1.1.8', KOEMA_UI_INSTANCIA: ID('c'), KOEMA_UI_DIST: dist } });
  try {
    const r = await fetch(s.B + ROTA_IDENTIDADE); assert.equal(r.status, 200);
    const d = await r.json(); assert.deepEqual(d, { app: 'koema', versao_app: '1.1.8', instancia: ID('c') });
    assert.equal((await fetch(s.B + ROTA_IDENTIDADE, { method: 'POST' })).status, 405);
    const comHost = await new Promise((ok) => http.get({ host: '127.0.0.1', port: s.porta, path: ROTA_IDENTIDADE, headers: { host: 'exemplo.com' } }, (r) => { r.resume(); ok(r.statusCode); })); assert.equal(comHost, 403, 'Host estranho (DNS rebinding) não passa');
    assert.match(await (await fetch(s.B + '/')).text(), /<meta name="koema-versao" content="1.1.8"/);
    assert.ok(!JSON.stringify(d).includes(os.homedir()) && !/token|caminho|usuario/i.test(JSON.stringify(d)));
  } finally { await s.fecha(); }
  const s2 = await sobe({ ensaio: true }); // sem instância ditada: sorteia uma de 32 hex, diferente a cada partida
  try { const d = await (await fetch(s2.B + ROTA_IDENTIDADE)).json(); assert.ok(ehInstancia(d.instancia)); assert.notEqual(d.instancia, ID('c')); } finally { await s2.fecha(); }
});

test('tela (aperto.ts): a mesma frase do servidor; recusa servidor de outra versão e mostra o aviso; ignora marcador cru', async () => {
  const m = await carregarTs(new URL('../src/v2/koema/aperto.ts', import.meta.url));
  assert.equal(m.FRASE_OUTRO_KOEMA, FRASE_OUTRO_KOEMA); assert.equal(FRASE_OUTRO_KOEMA, 'Há outro Koema aberto neste computador; feche-o e abra de novo.');
  assert.equal(m.servidorCerto('1.1.8', { versao_app: '1.1.4' }), false); assert.equal(m.servidorCerto('1.1.8', { versao_app: '1.1.8' }), true); assert.equal(m.servidorCerto('', { versao_app: '1' }), true);
  // com DOM mínimo: página 1.1.8 e servidor de outra versão => aviso na tela; servidor igual => nada
  const corpo = [], metas = { 'koema-versao': '1.1.8' };
  globalThis.document = { querySelector: (q) => { const n = /koema-versao/.exec(q) ? 'koema-versao' : ''; return n ? { content: metas[n] } : null; }, createElement: () => ({ setAttribute() {}, style: {}, textContent: '' }), body: { appendChild: (e) => corpo.push(e) } };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ versao_app: '1.1.8' }) });
  assert.equal(await m.confereServidor(), true); assert.equal(corpo.length, 0);
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ versao_app: '1.1.4' }) });
  assert.equal(await m.confereServidor(), false); assert.equal(corpo.length, 1); assert.equal(corpo[0].textContent, FRASE_OUTRO_KOEMA);
  metas['koema-versao'] = '__KOEMA_VERSAO__'; corpo.length = 0; assert.equal(await m.confereServidor(), true, 'marcador cru = versão desconhecida'); assert.equal(corpo.length, 0);
  globalThis.fetch = async () => { throw new Error('sem rede'); }; metas['koema-versao'] = '1.1.8'; assert.equal(await m.confereServidor(), true, 'falha de rede não derruba a tela');
});

test('app (main.ts): decide pela versão, dita a instância ao filho, só abre a janela na instância dele; não sobra o retorno antigo', () => {
  const f = fs.readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8');
  assert.match(f, /decideConvivencia\(\{ quemResponde: quem/); assert.match(f, /KOEMA_UI_INSTANCIA: instanciaNossa/);
  assert.match(f, /identidadeNaPorta\(\)\)\?\.instancia !== instanciaNossa/); assert.match(f, /paginaOutroKoema/); assert.match(f, /FRASE_OUTRO_KOEMA/);
  assert.ok(!/if \(quem === 'koema'\) \{ log\('ponte já no ar e não é filha deste app/.test(f), 'o retorno incondicional com qualquer Koema voltou');
  assert.match(f, /portaLivre\(Number\(new URL\(ORIGEM\)\.port\) \|\| 3030\)/);
});
