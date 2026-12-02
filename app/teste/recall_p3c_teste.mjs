// Fixtures minúsculas; TMPDIR deve apontar para dentro da cópia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarRecallNativo } from '../servidor/harness/contexto/recall_nativo.mjs';
import { recallRrf } from '../servidor/harness/contexto/recall_rrf.mjs';
const escopo = { dono: 'teste', workspace: 'teste', sessao: 's1', destino: 'local' };
function mundo(t, limites = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3c-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const acl = ['a', 'b', 'c'].map(id => ({ id, escopo }));
  const gravar = x => fs.writeFileSync(path.join(dir, '_recall_p3b.json'), JSON.stringify(x));
  gravar(acl);
  for (const [id, texto] of [['a', 'quasar [[b]] [[c]]'], ['b', 'quasar'], ['c', 'nebulosa']]) fs.writeFileSync(path.join(dir, id + '.md'), texto);
  let estado = { ligado: true, dir, escopo };
  const servico = criarRecallNativo({ resolver: () => estado, pode: () => true, limites });
  const buscar = (tipo = 0) => servico.contrato.fontes[tipo].buscar({ texto: 'quasar', escopo });
  const pedir = () => recallRrf({ texto: 'quasar', sessao: 's1', destino: 'local', escopo }, servico.contrato);
  return { dir, acl, gravar, servico, buscar, pedir, revogar: () => { estado = null; }, trocar: d => { estado = { ...estado, dir: d }; } };
}
for (const [nome, limites] of Object.entries({ aclBytes: { aclBytes: 20 }, aclLinhas: { aclLinhas: 2 }, notas: { notas: 2 }, notaBytes: { notaBytes: 5 }, corpusBytes: { corpusBytes: 18 }, links: { links: 1 }, relacoes: { relacoes: 1 } })) {
  test('excesso de ' + nome + ' fecha consulta inteira', async t => {
    const m = mundo(t, limites); assert.deepEqual(await m.pedir(), []);
  });
}
test('quantidade recusada antes de abrir notas; agregado para antes da última', async t => {
  for (const [limites, max] of [[{ notas: 2 }, 0], [{ corpusBytes: 18 }, 2]]) {
    const m = mundo(t, limites), abertas = [], abrir = fs.openSync;
    t.mock.method(fs, 'openSync', function(p, ...args) { if (String(p).endsWith('.md')) abertas.push(path.basename(p)); return abrir.call(fs, p, ...args); });
    assert.deepEqual(await m.pedir(), []); assert.ok(abertas.length <= max, abertas.join(','));
    t.mock.restoreAll();
  }
});
test('dentro dos limites preserva resposta e ordem', async t => {
  const m = mundo(t), n = mundo(t, { notas: 3, notaBytes: 18, corpusBytes: 32, links: 2, relacoes: 2 });
  assert.deepEqual(await n.pedir(), await m.pedir());
  assert.deepEqual((await m.buscar()).itens.map(n => n.id), ['a', 'b']);
});
test('revalidação pontual abre apenas ACL e nota pertinente', async t => {
  const m = mundo(t), n = (await m.buscar()).itens[0], abertas = [], abrir = fs.openSync;
  t.mock.method(fs, 'openSync', function(p, ...args) { abertas.push(path.basename(p)); return abrir.call(fs, p, ...args); });
  assert.equal(m.servico.contrato.pode(n, escopo), true);
  assert.deepEqual(abertas, ['_recall_p3b.json', n.id + '.md']);
});
for (const tipo of ['revogar', 'acl', 'referencia', 'nota', 'estrutura', 'dir']) test('mudança durante consulta: ' + tipo, async t => {
  const m = mundo(t), fonte = m.servico.contrato.fontes[0], buscar = fonte.buscar;
  fonte.buscar = async args => {
    const r = await buscar(args);
    if (tipo === 'revogar') m.revogar();
    if (tipo === 'acl') m.gravar(m.acl.slice(0, 1));
    if (tipo === 'estrutura') m.gravar([...m.acl].reverse());
    if (tipo === 'nota') fs.writeFileSync(path.join(m.dir, 'b.md'), 'mudou');
    if (tipo === 'referencia') {
      fs.renameSync(path.join(m.dir, '_recall_p3b.json'), path.join(m.dir, 'anterior'));
      m.gravar(m.acl);
    }
    if (tipo === 'dir') { const outra = mundo(t); m.trocar(outra.dir); }
    return r;
  };
  assert.deepEqual(await m.pedir(), []);
});
for (const tipo of ['ausente', 'json', 'duplicada', 'symlink', 'diretorio']) test('corpus inválido: ' + tipo, async t => {
  const m = mundo(t);
  if (tipo === 'ausente') fs.unlinkSync(path.join(m.dir, '_recall_p3b.json'));
  if (tipo === 'json') fs.writeFileSync(path.join(m.dir, '_recall_p3b.json'), '{');
  if (tipo === 'duplicada') m.gravar([...m.acl, m.acl[0]]);
  if (['symlink', 'diretorio'].includes(tipo)) {
    fs.unlinkSync(path.join(m.dir, 'b.md'));
    if (tipo === 'symlink') fs.symlinkSync(path.join(m.dir, 'a.md'), path.join(m.dir, 'b.md'));
    else fs.mkdirSync(path.join(m.dir, 'b.md'));
  }
  assert.deepEqual(await m.pedir(), []);
});
test('leitor limitado não usa readFileSync mesmo se fstat subestima', async t => {
  const m = mundo(t, { notaBytes: 5 }), stat = fs.fstatSync, ler = fs.readFileSync;
  let ilimitadas = 0;
  t.mock.method(fs, 'fstatSync', function(...args) { const st = stat.call(fs, ...args); return new Proxy(st, { get: (s, k) => k === 'size' ? 1 : Reflect.get(s, k) }); });
  t.mock.method(fs, 'readFileSync', function(...args) { ilimitadas++; return ler.call(fs, ...args); });
  assert.deepEqual(await m.pedir(), []); assert.equal(ilimitadas, 0);
});
test('crescimento após fstat fica limitado a teto + sentinela e fecha', async t => {
  const m = mundo(t, { notaBytes: 18 }), abrir = fs.openSync, stat = fs.fstatSync, ler = fs.readSync;
  let alvo, cresceu = false, bytes = 0;
  t.mock.method(fs, 'openSync', function(p, ...args) { const fd = abrir.call(fs, p, ...args); if (path.basename(String(p)) === 'a.md') alvo = fd; return fd; });
  t.mock.method(fs, 'fstatSync', function(fd, ...args) {
    const st = stat.call(fs, fd, ...args);
    if (fd === alvo && !cresceu) { cresceu = true; fs.appendFileSync(path.join(m.dir, 'a.md'), 'extra'); }
    return st;
  });
  t.mock.method(fs, 'readSync', function(fd, ...args) { const n = ler.call(fs, fd, ...args); if (fd === alvo) bytes += n; return n; });
  assert.deepEqual(await m.pedir(), []); assert.ok(cresceu); assert.ok(bytes <= 19, String(bytes));
});
test('nota substituída com bytes iguais não reutiliza referência', async t => {
  const m = mundo(t), f = m.servico.contrato.fontes[0], buscar = f.buscar;
  f.buscar = async args => { const r = await buscar(args); fs.renameSync(path.join(m.dir, 'b.md'), path.join(m.dir, 'b.old')); fs.writeFileSync(path.join(m.dir, 'b.md'), 'quasar'); return r; };
  assert.deepEqual(await m.pedir(), []);
});
test('ACL revogada dentro da leitura da nota fecha no mesmo ponto', async t => {
  const m = mundo(t), n = (await m.buscar()).itens[0], abrir = fs.openSync;
  t.mock.method(fs, 'openSync', function(p, ...args) { const fd = abrir.call(fs, p, ...args); if (String(p).endsWith('.md')) m.gravar([]); return fd; });
  assert.throws(() => m.servico.contrato.pode(n, escopo));
});
test('linhas físicas e registros fora do escopo também gastam orçamento', async t => {
  for (const fisicas of [true, false]) {
    const m = mundo(t, { aclLinhas: 3 });
    if (fisicas) fs.writeFileSync(path.join(m.dir, '_recall_p3b.json'), JSON.stringify(m.acl, null, 2));
    else m.gravar([...m.acl, { id: 'outro', escopo: { ...escopo, dono: 'outro' } }]);
    assert.deepEqual(await m.pedir(), []);
  }
});
test('ACL com estrutura inválida não oferece cobertura parcial', async t => {
  for (const extra of [null, { id: 'fora' }, { id: 'fora', escopo, confidencial: 'true' }, { id: 'fora', escopo, marcas: {} }]) {
    const m = mundo(t); m.gravar([...m.acl, extra]); assert.deepEqual(await m.pedir(), []);
  }
});
test('inclusão interna nunca aumenta tetos de produção', t => {
  for (const limites of [{ notas: 129 }, { notaBytes: Infinity }, { aclBytes: -1 }]) {
    assert.throws(() => criarRecallNativo({ resolver: () => null, pode: () => true, limites }));
  }
});
