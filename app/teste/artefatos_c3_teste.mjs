// C3 · estado da página: banco por artefato (coleções de registros que a página lê/grava) + comentários por artefato + a ponte (runtime) que a página usa.
// Dados fictícios em os.tmpdir(). Rodar: node --test teste/artefatos_c3_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import { criarArtefatos } from '../servidor/artefatos/artefatos.mjs';
import { RUNTIME_JS, injetarRuntime } from '../servidor/artefatos/runtime.mjs';
import { criarRoteador, recusa as recusaRoteador } from '../servidor/onda2/comum.mjs';
import { registrar, P } from '../servidor/artefatos/rotas.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'artefatos-c3-'));
const status = async (fn) => { try { await fn(); return 200; } catch (e) { return e.status ?? 500; } };
const novo = (a, nome = 'pagina') => a.publicar({ nome, html: '<html><body>x</body></html>' });

test('banco: gravar sem id gera o id, listar/ler devolvem {id, rev, dados}, regravar sobe a rev', () => {
  const a = criarArtefatos({ raiz: tmp() }), { id } = novo(a);
  const r = a.dbEscrever(id, { acao: 'set', colecao: 'tarefas', dados: { texto: 'comprar café' } });
  assert.match(r.doc, /^[A-Za-z0-9_-]{1,64}$/); assert.equal(r.rev, 1);
  assert.deepEqual(a.dbListar(id, 'tarefas').map((x) => [x.id, x.rev, x.dados.texto]), [[r.doc, 1, 'comprar café']]);
  assert.equal(a.dbLer(id, 'tarefas', r.doc).dados.texto, 'comprar café');
  const r2 = a.dbEscrever(id, { acao: 'set', colecao: 'tarefas', doc: r.doc, dados: { texto: 'comprar pão' } }); assert.equal(r2.rev, 2); assert.equal(a.dbLer(id, 'tarefas', r.doc).dados.texto, 'comprar pão');
  assert.deepEqual(a.dbColecoes(id), [{ colecao: 'tarefas', docs: 1 }]);
});
test('banco: update mescla campos, delete remove, e doc/coleção inexistente dá 404', async () => {
  const a = criarArtefatos({ raiz: tmp() }), { id } = novo(a), d = a.dbEscrever(id, { acao: 'set', colecao: 'c', doc: 'x1', dados: { a: 1, b: 2 } });
  const u = a.dbEscrever(id, { acao: 'update', colecao: 'c', doc: 'x1', dados: { b: 3, c: 4 } }); assert.deepEqual(a.dbLer(id, 'c', 'x1').dados, { a: 1, b: 3, c: 4 }); assert.equal(u.rev, d.rev + 1);
  a.dbEscrever(id, { acao: 'delete', colecao: 'c', doc: 'x1' }); assert.equal(await status(() => a.dbLer(id, 'c', 'x1')), 404); assert.deepEqual(a.dbListar(id, 'c'), []);
  assert.equal(await status(() => a.dbEscrever(id, { acao: 'update', colecao: 'c', doc: 'nao-ha', dados: { a: 1 } })), 404); assert.equal(await status(() => a.dbEscrever(id, { acao: 'delete', colecao: 'c', doc: 'nao-ha' })), 404);
  assert.equal(await status(() => a.dbListar(id, 'inexistente')), 200, 'coleção ainda sem registros lista vazio');
});
test('banco: controle otimista por rev (dois leitores não se atropelam)', async () => {
  const a = criarArtefatos({ raiz: tmp() }), { id } = novo(a), r = a.dbEscrever(id, { acao: 'set', colecao: 'c', doc: 'd1', dados: { v: 1 }, rev: 0 });
  assert.equal(r.rev, 1); a.dbEscrever(id, { acao: 'set', colecao: 'c', doc: 'd1', dados: { v: 2 }, rev: 1 });
  let e; try { a.dbEscrever(id, { acao: 'set', colecao: 'c', doc: 'd1', dados: { v: 3 }, rev: 1 }); } catch (x) { e = x; }
  assert.equal(e?.status, 409); assert.equal(e.extra.rev_atual, 2); assert.equal(a.dbLer(id, 'c', 'd1').dados.v, 2);
  assert.equal(await status(() => a.dbEscrever(id, { acao: 'set', colecao: 'c', doc: 'novo', dados: {}, rev: 5 })), 409, 'rev para doc que não existe');
});
test('banco: nomes e dados inválidos dão 400 (nada de caminho, nada que não seja objeto)', async () => {
  const a = criarArtefatos({ raiz: tmp() }), { id } = novo(a), s = (o) => status(() => a.dbEscrever(id, { acao: 'set', colecao: 'c', dados: {}, ...o }));
  for (const colecao of ['../x', 'A', '', 'a/b', 'x'.repeat(33), '.oculta']) assert.equal(await s({ colecao }), 400, `coleção ${colecao}`);
  for (const doc of ['../x', 'a/b', '', 'x'.repeat(65), '.d']) assert.equal(await s({ doc }), 400, `doc ${doc}`);
  for (const dados of [[], null, 'texto', 5, undefined]) assert.equal(await s({ dados }), 400, `dados ${JSON.stringify(dados)}`);
  assert.equal(await s({ acao: 'explodir' }), 400); assert.equal(await status(() => a.dbEscrever('../fora', { acao: 'set', colecao: 'c', dados: {} })), 400); assert.equal(await status(() => a.dbListar('nao-existe-aqui', 'c')), 404);
  assert.equal(fs.existsSync(path.join(a._interno.raiz(), 'fora')), false);
});
test('banco: limites (16 KB por registro, 500 registros, 10 coleções, 1 MB no total)', async () => {
  const a = criarArtefatos({ raiz: tmp() }), { id } = novo(a);
  assert.equal(await status(() => a.dbEscrever(id, { acao: 'set', colecao: 'c', dados: { t: 'x'.repeat(16 * 1024) } })), 413, 'registro grande');
  for (let i = 0; i < 10; i++) a.dbEscrever(id, { acao: 'set', colecao: `c${i}`, dados: { i } }); assert.equal(await status(() => a.dbEscrever(id, { acao: 'set', colecao: 'c10', dados: { i: 1 } })), 413, 'coleções demais');
  const b = novo(a, 'outra'); let n = 0; for (;;) { try { a.dbEscrever(b.id, { acao: 'set', colecao: 'grande', dados: { t: 'y'.repeat(15000) } }); n++; } catch (e) { assert.equal(e.status, 413); break; } if (n > 200) assert.fail('sem teto no total'); }
  assert.ok(n >= 50 && n <= 80, `teto total de ~1 MB: gravou ${n} registros de 15 KB`);
  const c = novo(a, 'terceira'); for (let i = 0; i < 500; i++) a.dbEscrever(c.id, { acao: 'set', colecao: 'm', dados: { i } }); assert.equal(await status(() => a.dbEscrever(c.id, { acao: 'set', colecao: 'm', dados: { i: 501 } })), 413, '501º registro');
});
test('banco: cada artefato tem o seu (mesmo nome de coleção, dados separados) e republicar NÃO zera o banco', () => {
  const a = criarArtefatos({ raiz: tmp() }), x = novo(a, 'um'), y = novo(a, 'dois');
  a.dbEscrever(x.id, { acao: 'set', colecao: 'c', doc: 'd', dados: { dono: 'x' } }); a.dbEscrever(y.id, { acao: 'set', colecao: 'c', doc: 'd', dados: { dono: 'y' } });
  assert.equal(a.dbLer(x.id, 'c', 'd').dados.dono, 'x'); assert.equal(a.dbLer(y.id, 'c', 'd').dados.dono, 'y');
  a.publicar({ id: x.id, html: '<html><body>v2</body></html>' }); assert.equal(a.listar().find((i) => i.id === x.id).versao, 2); assert.equal(a.dbLer(x.id, 'c', 'd').dados.dono, 'x');
});
test('banco: apagar o artefato leva o banco junto para a lixeira (e some da API)', async () => {
  const raiz = tmp(), a = criarArtefatos({ raiz }), { id } = novo(a); a.dbEscrever(id, { acao: 'set', colecao: 'c', doc: 'd', dados: { k: 1 } }); a.comentar(id, { texto: 'oi' });
  a.apagar({ id, confirmar: id }); assert.equal(await status(() => a.dbListar(id, 'c')), 404); assert.equal(await status(() => a.comentarios(id)), 404);
  const l = fs.readdirSync(path.join(raiz, '_lixeira')); assert.ok(fs.existsSync(path.join(raiz, '_lixeira', l[0], 'db', 'c.json'))); assert.ok(fs.existsSync(path.join(raiz, '_lixeira', l[0], 'comentarios.json')));
});
test('banco: chave "__proto__" nos dados não polui o protótipo e é guardada como dado', () => {
  const a = criarArtefatos({ raiz: tmp() }), { id } = novo(a); a.dbEscrever(id, { acao: 'set', colecao: 'c', doc: 'p', dados: JSON.parse('{"__proto__":{"polui":1},"ok":2}') });
  assert.equal(({}).polui, undefined); const lido = a.dbLer(id, 'c', 'p').dados; assert.equal(lido.ok, 2); assert.equal(Object.prototype.hasOwnProperty.call(lido, '__proto__'), true); assert.equal(({}).polui, undefined);
});
test('comentários: criar (autor e versão), listar, resolver, reabrir, apagar; texto e versão inválidos dão 400; id inexistente 404', async () => {
  const a = criarArtefatos({ raiz: tmp() }), { id } = novo(a); a.publicar({ id, html: '<html><body>v2</body></html>' });
  const c = a.comentar(id, { texto: 'trocar o título', versao: 2 }); assert.equal(c.estado, 'aberto'); assert.equal(c.autor, 'voce'); assert.equal(c.versao, 2); assert.ok(c.id && c.em);
  assert.equal(a.comentar(id, { texto: 'geral' }).versao, null); assert.deepEqual(a.comentarios(id).map((x) => x.texto), ['trocar o título', 'geral']);
  assert.equal(a.comentarioAcao(id, { comentario: c.id, acao: 'resolver' }).estado, 'resolvido'); assert.equal(a.comentarioAcao(id, { comentario: c.id, acao: 'reabrir' }).estado, 'aberto');
  a.comentarioAcao(id, { comentario: c.id, acao: 'apagar' }); assert.deepEqual(a.comentarios(id).map((x) => x.texto), ['geral']);
  for (const texto of ['', '   ', 'x'.repeat(2001), 5, null]) assert.equal(await status(() => a.comentar(id, { texto })), 400, `texto ${String(texto).slice(0, 8)}`);
  for (const versao of [0, 3, -1, 1.5, 'a']) assert.equal(await status(() => a.comentar(id, { texto: 'ok', versao })), 400, `versão ${versao}`);
  assert.equal(await status(() => a.comentarioAcao(id, { comentario: 'nao-ha', acao: 'resolver' })), 404); assert.equal(await status(() => a.comentarioAcao(id, { comentario: c.id, acao: 'explodir' })), 400); assert.equal(await status(() => a.comentar('nao-existe-aqui', { texto: 'x' })), 404);
});
test('comentários: teto de 500 por artefato', async () => {
  const a = criarArtefatos({ raiz: tmp() }), { id } = novo(a); for (let i = 0; i < 500; i++) a.comentar(id, { texto: `c${i}` }); assert.equal(await status(() => a.comentar(id, { texto: 'mais um' })), 413);
});
test('runtime: injetado logo no começo do <head> (antes dos scripts da página), idempotente, sem rede', () => {
  const h = injetarRuntime('<!doctype html><html><head><title>t</title></head><body><script>1</script></body></html>');
  assert.ok(h.indexOf('data-koema-runtime') < h.indexOf('<title>') && h.indexOf('data-koema-runtime') < h.indexOf('<script>1'), 'o runtime precisa existir antes dos scripts da página'); assert.equal(injetarRuntime(h), h);
  assert.ok(injetarRuntime('<html><body>x</body></html>').startsWith('<html><script data-koema-runtime')); assert.ok(injetarRuntime('<p>solto</p>').startsWith('<script data-koema-runtime'));
  assert.ok(!/https?:|fetch\(|XMLHttpRequest|WebSocket|importScripts|eval\(/.test(RUNTIME_JS), 'o runtime só fala com o pai por postMessage');
});
function mundo({ pai = true, tempo = 60 } = {}) {
  const msgs = [], ouvintes = []; const PAI = { postMessage: (m, alvo) => msgs.push([m, alvo]) }; const w = { koemaTimeoutMs: tempo, addEventListener: (t, f) => { if (t === 'message') ouvintes.push(f); } }; w.parent = pai ? PAI : w;
  vm.runInNewContext(RUNTIME_JS, { window: w, setTimeout, clearTimeout, Promise, Error }); return { w, msgs, PAI, responde: (d, origem = PAI) => ouvintes.forEach((f) => f({ data: d, source: origem })) };
}
test('runtime (vm): koema.db.* manda {koema:1, id, metodo, args} ao pai, resolve com a resposta DO pai, ignora resposta de outra origem, dá timeout e recusa fora do visualizador', async () => {
  const m = mundo(); const p = m.w.koema.db.gravar('tarefas', null, { t: 1 }, 0);
  assert.equal(m.msgs.length, 1); const [msg, alvo] = m.msgs[0]; assert.equal(msg.koema, 1); assert.equal(msg.metodo, 'db.gravar'); assert.deepEqual(JSON.parse(JSON.stringify(msg.args)), { colecao: 'tarefas', doc: null, dados: { t: 1 }, rev: 0 }); assert.equal(alvo, '*');
  m.responde({ koema: 2, id: msg.id, resultado: { falso: true } }, { outra: 1 }); m.responde({ koema: 2, id: msg.id + 99, resultado: 1 }); m.responde({ koema: 3, id: msg.id, resultado: 1 }); m.responde(null);
  m.responde({ koema: 2, id: msg.id, resultado: { rev: 1 } }); assert.deepEqual(await p, { rev: 1 });
  const e = m.w.koema.db.listar('c'); m.responde({ koema: 2, id: m.msgs[1][0].id, erro: 'coleção inválida' }); await assert.rejects(e, /coleção inválida/);
  await assert.rejects(m.w.koema.db.ler('c', 'd'), /Tempo esgotado/);
  await assert.rejects(mundo({ pai: false }).w.koema.db.listar('c'), /indispon/i);
  for (const f of ['colecoes', 'listar', 'ler', 'gravar', 'mesclar', 'apagar']) assert.equal(typeof m.w.koema.db[f], 'function', f);
});
test('rotas com o ROTEADOR REAL: leituras exigem token; escritas exigem token+Origin; o ciclo banco+comentário funciona de ponta a ponta', async (t) => {
  const FICHA = ['ensaio', 'c3', String(process.pid)].join('-'), a = criarArtefatos({ raiz: tmp(), recusa: recusaRoteador }), hosts = { has: (x) => /^127\.0\.0\.1:\d+$/.test(x) }, rot = criarRoteador({ token: FICHA, hosts });
  registrar(rot, a, { tokenSessao: () => FICHA }); const srv = http.createServer((q, s) => { rot.atende(q, s).then((ok) => { if (!ok) { s.writeHead(404); s.end(); } }); }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); t.after(() => srv.close());
  const porta = srv.address().port, origem = `http://127.0.0.1:${porta}`, bom = { origin: origem, 'x-koema-token': FICHA };
  const req = (metodo, rota, corpo, h) => new Promise((ok) => { const q = http.request({ host: '127.0.0.1', port: porta, path: `${P}/${rota}`, method: metodo, headers: { 'content-type': 'application/json', ...h } }, (s) => { let d = ''; s.on('data', (c) => d += c); s.on('end', () => ok({ status: s.statusCode, corpo: JSON.parse(d || '{}') })); }); q.end(corpo ? JSON.stringify(corpo) : undefined); });
  const { id } = novo(a);
  assert.equal((await req('GET', `db/listar?id=${id}&colecao=c`, null, {})).status, 403, 'leitura sem token'); assert.equal((await req('POST', 'db', { id, acao: 'set', colecao: 'c', dados: {} }, { origin: origem })).status, 403, 'escrita sem token');
  assert.equal((await req('POST', 'comentar', { id, texto: 'x' }, { 'x-koema-token': FICHA })).status, 403, 'escrita sem Origin'); assert.equal(a.dbListar(id, 'c').length, 0); assert.equal(a.comentarios(id).length, 0);
  const w = await req('POST', 'db', { id, acao: 'set', colecao: 'c', doc: 'd1', dados: { v: 1 } }, bom); assert.equal(w.status, 200); assert.equal(w.corpo.rev, 1);
  assert.equal((await req('GET', `db/listar?id=${id}&colecao=c`, null, bom)).corpo.registros[0].dados.v, 1); assert.equal((await req('GET', `db/ler?id=${id}&colecao=c&doc=d1`, null, bom)).corpo.dados.v, 1); assert.equal((await req('GET', `db/colecoes?id=${id}`, null, bom)).corpo.colecoes[0].colecao, 'c');
  const c = await req('POST', 'comentar', { id, texto: 'oi', versao: 1 }, bom); assert.equal(c.status, 200); assert.equal((await req('POST', 'comentario', { id, comentario: c.corpo.id, acao: 'resolver' }, bom)).corpo.estado, 'resolvido');
  assert.equal((await req('GET', `comentarios?id=${id}`, null, bom)).corpo.comentarios.length, 1); assert.equal((await req('POST', 'db', { id, acao: 'set', colecao: '../x', dados: {} }, bom)).status, 400);
});
test('banco: nomes herdados do Object (constructor, toString, hasOwnProperty, valueOf) NÃO existem como registro até serem gravados', async () => {
  const a = criarArtefatos({ raiz: tmp() }), { id } = novo(a); a.dbEscrever(id, { acao: 'set', colecao: 'c', doc: 'real', dados: { v: 1 } });
  for (const doc of ['constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    assert.equal(await status(() => a.dbLer(id, 'c', doc)), 404, `ler ${doc}`); assert.equal(await status(() => a.dbEscrever(id, { acao: 'update', colecao: 'c', doc, dados: { x: 1 } })), 404, `update ${doc}`); assert.equal(await status(() => a.dbEscrever(id, { acao: 'delete', colecao: 'c', doc })), 404, `delete ${doc}`);
    assert.equal(await status(() => a.dbEscrever(id, { acao: 'set', colecao: 'c', doc, dados: { x: 1 }, rev: 0 })), 200, `criar ${doc} com rev 0`); assert.equal(a.dbLer(id, 'c', doc).rev, 1); assert.deepEqual(a.dbLer(id, 'c', doc).dados, { x: 1 });
  }
  assert.equal(a.dbListar(id, 'c').length, 5);
});
