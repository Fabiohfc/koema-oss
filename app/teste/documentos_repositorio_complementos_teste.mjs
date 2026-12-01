import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { criarRepositorioDocumentos } from '../servidor/documentos/repositorio.mjs';

const relogio = () => 1700000000000;
function pasta(t) {
  const dir = mkdtempSync(join(tmpdir(), 'docs-recorte-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('duplicata nociva à forma é 400 mesmo se o segundo texto também ultrapassar o teto', t => {
  const repo = criarRepositorioDocumentos({ diretorio: pasta(t), relogio });
  try {
    const { docId } = repo.criar({ opId: randomUUID() });
    const bloco = { blockId: randomUUID(), tipo: 'paragrafo', texto: '' };
    assert.throws(() => repo.salvar({ docId, baseRev: 1, opId: randomUUID(), titulo: 'T',
      blocos: [bloco, { ...bloco, texto: 'x'.repeat(16385) }] }), { status: 400, codigo: 'entrada_invalida' });
    assert.equal(repo.ler({ docId }).rev, 1);
  } finally { repo.fechar(); }
});

test('quota acumula as duas revisões e recibos após fechar e reabrir o banco', t => {
  const modelo = {
    schemaVersion: 1, docId: randomUUID(), titulo: 'Sem título', rev: 1,
    blocos: [{ blockId: randomUUID(), tipo: 'paragrafo', texto: '' }],
    frenteId: null, atualizadoEm: new Date(relogio()).toISOString(),
  };
  const idCriar = randomUUID();
  const opId = randomUUID();
  const titulo = 'salvo';
  const blocos = [{ ...modelo.blocos[0], texto: 'x'.repeat(150) }];
  const docIdExemplo = modelo.docId;
  const recibos = [
    { opId: idCriar, identidade: { operacao: 'criar', titulo: modelo.titulo, frenteId: null }, docId: docIdExemplo, rev: 1 },
    { opId, identidade: { operacao: 'salvar', docId: docIdExemplo, baseRev: 1, titulo, blocos }, docId: docIdExemplo, rev: 2 },
  ];
  const total = [modelo, { ...modelo, rev: 2, titulo, blocos }, ...recibos]
    .reduce((n, objeto) => n + Buffer.byteLength(JSON.stringify(objeto)), 0);
  for (const limiteBytes of [total - 1, total]) {
    const options = { diretorio: pasta(t), relogio, limiteBytes };
    const inicial = criarRepositorioDocumentos(options);
    const { docId } = inicial.criar({ opId: idCriar });
    inicial.fechar();
    const repo = criarRepositorioDocumentos(options);
    try {
      const salvar = () => repo.salvar({ opId, docId, baseRev: 1, titulo, blocos });
      if (limiteBytes === total) {
        assert.deepEqual(salvar(), { docId, rev: 2 });
        assert.deepEqual(salvar(), { docId, rev: 2 });
      } else {
        assert.throws(salvar, { status: 507, codigo: 'espaco_documentos' });
        assert.equal(repo.ler({ docId }).rev, 1);
      }
    } finally { repo.fechar(); }
  }
});

test('criar que abortou não prende identidade, e replay após resposta perdida não roda hooks', t => {
  let fase = 'antes_commit';
  const eventos = [];
  const repo = criarRepositorioDocumentos({ diretorio: pasta(t), relogio, pontoFalha: evento => {
    eventos.push(evento);
    if (evento === fase) throw new Error(fase);
  } });
  try {
    const opId = randomUUID();
    assert.throws(() => repo.criar({ opId, titulo: 'antes' }), { message: 'antes_commit' });
    fase = 'depois_commit';
    assert.throws(() => repo.criar({ opId, titulo: 'depois' }), { message: 'depois_commit' });
    assert.throws(() => repo.criar({ opId, titulo: 'outro' }), { status: 409, codigo: 'op_id_reutilizado' });
    const original = repo.criar({ opId, titulo: 'depois' });
    assert.equal(repo.ler({ docId: original.docId }).titulo, 'depois');
    assert.deepEqual(eventos, ['antes_commit', 'antes_commit', 'depois_commit']);
  } finally { repo.fechar(); }
});

test('uma segunda conexão vê os quatro registros no mesmo snapshot somente após commit', t => {
  const diretorio = pasta(t);
  let observar = () => {};
  const repo = criarRepositorioDocumentos({ diretorio, relogio, pontoFalha: fase => observar(fase) });
  const db = new DatabaseSync(join(diretorio, 'documentos.db'), { readOnly: true });
  try {
    const { docId } = repo.criar({ opId: randomUUID() });
    const opId = randomUUID();
    const blocos = [{ blockId: randomUUID(), tipo: 'paragrafo', texto: 'corpo' }];
    const titulo = 'revisão 2';
    const baseRev = 1;
    const args = { docId, baseRev, opId, titulo, blocos };

    // Uma consulta SQL só usa um snapshot de leitura para as quatro tabelas.
    const consultar = db.prepare(`SELECT
      (SELECT corpo FROM revisoes WHERE doc_id = ? AND rev = 2) AS documento,
      (SELECT rev FROM cabecalhos WHERE doc_id = ?) AS cursor,
      (SELECT identidade FROM recibos WHERE op_id = ?) AS identidade,
      (SELECT bytes FROM quota WHERE id = 1) AS bytes`);
    const snapshot = () => ({ ...consultar.get(docId, docId, opId) });
    const antes = snapshot();
    assert.deepEqual(antes, { documento: null, cursor: 1, identidade: null, bytes: antes.bytes });
    assert.ok(antes.bytes > 0);

    const identidade = { operacao: 'salvar', docId, baseRev, titulo, blocos };
    const documento = JSON.stringify({ schemaVersion: 1, docId, titulo, rev: 2,
      blocos, frenteId: null, atualizadoEm: new Date(relogio()).toISOString() });
    const bytes = antes.bytes + Buffer.byteLength(documento)
      + Buffer.byteLength(JSON.stringify({ opId, identidade, docId, rev: 2 }));
    // O cursor é validado, mas não entra na quota lógica segundo o contrato.
    const depois = { documento, cursor: 2, identidade: JSON.stringify(identidade), bytes };
    observar = fase => {
      assert.equal(fase, 'antes_commit');
      assert.deepEqual(snapshot(), antes);
      throw new Error('abortar antes do commit');
    };
    assert.throws(() => repo.salvar(args), { message: 'abortar antes do commit' });
    assert.deepEqual(snapshot(), antes);

    observar = fase => {
      assert.deepEqual(snapshot(), fase === 'antes_commit' ? antes : depois);
      if (fase === 'depois_commit') throw new Error('recibo não chegou ao cliente');
    };
    assert.throws(() => repo.salvar(args), { message: 'recibo não chegou ao cliente' });
    assert.deepEqual(snapshot(), depois);
    observar = () => { assert.fail('replay não roda hooks'); };
    assert.deepEqual(repo.salvar(args), { docId, rev: 2 });
    assert.deepEqual(snapshot(), depois);
  } finally {
    db.close();
    repo.fechar();
  }
});
