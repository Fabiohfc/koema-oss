// C4 · capacidades declaradas do artefato (arquivos, dados de outro artefato, perguntar à Koema), cada uma com CARTÃO de aprovação; nada de rede externa (CSP inalterada).
// A aprovação vale para a declaração EXATA: mudou a declaração, volta a pedir. Dados fictícios em os.tmpdir(). Rodar: node --test teste/artefatos_c4_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import { criarArtefatos } from '../servidor/artefatos/artefatos.mjs';
import { CSP_PREVIEW } from '../servidor/artefatos/previa.mjs';
import { RUNTIME_JS } from '../servidor/artefatos/runtime.mjs';
import { criarRoteador, recusa as recusaRoteador } from '../servidor/onda2/comum.mjs';
import { registrar, P } from '../servidor/artefatos/rotas.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'artefatos-c4-'));
const status = async (fn) => { try { await fn(); return 200; } catch (e) { return e.status ?? 500; } };
const HTML = '<html><body>x</body></html>';
const novo = (a, caps, nome = 'pagina') => a.publicar({ nome, html: HTML, ...(caps ? { capacidades: caps } : {}) });
const permitir = (a, id, capacidade) => a.capacidadeDecidir(id, { capacidade, decisao: 'permitir', spec: a.capacidadesEstado(id).declaradas.find((c) => c.capacidade === capacidade).spec });

test('declarar: capacidades válidas ficam PENDENTES; desconhecida, formato torto e fontes inválidas dão 400 e não gravam nada', async () => {
  const a = criarArtefatos({ raiz: tmp() }), r = novo(a, { arquivos: {}, perguntar: {}, dados: { fontes: ['artefato:outro-art/tarefas'] } });
  assert.deepEqual(a.capacidadesEstado(r.id).declaradas.map((c) => [c.capacidade, c.estado]).sort(), [['arquivos', 'pendente'], ['dados', 'pendente'], ['perguntar', 'pendente']]); assert.ok(a.capacidadesEstado(r.id).declaradas.every((c) => c.descricao));
  const ruim = (c) => status(() => novo(a, c, 'ruim'));
  assert.equal(await ruim({ rede: {} }), 400, 'capacidade desconhecida'); assert.equal(await ruim([]), 400); assert.equal(await ruim({ arquivos: 'sim' }), 400); assert.equal(await ruim({ dados: {} }), 400, 'dados sem fontes');
  assert.equal(await ruim({ dados: { fontes: ['../x'] } }), 400); assert.equal(await ruim({ dados: { fontes: ['artefato:ok-art/../x'] } }), 400); assert.equal(await ruim({ dados: { fontes: Array.from({ length: 11 }, (_, i) => `artefato:a-${i}x/c`) } }), 400);
  assert.equal(await ruim({ dados: { fontes: ['https://exemplo.com/dados'] } }), 400, 'nada de URL externa'); assert.equal(a.listar().length, 1);
  assert.deepEqual(a.capacidadesEstado(novo(a).id).declaradas, [], 'sem declarar = sem capacidade');
});
test('usar exige: declarada E aprovada (sem declarar 403, pendente 403, negada 403, aprovada passa)', async () => {
  const a = criarArtefatos({ raiz: tmp() }), r = novo(a, { arquivos: {} }), usar = () => a.usar(r.id, 'arquivos', 'listar', {});
  assert.equal(await status(() => a.usar(r.id, 'perguntar', 'perguntar', { prompt: 'oi' })), 403, 'não declarada'); let e; try { usar(); } catch (x) { e = x; } assert.equal(e.status, 403); assert.equal(e.extra.estado, 'pendente');
  a.capacidadeDecidir(r.id, { capacidade: 'arquivos', decisao: 'negar' }); try { usar(); } catch (x) { e = x; } assert.equal(e.extra.estado, 'negada');
  permitir(a, r.id, 'arquivos'); assert.deepEqual(usar(), { arquivos: [] });
  assert.equal(await status(() => a.capacidadeDecidir(r.id, { capacidade: 'perguntar', decisao: 'permitir', spec: {} })), 400, 'não declarada'); assert.equal(await status(() => a.capacidadeDecidir(r.id, { capacidade: 'perguntar', decisao: 'negar' })), 400, 'negar também exige declarada'); assert.equal(await status(() => a.capacidadeDecidir(r.id, { capacidade: 'arquivos', decisao: 'talvez' })), 400); assert.equal(await status(() => a.capacidadeDecidir('nao-existe-aqui', { capacidade: 'arquivos', decisao: 'permitir' })), 404);
  assert.equal(await status(() => a.usar(r.id, 'arquivos', 'explodir', {})), 400, 'método desconhecido');
});
test('a aprovação vale para a declaração EXATA: mudar fontes ou acrescentar capacidade pede de novo; omitir mantém; remover limpa', async () => {
  const a = criarArtefatos({ raiz: tmp() }), r = novo(a, { arquivos: {}, dados: { fontes: ['artefato:fonte-um/c'] } }); permitir(a, r.id, 'arquivos'); permitir(a, r.id, 'dados');
  const est = () => Object.fromEntries(a.capacidadesEstado(r.id).declaradas.map((c) => [c.capacidade, c.estado]));
  a.publicar({ id: r.id, html: HTML }); assert.deepEqual(est(), { arquivos: 'aprovada', dados: 'aprovada' }, 'omitir mantém');
  a.publicar({ id: r.id, html: HTML, capacidades: { arquivos: {}, dados: { fontes: ['artefato:fonte-um/c'] } } }); assert.deepEqual(est(), { arquivos: 'aprovada', dados: 'aprovada' }, 'igual mantém');
  a.publicar({ id: r.id, html: HTML, capacidades: { arquivos: {}, dados: { fontes: ['artefato:fonte-um/c', 'artefato:fonte-dois/c'] } } }); assert.deepEqual(est(), { arquivos: 'aprovada', dados: 'pendente' }, 'fonte nova = só dados volta a pedir');
  permitir(a, r.id, 'dados'); a.publicar({ id: r.id, html: HTML, capacidades: { arquivos: {}, dados: { fontes: ['artefato:fonte-um/c', 'artefato:fonte-dois/c'] }, perguntar: {} } }); assert.deepEqual(est(), { arquivos: 'aprovada', dados: 'aprovada', perguntar: 'pendente' });
  a.publicar({ id: r.id, html: HTML, capacidades: { perguntar: {} } }); assert.deepEqual(est(), { perguntar: 'pendente' }); a.publicar({ id: r.id, html: HTML, capacidades: { arquivos: {}, perguntar: {} } }); assert.deepEqual(est(), { arquivos: 'pendente', perguntar: 'pendente' }, 'capacidade removida e declarada de novo NÃO herda a aprovação antiga');
  a.publicar({ id: r.id, html: HTML, capacidades: {} }); assert.deepEqual(a.capacidadesEstado(r.id).declaradas, []);
});
test('arquivos: gravar texto e base64, listar, ler, apagar; sobrescrever o mesmo nome não conta duas vezes; cada artefato tem a sua pasta', async () => {
  const a = criarArtefatos({ raiz: tmp() }), r = novo(a, { arquivos: {} }), s = novo(a, { arquivos: {} }, 'outro'); permitir(a, r.id, 'arquivos'); permitir(a, s.id, 'arquivos');
  const u = (id, m, args) => a.usar(id, 'arquivos', m, args);
  u(r.id, 'gravar', { nome: 'nota.txt', texto: 'olá, café' }); const bin = Buffer.from([0, 1, 2, 250, 255]); u(r.id, 'gravar', { nome: 'dado.bin', base64: bin.toString('base64') });
  assert.deepEqual(u(r.id, 'listar', {}).arquivos.map((x) => [x.nome, x.bytes]), [['dado.bin', 5], ['nota.txt', Buffer.byteLength('olá, café')]]);
  assert.equal(Buffer.from(u(r.id, 'ler', { nome: 'dado.bin' }).arquivo.base64, 'base64').equals(bin), true); assert.equal(Buffer.from(u(r.id, 'ler', { nome: 'nota.txt' }).arquivo.base64, 'base64').toString(), 'olá, café');
  u(r.id, 'gravar', { nome: 'nota.txt', texto: 'novo' }); assert.equal(u(r.id, 'listar', {}).arquivos.length, 2); assert.deepEqual(u(s.id, 'listar', {}), { arquivos: [] });
  u(r.id, 'apagar', { nome: 'nota.txt' }); assert.deepEqual(u(r.id, 'listar', {}).arquivos.map((x) => x.nome), ['dado.bin']); assert.equal(await status(() => u(r.id, 'ler', { nome: 'nota.txt' })), 404); assert.equal(await status(() => u(r.id, 'apagar', { nome: 'nota.txt' })), 404);
});
test('arquivos: nome inválido, base64 inválido, texto E base64 juntos, 2 MB por arquivo, 20 arquivos, 10 MB no total', async () => {
  const raiz = tmp(), a = criarArtefatos({ raiz }), r = novo(a, { arquivos: {} }); permitir(a, r.id, 'arquivos'); const g = (args) => status(() => a.usar(r.id, 'arquivos', 'gravar', args));
  for (const nome of ['../x', '.oculto', 'a/b', 'a\\b', '', 'x'.repeat(101), 'com espaço', 5, null]) assert.equal(await g({ nome, texto: 'x' }), 400, `nome ${nome}`);
  assert.equal(await g({ nome: 'a.txt', base64: '!!!não é base64' }), 400); assert.equal(await g({ nome: 'a.txt', base64: 'abc' }), 400, 'tamanho de base64 torto'); assert.equal(await g({ nome: 'a.txt', texto: 'x', base64: 'eA==' }), 400); assert.equal(await g({ nome: 'a.txt' }), 400);
  assert.equal(await g({ nome: 'grande.bin', base64: Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64') }), 413, 'arquivo grande'); assert.equal(await g({ nome: 'limite.bin', base64: Buffer.alloc(2 * 1024 * 1024).toString('base64') }), 200, '2 MB exatos cabem');
  for (let i = 0; i < 4; i++) assert.equal(await g({ nome: `p${i}.bin`, base64: Buffer.alloc(2 * 1024 * 1024).toString('base64') }), 200); assert.equal(await g({ nome: 'estoura.bin', base64: Buffer.alloc(100 * 1024).toString('base64') }), 413, 'passou de 10 MB no total');
  const b = novo(a, { arquivos: {} }, 'vinte'); permitir(a, b.id, 'arquivos'); for (let i = 0; i < 20; i++) a.usar(b.id, 'arquivos', 'gravar', { nome: `f${i}.txt`, texto: 'x' }); assert.equal(await status(() => a.usar(b.id, 'arquivos', 'gravar', { nome: 'f20.txt', texto: 'x' })), 413, '21º arquivo');
  assert.equal(fs.existsSync(path.join(raiz, 'fora')), false); assert.equal(fs.existsSync(path.join(raiz, r.id, 'arquivos', 'a.txt')), false);
});
test('dados: lê SÓ as fontes declaradas e aprovadas (coleção de OUTRO artefato); fonte fora da declaração 403, inexistente 404, formato torto 400', async () => {
  const a = criarArtefatos({ raiz: tmp() }), origem = novo(a, null, 'origem'); a.dbEscrever(origem.id, { acao: 'set', colecao: 'tarefas', doc: 'd1', dados: { texto: 'comprar' } }); a.dbEscrever(origem.id, { acao: 'set', colecao: 'segredo', doc: 'd1', dados: { s: 1 } });
  const r = novo(a, { dados: { fontes: [`artefato:${origem.id}/tarefas`] } }, 'painel'); const ler = (fonte) => a.usar(r.id, 'dados', 'ler', { fonte });
  assert.equal(await status(() => ler(`artefato:${origem.id}/tarefas`)), 403, 'pendente'); permitir(a, r.id, 'dados');
  assert.deepEqual(ler(`artefato:${origem.id}/tarefas`).registros.map((x) => x.dados.texto), ['comprar']); assert.equal(await status(() => ler(`artefato:${origem.id}/segredo`)), 403, 'coleção não declarada do MESMO artefato');
  assert.equal(await status(() => ler('artefato:nao-declarado/tarefas')), 403); assert.equal(await status(() => ler('xyz')), 400); assert.equal(await status(() => ler('')), 400);
  const t = novo(a, { dados: { fontes: ['artefato:nao-existe-aqui/c'] } }, 'torto'); permitir(a, t.id, 'dados'); assert.equal(await status(() => a.usar(t.id, 'dados', 'ler', { fonte: 'artefato:nao-existe-aqui/c' })), 404);
});
test('perguntar: sem provedor 503; com provedor devolve o texto; prompt vazio/grande 400; 20 por minuto (429); erro do provedor 502; resposta cortada em 20 mil', async () => {
  let agora = 1700000000000, chamadas = [], modo = 'ok';
  const provedor = async ({ prompt }) => { chamadas.push(prompt); if (modo === 'erro') throw new Error('modelo fora do ar'); if (modo === 'grande') return { texto: 'x'.repeat(30000) }; return { texto: `resposta: ${prompt}` }; };
  const semProv = criarArtefatos({ raiz: tmp() }), r0 = novo(semProv, { perguntar: {} }); permitir(semProv, r0.id, 'perguntar'); assert.equal(await status(() => semProv.usar(r0.id, 'perguntar', 'perguntar', { prompt: 'oi' })), 503);
  const a = criarArtefatos({ raiz: tmp(), agora: () => agora, provedores: { perguntar: provedor } }), r = novo(a, { perguntar: {} }); const p = (prompt) => a.usar(r.id, 'perguntar', 'perguntar', { prompt });
  assert.equal(await status(() => p('oi')), 403, 'pendente'); permitir(a, r.id, 'perguntar'); assert.deepEqual(await p('quanto é 2+2?'), { texto: 'resposta: quanto é 2+2?' });
  for (const prompt of ['', '   ', 'x'.repeat(4001), 5, null]) assert.equal(await status(() => p(prompt)), 400, `prompt ${String(prompt).slice(0, 6)}`);
  modo = 'erro'; assert.equal(await status(() => p('falha')), 502); modo = 'grande'; assert.equal((await p('grande')).texto.length, 20000); modo = 'ok';
  const n0 = chamadas.length; for (let i = 0; i < 20 - 3; i++) await p(`n${i}`); assert.equal(await status(() => p('21')), 429, 'passou de 20 por minuto'); agora += 61000; assert.equal(await status(() => p('de novo')), 200); assert.ok(chamadas.length > n0);
});
test('CSP: continua sem rede (connect-src none) e declarar capacidade NÃO afrouxa a política do HTML servido; runtime sem primitivas de rede', () => {
  assert.match(CSP_PREVIEW, /connect-src 'none'/); assert.ok(!/https?:|\*|allow-same-origin/.test(CSP_PREVIEW.replace(/data:|blob:/g, '')), 'a CSP não pode ter origem externa nem same-origin');
  const a = criarArtefatos({ raiz: tmp() }), r = novo(a, { arquivos: {}, perguntar: {}, dados: { fontes: ['artefato:fonte-um/c'] } }); const lido = a.ler(r.id); assert.equal(lido.csp, CSP_PREVIEW); assert.ok(lido.html.includes(`content="${CSP_PREVIEW}"`));
  assert.ok(!/https?:|fetch\(|XMLHttpRequest|WebSocket|importScripts|eval\(/.test(RUNTIME_JS));
});
test('apagar o artefato leva os arquivos junto para a lixeira; a declaração e as aprovações NÃO são herdadas por um artefato novo', async () => {
  const raiz = tmp(), a = criarArtefatos({ raiz, agora: () => 1700000000000 }), r = novo(a, { arquivos: {} }, 'lixo'); permitir(a, r.id, 'arquivos'); a.usar(r.id, 'arquivos', 'gravar', { nome: 'a.txt', texto: 'x' });
  a.apagar({ id: r.id, confirmar: r.id }); assert.equal(await status(() => a.usar(r.id, 'arquivos', 'listar', {})), 404); const l = fs.readdirSync(path.join(raiz, '_lixeira')); assert.ok(fs.existsSync(path.join(raiz, '_lixeira', l[0], 'arquivos', 'a.txt')));
  const r2 = novo(a, null, 'lixo'); assert.notEqual(r2.id, r.id); assert.deepEqual(a.capacidadesEstado(r2.id).declaradas, []);
});
test('rotas com o ROTEADOR REAL: capacidades (leitura) exige token; capacidade e usar (escrita) exigem token+Origin; o cartão só é respondido por rota autenticada', async (t) => {
  const FICHA = ['ensaio', 'c4', String(process.pid)].join('-'), a = criarArtefatos({ raiz: tmp(), recusa: recusaRoteador }), hosts = { has: (x) => /^127\.0\.0\.1:\d+$/.test(x) }, rot = criarRoteador({ token: FICHA, hosts });
  registrar(rot, a, { tokenSessao: () => FICHA }); const srv = http.createServer((q, s) => { rot.atende(q, s).then((ok) => { if (!ok) { s.writeHead(404); s.end(); } }); }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); t.after(() => srv.close());
  const porta = srv.address().port, origem = `http://127.0.0.1:${porta}`, bom = { origin: origem, 'x-koema-token': FICHA };
  const req = (metodo, rota, corpo, h) => new Promise((ok) => { const q = http.request({ host: '127.0.0.1', port: porta, path: `${P}/${rota}`, method: metodo, headers: { 'content-type': 'application/json', ...h } }, (s) => { let d = ''; s.on('data', (c) => d += c); s.on('end', () => ok({ status: s.statusCode, corpo: JSON.parse(d || '{}') })); }); q.end(corpo ? JSON.stringify(corpo) : undefined); });
  const r = a.publicar({ nome: 'rota', html: HTML, capacidades: { arquivos: {} } }), id = r.id;
  assert.equal((await req('GET', `capacidades?id=${id}`, null, {})).status, 403); assert.equal((await req('POST', 'capacidade', { id, capacidade: 'arquivos', decisao: 'permitir' }, { origin: origem })).status, 403); assert.equal((await req('POST', 'capacidade', { id, capacidade: 'arquivos', decisao: 'permitir' }, { 'x-koema-token': FICHA })).status, 403);
  assert.equal(a.capacidadesEstado(id).declaradas[0].estado, 'pendente', 'pedidos sem credencial não aprovam nada');
  assert.equal((await req('POST', 'usar', { id, capacidade: 'arquivos', metodo: 'listar', args: {} }, bom)).status, 403, 'pendente');
  assert.equal((await req('GET', `capacidades?id=${id}`, null, bom)).corpo.declaradas[0].estado, 'pendente'); assert.equal((await req('POST', 'capacidade', { id, capacidade: 'arquivos', decisao: 'permitir' }, bom)).status, 400, 'permitir sem informar a declaração vista'); assert.equal((await req('POST', 'capacidade', { id, capacidade: 'arquivos', decisao: 'permitir', spec: {} }, bom)).status, 200);
  assert.equal((await req('POST', 'usar', { id, capacidade: 'arquivos', metodo: 'listar', args: {} }, { 'x-koema-token': FICHA })).status, 403, 'usar sem Origin');
  const u = await req('POST', 'usar', { id, capacidade: 'arquivos', metodo: 'gravar', args: { nome: 'x.txt', texto: 'oi' } }, bom); assert.equal(u.status, 200); assert.deepEqual((await req('POST', 'usar', { id, capacidade: 'arquivos', metodo: 'listar', args: {} }, bom)).corpo.arquivos.map((x) => x.nome), ['x.txt']);
});
function mundo() {
  const msgs = [], ouvintes = []; const PAI = { postMessage: (m) => msgs.push(m) }; const w = { koemaTimeoutMs: 60, addEventListener: (t, f) => { if (t === 'message') ouvintes.push(f); } }; w.parent = PAI;
  vm.runInNewContext(RUNTIME_JS, { window: w, setTimeout, clearTimeout, Promise, Error, Uint8Array, ArrayBuffer, btoa, atob, TextDecoder, TextEncoder }); // promessas que o teste não aguarda rejeitariam por timeout depois do fim do teste: cada chamada ganha um catch próprio
  const quieta = (o) => { for (const k of Object.keys(o)) { const f = o[k]; if (typeof f === 'function') o[k] = (...x) => { const p = f(...x); p.catch(() => {}); return p; }; } }; quieta(w.koema.arquivos); quieta(w.koema.dados); const pf = w.koema.perguntar; w.koema.perguntar = (...x) => { const p = pf(...x); p.catch(() => {}); return p; };
  return { w, msgs, responde: (d) => ouvintes.forEach((f) => f({ data: d, source: PAI })) };
}
test('runtime (vm): koema.arquivos.*, koema.dados.ler e koema.perguntar mandam o pedido certo; gravar converte texto/bytes; ler devolve também o texto', async () => {
  const m = mundo(), ult = () => m.msgs[m.msgs.length - 1];
  m.w.koema.arquivos.gravar('a.txt', 'olá'); assert.equal(ult().metodo, 'arquivos.gravar'); assert.deepEqual(JSON.parse(JSON.stringify(ult().args)), { nome: 'a.txt', texto: 'olá' });
  m.w.koema.arquivos.gravar('b.bin', new Uint8Array([1, 2, 255])); assert.deepEqual(JSON.parse(JSON.stringify(ult().args)), { nome: 'b.bin', base64: Buffer.from([1, 2, 255]).toString('base64') });
  m.w.koema.arquivos.listar(); assert.equal(ult().metodo, 'arquivos.listar'); m.w.koema.arquivos.apagar('a.txt'); assert.equal(ult().metodo, 'arquivos.apagar'); m.w.koema.dados.ler('artefato:x-art/c'); assert.deepEqual(JSON.parse(JSON.stringify(ult())).args, { fonte: 'artefato:x-art/c' }); assert.equal(ult().metodo, 'dados.ler');
  m.w.koema.perguntar('qual a capital?'); assert.equal(ult().metodo, 'perguntar'); assert.deepEqual(JSON.parse(JSON.stringify(ult().args)), { prompt: 'qual a capital?' });
  const p = m.w.koema.arquivos.ler('a.txt'); m.responde({ koema: 2, id: ult().id, resultado: { nome: 'a.txt', bytes: 5, base64: Buffer.from('olá').toString('base64') } }); const lido = await p; assert.equal(lido.texto, 'olá'); assert.equal(lido.bytes, 5);
});

test('ALTO C4 · cartão obsoleto: permitir só vale para a declaração que o cartão MOSTROU (outra aba republicou com outra fonte)', async () => {
  const a = criarArtefatos({ raiz: tmp() }), r = novo(a, { dados: { fontes: ['artefato:fonte-um/c'] } }), visto = a.capacidadesEstado(r.id).declaradas[0].spec;
  a.publicar({ id: r.id, html: HTML, capacidades: { dados: { fontes: ['artefato:fonte-dois/c'] } } });
  let e; try { a.capacidadeDecidir(r.id, { capacidade: 'dados', decisao: 'permitir', spec: visto }); } catch (x) { e = x; }
  assert.equal(e?.status, 409, 'aprovou a declaração B com o cartão que mostrava A'); assert.equal(a.capacidadesEstado(r.id).declaradas[0].estado, 'pendente');
  assert.equal(await status(() => a.capacidadeDecidir(r.id, { capacidade: 'dados', decisao: 'permitir' })), 400, 'permitir sem spec'); assert.equal(a.capacidadesEstado(r.id).declaradas[0].estado, 'pendente');
  a.capacidadeDecidir(r.id, { capacidade: 'dados', decisao: 'permitir', spec: a.capacidadesEstado(r.id).declaradas[0].spec }); assert.equal(a.capacidadesEstado(r.id).declaradas[0].estado, 'aprovada');
  a.capacidadeDecidir(r.id, { capacidade: 'dados', decisao: 'negar' }); assert.equal(a.capacidadesEstado(r.id).declaradas[0].estado, 'negada', 'negar/revogar não exige spec');
});
test('MÉDIO C4 · republicar: se a gravação da meta falhar, a versão nova NÃO fica no disco com permissões antigas (rollback)', { skip: process.platform === 'win32' && 'chmod 0o500 não nega escrita no Windows' }, async () => {
  if (process.getuid?.() === 0) return; const raiz = tmp(), a = criarArtefatos({ raiz }), r = novo(a, { arquivos: {} }); permitir(a, r.id, 'arquivos'); const pasta = path.join(raiz, r.id);
  fs.chmodSync(pasta, 0o500); try { assert.notEqual(await status(() => a.publicar({ id: r.id, html: '<html><body>v2</body></html>', capacidades: { perguntar: {} } })), 200); } finally { fs.chmodSync(pasta, 0o700); }
  assert.deepEqual(fs.readdirSync(path.join(pasta, 'versoes')), ['0001.html'], 'a versão 2 ficou órfã'); assert.deepEqual(a.capacidadesEstado(r.id).declaradas.map((c) => [c.capacidade, c.estado]), [['arquivos', 'aprovada']]);
});
test('BAIXO C4 · validação estrita: campo extra na declaração e base64 não canônico dão 400', async () => {
  const a = criarArtefatos({ raiz: tmp() }); for (const c of [{ arquivos: { extra: true } }, { perguntar: { x: 1 } }, { dados: { fontes: ['artefato:fonte-um/c'], extra: 1 } }]) assert.equal(await status(() => novo(a, c, 'estrito')), 400, JSON.stringify(c));
  const r = novo(a, { arquivos: {} }); permitir(a, r.id, 'arquivos'); assert.equal(await status(() => a.usar(r.id, 'arquivos', 'gravar', { nome: 'a.bin', base64: 'Zh==' })), 400, 'bits de preenchimento não canônicos'); assert.equal(await status(() => a.usar(r.id, 'arquivos', 'gravar', { nome: 'a.bin', base64: 'Zg==' })), 200);
});
