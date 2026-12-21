// N7 · listas com marcador e numeradas em níveis, e bloco de código. Espec: evidencias/retomada-maquina-a/n7-listas/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarRepositorioDocumentos, prepararMutacao } from '../servidor/documentos/repositorio.mjs';
import { markdownDocumento } from '../servidor/documentos/rotas.mjs';
import { htmlDaRevisao } from '../servidor/documentos/pdf.mjs';
import { contextoDaPagina } from '../servidor/documentos/ia.mjs';

const id = () => crypto.randomUUID();
const status = (n) => (e) => e.status === n;
const m = (texto, nivel = 0) => ({ blockId: id(), tipo: 'marcador', texto, nivel });
const n = (texto, nivel = 0) => ({ blockId: id(), tipo: 'numerado', texto, nivel });
const c = (texto, linguagem = '') => ({ blockId: id(), tipo: 'codigo', texto, linguagem });

test('N7 S1 · listas e código salvam, reabrem e restauram', () => {
  const repo = criarRepositorioDocumentos({ diretorio: fs.mkdtempSync(path.join(os.tmpdir(), 'n7-')), relogio: () => 1_795_700_000_000 });
  const blocos = [m('Item'), m('Sub-item', 1), n('Passo'), c('const a = 1;\nconsole.log(a);', 'js')];
  const { docId } = repo.criar({ opId: id(), titulo: 'Listas', blocos });
  const r1 = repo.ler({ docId });
  assert.deepEqual(r1.blocos, blocos);
  const r2 = repo.salvar({ opId: id(), docId, baseRev: r1.rev, titulo: r1.titulo, blocos: [{ blockId: blocos[0].blockId, tipo: 'paragrafo', texto: 'Item' }] });
  assert.equal(repo.ler({ docId }).blocos.length, 1);
  repo.restaurar({ opId: id(), docId, baseRev: r2.rev, alvoRev: r1.rev });
  assert.deepEqual(repo.ler({ docId }).blocos, blocos);
  repo.fechar();
});

test('N7 S1 · validação', () => {
  const base = () => ({ opId: id(), titulo: 'x', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'a' }] });
  for (const ruim of [
    { blockId: id(), tipo: 'marcador', texto: 'sem nível' },
    { blockId: id(), tipo: 'marcador', texto: 'x', nivel: 4 },
    { blockId: id(), tipo: 'numerado', texto: 'x', nivel: -1 },
    { blockId: id(), tipo: 'numerado', texto: 'duas\nlinhas', nivel: 0 },
    { blockId: id(), tipo: 'paragrafo', texto: 'x', nivel: 0 },
    { blockId: id(), tipo: 'codigo', texto: 'x' },
    { blockId: id(), tipo: 'codigo', texto: 'x', linguagem: 'Java Script' },
    { blockId: id(), tipo: 'codigo', texto: 'x', linguagem: 'x'.repeat(21) },
    { blockId: id(), tipo: 'marcador', texto: 'x', nivel: 0, linguagem: '' },
  ]) {
    const p = base(); p.blocos.push(ruim);
    assert.throws(() => prepararMutacao('criar', p), status(400), JSON.stringify(ruim));
  }
  const ok = base(); ok.blocos.push(c('x', 'c++'), c('y', 'c#'), c('z', ''));
  assert.doesNotThrow(() => prepararMutacao('criar', ok));
});

test('N7 S2 · Markdown com níveis e numeração por sequência; código literal; PDF; contexto da IA', () => {
  const doc = { docId: id(), rev: 1, titulo: 'L', blocos: [m('A'), m('A.1', 1), n('Um'), n('Dois'), n('Dois.1', 1), n('Três'), { blockId: id(), tipo: 'paragrafo', texto: 'quebra' }, n('De novo'), c('a *b*\n<c>', 'js')] };
  const md = markdownDocumento(doc);
  assert.ok(md.includes('- A\n\n  - A\\.1\n\n1. Um\n\n2. Dois\n\n  1. Dois\\.1\n\n3. Três\n\nquebra\n\n1. De novo\n\n```js\na *b*\n<c>\n```'), md);
  const html = htmlDaRevisao(doc);
  assert.match(html, /<pre class="codigo">a \*b\*\n&lt;c&gt;<\/pre>/);
  assert.match(html, /class="lista nivel-1">• A\.1</);
  assert.match(html, /class="lista nivel-0">3\. Três</);
  assert.ok(contextoDaPagina(doc).includes('  1. Dois.1\n3. Três'));
});

test('N7 S3 · tela', () => {
  const tela = fs.readFileSync(new URL('../src/v2/criar/Documentos.tsx', import.meta.url), 'utf8');
  for (const t of ["marcador: 'Lista com marcador'", "numerado: 'Lista numerada'", "codigo: 'Código'", "'Recuar item '", "'Avançar item '", "'Linguagem do código '"]) assert.ok(tela.includes(t), t);
});

test('N7 rebase · modo leitura: marcas (negrito/código inline) não valem para código nem itens de lista; a base não envia o título à IA', () => {
  const tela = fs.readFileSync(new URL('../src/v2/criar/Documentos.tsx', import.meta.url), 'utf8');
  const m = tela.match(/if \(semEscrita && ([^)]*?)\) \{ \/\/[^\n]*\n\s*const marcas = marcasDeLeitura/);
  assert.ok(m, 'ramo de marcas de leitura presente');
  for (const t of ['tarefa', 'codigo', 'marcador', 'numerado']) assert.ok(m[1].includes(`b.tipo !== '${t}'`), 'exclui ' + t);
  const ctx = contextoDaPagina({ titulo: 'TITULO-SECRETO-XYZ', blocos: [{ tipo: 'paragrafo', texto: 'oi' }] });
  assert.ok(!ctx.includes('TITULO-SECRETO-XYZ'), 'contexto da IA não leva o título (decisão da base de hoje)');
});
