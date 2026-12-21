// N5 · página por ID (metadados) separada do conteúdo e travessia paginada da árvore de blocos. Espec: evidencias/retomada-maquina-a/n5-api-blocos/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarRepositorioDocumentos } from '../servidor/documentos/repositorio.mjs';
import { paginaMeta, filhos, cursorDe } from '../servidor/documentos/arvore.mjs';

const id = () => crypto.randomUUID();
const status = (n) => (e) => e.status === n;
function pagina() {
  const repo = criarRepositorioDocumentos({ diretorio: fs.mkdtempSync(path.join(os.tmpdir(), 'n5-')), relogio: () => 1_795_700_000_000 });
  const { docId } = repo.criar({ opId: id(), titulo: 'Manual sintético', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'Intro' }] });
  const r1 = repo.ler({ docId });
  const dobra = { blockId: id(), tipo: 'dobra', texto: 'Detalhes', corpo: 'Linha 1\nLinha 2\n\nLinha 3' };
  const tabela = { blockId: id(), tipo: 'tabela', texto: '', tabela: { versao: 1, data: null, linhas: [{ linhaId: id(), titulo: 'A', data: null }, { linhaId: id(), titulo: 'B', data: null }] } };
  const blocos = [r1.blocos[0], { blockId: id(), tipo: 'tarefa', texto: 'Fazer', feita: true }, dobra, tabela, { blockId: id(), tipo: 'subtitulo', texto: 'Fim' }];
  repo.salvar({ opId: id(), docId, baseRev: r1.rev, titulo: r1.titulo, blocos });
  return { repo, docId, dobra, tabela, blocos };
}

test('N5 S1 · página por ID traz só metadados', () => {
  const { repo, docId } = pagina();
  const m = paginaMeta(repo.ler({ docId }));
  assert.deepEqual(Object.keys(m).sort(), ['atualizadoEm', 'blocos', 'docId', 'objeto', 'rev', 'tem_filhos', 'titulo']);
  assert.deepEqual([m.objeto, m.docId, m.titulo, m.rev, m.blocos, m.tem_filhos], ['pagina', docId, 'Manual sintético', 2, 5, true]);
  assert.ok(!JSON.stringify(m).includes('Intro'));
  repo.fechar();
});

test('N5 S2 · travessia paginada de 2 em 2 e filhos da dobra e da tabela', () => {
  const { repo, docId, dobra, tabela, blocos } = pagina();
  const doc = repo.ler({ docId });
  const vistos = []; let cursor = null, voltas = 0;
  do {
    const p = filhos(doc, { cursor, limite: 2 }); vistos.push(...p.resultados); cursor = p.proximoCursor; voltas++;
    assert.equal(p.temMais, Boolean(cursor));
  } while (cursor);
  assert.equal(voltas, 3);
  assert.deepEqual(vistos.map((b) => b.blockId), blocos.map((b) => b.blockId));
  assert.deepEqual(vistos.map((b) => b.tem_filhos), [false, false, true, true, false]);
  const vd = vistos.find((b) => b.blockId === dobra.blockId), vt = vistos.find((b) => b.blockId === tabela.blockId);
  assert.equal(Object.hasOwn(vd, 'corpo'), false);
  assert.equal(Object.hasOwn(vt.tabela, 'linhas'), false);
  const fd = filhos(doc, { bloco: dobra.blockId });
  assert.deepEqual(fd.resultados.map((x) => x.texto), ['Linha 1', 'Linha 2', 'Linha 3']);
  assert.deepEqual(filhos(doc, { bloco: tabela.blockId }).resultados.map((x) => [x.tipo, x.titulo]), [['linha', 'A'], ['linha', 'B']]);
  assert.deepEqual(filhos(doc, { bloco: blocos[0].blockId }).resultados, []);
  assert.throws(() => filhos(doc, { bloco: id() }), status(404));
  repo.fechar();
});

test('N5 S2 · cursor preso à revisão, mal formado ou de outro nível; limite', () => {
  const { repo, docId, dobra } = pagina();
  const doc = repo.ler({ docId });
  const c = filhos(doc, { limite: 2 }).proximoCursor;
  repo.salvar({ opId: id(), docId, baseRev: doc.rev, titulo: 'Novo título', blocos: doc.blocos });
  assert.throws(() => filhos(repo.ler({ docId }), { cursor: c, limite: 2 }), status(409));
  for (const ruim of ['%%%', Buffer.from('{"r":1}').toString('base64url'), cursorDe(doc.rev, dobra.blockId, 0)]) {
    assert.throws(() => filhos(doc, { cursor: ruim }), status(400), ruim);
  }
  for (const l of [0, 101, 1.5]) assert.throws(() => filhos(doc, { limite: l }), status(400));
  repo.fechar();
});

test('N5 · rotas na ponte de Documentos', () => {
  const r = fs.readFileSync(new URL('../servidor/documentos/rotas.mjs', import.meta.url), 'utf8');
  assert.match(r, /\['listar', 'ler', 'exportar', 'historico', 'pagina', 'blocos'(, 'modelos', 'modelo'(, 'referencia'(, 'comentarios')?)?)?\]/); // N6 modelos; N8 referencia; N9 comentarios
  assert.match(r, /rota === 'pagina' \? paginaMeta\(doc\)/);
});

test('N5 (triagem Codex #1) · cursor preso ao DOCUMENTO: o cursor de A não pagina B, mesmo na mesma revisão', () => {
  const repo = criarRepositorioDocumentos({ diretorio: fs.mkdtempSync(path.join(os.tmpdir(), 'n5t-')), relogio: () => 1_795_700_000_000 });
  const novo = () => repo.criar({ opId: id(), titulo: 'Doc', blocos: [1, 2, 3].map((n) => ({ blockId: id(), tipo: 'paragrafo', texto: `t${n}` })) }).docId;
  const A = repo.ler({ docId: novo() }), B = repo.ler({ docId: novo() });
  assert.equal(A.rev, B.rev, 'mesma revisão');
  const p = filhos(A, { limite: 1 }); assert.ok(p.proximoCursor);
  assert.equal(filhos(A, { limite: 1, cursor: p.proximoCursor }).resultados.length, 1, 'o mesmo documento continua paginando');
  assert.throws(() => filhos(B, { limite: 1, cursor: p.proximoCursor }), status(400), 'cursor de outro documento é entrada inválida');
});

test('N5 (triagem Codex #4) · cursor vazio e cursor com lixo no fim são entrada inválida (não reiniciam nem passam no decoder permissivo)', () => {
  const repo = criarRepositorioDocumentos({ diretorio: fs.mkdtempSync(path.join(os.tmpdir(), 'n5u-')), relogio: () => 1_795_700_000_000 });
  const doc = repo.ler({ docId: repo.criar({ opId: id(), titulo: 'Doc', blocos: [1, 2, 3].map((n) => ({ blockId: id(), tipo: 'paragrafo', texto: `t${n}` })) }).docId });
  const bom = filhos(doc, { limite: 1 }).proximoCursor;
  assert.throws(() => filhos(doc, { limite: 1, cursor: '' }), status(400), 'cursor vazio');
  for (const ruim of [`${bom}!`, `${bom}!!`, `${bom}=`, ` ${bom}`, `${bom}\n`]) assert.throws(() => filhos(doc, { limite: 1, cursor: ruim }), status(400), JSON.stringify(ruim.slice(-4)));
  assert.equal(filhos(doc, { limite: 1, cursor: bom }).resultados.length, 1);
});
