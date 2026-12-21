// N6 · galeria local de modelos de página. Espec: evidencias/retomada-maquina-a/n6-modelos/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarRepositorioDocumentos, prepararMutacao } from '../servidor/documentos/repositorio.mjs';
import { MODELOS, buscarModelos, verModelo, paginaDoModelo } from '../servidor/documentos/modelos.mjs';

const status = (n) => (e) => e.status === n;

test('N6 S1 · catálogo: cinco modelos, só tipos do criar, todos criáveis', () => {
  assert.ok(MODELOS.length >= 5);
  for (const m of MODELOS) {
    assert.ok(m.blocos.every((b) => ['paragrafo', 'subtitulo', 'citacao', 'tarefa'].includes(b.tipo)), m.id);
    assert.doesNotThrow(() => prepararMutacao('criar', paginaDoModelo({ opId: crypto.randomUUID(), modelo: m.id })), m.id);
  }
});

test('N6 S1 · busca sem acento e sem caixa; prévia; desconhecido 404; q longo 400', () => {
  assert.deepEqual(buscarModelos('REUNIAO').itens.map((x) => x.id), ['m_ata']);
  assert.ok(buscarModelos('tarefas').itens.some((x) => x.id === 'm_semana'));
  assert.equal(buscarModelos('').itens.length, MODELOS.length);
  assert.deepEqual(buscarModelos('xyzzy').itens, []);
  assert.equal(typeof buscarModelos('').itens[0].blocos, 'number');
  assert.ok(Array.isArray(verModelo('m_ata').blocos));
  assert.throws(() => verModelo('m_nada'), status(404));
  assert.throws(() => buscarModelos('x'.repeat(81)), status(400));
});

test('N6 S1 · criar de modelo: blocos do modelo, revisão 1, mesmo opId = mesma página', () => {
  const repo = criarRepositorioDocumentos({ diretorio: fs.mkdtempSync(path.join(os.tmpdir(), 'n6-')), relogio: () => 1_795_700_000_000 });
  const opId = crypto.randomUUID();
  const a = repo.criar(paginaDoModelo({ opId, modelo: 'm_ata' }));
  const b = repo.criar(paginaDoModelo({ opId, modelo: 'm_ata' }));
  assert.deepEqual(a, b);
  const d = repo.ler({ docId: a.docId });
  assert.equal(d.rev, 1);
  assert.equal(d.titulo, 'Ata de reunião');
  assert.deepEqual(d.blocos.map((x) => x.tipo), verModelo('m_ata').blocos.map((x) => x.tipo));
  const c = repo.criar(paginaDoModelo({ opId: crypto.randomUUID(), modelo: 'm_ata', titulo: 'Comitê de 30/11' }));
  assert.equal(repo.ler({ docId: c.docId }).titulo, 'Comitê de 30/11');
  assert.throws(() => paginaDoModelo({ opId, modelo: 'm_ata', extra: 1 }), status(400));
  assert.throws(() => paginaDoModelo({ opId, modelo: 'm_nada' }), status(404));
  repo.fechar();
});

test('N6 · rotas e tela', () => {
  const r = fs.readFileSync(new URL('../servidor/documentos/rotas.mjs', import.meta.url), 'utf8');
  assert.match(r, /'modelos', 'modelo'(, 'referencia'(, 'comentarios')?)?\]/); // N8 referencia; N9 comentarios
  assert.match(r, /'criar', 'criar-de-modelo', 'salvar'/); // N9 põe 'comentar' depois de salvar
  const tela = fs.readFileSync(new URL('../src/v2/criar/ModelosDocumento.tsx', import.meta.url), 'utf8');
  for (const t of ['Buscar modelos', 'Ver prévia', 'Usar este modelo', 'Nenhum modelo']) assert.ok(tela.includes(t), t);
});
