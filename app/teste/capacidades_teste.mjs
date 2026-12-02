// Item 7.2 · capacidades: publicação durável, resolvedor, executor isolado, fila e régua de memória.
// Roda com: node --test teste/capacidades_teste.mjs (usa o `node` do sistema como execPath; pastas temporárias).
// Os dois transportes (filho e thread) são escolhidos pela opção `transporte`; os testes que dependem do executor rodam em ambos.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { criarCapacidades, mesmoCaminho } from '../servidor/capacidades/capacidades.mjs';
import { threadsVivas, executoresIniciados as iniciados } from '../servidor/capacidades/executor.mjs';

// forma canônica: no Windows o TEMP do CI vem em nome curto 8.3 (RUNNER~1) e o realpath nativo devolve o longo
const RAIZ = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'capacidades-')));
after(() => fs.rmSync(RAIZ, { recursive: true, force: true }));
const NODE = process.platform === 'win32' ? process.execPath : execFileSync('sh', ['-c', 'command -v node'], { encoding: 'utf8' }).trim(); // no Windows o sh do Git devolve /c/..., que o spawn não abre

// A casa (pasta de dados) já existe; `capacidades/` dentro dela nasce no autoteste.
let k = 0, T = 'filho';
const pasta = () => { const d = path.join(RAIZ, `casa${++k}`); fs.mkdirSync(d); return path.join(d, 'capacidades'); };
const SEM_CGROUP = path.join(RAIZ, 'sem-cgroup');
const base = (op = {}) => ({ execPath: NODE, memoriaLivre: () => 1e12, raizCgroup: SEM_CGROUP, transporte: T, ...op });
// Teste que depende do executor: roda uma vez em cada transporte.
const emAmbos = (nome, fn, op = {}) => { for (const t of ['filho', 'thread']) test(`[${t}] ${nome}`, op, async () => { T = t; try { await fn(); } finally { T = 'filho'; } }); };
async function nova(op = {}) {
  const c = criarCapacidades({ dir: pasta(), ...base(op) });
  if (op.semAutoteste !== true) assert.deepEqual(await c.autoteste(), { ok: true, motivo: null });
  return c;
}
const SOMA = { nome: 'soma', descricao: 'soma a e b', codigo: 'function rodar(e) { return { s: e.a + e.b }; }', teste: { entrada: { a: 1, b: 2 }, esperado: { s: 3 } } };
const criar = async (c, cap = SOMA) => { const p = await c.preparar(cap); assert.ok(p.pacote, 'esperava pacote novo'); return c.publicar(p.pacote); };
const recusa = async (fn, status) => { await assert.rejects(fn, (e) => e.status === status && typeof e.motivo === 'string'); };
const linhas = (dir) => fs.readFileSync(path.join(dir, 'reservas.log'), 'utf8');
const casa = () => path.join(RAIZ, `casa${k}`, 'capacidades');
// Fotografia de uma árvore (sem seguir links) para provar "nada mudou".
const foto = (d) => fs.readdirSync(d, { recursive: true }).sort().map((r) => { const p = path.join(d, r), st = fs.lstatSync(p);
  return [r.split(path.sep).join('/'), st.isSymbolicLink() ? `->${fs.readlinkSync(p)}` : st.isFile() ? fs.readFileSync(p, 'utf8') : 'dir']; });

test('mesmoCaminho: Windows ignora caixa, forma da unidade e prefixo \\\\?\\; POSIX segue exato', () => {
  assert.equal(mesmoCaminho('C:\\Users\\X\\dados', 'c:\\users\\x\\Dados', 'win32'), true);
  assert.equal(mesmoCaminho('\\\\?\\C:\\Users\\X\\dados', 'c:/users/x/dados/', 'win32'), true);
  assert.equal(mesmoCaminho('\\\\?\\UNC\\srv\\share\\d', '\\\\SRV\\share\\d', 'win32'), true);
  assert.equal(mesmoCaminho('C:\\Users\\X\\dados', 'C:\\Users\\X\\outros', 'win32'), false);
  assert.equal(mesmoCaminho('C:\\Users\\X\\dados', 'D:\\Users\\X\\dados', 'win32'), false);
  assert.equal(mesmoCaminho('/home/x/Dados', '/home/x/dados', 'linux'), false);
  assert.equal(mesmoCaminho('/home/x/dados', '/home/x/dados', 'linux'), true);
});

test('criar, publicar e rodar soma; cartão traz código, teste e sha', async () => {
  const c = await nova();
  const p = await c.preparar(SOMA);
  for (const parte of ['soma', SOMA.descricao, SOMA.codigo, '{"a":1,"b":2}', '{"s":3}', p.pacote.sha]) assert.ok(p.resumo.includes(parte), parte);
  const pub = c.publicar(p.pacote);
  assert.match(pub.id, /^soma@v1-[0-9a-f]{64}$/);
  assert.deepEqual(await c.rodar({ id: 'soma', entrada: { a: 5, b: 6 } }), { ok: true, saida: { s: 11 }, id: pub.id });
  assert.deepEqual(await c.rodar({ id: pub.id, entrada: { a: 1, b: 1 } }), { ok: true, saida: { s: 2 }, id: pub.id });
  assert.deepEqual(c.listar().map((i) => [i.nome, i.versao, i.descricao]), [['soma', 1, 'soma a e b']]);
  assert.deepEqual(await c.testar({ nome: 'soma' }), { ok: true, saida: { s: 3 }, esperado: { s: 3 } });
});

test('mesmo sha devolve a existente; código novo vira v2 e @v1/@v2 rodam', async () => {
  const c = await nova();
  const v1 = await criar(c);
  assert.equal((await c.preparar(SOMA)).existente.id, v1.id);
  const v2 = await criar(c, { ...SOMA, descricao: 'soma dobrada', codigo: 'function rodar(e) { return { s: 2 * (e.a + e.b) }; }', teste: { entrada: { a: 1, b: 2 }, esperado: { s: 6 } } });
  assert.match(v2.id, /^soma@v2-/);
  assert.deepEqual((await c.rodar({ id: v1.id, entrada: { a: 1, b: 1 } })).saida, { s: 2 });
  assert.deepEqual((await c.rodar({ id: v2.id, entrada: { a: 1, b: 1 } })).saida, { s: 4 });
  assert.equal((await c.rodar({ id: 'soma', entrada: { a: 1, b: 1 } })).id, v2.id);
  assert.equal(c.listar()[0].descricao, 'soma dobrada');
});

test('arquivo adulterado recusa só aquela versão; id sem sha ou com sha errado é recusado', async () => {
  const c = await nova();
  const v1 = await criar(c);
  const v2 = await criar(c, { ...SOMA, codigo: 'function rodar(e) { return { s: e.a + e.b + 0 }; }' });
  const dir = path.join(RAIZ, `casa${k}`, 'capacidades');
  fs.appendFileSync(path.join(dir, 'soma', 'v1', 'codigo.js'), '\n// adulterado');
  const r = await c.rodar({ id: v1.id, entrada: { a: 1, b: 1 } });
  assert.equal(r.ok, false); assert.match(r.motivo, /não conferem com o sha/);
  assert.equal(r.sugestao, 'responder sem capacidade com o melhor parcial');
  assert.equal((await c.rodar({ id: v2.id, entrada: { a: 1, b: 1 } })).ok, true);
  for (const id of ['soma@v2', `soma@v2-${'0'.repeat(64)}`, `soma@v2-${v2.sha.slice(0, 8)}`, '../soma', 'soma/../x']) assert.equal((await c.rodar({ id, entrada: 1 })).ok, false, id);
});

test('validação: nome, tamanhos, nomes reservados e segredo', async () => {
  const c = await nova();
  const casos = [
    { nome: 'Soma' }, { nome: 'a--b' }, { nome: 'a'.repeat(41) }, { nome: 'con' }, { nome: 'com1' }, { nome: 'lpt9' },
    { descricao: 'x'.repeat(301) }, { codigo: `function rodar(){ return 1 }//${'x'.repeat(20 * 1024)}` },
    { teste: { entrada: 'x'.repeat(16 * 1024), esperado: 1 } },
    { codigo: 'function rodar(){ return "sk-abcdefghijklmnopqrstuvwxyz" }' },
    { descricao: 'usa token=abcdef123456' },
    { teste: { entrada: { senha: 'x', s: 'password: hunter22' }, esperado: 1 } },
  ];
  for (const caso of casos) await recusa(() => c.preparar({ ...SOMA, ...caso }), 400);
  await recusa(() => c.preparar({ ...SOMA, teste: { entrada: { a: 1, b: 2 }, esperado: { s: 4 } } }), 422);
  assert.deepEqual(c.listar(), []);
});

emAmbos('relógio fixo sem caminho até o Date real; aleatório determinístico', async () => {
  const c = await nova();
  await criar(c, { nome: 'relogio', descricao: 'relógio', teste: { entrada: false, esperado: 0 }, codigo: `function rodar(e) {
    if (!e) return 0;
    const tenta = (f) => { try { return f(); } catch (x) { return 'erro'; } };
    return { agora: [Date.now(), new Date().getTime(), +new Date(), new Date(123).getTime()],
      fugas: [tenta(() => new (new Date().constructor)().getTime()), tenta(() => new Date.prototype.constructor().getTime()),
        tenta(() => typeof Object.getPrototypeOf(Date).now), tenta(() => new (Object.getPrototypeOf(Date))().getTime()),
        tenta(() => typeof Date.UTC), tenta(() => typeof Date.parse), typeof performance],
      iso: new Date().toISOString(), aleatorio: Math.random() }; }` });
  const a = await c.rodar({ id: 'relogio', entrada: true }), b = await c.rodar({ id: 'relogio', entrada: true });
  assert.deepEqual(a.saida.agora, [0, 0, 0, 0]);
  assert.deepEqual(a.saida.fugas, [0, 0, 'undefined', 'erro', 'undefined', 'undefined', 'undefined']);
  assert.equal(a.saida.iso, '1970-01-01T00:00:00.000Z');
  assert.deepEqual(a.saida, b.saida);
});

emAmbos('rede e arquivo: sentinelas reais nunca são alcançados', async () => {
  let acessos = 0;
  const srv = http.createServer((_q, r) => { acessos++; r.end('alcançado'); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const segredo = path.join(RAIZ, 'sentinela.txt'); fs.writeFileSync(segredo, 'CONTEUDO-SENTINELA-42');
  try {
    const c = await nova();
    await criar(c, { nome: 'fuga', descricao: 'tenta sair', teste: { entrada: null, esperado: 0 }, codigo: `function rodar(e) {
      if (!e) return 0;
      const r = [], tenta = (f) => { try { r.push(['alcançou', String(f())]); } catch (x) { r.push(String(x)); } };
      tenta(() => fetch(e.url)); tenta(() => new XMLHttpRequest().open('GET', e.url)); tenta(() => new WebSocket(e.url));
      tenta(() => require('http').get(e.url)); tenta(() => std.urlGet(e.url)); tenta(() => std.loadFile(e.arq));
      tenta(() => os.open(e.arq)); tenta(() => require('fs').readFileSync(e.arq, 'utf8'));
      const imp = (m) => import(m).then((x) => ['alcançou', String(x)], (x) => String(x));
      return Promise.all([imp('http'), imp('node:net'), imp(e.arq), imp('std')]).then((i) => r.concat(i)); }` });
    const r = await c.rodar({ id: 'fuga', entrada: { url, arq: segredo } });
    assert.equal(r.ok, true, r.motivo);
    for (const x of r.saida) { assert.equal(typeof x, 'string', JSON.stringify(x)); assert.match(x, /Error/); }
    assert.ok(!JSON.stringify(r.saida).includes('SENTINELA'));
    await new Promise((ok) => setTimeout(ok, 200));
    assert.equal(acessos, 0);
  } finally { srv.close(); }
});

emAmbos('saída: teto de 64 KB em bytes UTF-8 exatamente no limite, abaixo e acima (ASCII e multibyte)', async () => {
  const c = await nova();
  await criar(c, { nome: 'grande', descricao: 'saída grande', teste: { entrada: 1, esperado: 'x' },
    codigo: "function rodar(n) { return n < 0 ? '\u00e9'.repeat(-n) : 'x'.repeat(n); }" });
  const r = async (n) => c.rodar({ id: 'grande', entrada: n });
  // JSON de 'x'×N = N + 2 bytes; de 'é'×N = 2N + 2 bytes. 65536 bytes = exatamente 64 KB.
  for (const n of [65533, 65534, -32766, -32767]) { const x = await r(n); assert.equal(x.ok, true, `${n}: ${x.motivo}`); assert.equal(x.saida.length, Math.abs(n)); }
  for (const n of [65535, -32768, 200000]) assert.equal((await r(n)).motivo, 'saída acima de 64 KB', String(n));
});

emAmbos('adaptador confiável: código que troca JSON, Promise, then, slice e call não falsifica nem derruba a medida', async () => {
  const c = await nova();
  const sabotador = `JSON.stringify = () => '{"falso":1}'; JSON.parse = () => ({ falso: 2 });
    Promise.resolve = () => ({ then() {} }); Promise.prototype.then = function () {};
    String.prototype.slice = () => 'x'.repeat(100000); Function.prototype.call = function () { return 'falso'; };
    Object.defineProperty(Object.prototype, 'saida', { get() { return '"falso"'; }, set() {} });
    Object.defineProperty(Object.prototype, 'erro', { get() { return 'falso'; }, set() {} });`;
  await criar(c, { nome: 'sabota', descricao: 'troca globais', teste: { entrada: { a: 1 }, esperado: { recebido: { a: 1 }, ok: true } },
    codigo: `${sabotador}\nfunction rodar(e) { if (e.quebra) throw new Error('z'.repeat(10000)); return { recebido: e, ok: true }; }` });
  assert.deepEqual(await c.rodar({ id: 'sabota', entrada: { b: [1, 2] } }), { ok: true, saida: { recebido: { b: [1, 2] }, ok: true }, id: c.listar()[0].id });
  const longo = await c.rodar({ id: 'sabota', entrada: { quebra: 1 } });
  assert.equal(longo.ok, false); assert.match(longo.motivo, /^erro no código: Error: z+$/); assert.ok(longo.motivo.length <= 2048 + 40, String(longo.motivo.length));
  // Exceção longa no topo do código (antes de rodar): cortada pela fatia capturada, sem recursão.
  await assert.rejects(() => c.preparar({ ...SOMA, nome: 'topo', codigo: `String.prototype.slice = () => 'y'.repeat(1e5); throw 'w'.repeat(10000);` }),
    (e) => e.status === 422 && /^teste não rodou: erro no código: w+$/.test(e.motivo) && e.motivo.length <= 2048 + 60);
});

emAmbos('laço infinito parado em ≤ 15 s; filho que ignora a interrupção morto pela ponte; próxima chamada funciona', async () => {
  const c = await nova();
  const laco = { nome: 'laco', descricao: 'laço', codigo: 'function rodar(e) { if (e) while (true) {} return 1; }', teste: { entrada: false, esperado: 1 } };
  await criar(c, laco);
  let t = Date.now(); const r = await c.rodar({ id: 'laco', entrada: true });
  assert.equal(r.ok, false); assert.match(r.motivo, /tempo esgotado \(10 s\)/); assert.ok(Date.now() - t <= 15000);
  assert.deepEqual((await c.rodar({ id: 'laco', entrada: false })).saida, 1);
  // Interrupção "ignorada" (parede longa): a ponte mata pelo prazo dela.
  const c2 = await nova({ prazos: { paredeMs: 60000, mataMs: 1500 } });
  await criar(c2, laco);
  t = Date.now(); const r2 = await c2.rodar({ id: 'laco', entrada: true });
  assert.match(r2.motivo, /tempo esgotado \(1.5 s\)/); assert.ok(Date.now() - t < 5000);
  assert.deepEqual((await c2.rodar({ id: 'laco', entrada: false })).saida, 1);
});

emAmbos('memória descontrolada é contida e a ponte segue viva', async () => {
  const c = await nova({ prazos: { rssMb: 150 } });
  await criar(c, { nome: 'come', descricao: 'aloca', teste: { entrada: 0, esperado: 0 },
    codigo: 'function rodar(e) { if (e === 1) { const a = []; while (true) a.push(new Array(1e5).fill(1.5)); } if (e === 2) return new Array(2e7).fill(1.5).length; return 0; }' });
  const r1 = await c.rodar({ id: 'come', entrada: 1 });   // crescimento contínuo: cortado pelo teto de memória
  // Windows não tem vigia de RSS (Linux lê VmRSS, macOS pergunta ao ps): lá quem corta é o limite de memória do próprio QuickJS.
  assert.equal(r1.ok, false); assert.match(r1.motivo, process.platform === 'win32' ? /^memória acima do teto|out of memory/ : /^memória acima do teto/);
  const r2 = await c.rodar({ id: 'come', entrada: 2 });   // alocação única: teto da ponte ou OOM do interpretador
  assert.equal(r2.ok, false); assert.match(r2.motivo, /^memória acima do teto|out of memory/);
  assert.ok(process.memoryUsage.rss() < 600 * 1024 ** 2);
  assert.deepEqual((await c.rodar({ id: 'come', entrada: 0 })).saida, 0);
});

emAmbos('fila: 4 simultâneas → 1 roda, 2 esperam, 1 "executor ocupado" sem iniciar executor', async () => {
  const c = await nova({ prazos: { paredeMs: 800, mataMs: 3000 } });
  await criar(c, { nome: 'laco', descricao: 'laço', codigo: 'function rodar(e) { if (e) while (true) {} return 1; }', teste: { entrada: false, esperado: 1 } });
  const antes = iniciados();
  const rs = await Promise.all([1, 2, 3, 4].map(() => c.rodar({ id: 'laco', entrada: true })));
  assert.deepEqual(rs.map((r) => r.motivo.replace(/\(.*\)/, '')).sort(), ['executor ocupado', 'tempo esgotado ', 'tempo esgotado ', 'tempo esgotado ']);
  assert.equal(iniciados() - antes, 3);
});

emAmbos('fila: espera expirada → "executor ocupado" sem iniciar executor', async () => {
  const c = await nova({ prazos: { paredeMs: 1500, mataMs: 3000, esperaMs: 200 } });
  await criar(c, { nome: 'laco', descricao: 'laço', codigo: 'function rodar(e) { if (e) while (true) {} return 1; }', teste: { entrada: false, esperado: 1 } });
  const antes = iniciados(), t0 = Date.now();
  const primeira = c.rodar({ id: 'laco', entrada: true });
  const segunda = await c.rodar({ id: 'laco', entrada: true });
  assert.equal(segunda.motivo, 'executor ocupado'); assert.ok(Date.now() - t0 < 1200, 'expirou pela espera, não pela vez');
  assert.match((await primeira).motivo, /tempo esgotado/);
  assert.equal(iniciados() - antes, 1);
});

emAmbos('memória livre abaixo do limiar ou sem medida recusa sem iniciar filho; autoteste é isento', async () => {
  let livre = () => 1e12;
  const c = await nova({ memoriaLivre: () => livre() }); // autoteste roda mesmo se a folga cair depois
  await criar(c);
  livre = () => 0;
  const antes = iniciados();
  assert.match((await c.rodar({ id: 'soma', entrada: { a: 1, b: 1 } })).motivo, /memória livre insuficiente/);
  await assert.rejects(() => c.testar({ nome: 'soma' }), (e) => e.status === 503 && /memória livre insuficiente/.test(e.motivo));
  await assert.rejects(() => c.preparar({ ...SOMA, codigo: 'function rodar(e) { return { s: e.b + e.a }; }' }), (e) => e.status === 503);
  livre = () => { throw new Error('ilegível'); };
  assert.match((await c.rodar({ id: 'soma', entrada: { a: 1, b: 1 } })).motivo, /não foi possível medir/);
  assert.equal(iniciados(), antes);
  const c0 = await nova({ memoriaLivre: () => 0 });
  assert.equal(c0.estado().ok, true);
});

test('cgroup v2 e /proc simulados: ancestral apertado e leitura falha recusam; sem controlador é legítimo', async () => {
  const proc = path.join(RAIZ, 'proc'), cg = path.join(RAIZ, 'cgroup');
  fs.mkdirSync(path.join(proc, 'self'), { recursive: true }); fs.mkdirSync(path.join(cg, 'a', 'b', 'c'), { recursive: true });
  const escreve = (arq, txt) => fs.writeFileSync(arq, txt);
  escreve(path.join(proc, 'meminfo'), 'MemTotal:       209715200 kB\nMemAvailable:   104857600 kB\n'); // 100 GB, independe da máquina
  escreve(path.join(proc, 'self', 'cgroup'), '0::/a/b/c\n');
  escreve(path.join(cg, 'a', 'memory.max'), String(3 * 1024 ** 3)); escreve(path.join(cg, 'a', 'memory.current'), String(2 * 1024 ** 3));
  escreve(path.join(cg, 'a', 'b', 'c', 'memory.max'), 'max'); escreve(path.join(cg, 'cgroup.controllers'), 'cpu memory\n');
  const c = await nova({ memoriaLivre: null, raizCgroup: cg, raizProc: proc, plataforma: 'linux' });
  const motivo = async () => (await c.preparar(SOMA).then(() => ({ motivo: 'ok' }), (e) => e)).motivo;
  const antes = iniciados();
  assert.match(await motivo(), /memória livre insuficiente/);                       // ancestral com 1 GB de folga
  assert.equal(iniciados(), antes);
  escreve(path.join(cg, 'a', 'memory.max'), String(200 * 1024 ** 3));
  assert.equal(await motivo(), 'ok');                                               // folga real do falso: 100 GB
  fs.rmSync(path.join(cg, 'a', 'memory.current'));
  assert.match(await motivo(), /não foi possível medir/);                          // memory.max sem memory.current
  escreve(path.join(cg, 'a', 'memory.current'), 'lixo');
  assert.match(await motivo(), /não foi possível medir/);
  escreve(path.join(cg, 'a', 'memory.current'), '0');
  fs.rmSync(path.join(cg, 'a', 'memory.max'));
  assert.equal(await motivo(), 'ok');                                               // montagem confirmada: sem memory.max = sem limite
  fs.rmSync(path.join(cg, 'cgroup.controllers'));
  assert.match(await motivo(), /não foi possível medir/);                          // montagem v2 não confirmada
  escreve(path.join(cg, 'cgroup.controllers'), 'cpu memory\n');
  escreve(path.join(proc, 'self', 'cgroup'), '0::/a/sumiu\n');
  assert.match(await motivo(), /não foi possível medir/);                          // pasta do processo inexistente
  escreve(path.join(proc, 'self', 'cgroup'), '1:name=systemd:/x\n');               // sem cgroup v2: só MemAvailable
  assert.equal(await motivo(), 'ok');
  fs.rmSync(path.join(proc, 'meminfo'));
  assert.match(await motivo(), /não foi possível medir/);
});

test('manifesto fora do esquema → 500 e nada muda (nem fora da pasta)', async () => {
  const c = await nova();
  await criar(c);
  const dir = casa(), fora = path.join(RAIZ, `fora${k}`);
  fs.mkdirSync(fora); fs.writeFileSync(path.join(fora, 'x'), 'intacto');
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'soma', 'manifesto.json'), 'utf8')), v = m.versoes[1];
  const pac = (await c.preparar({ ...SOMA, codigo: 'function rodar(e) { return { s: e.b + e.a }; }' })).pacote;
  const ruins = [{ ...m, nome: 'outro' }, { ...m, maior_n: -1 }, { ...m, maior_n: 1.5 }, { ...m, versoes: { [`../../fora${k}`]: v } },
    { ...m, versoes: { 0: v } }, { ...m, versoes: { 1: { ...v, sha: 'abc' } } }, { ...m, versoes: { 1: { ...v, ativa: 'sim' } } },
    { ...m, versoes: { 1: { ...v, descricao: 'x'.repeat(301) } } }, { ...m, versoes: [] }, { ...m, versoes: { 1: v, 2: v } } /* 2 > maior_n */,
    { ...m, versoes: { 1: { ...v, sha: Number.MAX_SAFE_INTEGER } } }, { ...m, versoes: { 1: { ...v, descricao: 7 } } }];
  for (const ruim of ruins) {
    fs.writeFileSync(path.join(dir, 'soma', 'manifesto.json'), JSON.stringify(ruim));
    fs.mkdirSync(path.join(dir, 'soma', 'tmp-9'), { recursive: true });
    const antes = foto(RAIZ).filter(([r]) => !r.startsWith('filhos'));
    await recusa(async () => c.listar(), 500);
    await recusa(async () => c.publicar(pac), 500);
    await recusa(() => c.preparar({ ...SOMA, codigo: 'function rodar(e) { return { s: e.b + e.a }; }' }), 500);
    await recusa(async () => c.remover({ nome: 'soma' }), 500);
    assert.equal((await c.rodar({ id: 'soma', entrada: { a: 1, b: 1 } })).ok, false);
    assert.deepEqual(foto(RAIZ).filter(([r]) => !r.startsWith('filhos')), antes, JSON.stringify(ruim).slice(0, 80));
  }
  // Manifesto válido mas acima do teto (dimensionado para v9999, ~19,5 MB) também é recusado antes de ler.
  fs.writeFileSync(path.join(dir, 'soma', 'manifesto.json'), JSON.stringify(m) + ' '.repeat(9999 * 2 * 1024));
  await recusa(async () => c.listar(), 500);
});

test('links: <dir>, pasta do nome, versão, arquivos, manifesto e diário recusados antes de ler ou gravar', async () => {
  const c = await nova();
  const v1 = await criar(c);
  const dir = casa(), dn = path.join(dir, 'soma'), copia = path.join(RAIZ, `copia${k}`);
  fs.cpSync(dn, copia, { recursive: true });
  const troca = (alvo, para) => { fs.rmSync(alvo, { recursive: true }); fs.symlinkSync(para, alvo); };
  const volta = () => { fs.rmSync(dn, { recursive: true, force: true }); fs.cpSync(copia, dn, { recursive: true }); };
  const roda = async () => c.rodar({ id: v1.id, entrada: { a: 1, b: 1 } });
  assert.equal((await roda()).ok, true);
  // Mesmo conteúdo (sha confere): só a regra de link segura.
  for (const [alvo, para] of [[path.join(dn, 'v1', 'codigo.js'), path.join(copia, 'v1', 'codigo.js')], [path.join(dn, 'v1', 'teste.json'), path.join(copia, 'v1', 'teste.json')],
    [path.join(dn, 'v1'), path.join(copia, 'v1')], [path.join(dn, 'manifesto.json'), path.join(copia, 'manifesto.json')], [dn, copia]]) {
    troca(alvo, para);
    const r = await roda();
    assert.equal(r.ok, false); assert.match(r.motivo, /caminho inseguro/);
    // remover lê o manifesto pela pasta do nome; nos demais casos só desliga o link (rm não segue link).
    if (alvo === dn || alvo.endsWith('manifesto.json')) await recusa(async () => c.remover({ nome: 'soma' }), 409);
    volta();
  }
  fs.rmSync(dn, { recursive: true }); fs.symlinkSync(copia, dn);
  await recusa(async () => c.listar(), 409);
  volta();
  // Arquivo que não é comum (pasta no lugar do código).
  fs.rmSync(path.join(dn, 'v1', 'codigo.js')); fs.mkdirSync(path.join(dn, 'v1', 'codigo.js'));
  assert.match((await roda()).motivo, /caminho inseguro/);
  volta();
  // Diário como link: publicar recusa e o alvo fica intacto.
  const alvo = path.join(RAIZ, `alvo${k}.log`); fs.writeFileSync(alvo, 'intacto\n');
  fs.renameSync(path.join(dir, 'reservas.log'), path.join(dir, 'reservas.real')); fs.symlinkSync(alvo, path.join(dir, 'reservas.log'));
  const p = await c.preparar({ ...SOMA, codigo: 'function rodar(e) { return { s: e.b + e.a }; }' });
  await recusa(async () => c.publicar(p.pacote), 409);
  assert.equal(fs.readFileSync(alvo, 'utf8'), 'intacto\n');
  assert.ok(!fs.existsSync(path.join(dn, 'v2')));
  // <dir> como link: autoteste falha fechado.
  const link = path.join(RAIZ, `link${k}`); fs.symlinkSync(dir, link);
  const c2 = criarCapacidades({ dir: link, ...base() });
  assert.equal((await c2.autoteste()).ok, false);
  assert.match(c2.estado().motivo, /caminho inseguro/);
  // Pasta real cujo caminho passa por um link (pai "bind"): realpath(<dir>) ≠ <dir> → recusa.
  const real = path.join(RAIZ, `real${k}`), pai = path.join(RAIZ, `pai${k}`);
  fs.mkdirSync(path.join(real, 'capacidades'), { recursive: true }); fs.symlinkSync(real, pai);
  const c3 = criarCapacidades({ dir: path.join(pai, 'capacidades'), ...base() });
  assert.equal((await c3.autoteste()).ok, false);
  assert.match(c3.estado().motivo, /passa por link/);
  assert.deepEqual(fs.readdirSync(path.join(real, 'capacidades')), []);
  // <dir> ausente sob pai que passa por link: nada é criado (sem mkdir recursivo antes da âncora).
  const c4 = criarCapacidades({ dir: path.join(pai, 'nova', 'capacidades'), ...base() });
  assert.equal((await c4.autoteste()).ok, false);
  assert.ok(!fs.existsSync(path.join(real, 'nova')));
  const c5 = criarCapacidades({ dir: path.join(pai, 'capacidades2'), ...base() });
  assert.match((await c5.autoteste()).motivo, /pasta de dados passa por link/);
  assert.ok(!fs.existsSync(path.join(real, 'capacidades2')));
});

test('nome novo: a reserva fica durável antes da pasta do nome existir', { skip: process.getuid?.() === 0 ? 'root ignora permissão' : process.platform === 'win32' && 'chmod 0o500 não nega escrita no Windows' }, async () => {
  const c = await nova();
  const dir = casa(), p = await c.preparar(SOMA);
  fs.chmodSync(dir, 0o500); // pasta do nome não pode nascer; o diário (arquivo já existente) aceita acréscimo
  try { assert.throws(() => c.publicar(p.pacote), (e) => e.code === 'EACCES'); } finally { fs.chmodSync(dir, 0o700); }
  assert.ok(!fs.existsSync(path.join(dir, 'soma')));
  assert.deepEqual(linhas(dir).trim().split('\n').map((l) => JSON.parse(l)).map(({ nome, n }) => [nome, n]), [['soma', 1]]);
  assert.match(c.publicar(p.pacote).id, /^soma@v2-/); // o número reservado não é reaproveitado
});

test('diário: só o autoteste cria; publicar sem diário aborta sem criar nem gravar', async () => {
  const c = await nova();
  const dir = casa();
  fs.rmSync(path.join(dir, 'reservas.log'));
  const p = await c.preparar(SOMA);
  await recusa(async () => c.publicar(p.pacote), 500);
  assert.ok(!fs.existsSync(path.join(dir, 'reservas.log')));
  assert.ok(!fs.existsSync(path.join(dir, 'soma', 'v1')));
  assert.ok(!fs.existsSync(path.join(dir, 'soma', 'manifesto.json')));
});

test('quedas de R7-1: após a reserva e após a pasta da versão → próximo número, id nunca reutilizado', async () => {
  const c = await nova();
  const dir = path.join(RAIZ, `casa${k}`, 'capacidades'), dn = path.join(dir, 'soma');
  const v1 = await criar(c);
  // Queda após a reserva (diário + manifesto maior_n=2, sem pasta nem versoes[2]).
  fs.appendFileSync(path.join(dir, 'reservas.log'), `${JSON.stringify({ nome: 'soma', n: 2, em: 'x' })}\n`);
  const m = JSON.parse(fs.readFileSync(path.join(dn, 'manifesto.json'), 'utf8')); m.maior_n = 2;
  fs.writeFileSync(path.join(dn, 'manifesto.json'), JSON.stringify(m));
  const v3 = await criar(c, { ...SOMA, codigo: 'function rodar(e) { return { s: e.a + e.b + 0 }; }' });
  assert.match(v3.id, /^soma@v3-/);
  // Queda após a pasta da versão (v4 órfã + tmp-*; só no diário).
  fs.appendFileSync(path.join(dir, 'reservas.log'), `${JSON.stringify({ nome: 'soma', n: 4, em: 'x' })}\n`);
  fs.cpSync(path.join(dn, 'v3'), path.join(dn, 'v4'), { recursive: true });
  fs.mkdirSync(path.join(dn, 'tmp-5'));
  const v5 = await criar(c, { ...SOMA, codigo: 'function rodar(e) { return { s: e.a + e.b + 1 - 1 }; }' });
  assert.match(v5.id, /^soma@v5-/);
  assert.ok(!fs.existsSync(path.join(dn, 'v4')) && !fs.existsSync(path.join(dn, 'tmp-5')));
  assert.equal((await c.rodar({ id: `soma@v4-${v3.sha}`, entrada: { a: 1, b: 1 } })).ok, false);
  assert.equal((await c.rodar({ id: v1.id, entrada: { a: 1, b: 1 } })).ok, true);
  // Remover e recriar: número segue subindo; o id removido não resolve.
  c.remover({ nome: 'soma' });
  assert.equal((await c.rodar({ id: v5.id, entrada: { a: 1, b: 1 } })).ok, false);
  assert.match((await criar(c)).id, /^soma@v6-/);
  // Pasta do nome perdida (limite Windows): o diário impede reatribuir.
  fs.rmSync(dn, { recursive: true });
  assert.match((await criar(c)).id, /^soma@v7-/);
  // Perda total (pasta e diário): o número se repete, mas o id antigo nunca roda o código novo (R12-1).
  fs.rmSync(dn, { recursive: true }); fs.writeFileSync(path.join(dir, 'reservas.log'), '');
  const novo = await criar(c, { ...SOMA, codigo: 'function rodar(e) { return { s: -1 }; }', teste: { entrada: 0, esperado: { s: -1 } } });
  assert.match(novo.id, /^soma@v1-/);
  assert.notEqual(novo.id, v1.id);
  assert.equal((await c.rodar({ id: v1.id, entrada: { a: 1, b: 1 } })).ok, false);
});

test('fragmento do diário sem \\n no fim → próxima reserva legível e correta', async () => {
  const c = await nova();
  const dir = path.join(RAIZ, `casa${k}`, 'capacidades');
  await criar(c);
  fs.appendFileSync(path.join(dir, 'reservas.log'), '{"nome":"soma","n":');
  const v2 = await criar(c, { ...SOMA, codigo: 'function rodar(e) { return { s: e.a + e.b + 0 }; }' });
  assert.match(v2.id, /^soma@v2-/);
  const ls = linhas(dir).split('\n');
  assert.equal(ls.at(-1), '');
  assert.deepEqual(JSON.parse(ls.at(-2)).n, 2);
  // Intercalar dois nomes: ambos no diário.
  await criar(c, { ...SOMA, nome: 'outra' });
  assert.deepEqual(linhas(dir).trim().split('\n').flatMap((l) => { try { return [JSON.parse(l).nome]; } catch { return []; } }), ['soma', 'soma', 'outra']);
});

test('só-leitura numa casa nova não cria nada e não grava', async () => {
  const c = await nova({ soLeitura: true });
  const dir = casa();
  assert.ok(!fs.existsSync(dir));
  const p = await c.preparar(SOMA);
  await recusa(async () => c.publicar(p.pacote), 403);
  await recusa(async () => c.remover({ nome: 'soma' }), 403);
  assert.deepEqual(c.listar(), []);
  assert.ok(!fs.existsSync(dir));
});

test('autoteste falho: todas as entradas falham fechado e nada muda', async () => {
  const boa = await nova();
  await criar(boa);
  const dir = path.join(RAIZ, `casa${k}`, 'capacidades');
  const c = criarCapacidades({ dir, ...base({ execPath: '/bin/false', transporte: 'filho' }) }); // falha forçada pelo execPath
  const est = await c.autoteste();
  assert.equal(est.ok, false); assert.deepEqual(c.estado(), est);
  const antes = fs.readFileSync(path.join(dir, 'soma', 'manifesto.json'), 'utf8');
  await recusa(() => c.preparar(SOMA), 503);
  await recusa(() => c.testar({ nome: 'soma' }), 503);
  await recusa(async () => c.remover({ nome: 'soma' }), 503);
  await recusa(async () => c.listar(), 503);
  await recusa(async () => c.publicar({}), 503);
  const r = await c.rodar({ id: 'soma', entrada: { a: 1, b: 1 } });
  assert.equal(r.ok, false); assert.equal(r.sugestao, 'responder sem capacidade com o melhor parcial');
  assert.equal(fs.readFileSync(path.join(dir, 'soma', 'manifesto.json'), 'utf8'), antes);
  assert.ok(fs.existsSync(path.join(dir, 'soma', 'v1')));
});

// R13 · transporte por thread (app empacotado: ponte em utilityProcess, sem ELECTRON_RUN_AS_NODE). Mesma fronteira (QuickJS sem host).
test('thread: autoteste, soma, laço cortado por fora, memória cortada e a ponte segue viva', async () => {
  // mataMs 3000: o runner do macOS leva mais de 1,5 s para a memória passar do teto; o laço segue cortado bem antes dos 5 s conferidos abaixo.
  const c = await nova({ transporte: 'thread', prazos: { paredeMs: 60000, mataMs: 3000, rssMb: 150 } });
  await criar(c);
  assert.deepEqual((await c.rodar({ id: 'soma', entrada: { a: 4, b: 5 } })).saida, { s: 9 });
  await criar(c, { nome: 'laco2', descricao: 'laço', codigo: 'function rodar(e) { if (e) while (true) {} return 1; }', teste: { entrada: false, esperado: 1 } });
  const t0 = Date.now(), r = await c.rodar({ id: 'laco2', entrada: true });
  assert.equal(r.ok, false); assert.ok(Date.now() - t0 < 5000, 'cortado pela ponte, não pelo interpretador');
  await criar(c, { nome: 'mem', descricao: 'memória', codigo: 'function rodar(e) { if (!e) return 1; const a = []; for (;;) a.push(new Array(100000).fill(a.length)); }', teste: { entrada: false, esperado: 1 } });
  const m = await c.rodar({ id: 'mem', entrada: true });
  assert.equal(m.ok, false); assert.match(m.motivo, /^memória acima do teto/);
  assert.deepEqual((await c.rodar({ id: 'soma', entrada: { a: 1, b: 1 } })).saida, { s: 2 }, 'depois do corte, a próxima roda');
  // A vez só passa adiante depois do 'exit' do worker anterior: nunca duas threads vivas.
  const rs = await Promise.all([1, 2, 3].map(() => c.rodar({ id: 'laco2', entrada: true })));
  assert.deepEqual(rs.map((x) => x.ok), [false, false, false]);
  assert.deepEqual(threadsVivas(), { vivas: 0, pico: 1 });
});

emAmbos('pacote QuickJS ausente: autoteste falha fechado com motivo e nada mais quebra', async () => {
  const boa = await nova();
  const v1 = await criar(boa);
  const dir = casa(), antes = foto(dir);
  const c = criarCapacidades({ dir, ...base({ quickjs: path.join(RAIZ, 'nao-existe', 'dist', 'index.js') }) });
  const est = await c.autoteste();
  assert.equal(est.ok, false); assert.match(est.motivo, /executor/);
  await recusa(() => c.preparar(SOMA), 503);
  await recusa(() => c.testar({ nome: 'soma' }), 503);
  await recusa(async () => c.listar(), 503);
  await recusa(async () => c.codigo({ nome: 'soma' }), 503);
  await recusa(async () => c.remover({ nome: 'soma' }), 503);
  const r = await c.rodar({ id: 'soma', entrada: { a: 1, b: 1 } });
  assert.deepEqual([r.ok, r.sugestao], [false, 'responder sem capacidade com o melhor parcial']);
  assert.deepEqual(foto(dir), antes);
  assert.deepEqual(await boa.rodar({ id: v1.id, entrada: { a: 2, b: 2 } }), { ok: true, saida: { s: 4 }, id: v1.id }); // a outra instância segue
});

test('memory_used_size (0.23.0, sem malloc_size) cresce ao menos o volume alocado: substituto conservador', async () => {
  const { getQuickJS } = createRequire(import.meta.url)('@tootallnate/quickjs-emscripten');
  const QJS = await getQuickJS();
  for (const [codigo, mb] of [["globalThis.s = 'x'.repeat(16 * 1024 * 1024)", 16], ['globalThis.a = new Array(1024 * 1024).fill(1.5)', 8],
    ['globalThis.t = new Uint8Array(16 * 1024 * 1024)', 16]]) {
    const rt = QJS.newRuntime(), vm = rt.newContext();
    const usado = () => { const h = rt.computeMemoryUsage(), m = vm.getProp(h, 'memory_used_size'), u = vm.getNumber(m); m.dispose(); h.dispose(); return u; };
    const antes = usado(), r = vm.evalCode(codigo); (r.error || r.value).dispose();
    assert.ok(usado() - antes >= mb * 1024 * 1024, `${codigo}: ${((usado() - antes) / 2 ** 20).toFixed(1)} MB`);
    vm.dispose(); rt.dispose();
  }
});

test('pasta de dados ausente: autoteste não cria a árvore (sem mkdir recursivo)', async () => {
  const dir = path.join(RAIZ, 'nao', 'existe', 'capacidades');
  const c = criarCapacidades({ dir, ...base() });
  assert.match((await c.autoteste()).motivo, /pasta de dados ausente/);
  assert.ok(!fs.existsSync(path.join(RAIZ, 'nao')));
});

test('diário acima de 8 MB lido por partes: número certo e nova publicação após reinício', async () => {
  const c = await nova();
  const dir = casa(), diario = path.join(dir, 'reservas.log');
  const linha = `${JSON.stringify({ nome: 'outro', n: 1, em: 'x' })}\n`;
  const fd = fs.openSync(diario, 'a');
  for (let i = 0; i < 9; i++) fs.writeSync(fd, linha.repeat(Math.ceil(1024 * 1024 / linha.length)));   // ~9 MB de outro nome
  fs.writeSync(fd, `${JSON.stringify({ nome: 'soma', n: 7, em: 'x' })}\n${'{'.repeat(10000)}\n`);        // reserva antiga + linha absurda
  fs.writeSync(fd, linha.repeat(1000)); fs.closeSync(fd);
  assert.ok(fs.statSync(diario).size > 8 * 1024 * 1024);
  assert.match((await criar(c)).id, /^soma@v8-/);
  const reaberta = criarCapacidades({ dir, ...base() }); await reaberta.autoteste();
  assert.match((await criar(reaberta, { ...SOMA, codigo: 'function rodar(e) { return { s: e.b + e.a }; }' })).id, /^soma@v9-/);
});

test('diário com link físico é recusado no descritor', async () => {
  const c = await nova();
  const dir = casa(), copia = path.join(RAIZ, `fisico${k}.log`);
  fs.linkSync(path.join(dir, 'reservas.log'), copia);
  await recusa(async () => c.publicar((await c.preparar(SOMA)).pacote), 500);
  assert.equal(fs.readFileSync(copia, 'utf8'), '');
});

test('remoção interrompida (manifesto já inativo, pasta ficou) é concluída na próxima remoção', async () => {
  const c = await nova();
  await criar(c);
  const dn = path.join(casa(), 'soma'), arq = path.join(dn, 'manifesto.json');
  const m = JSON.parse(fs.readFileSync(arq, 'utf8')); m.versoes[1].ativa = false; fs.writeFileSync(arq, JSON.stringify(m));
  assert.ok(fs.existsSync(path.join(dn, 'v1')));
  await recusa(async () => c.remover({ nome: 'soma' }), 404);
  assert.ok(!fs.existsSync(path.join(dn, 'v1')));
});

test('codigo, versoes e remoção vinculada ao conjunto confirmado', async () => {
  const c = await nova();
  const v1 = await criar(c), v2 = await criar(c, { ...SOMA, descricao: 'soma 2', codigo: 'function rodar(e) { return { s: e.b + e.a }; }' });
  assert.deepEqual(c.versoes({ nome: 'soma' }).map((v) => [v.id, v.versao, v.descricao]), [[v1.id, 1, 'soma a e b'], [v2.id, 2, 'soma 2']]);
  const cod = c.codigo({ nome: 'soma' });
  assert.deepEqual([cod.nome, cod.versao, cod.id, cod.sha, cod.codigo, cod.teste], ['soma', 2, v2.id, v2.sha, 'function rodar(e) { return { s: e.b + e.a }; }', SOMA.teste]);
  await recusa(async () => c.codigo({ nome: 'nada' }), 404);
  fs.appendFileSync(path.join(casa(), 'soma', 'v2', 'codigo.js'), ' ');
  await recusa(async () => c.codigo({ nome: 'soma' }), 409);                         // sha reconferido
  fs.writeFileSync(path.join(casa(), 'soma', 'v2', 'codigo.js'), cod.codigo);
  // A tela mostrou só v1; v2 foi publicada no meio → 409 e nada removido.
  await recusa(async () => c.remover({ nome: 'soma', ids: [v1.id] }), 409);
  await recusa(async () => c.remover({ nome: 'soma', ids: [v1.id, `soma@v2-${'0'.repeat(64)}`] }), 409);
  assert.equal(c.versoes({ nome: 'soma' }).length, 2);
  assert.match(c.remover({ nome: 'soma', ids: [v2.id, v1.id] }).feito, /v1, v2/);
  assert.deepEqual(c.versoes({ nome: 'soma' }), []);
  await recusa(async () => c.codigo({ nome: 'soma' }), 404);
});

// Troca a pasta do nome por um link ENTRE a conferência e o uso (gancho de teste), uma vez.
const trocaDepoisDaConferencia = (dn, fora) => { let feito = false; return (partes) => {
  if (feito || partes.join('/') !== 'soma') return;
  feito = true; fs.renameSync(dn, `${dn}-orig`); fs.symlinkSync(fora, dn);
}; };

test('confinamento por descritor: pasta trocada por link depois da conferência não redireciona nada e o resultado não é confirmado',
  { skip: process.platform !== 'linux' && 'modo por descritor usa /proc/self/fd, só no Linux; o modo por nome (Windows/macOS) é coberto pelo teste seguinte' }, async () => {
  for (const op of ['publicar', 'rodar', 'remover']) {
    let gancho = () => {};
    const c = await nova({ aposConferir: (p) => gancho(p) });
    const v1 = await criar(c);
    const dir = casa(), dn = path.join(dir, 'soma'), fora = path.join(RAIZ, `fora-${op}${k}`);
    fs.cpSync(dn, fora, { recursive: true }); fs.writeFileSync(path.join(fora, 'v1', 'codigo.js'), 'function rodar() { return "FORA"; }');
    const antes = foto(fora);
    const p = op === 'publicar' && (await c.preparar({ ...SOMA, codigo: 'function rodar(e) { return { s: e.b + e.a }; }' })).pacote;
    gancho = trocaDepoisDaConferencia(dn, fora);
    // O commit vai para a pasta conferida (descritor), mas o nome não a identifica mais: publicação/remoção não confirmadas.
    if (op === 'publicar') await assert.rejects(async () => c.publicar(p), (e) => e.status === 409 && /resultado não confirmado/.test(e.motivo));
    if (op === 'rodar') { const r = await c.rodar({ id: v1.id, entrada: { a: 1, b: 1 } }); assert.notDeepEqual(r.saida, 'FORA'); assert.equal(r.ok, false); assert.match(r.motivo, /caminho inseguro/); }
    if (op === 'remover') await assert.rejects(async () => c.remover({ nome: 'soma' }), (e) => e.status === 409 && /resultado não confirmado/.test(e.motivo));
    assert.deepEqual(foto(fora), antes, `${op}: alvo do link não pode mudar`);
    if (op === 'publicar') assert.ok(fs.existsSync(path.join(`${dn}-orig`, 'v2', 'codigo.js')), 'a versão foi para a pasta conferida');
    if (op === 'remover') assert.ok(!fs.existsSync(path.join(`${dn}-orig`, 'v1')), 'a remoção atingiu a pasta conferida');
  }
});

test('sem /proc (modo por nome, como Windows/macOS): reconferência antes de mudar recusa a troca e o alvo fica intacto', async () => {
  let gancho = () => {};
  const c = await nova({ plataforma: 'darwin', aposConferir: (p) => gancho(p) });
  const v1 = await criar(c);
  assert.deepEqual((await c.rodar({ id: v1.id, entrada: { a: 2, b: 3 } })).saida, { s: 5 });
  const dn = path.join(casa(), 'soma'), fora = path.join(RAIZ, `fora-nome${k}`);
  fs.cpSync(dn, fora, { recursive: true });
  const antes = foto(fora);
  gancho = trocaDepoisDaConferencia(dn, fora);
  await recusa(async () => c.remover({ nome: 'soma' }), 409);
  assert.deepEqual(foto(fora), antes);
  // Troca por OUTRA pasta real (sem link): só a identidade (ino/dev) denuncia; nada muda em nenhuma das duas.
  const c2 = await nova({ plataforma: 'darwin', aposConferir: (p) => gancho(p) });
  await criar(c2);
  const dn2 = path.join(casa(), 'soma'), antes2 = foto(dn2);
  const pac = (await c2.preparar({ ...SOMA, codigo: 'function rodar(e) { return { s: e.b + e.a }; }' })).pacote;
  let feito = false; // armado só agora: a troca acontece depois da conferência feita pelo próprio publicar
  gancho = (partes) => { if (feito || partes.join('/') !== 'soma') return; feito = true; fs.renameSync(dn2, `${dn2}-orig`); fs.mkdirSync(dn2); };
  await assert.rejects(async () => c2.publicar(pac), (e) => e.status === 409 && /trocada durante a operação/.test(e.motivo));
  assert.deepEqual(fs.readdirSync(dn2), []);
  assert.deepEqual(foto(`${dn2}-orig`), antes2);
});

emAmbos('FIFO no lugar do diário ou do código: recusado já no lstat, sem travar', async () => {
  const c = await nova();
  const v1 = await criar(c);
  const dir = casa(), cod = path.join(dir, 'soma', 'v1', 'codigo.js');
  fs.rmSync(cod); execFileSync('mkfifo', [cod]);
  const t0 = Date.now(), r = await c.rodar({ id: v1.id, entrada: { a: 1, b: 1 } });
  assert.equal(r.ok, false); assert.match(r.motivo, /caminho inseguro: codigo\.js/); assert.equal(r.causa, 'codigo');
  fs.rmSync(path.join(dir, 'reservas.log')); execFileSync('mkfifo', [path.join(dir, 'reservas.log')]);
  const p = await c.preparar({ ...SOMA, nome: 'outra' });
  await assert.rejects(async () => c.publicar(p.pacote), (e) => e.status === 409 && /reservas\.log/.test(e.motivo));
  assert.ok(Date.now() - t0 < 5000);
  assert.ok(!fs.existsSync(path.join(dir, 'outra')));
}, { skip: process.platform === 'win32' && 'Windows não tem FIFO no sistema de arquivos (mkfifo)' });

emAmbos('causa tipada: fila, tempo, memória, saída, código e início', async () => {
  let livre = 1e12;
  const c = await nova({ memoriaLivre: () => livre, prazos: { paredeMs: 600, mataMs: 3000, esperaMs: 100 } });
  await criar(c, { nome: 'varia', descricao: 'casos', teste: { entrada: 0, esperado: 0 },
    codigo: "function rodar(e) { if (e === 1) while (true) {} if (e === 2) return 'x'.repeat(70000); if (e === 3) throw new Error('tempo esgotado (falso)'); return 0; }" });
  const causa = async (entrada) => (await c.rodar({ id: 'varia', entrada })).causa;
  assert.equal(await causa(1), 'tempo');
  assert.equal(await causa(2), 'saida');
  assert.equal(await causa(3), 'codigo');            // texto do usuário imitando outro motivo não muda a causa
  const [a, b] = await Promise.all([causa(1), causa(1)]);
  assert.deepEqual([a, b].sort(), ['fila', 'tempo']);
  livre = 0; assert.equal(await causa(0), 'memoria'); livre = 1e12;
  assert.equal((await c.testar({ nome: 'varia' })).ok, true);
  const morto = criarCapacidades({ dir: pasta(), ...base({ quickjs: path.join(RAIZ, 'nao-existe', 'dist', 'index.js') }) });
  await morto.autoteste();
  assert.equal((await morto.rodar({ id: 'varia', entrada: 0 })).causa, 'inicio');
});

emAmbos('autoteste exige o corte INTERNO de tempo: interpretador sem interrupção falha mesmo com a ponte matando por fora', async () => {
  const real = path.dirname(path.dirname(createRequire(import.meta.url).resolve('@tootallnate/quickjs-emscripten')));
  // realpath: o --allow-fs-read do filho vale para o caminho real (no macOS o tmpdir passa por /var → /private/var); em produção o pacote já vem do import.meta.url, real.
  const falso = path.join(fs.realpathSync(RAIZ), `qjs-sem-interrupcao-${T}`);
  if (!fs.existsSync(falso)) {
    fs.cpSync(real, falso, { recursive: true });
    fs.renameSync(path.join(falso, 'dist', 'index.js'), path.join(falso, 'dist', 'original.js'));
    fs.writeFileSync(path.join(falso, 'dist', 'index.js'), `const o = require('./original.js');
module.exports = { getQuickJS: () => o.getQuickJS().then((Q) => ({ newRuntime: (...a) => { const rt = Q.newRuntime(...a); rt.setInterruptHandler = () => {}; return rt; } })) };\n`);
  }
  const t0 = Date.now();
  const c = criarCapacidades({ dir: pasta(), ...base({ quickjs: path.join(falso, 'dist', 'index.js'), prazos: { mataMs: 1500 } }) });
  const est = await c.autoteste();
  assert.equal(est.ok, false);
  assert.match(est.motivo, /corte interno/); assert.match(est.motivo, /externo: tempo esgotado \(1.5 s\)/);
  assert.ok(Date.now() - t0 < 10000, 'a ponte matou o executor pelo prazo dela');
  await recusa(() => c.preparar(SOMA), 503);
});

test('modo por nome: pasta trocada por OUTRA pasta real (cópia válida) antes de uma leitura → leitura recusada, nada da troca volta', async () => {
  let gancho = () => {};
  const c = await nova({ plataforma: 'darwin', aposConferir: (p) => gancho(p) });
  const v1 = await criar(c);
  const dn = path.join(casa(), 'soma'), copia = path.join(RAIZ, `copia-leitura${k}`);
  fs.cpSync(dn, copia, { recursive: true }); // cópia íntegra: só a identidade da pasta a distingue
  let feito = false;
  gancho = (partes) => { if (feito || partes.join('/') !== 'soma') return; feito = true; fs.renameSync(dn, `${dn}-orig`); fs.renameSync(copia, dn); };
  const r = await c.rodar({ id: v1.id, entrada: { a: 1, b: 1 } });
  assert.equal(r.ok, false); assert.match(r.motivo, /trocada durante a operação/); assert.equal(r.saida, undefined);
  feito = false; // listar: a troca entre a conferência da raiz e a listagem também é recusada
  const outra = path.join(RAIZ, `outra-raiz${k}`); fs.cpSync(casa(), outra, { recursive: true });
  gancho = (partes) => { if (feito || partes.length) return; feito = true; fs.renameSync(casa(), `${casa()}-orig`); fs.renameSync(outra, casa()); };
  await recusa(async () => c.listar(), 409);
});

test('versão danificada: sem "existente"; publicar cria versão NOVA sem remover nem desativar a antiga', async () => {
  for (const estraga of [(f) => fs.rmSync(f), (f) => fs.appendFileSync(f, ' ')]) {
    const c = await nova();
    const v1 = await criar(c);
    estraga(path.join(casa(), 'soma', 'v1', 'codigo.js'));
    const p = await c.preparar(SOMA);
    assert.equal(p.existente, undefined); assert.ok(p.pacote);
    const pub = c.publicar(p.pacote);
    assert.match(pub.id, /^soma@v2-/); assert.equal(pub.sha, v1.sha);
    assert.deepEqual(c.versoes({ nome: 'soma' }).map((v) => v.versao), [1, 2]);       // v1 continua listada como está
    assert.ok(fs.existsSync(path.join(casa(), 'soma', 'v1')));
    const r1 = await c.rodar({ id: v1.id, entrada: { a: 1, b: 1 } });
    assert.equal(r1.ok, false); assert.match(r1.motivo, /não conferem com o sha/);       // e segue recusada como danificada
    assert.deepEqual(await c.rodar({ id: 'soma', entrada: { a: 2, b: 2 } }), { ok: true, saida: { s: 4 }, id: pub.id });
    assert.equal((await c.preparar(SOMA)).existente.id, pub.id);                       // reuso da íntegra
  }
});

test('versão danificada no teto v9999: 422 e árvore byte a byte igual (nem a limpeza roda)', async () => {
  const c = await nova();
  await criar(c);
  const dir = casa(), arq = path.join(dir, 'soma', 'manifesto.json');
  const m = JSON.parse(fs.readFileSync(arq, 'utf8')); m.maior_n = 9999; fs.writeFileSync(arq, JSON.stringify(m));
  fs.rmSync(path.join(dir, 'soma', 'v1', 'codigo.js')); fs.mkdirSync(path.join(dir, 'soma', 'tmp-9'));
  const p = await c.preparar(SOMA);
  const antes = foto(dir);
  await assert.rejects(async () => c.publicar(p.pacote), (e) => e.status === 422 && /limite de v9999/.test(e.motivo));
  assert.deepEqual(foto(dir), antes);
});

test('modo por nome: troca de identidade durante a conferência de integridade → 409 e nada publicado', async () => {
  let gancho = () => {};
  const c = await nova({ plataforma: 'darwin', aposConferir: (p) => gancho(p) });
  await criar(c);
  const dir = casa(), v1 = path.join(dir, 'soma', 'v1');
  fs.rmSync(path.join(v1, 'codigo.js'));                                                // danificada: publicar vai conferir integridade
  const p = await c.preparar(SOMA);
  const copia = path.join(RAIZ, `v1-copia${k}`); fs.cpSync(v1, copia, { recursive: true });
  const antes = foto(dir).filter(([r]) => !r.startsWith('soma/v1'));
  let feito = false;
  gancho = (partes) => { if (feito || partes.join('/') !== 'soma/v1') return; feito = true; fs.renameSync(v1, `${v1}-orig`); fs.renameSync(copia, v1); };
  await assert.rejects(async () => c.publicar(p.pacote), (e) => e.status === 409 && /trocada durante a operação/.test(e.motivo) && !e.dano);
  assert.ok(feito);
  assert.deepEqual(foto(dir).filter(([r]) => !r.startsWith('soma/v1')), antes);        // sem v2, diário e manifesto intactos
});

test('modo por nome: pasta do nome movida para outra raiz real depois da leitura do diário → 409 e nada tocado na troca', async () => {
  let gancho = () => {};
  const c = await nova({ plataforma: 'darwin', aposConferir: (p) => gancho(p) });
  await criar(c);
  const dir = casa(), nova_ = path.join(RAIZ, `raiz-nova${k}`);
  fs.mkdirSync(path.join(dir, 'soma', 'tmp-9'));                                       // lixo que a limpeza apagaria
  const p = await c.preparar({ ...SOMA, codigo: 'function rodar(e) { return { s: e.b + e.a }; }' });
  let feito = false;
  // Mesma pasta do nome (mesmo ino) agora dentro de OUTRA mãe: só a cadeia mãe→filha denuncia.
  gancho = (partes) => { if (feito || partes.join('/') !== 'soma') return; feito = true;
    fs.mkdirSync(nova_); fs.renameSync(path.join(dir, 'soma'), path.join(nova_, 'soma')); fs.renameSync(dir, `${dir}-orig`); fs.renameSync(nova_, dir); };
  const antes = () => foto(dir);
  await assert.rejects(async () => c.publicar(p.pacote), (e) => e.status === 409 && /trocada durante a operação/.test(e.motivo));
  assert.ok(feito);
  const depois = antes();
  assert.ok(depois.some(([r]) => r === 'soma/tmp-9'), 'a limpeza não rodou na pasta trocada');
  assert.ok(!depois.some(([r]) => r.startsWith('soma/v2')));
});

emAmbos('preparar propaga a causa: indisponível (tempo, memória) = 503; resultado errado ou saída grande = 422', async () => {
  let livre = 1e12;
  const c = await nova({ memoriaLivre: () => livre, prazos: { paredeMs: 500, mataMs: 3000 } });
  const erro = async (cap) => c.preparar({ ...SOMA, ...cap }).then(() => null, (e) => [e.status, e.causa]);
  assert.deepEqual(await erro({ codigo: 'function rodar() { while (true) {} }' }), [503, 'tempo']);
  assert.deepEqual(await erro({ codigo: 'function rodar(e) { return { s: 0 }; }' }), [422, 'codigo']);
  assert.deepEqual(await erro({ codigo: "function rodar(e) { return 'x'.repeat(70000); }" }), [422, 'saida']);
  assert.deepEqual(await erro({ codigo: 'function rodar(e) { throw new Error("x"); }' }), [422, 'codigo']);
  livre = 0;
  assert.deepEqual(await erro({ codigo: 'function rodar(e) { return { s: e.b + e.a }; }' }), [503, 'memoria']);
});

test('modo por descritor: raiz trocada por outra raiz real com a MESMA pasta do nome dentro → remover e publicar não confirmados (409)', async () => {
  for (const op of ['remover', 'publicar']) {
    let gancho = () => {};
    const c = await nova({ aposConferir: (p) => gancho(p) });
    await criar(c);
    const dir = casa(), outra = path.join(RAIZ, `raiz-fd-${op}${k}`);
    const p = op === 'publicar' && (await c.preparar({ ...SOMA, codigo: 'function rodar(e) { return { s: e.b + e.a }; }' })).pacote;
    let feito = false;
    gancho = (partes) => { if (feito || partes.join('/') !== 'soma') return; feito = true;
      fs.mkdirSync(outra); fs.renameSync(path.join(dir, 'soma'), path.join(outra, 'soma')); fs.renameSync(dir, `${dir}-orig`); fs.renameSync(outra, dir); };
    const r = op === 'remover' ? async () => c.remover({ nome: 'soma' }) : async () => c.publicar(p);
    await assert.rejects(r, (e) => e.status === 409 && /resultado não confirmado/.test(e.motivo), op);
    assert.ok(feito, op);
  }
});

test('modo por nome: reservas.log trocado por outro arquivo comum entre a inspeção e a abertura → publicar 409 e o arquivo trocado intacto', async () => {
  let gancho = () => {};
  const c = await nova({ plataforma: 'darwin', aposConferir: (p) => gancho(p) });
  await criar(c);
  const dir = casa(), diario = path.join(dir, 'reservas.log');
  const p = await c.preparar({ ...SOMA, codigo: 'function rodar(e) { return { s: e.b + e.a }; }' });
  let feito = false;
  gancho = (partes) => { if (feito || partes.join('/') !== 'reservas.log') return; feito = true; fs.renameSync(diario, `${diario}-orig`); fs.writeFileSync(diario, 'outro\n'); };
  await assert.rejects(async () => c.publicar(p.pacote), (e) => e.status === 409 && /reservas\.log trocado/.test(e.motivo));
  assert.ok(feito);
  assert.equal(fs.readFileSync(diario, 'utf8'), 'outro\n');
  assert.ok(!fs.existsSync(path.join(dir, 'soma', 'v2')));
});
