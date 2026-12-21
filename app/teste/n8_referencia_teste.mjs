// N8 · referência navegável a uma tabela de outra página, sem materializar a grade. Espec: evidencias/retomada-maquina-a/n8-referencia/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarRepositorioDocumentos, prepararMutacao } from '../servidor/documentos/repositorio.mjs';
import { markdownDocumento, resolverReferencia } from '../servidor/documentos/rotas.mjs';
import { htmlDaRevisao } from '../servidor/documentos/pdf.mjs';
import { contextoDaPagina } from '../servidor/documentos/ia.mjs';

const id = () => crypto.randomUUID();
const status = (n) => (e) => e.status === n;
function montar() {
  const repo = criarRepositorioDocumentos({ diretorio: fs.mkdtempSync(path.join(os.tmpdir(), 'n8-')), relogio: () => 1_795_700_000_000 });
  const a = repo.criar({ opId: id(), titulo: 'Safra sintética', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'A' }] });
  const ra = repo.ler({ docId: a.docId });
  const tabela = { blockId: id(), tipo: 'tabela', texto: '', tabela: { versao: 1, data: null, linhas: [{ linhaId: id(), titulo: 'Talhão 1', data: null }, { linhaId: id(), titulo: 'Talhão 2', data: null }] } };
  repo.salvar({ opId: id(), docId: a.docId, baseRev: ra.rev, titulo: ra.titulo, blocos: [...ra.blocos, tabela] });
  const b = repo.criar({ opId: id(), titulo: 'Painel', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'B' }] });
  const rb = repo.ler({ docId: b.docId });
  const ref = { blockId: id(), tipo: 'referencia', texto: '', ref: { docId: a.docId, blockId: tabela.blockId } };
  repo.salvar({ opId: id(), docId: b.docId, baseRev: rb.rev, titulo: rb.titulo, blocos: [...rb.blocos, ref] });
  return { repo, a: a.docId, b: b.docId, tabela, ref };
}

test('N8 S1 · referência salva só o endereço; criar recusa; validação', () => {
  const { repo, b, ref } = montar();
  assert.deepEqual(repo.ler({ docId: b }).blocos[1], ref);
  const base = () => ({ opId: id(), titulo: 'x', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'a' }] });
  const p = base(); p.blocos.push(ref);
  assert.throws(() => prepararMutacao('criar', p), status(400));
  const docB = repo.ler({ docId: b });
  for (const ruim of [{ ...ref, texto: 'x' }, { ...ref, ref: { docId: 'x', blockId: ref.ref.blockId } }, { ...ref, ref: { ...ref.ref, extra: 1 } }, { ...ref, linhas: [] }]) {
    assert.throws(() => repo.salvar({ opId: id(), docId: b, baseRev: docB.rev, titulo: docB.titulo, blocos: [docB.blocos[0], { ...ruim, blockId: id() }] }), status(400), JSON.stringify(ruim));
  }
  repo.fechar();
});

test('N8 S2 · resolver lê o destino atual, sem linhas; destino ausente = 404', () => {
  const { repo, a, tabela, ref } = montar();
  const ler = (docId) => repo.ler({ docId });
  assert.deepEqual(resolverReferencia(ler, ref.ref), { titulo: 'Safra sintética', rev: 2, linhas: 2, versao: 1 });
  const ra = repo.ler({ docId: a });
  const t3 = { ...tabela, tabela: { ...tabela.tabela, linhas: [...tabela.tabela.linhas, { linhaId: id(), titulo: 'Talhão 3', data: null }] } };
  repo.salvar({ opId: id(), docId: a, baseRev: ra.rev, titulo: ra.titulo, blocos: [ra.blocos[0], t3] });
  assert.equal(resolverReferencia(ler, ref.ref).linhas, 3);
  const r4 = repo.ler({ docId: a });
  repo.salvar({ opId: id(), docId: a, baseRev: r4.rev, titulo: r4.titulo, blocos: [r4.blocos[0]] });
  assert.throws(() => resolverReferencia(ler, ref.ref), status(404));
  assert.throws(() => resolverReferencia(ler, { docId: a, blockId: r4.blocos[0].blockId }), status(404)); // não é tabela
  repo.fechar();
});

test('N8 S2 · Markdown, PDF e IA usam só o título resolvido', () => {
  const { repo, a, b, ref } = montar();
  const doc = repo.ler({ docId: b });
  const refs = { [ref.blockId]: { titulo: 'Safra sintética', linhas: 2, docId: a } };
  const md = markdownDocumento({ ...doc, refs });
  assert.ok(md.includes(`[Tabela em «Safra sintética»](#/criar/documentos/${a})`), md);
  assert.ok(!md.includes('Talhão'));
  assert.ok(markdownDocumento({ ...doc, refs: {} }).includes('_Referência a tabela indisponível_'));
  assert.match(htmlDaRevisao({ ...doc, refs }), /Tabela em «Safra sintética»/);
  assert.ok(contextoDaPagina({ ...doc, refs }).includes('Referência a tabela: «Safra sintética»'));
  assert.ok(!contextoDaPagina({ ...doc, refs }).includes('Talhão'));
  repo.fechar();
});

test('N8 · rota e tela', () => {
  const r = fs.readFileSync(new URL('../servidor/documentos/rotas.mjs', import.meta.url), 'utf8');
  assert.match(r, /'modelos', 'modelo', 'referencia'(, 'comentarios')?\]/); // N9 acrescenta comentarios
  const tela = fs.readFileSync(new URL('../src/v2/criar/BlocoReferencia.tsx', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/v2/criar/Documentos.tsx', import.meta.url), 'utf8');
  for (const t of ['Adicionar referência a tabela', 'Abrir tabela', 'Tabela indisponível', ' linhas']) assert.ok(tela.includes(t), t);
});

test('N8 rebase · EscolherTabela pagina a lista de páginas e os blocos (não só os 20 primeiros / 100 primeiros)', () => {
  const t = fs.readFileSync(new URL('../src/v2/criar/BlocoReferencia.tsx', import.meta.url), 'utf8');
  const corpo = t.slice(t.indexOf('export function EscolherTabela'));
  assert.ok(!/listar\?limite=20/.test(corpo), 'sem teto fixo de 20 páginas');
  assert.equal((corpo.match(/proximoCursor/g) || []).length >= 4, true, 'usa proximoCursor na lista e nos blocos');
  assert.match(corpo, /listar\?limite=100'[^;]*&cursor=/s);
  assert.match(corpo, /blocos\?id=\$\{it\.docId\}&limite=100`[^;]*&cursor=/s);
});
