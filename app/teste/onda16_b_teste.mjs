import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { Readable, Writable } from 'node:stream';
import { criarReunioes, registrarReunioes } from '../servidor/reunioes.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
const ts = async nome => import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(fs.readFileSync(new URL(`../src/v2/${nome}.ts`, import.meta.url), 'utf8'))).toString('base64'));
const { constelacao, caminhoBusca } = await ts('MemoriaUniversoLogica');
const { assunto, extraiPagina } = await ts('ReunioesLogica');
const retorno = d => new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json' } });
test('reuniões: lista/detalhe usam o servidor local, não a origem do navegador; tópicos vêm do texto', async () => {
  const chamadas = [];
  const r = criarReunioes({ transporte: async (url, init) => { chamadas.push([url, init]); return retorno(url.endsWith('reunioes') ? [{ pasta: '2026-11-16', titulo: 'Encontro' }] : { resumo: 'Precisamos corrigir o servidor', falas: [] }); } });
  const lista = await r.lista();
  assert.equal(lista[0].assunto, 'Tecnologia');
  assert.equal(chamadas[0][0], 'http://127.0.0.1:8792/api/reunioes');
  assert.equal(chamadas[1][0], 'http://127.0.0.1:8792/api/reuniao?p=2026-11-16');
  assert.equal(chamadas[0][1].redirect, 'error');
  await assert.rejects(async () => r.detalhe('../segredo'), e => e.status === 400);
});
test('reuniões: falha/timeout e JSON inválido são erros honestos', async () => {
  await assert.rejects(criarReunioes({ transporte: async () => { throw new Error('timeout'); } }).lista(), e => e.status === 502);
  await assert.rejects(criarReunioes({ transporte: async () => new Response('html') }).lista(), e => e.status === 502);
  await assert.rejects(criarReunioes({ transporte: async () => retorno({}) }).lista(), e => e.status === 502);
});
async function atende(rot, method, url, body = {}, headers = {}) {
  const req = Readable.from([JSON.stringify(body)]); Object.assign(req, { url, method, headers: { host: '127.0.0.1:3062', ...headers }, socket: {} });
  let status, texto = '';
  const res = { writeHead(s) { status = s; }, end(t) { texto = t; } };
  await rot.atende(req, res); return { status, dado: JSON.parse(texto) };
}
test('reuniões: rota integrada registra nome no banco existente, exige token/origem e respeita só leitura', async () => {
  let chamadas = 0;
  const servico = criarReunioes({ transporte: async (url, init) => { chamadas++; assert.equal(url, 'http://127.0.0.1:8792/api/rotular'); assert.equal(init.headers.origin, 'http://127.0.0.1:8792'); assert.deepEqual(JSON.parse(init.body), { p: 'reuniao', chave: 'Pessoa 1', nome: 'Ana' }); return retorno({ nome: 'Ana' }); } });
  const r = criarRoteador({ token: 'abc', hosts: new Set(['127.0.0.1:3062']) }); registrarReunioes(r, servico);
  const corpo = { p: 'reuniao', chave: 'Pessoa 1', nome: 'Ana' }, h = { origin: 'http://127.0.0.1:3062', 'content-type': 'application/json', 'x-koema-token': 'abc' };
  assert.equal((await atende(r, 'POST', '/api/k/reunioes/nomear', corpo)).status, 403); assert.equal(chamadas, 0);
  assert.equal((await atende(r, 'POST', '/api/k/reunioes/nomear', corpo, h)).status, 200); assert.equal(chamadas, 1);
  const ro = criarRoteador({ token: 'abc', hosts: new Set(['127.0.0.1:3062']), soLeitura: true }); registrarReunioes(ro, servico);
  assert.equal((await atende(ro, 'POST', '/api/k/reunioes/nomear', corpo, h)).status, 403); assert.equal(chamadas, 1);
});
test('reuniões: áudio conserva Range/206 e os bytes, sem carregar o arquivo inteiro na ponte', async () => {
  const r = criarReunioes({ transporte: async (url, init) => { assert.match(url, /audio\?p=reuniao$/); assert.equal(init.headers.range, 'bytes=0-2'); return new Response('wav', { status: 206, headers: { 'content-type': 'audio/wav', 'content-range': 'bytes 0-2/99', 'accept-ranges': 'bytes' } }); } });
  let codigo, headers, texto = '';
  const res = new Writable({ write(b, _, cb) { texto += b; cb(); } }); res.writeHead = (s, h) => { codigo = s; headers = h; };
  const fim = new Promise(ok => res.on('finish', ok));
  assert.equal(await r.audio({ url: '/api/k/reunioes/audio?p=reuniao', method: 'GET', headers: { range: 'bytes=0-2' } }, res), true); await fim;
  assert.equal(codigo, 206); assert.equal(headers['content-range'], 'bytes 0-2/99'); assert.equal(texto, 'wav');
});
test('universo: 300 nós determinísticos, finitos, sem aresta inválida; busca acende caminho real', () => {
  const g = { nos: Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, grau: i, tag: 'project' })), arestas: [['n0', 'n1'], ['n1', 'n2'], ['n0', 'ausente']] };
  const p = constelacao(g); assert.deepEqual(p, constelacao(g)); assert.equal(p.pontos.length, 300); assert.equal(p.ligacoes.length, 2); assert.ok(p.pontos.every(p => Object.values(p).every(Number.isFinite)));
  assert.deepEqual([...caminhoBusca(g, ['n0', 'n2'])].sort(), ['n0', 'n1', 'n2']); assert.deepEqual([...caminhoBusca(g, ['fora'])], []);
  assert.deepEqual(constelacao({ nos: [], arestas: [] }), { pontos: [], ligacoes: [] });
});
test('reunião: não inventa decisão, dono ou prazo; detecta assunto e seções reais', () => {
  assert.equal(assunto('Cliente quer contrato'), 'Comercial'); assert.equal(assunto('Conversa'), 'Outros assuntos');
  const p = extraiPagina('<h2>Decisões</h2><p>Manter API</p><h2>Ações</h2><li>Revisar; Responsável: Ana; prazo: 20/11</li><li>Conferir tela</li>');
  assert.deepEqual(p.decisoes, ['Manter API']); assert.equal(p.acoes[0].dono, 'Ana'); assert.equal(p.acoes[0].prazo, '20/11'); assert.equal(p.acoes[1].dono, null); assert.equal(p.acoes[1].prazo, null);
  assert.deepEqual(extraiPagina('<h2>Decisões</h2><p>Entregar sexta.</p><h2>Riscos</h2><p>Fornecedor atrasa.</p><h2>Ações</h2><p>Conferir.</p><h2>Observações</h2><p>Sem dono.</p>'), { decisoes: ['Entregar sexta.'], acoes: [{ texto: 'Conferir.', dono: null, prazo: null }] });
  assert.deepEqual(extraiPagina(''), { decisoes: [], acoes: [] });
});
test('a tela usa somente a ponte de reuniões, com todas as funções anteriores alcançáveis', () => {
  // onda 18e (P2-16): Fone.tsx não era importado por ninguém (código morto, movido para fora); a tela viva é Reunioes.tsx
  const f = fs.readFileSync(new URL('../src/v2/Reunioes.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(f, /http:\/\/127\.0\.0\.1/);
  for (const t of ['Transcrição', '<audio controls', 'Buscar nas reuniões', 'Gravando agora', 'Decisões', 'Ações']) assert.ok(f.includes(t), t);
  const ponte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8'); assert.match(ponte, /mods\|reunioes/); assert.match(ponte, /registrarReunioes\(ONDA2, REUNIOES\)/);
});
