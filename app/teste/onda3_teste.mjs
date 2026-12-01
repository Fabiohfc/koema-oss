// Onda 3 · sentidos: tudo desligado por padrão, liga só com confirmação, indicador "ligado desde HH:MM".
// Efeitos simulados: nenhum microfone, câmera ou captura de tela é ligado aqui. Rodar: node --test teste/onda3_teste.mjs
import { clica } from './_confirmacao.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { registrar } from '../servidor/onda3/rotas.mjs';
import { criarSentidos, SENTIDOS } from '../servidor/onda3/sentidos.mjs';

const TOKEN = 'c'.repeat(64), hosts = new Set(), log = [], efeito = [];
let relogio = new Date(2026, 10, 12, 14, 7).getTime(), camFora = false, ligaFalha = false;
const sim = () => criarSentidos({ agora: () => relogio,
  observar: { microfone: async () => ({ em_uso: false, por: [] }), camera: async () => ({ em_uso: camFora, por: camFora ? ['outro-programa'] : [], desde: camFora ? new Date(2026, 10, 12, 9, 30).getTime() : null }), tela: async () => { throw new Error('sonda quebrada'); } },
  efeitos: { ligar: async (u) => { efeito.push(['ligar', u]); return !ligaFalha; }, desligar: async (u) => { efeito.push(['desligar', u]); return true; } } });
const roteador = criarRoteador({ token: TOKEN, hosts, registro: (l) => log.push(l), agora: () => relogio });
registrar(roteador, { sentidos: sim() });
const ro = criarRoteador({ token: TOKEN, hosts, soLeitura: true }); registrar(ro, { sentidos: sim() });
const sobe = (r) => new Promise((ok) => { const s = http.createServer(async (q, a) => { if (!await r.atende(q, a)) { a.writeHead(404); a.end('{}'); } }); s.listen(0, '127.0.0.1', () => { hosts.add(`127.0.0.1:${s.address().port}`); ok(s); }); });
const A = await sobe(roteador), RO = await sobe(ro);
after(() => { A.close(); RO.close(); });
const pede = (rota, { corpo, srv = A, token = TOKEN, origem = `http://127.0.0.1:${srv.address().port}` } = {}) => new Promise((ok) => {
  const dado = corpo === undefined ? null : JSON.stringify(corpo);
  const r = http.request({ host: '127.0.0.1', port: srv.address().port, path: rota, method: dado ? 'POST' : 'GET', headers: { ...(dado ? { 'content-type': 'application/json' } : {}), ...(origem ? { origin: origem } : {}), ...(token ? { 'x-koema-token': token } : {}) } },
    (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => ok({ status: res.statusCode, ...JSON.parse(t || '{}') })); });
  r.end(dado);
});

test('padrão: os três sentidos nascem desligados, sem indicador; sonda quebrada não derruba a leitura', async () => {
  const e = await pede('/api/k/o3/sentidos');
  assert.deepEqual(Object.keys(e.sentidos), ['microfone', 'camera', 'tela']);
  for (const s of Object.values(e.sentidos)) { assert.equal(s.ligado, false); assert.equal(s.indicador, null); assert.equal(s.desde, null); }
  assert.equal(e.sentidos.tela.observado, null);
  for (const id of Object.keys(SENTIDOS)) assert.equal(criarSentidos().permitido(id), false, 'instância nova = tudo desligado');
});

test('ligar é recusado sem token, sem Origin, em só leitura, sem confirmação, com confirmação errada e para sentido inexistente', async () => {
  const corpo = { sentido: 'microfone' };
  assert.equal((await pede('/api/k/o3/sentidos/ligar', { corpo, token: null })).status, 403);
  assert.equal((await pede('/api/k/o3/sentidos/ligar', { corpo, origem: 'http://evil.example' })).status, 403);
  assert.equal((await pede('/api/k/o3/sentidos/ligar', { corpo, srv: RO })).status, 403);
  const previa = await pede('/api/k/o3/sentidos/ligar', { corpo });
  assert.equal(previa.status, 428); assert.match(previa.resumo, /^Ligar Microfone: .*ligado desde HH:MM/);
  assert.equal((await pede('/api/k/o3/sentidos/ligar', { corpo: { ...corpo, confirmacao: 'ok' } })).status, 428);
  assert.equal((await pede('/api/k/o3/sentidos/ligar', { corpo: { ...corpo, confirmacao: previa.resumo } })).status, 428, 'o eco do resumo não confirma (onda 18e)');
  assert.equal((await pede('/api/k/o3/sentidos/ligar', { corpo: { sentido: 'camera', confirmacao: clica(previa) } })).status, 409, 'confirmação do microfone não liga a câmera');
  for (const sentido of ['olfato', '__proto__', 'constructor', ['camera'], undefined]) assert.equal((await pede('/api/k/o3/sentidos/ligar', { corpo: { sentido } })).status, 400);
  assert.equal((await pede('/api/k/o3/sentidos')).sentidos.microfone.ligado, false);
  assert.deepEqual(efeito, []);
});

test('ligar com confirmação mostra "ligado desde HH:MM"; desligar não pede confirmação e apaga o indicador', async () => {
  const previa = await pede('/api/k/o3/sentidos/ligar', { corpo: { sentido: 'camera' } });
  const r = await pede('/api/k/o3/sentidos/ligar', { corpo: { sentido: 'camera', confirmacao: clica(previa) } });
  assert.equal(r.status, 200); assert.equal(r.indicador, 'ligado desde 14:07');
  assert.deepEqual(efeito, [['ligar', 'koema-camera-ia.service']]);
  relogio += 3600e3;
  const e = (await pede('/api/k/o3/sentidos')).sentidos;
  assert.equal(e.camera.indicador, 'ligado desde 14:07'); assert.equal(e.microfone.ligado, false); assert.equal(e.tela.ligado, false);
  assert.equal((await pede('/api/k/o3/sentidos/ligar', { corpo: { sentido: 'camera' } })).status, 409, 'já ligado');
  assert.equal((await pede('/api/k/o3/sentidos/desligar', { corpo: { sentido: 'camera' }, token: null })).status, 403, 'desligar também exige token');
  assert.equal((await pede('/api/k/o3/sentidos/desligar', { corpo: { sentido: 'camera' } })).status, 200);
  assert.equal((await pede('/api/k/o3/sentidos')).sentidos.camera.indicador, null);
  assert.deepEqual(efeito.at(-1), ['desligar', 'koema-camera-ia.service']);
  assert.ok(log.some((l) => l.status === 200 && /^Ligar Câmera/.test(l.feito)) && log.some((l) => l.feito === 'Desligar Câmera'));
});

test('se o serviço não sobe, o sentido segue desligado; uso por outro programa aparece no indicador', async () => {
  ligaFalha = true;
  const previa = await pede('/api/k/o3/sentidos/ligar', { corpo: { sentido: 'camera' } });
  assert.equal((await pede('/api/k/o3/sentidos/ligar', { corpo: { sentido: 'camera', confirmacao: clica(previa) } })).status, 502);
  assert.equal((await pede('/api/k/o3/sentidos')).sentidos.camera.ligado, false);
  camFora = true;
  assert.equal((await pede('/api/k/o3/sentidos')).sentidos.camera.indicador, 'em uso fora do app desde 09:30 (outro-programa)');
});
