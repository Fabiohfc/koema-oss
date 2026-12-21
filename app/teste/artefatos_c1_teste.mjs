// C1-S · Artifacts nativo: publicar da conversa, URL estável, fixar, apagar com confirmação (lixeira). Dados fictícios em os.tmpdir(); nada escreve fora do candidato.
// Rodar: node --test teste/artefatos_c1_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { criarArtefatos } from '../servidor/artefatos/artefatos.mjs';
import { criarHandlerEstavel, CSP_PREVIEW } from '../servidor/artefatos/previa.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { registrar, P } from '../servidor/artefatos/rotas.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'artefatos-c1-'));
const HTML1 = '<html><body><h1>versao-um</h1></body></html>', HTML2 = '<html><body><h1>versao-dois</h1></body></html>';
const status = async (fn) => { try { await fn(); return 200; } catch (e) { return e.status ?? 500; } };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

test('publicar sem id cria v1 a partir do HTML da conversa e devolve a URL estável', () => {
  const raiz = tmp(), a = criarArtefatos({ raiz, agora: () => 1700000000000 });
  const r = a.publicar({ nome: 'Calculadora', html: HTML1 });
  assert.equal(r.versao, 1); assert.ok(/^20231114-calculadora/.test(r.id)); assert.equal(r.url_estavel, `/api/k/d/artefatos/p/${r.id}`);
  assert.equal(fs.readFileSync(path.join(raiz, r.id, 'versoes', '0001.html'), 'utf8'), HTML1);
  assert.match(fs.readFileSync(path.join(raiz, r.id, 'eventos.jsonl'), 'utf8'), /"origem":"conversa"/);
});
test('republicar com id gera a v2 no MESMO endereço; base certa passa, base obsoleta dá 409 com base_atual', () => {
  const a = criarArtefatos({ raiz: tmp() }), r1 = a.publicar({ nome: 'x1', html: HTML1 });
  const r2 = a.publicar({ id: r1.id, html: HTML2, base: sha(HTML1) });
  assert.equal(r2.versao, 2); assert.equal(r2.url_estavel, r1.url_estavel); assert.equal(a.listar().find((i) => i.id === r1.id).versao, 2);
  let e; try { a.publicar({ id: r1.id, html: HTML1, base: sha(HTML1) }); } catch (x) { e = x; }
  assert.equal(e?.status, 409); assert.equal(e.extra.base_atual, sha(HTML2));
});
test('publicar valida: vazio 400, >1 MB 413, id inválido 400, id inexistente 404, nome longo é cortado', async () => {
  const a = criarArtefatos({ raiz: tmp() });
  assert.equal(await status(() => a.publicar({ nome: 'v', html: '   ' })), 400);
  assert.equal(await status(() => a.publicar({ nome: 'g', html: 'x'.repeat(1024 * 1024 + 1) })), 413);
  assert.equal(await status(() => a.publicar({ id: '../fora', html: HTML1 })), 400);
  assert.equal(await status(() => a.publicar({ id: 'nao-existe-ainda', html: HTML1 })), 404);
  const r = a.publicar({ nome: 'n'.repeat(500), html: HTML1 }); assert.ok(a.listar().find((i) => i.id === r.id).nome.length <= 120);
});
test('fixar reordena a lista (fixados primeiro), desfixa, e recusa id inexistente / valor que não é booleano', async () => {
  let t = 1700000000000; const a = criarArtefatos({ raiz: tmp(), agora: () => (t += 1000) });
  const velho = a.publicar({ nome: 'velho', html: HTML1 }), novo = a.publicar({ nome: 'novo', html: HTML1 });
  assert.equal(a.listar()[0].id, novo.id); a.fixar({ id: velho.id, fixado: true });
  assert.deepEqual(a.listar().map((i) => [i.id, i.fixado]), [[velho.id, true], [novo.id, false]]);
  a.fixar({ id: velho.id, fixado: false }); assert.equal(a.listar()[0].id, novo.id);
  assert.equal(await status(() => a.fixar({ id: 'nao-existe-aqui', fixado: true })), 404); assert.equal(await status(() => a.fixar({ id: velho.id, fixado: 'sim' })), 400);
});
test('apagar exige confirmar === id; move para _lixeira (sem apagar de vez), some da lista e não colide ao apagar o mesmo id de novo', async () => {
  const raiz = tmp(), a = criarArtefatos({ raiz, agora: () => 1700000000000 }), r = a.publicar({ nome: 'lixo', html: HTML1 });
  assert.equal(await status(() => a.apagar({ id: r.id })), 400); assert.equal(await status(() => a.apagar({ id: r.id, confirmar: 'outro-id' })), 400); assert.ok(a.listar().some((i) => i.id === r.id));
  const x = a.apagar({ id: r.id, confirmar: r.id }); assert.equal(x.ok, true);
  assert.ok(!a.listar().some((i) => i.id === r.id)); assert.equal(await status(() => a.ler(r.id)), 404);
  const dentro = fs.readdirSync(path.join(raiz, '_lixeira')); assert.equal(dentro.length, 1); assert.ok(fs.existsSync(path.join(raiz, '_lixeira', dentro[0], 'versoes', '0001.html')));
  const r2 = a.publicar({ nome: 'lixo', html: HTML2 }); assert.notEqual(r2.id, r.id, 'id apagado voltou a ser alocado: o link antigo passaria a servir OUTRO artefato'); assert.equal(await status(() => a.ler(r.id)), 404);
  a.apagar({ id: r2.id, confirmar: r2.id });
  assert.equal(fs.readdirSync(path.join(raiz, '_lixeira')).length, 2, 'o 2º apagamento não sobrescreveu o 1º');
  assert.equal(await status(() => a.apagar({ id: r.id, confirmar: r.id })), 404);
});

async function servidor(a) {
  const h = criarHandlerEstavel({ lerHtml: (id, v) => a.lerPublicado(id, v), hosts: { has: (x) => /^127\.0\.0\.1:\d+$/.test(x) } });
  const srv = http.createServer((q, s) => { h.atende(q, s).then((ok) => { if (!ok) { s.writeHead(404); s.end(); } }); }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const porta = srv.address().port;
  const pega = (p, { metodo = 'GET', host, origem, site } = {}) => new Promise((ok) => { const q = http.request({ host: '127.0.0.1', port: porta, path: p, method: metodo, headers: { ...(host ? { host } : {}), ...(origem ? { origin: origem } : {}), ...(site ? { 'sec-fetch-site': site } : {}) } }, (s) => { let d = ''; s.on('data', (c) => d += c); s.on('end', () => ok({ status: s.statusCode, h: s.headers, corpo: d })); }); q.on('error', () => ok({ status: 0 })); q.end(); });
  return { pega, fecha: () => srv.close() };
}
test('URL estável: serve a última versão sem chave, com CSP sandbox, no-store; /p/<id>/<v> serve a versão fixa', async (t) => {
  const a = criarArtefatos({ raiz: tmp() }), r = a.publicar({ nome: 'estavel', html: HTML1 }); a.publicar({ id: r.id, html: HTML2 });
  const s = await servidor(a); t.after(s.fecha);
  const u = await s.pega(r.url_estavel); assert.equal(u.status, 200); assert.match(u.corpo, /versao-dois/);
  assert.equal(u.h['content-security-policy'], CSP_PREVIEW); assert.ok(!/allow-same-origin/.test(u.h['content-security-policy'])); assert.equal(u.h['referrer-policy'], 'no-referrer'); assert.equal(u.h['cache-control'], 'no-store'); assert.equal(u.h['x-content-type-options'], 'nosniff');
  assert.ok(u.corpo.includes(`<meta http-equiv="Content-Security-Policy" content="${CSP_PREVIEW}">`), 'a meta CSP também precisa estar no corpo servido');
  assert.match((await s.pega(`${r.url_estavel}/1`)).corpo, /versao-um/);
  const depois = a.publicar({ id: r.id, html: '<html><body>versao-tres</body></html>' }); assert.match((await s.pega(depois.url_estavel)).corpo, /versao-tres/, 'republicar muda o conteúdo no MESMO endereço');
});
test('URL estável: Host estranho 403, POST 405, inexistente/apagado 404, id com .. ou versão 0 recusados', async (t) => {
  const a = criarArtefatos({ raiz: tmp() }), r = a.publicar({ nome: 'seguro', html: HTML1 }), s = await servidor(a); t.after(s.fecha);
  assert.equal((await s.pega(r.url_estavel, { host: 'evil.example' })).status, 403); assert.equal((await s.pega(r.url_estavel, { origem: 'http://evil.example' })).status, 403); assert.equal((await s.pega(r.url_estavel, { site: 'cross-site' })).status, 403); assert.equal((await s.pega(r.url_estavel, { metodo: 'POST' })).status, 405);
  assert.equal((await s.pega('/api/k/d/artefatos/p/nao-existe-aqui')).status, 404); assert.ok([400, 404].includes((await s.pega('/api/k/d/artefatos/p/..%2Fx')).status)); assert.equal((await s.pega(`${r.url_estavel}/0`)).status, 400);
  a.apagar({ id: r.id, confirmar: r.id }); assert.equal((await s.pega(r.url_estavel)).status, 404);
});
test('rotas: publicar, fixar e apagar são ESCRITA do roteador (Origin+token); leitura da galeria segue leitura', () => {
  const esc = [], lei = []; registrar({ leitura: (p) => lei.push(p), escrita: (p) => esc.push(p) }, criarArtefatos({ raiz: tmp() }), { tokenSessao: () => 't' });
  for (const n of ['publicar', 'fixar', 'apagar']) assert.ok(esc.includes(`${P}/${n}`), n); assert.ok(lei.includes(`${P}/listar`));
});
test('rotas com o ROTEADOR REAL: publicar/fixar/apagar exigem token + Origin local + JSON; sem eles 403 e nada é gravado', async (t) => {
  const FICHA = ['ensaio', 'ficticia', String(process.pid)].join('-'), raiz = tmp(), a = criarArtefatos({ raiz }), hosts = { has: (x) => /^127\.0\.0\.1:\d+$/.test(x) }, rot = criarRoteador({ token: FICHA, hosts });
  registrar(rot, a, { tokenSessao: () => FICHA });
  const srv = http.createServer((q, s) => { rot.atende(q, s).then((ok) => { if (!ok) { s.writeHead(404); s.end(); } }); }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); t.after(() => srv.close());
  const porta = srv.address().port, origem = `http://127.0.0.1:${porta}`;
  const post = (rota, corpo, h) => new Promise((ok) => { const q = http.request({ host: '127.0.0.1', port: porta, path: `${P}/${rota}`, method: 'POST', headers: { 'content-type': 'application/json', ...h } }, (s) => { let d = ''; s.on('data', (c) => d += c); s.on('end', () => ok({ status: s.statusCode, corpo: JSON.parse(d || '{}') })); }); q.end(JSON.stringify(corpo)); });
  const ok = { origin: origem, 'x-koema-token': FICHA };
  assert.equal((await post('publicar', { nome: 'a', html: HTML1 }, { origin: origem })).status, 403, 'sem token');
  assert.equal((await post('publicar', { nome: 'a', html: HTML1 }, { ...ok, 'x-koema-token': FICHA + 'x' })).status, 403, 'token errado');
  assert.equal((await post('publicar', { nome: 'a', html: HTML1 }, { 'x-koema-token': FICHA })).status, 403, 'sem Origin');
  assert.equal((await post('publicar', { nome: 'a', html: HTML1 }, { ...ok, origin: 'http://evil.example' })).status, 403, 'Origin estrangeiro');
  assert.equal(a.listar().length, 0, 'nada gravado pelos pedidos recusados');
  const bom = await post('publicar', { nome: 'a', html: HTML1 }, ok); assert.equal(bom.status, 200); assert.match(bom.corpo.url_estavel, /^\/api\/k\/d\/artefatos\/p\//);
  assert.equal((await post('fixar', { id: bom.corpo.id, fixado: true }, { origin: origem })).status, 403); assert.equal((await post('fixar', { id: bom.corpo.id, fixado: true }, { 'x-koema-token': FICHA })).status, 403, 'fixar sem Origin'); assert.equal((await post('apagar', { id: bom.corpo.id, confirmar: bom.corpo.id }, { 'x-koema-token': FICHA })).status, 403, 'apagar sem Origin'); assert.equal((await post('apagar', { id: bom.corpo.id, confirmar: bom.corpo.id }, { origin: origem })).status, 403); assert.equal(a.listar().length, 1);
  assert.equal((await post('apagar', { id: bom.corpo.id }, ok)).status >= 400, true, 'sem confirmar'); assert.equal(a.listar().length, 1);
});
test('id apagado também fica reservado para `criar` (por prompt) e a lixeira ilegível recusa em vez de liberar o id', async () => {
  const raiz = tmp(), a = criarArtefatos({ raiz, agora: () => 1700000000000, modelos: { local: async () => HTML1 } });
  const r = await a.criar({ prompt: 'relatorio', nome: 'relatorio' }); a.apagar({ id: r.id, confirmar: r.id });
  const r2 = await a.criar({ prompt: 'relatorio', nome: 'relatorio' }); assert.notEqual(r2.id, r.id, 'criar reaproveitou o id apagado');
  const lix = path.join(raiz, '_lixeira'); fs.chmodSync(lix, 0o000);
  try { if (process.getuid?.() > 0) assert.equal(await status(() => a.publicar({ nome: 'relatorio', html: HTML1 })), 503, 'lixeira ilegível: não pode liberar o id'); } finally { fs.chmodSync(lix, 0o700); }
});

test('URL estável só serve o que foi PUBLICADO: artefato criado por prompt (nunca publicado) dá 404 sem chave; ao publicar passa a servir', async (t) => {
  const a = criarArtefatos({ raiz: tmp(), modelos: { local: async () => HTML1 } }), c = await a.criar({ prompt: 'relatório antigo', nome: 'antigo' }), s = await servidor(a); t.after(s.fecha);
  assert.equal((await s.pega(`/api/k/d/artefatos/p/${c.id}`)).status, 404, 'abertura retroativa de artefato não publicado'); assert.equal(await status(() => a.lerPublicado(c.id)), 404);
  a.publicar({ id: c.id, html: HTML2 }); assert.equal((await s.pega(`/api/k/d/artefatos/p/${c.id}`)).status, 200); assert.match((await s.pega(`/api/k/d/artefatos/p/${c.id}`)).corpo, /versao-dois/);
  assert.equal((await s.pega(`/api/k/d/artefatos/p/${c.id}/1`)).status, 200, 'depois de publicado, as versões antigas também');
});
test('id no limite de 64 caracteres: repetir o nome longo no mesmo dia gera id DIFERENTE (o sufixo não pode ser truncado)', async () => {
  const a = criarArtefatos({ raiz: tmp(), agora: () => 1700000000000 }), nome = 'n'.repeat(120), ids = new Set();
  for (let i = 0; i < 5; i++) ids.add(a.publicar({ nome, html: HTML1 }).id); assert.equal(ids.size, 5); assert.ok([...ids].every((x) => x.length <= 64 && /^[a-z0-9][a-z0-9-]{2,63}$/.test(x)));
});
