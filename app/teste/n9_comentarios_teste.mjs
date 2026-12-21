// N9 · comentários persistentes na linha de uma tabela de Documentos. Espec: evidencias/retomada-maquina-a/n9-comentarios/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarComentariosLinha } from '../servidor/documentos/comentarios.mjs';

const id = () => crypto.randomUUID();
const status = (n) => (e) => e.status === n;
const DOC = id(), L1 = id(), L2 = id();
const doc = { docId: DOC, rev: 3, blocos: [{ blockId: id(), tipo: 'tabela', texto: '', tabela: { versao: 1, data: null, linhas: [{ linhaId: L1, titulo: 'A', data: null }, { linhaId: L2, titulo: 'B', data: null }] } }] };
const lerDoc = (d) => { if (d !== DOC) throw Object.assign(new Error('nao_encontrado'), { status: 404 }); return doc; };
function montar(pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'n9-'))) { let t = 1_795_700_000_000; return { pasta, c: criarComentariosLinha({ pasta, lerDoc, agora: () => (t += 1000) }) }; }

test('N9 S1 · comentar, listar em ordem, persistir e repetir opId', () => {
  const { pasta, c } = montar();
  const p1 = { opId: id(), docId: DOC, linhaId: L2, texto: 'Conferir o talhão B amanhã.' };
  const a = c.comentar(p1);
  assert.match(a.id, /^c_[0-9a-f]{16}$/);
  assert.deepEqual(c.comentar(p1), a);
  assert.throws(() => c.comentar({ ...p1, texto: 'outro' }), status(409));
  const b = c.comentar({ opId: id(), docId: DOC, linhaId: L2, texto: 'Feito.' });
  assert.deepEqual(montar(pasta).c.listar({ docId: DOC, linhaId: L2 }).itens.map((x) => x.id), [a.id, b.id]);
  assert.deepEqual(c.listar({ docId: DOC, linhaId: L1 }).itens, []);
  process.platform !== 'win32' && assert.equal(fs.statSync(path.join(pasta, 'comentarios-linhas.json')).mode & 0o777, 0o600);
});

test('N9 S1 · recusas: linha ou página inexistente 404; texto inválido 400', () => {
  const { c } = montar();
  assert.throws(() => c.comentar({ opId: id(), docId: DOC, linhaId: id(), texto: 'x' }), status(404));
  assert.throws(() => c.comentar({ opId: id(), docId: id(), linhaId: L1, texto: 'x' }), status(404));
  for (const ruim of [{ texto: '' }, { texto: 'x'.repeat(2001) }, { texto: 'a\u0000b' }, { opId: 'x' }, { linhaId: 'x' }, { extra: 1 }]) {
    assert.throws(() => c.comentar({ opId: id(), docId: DOC, linhaId: L1, texto: 'ok', ...ruim }), status(400), JSON.stringify(ruim));
  }
});

test('N9 · rotas e tela', () => {
  const r = fs.readFileSync(new URL('../servidor/documentos/rotas.mjs', import.meta.url), 'utf8');
  assert.match(r, /'referencia', 'comentarios'\]/);
  assert.match(r, /'salvar', 'comentar', 'restaurar'/);
  const tela = fs.readFileSync(new URL('../src/v2/criar/TabelaDocumento.tsx', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/v2/criar/ComentariosLinha.tsx', import.meta.url), 'utf8');
  for (const t of ["'Comentários da linha '", 'Novo comentário', 'Comentar']) assert.ok(tela.includes(t), t);
});

test('N9 rebase · o painel de comentários é remontado a cada página/linha (key): rascunho, opId e lista de uma linha não vazam para outra', () => {
  const t = fs.readFileSync(new URL('../src/v2/criar/TabelaDocumento.tsx', import.meta.url), 'utf8');
  assert.match(t, /<ComentariosLinha key=\{comentarios\.docId \+ ':' \+ comentando\}/);
});
