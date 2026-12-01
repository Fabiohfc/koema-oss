import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

import { criarRepositorioDocumentos } from '../servidor/documentos/repositorio.mjs';

// Node assert.throws valida, mas não devolve a exceção.
function capturarErro(fn) {
  let capturado;
  assert.throws(fn, (erro) => { capturado = erro; return true; });
  return capturado;
}

function uuid() {
  return crypto.randomUUID();
}

function blocoValido(overrides = {}) {
  return { blockId: uuid(), tipo: 'paragrafo', texto: 'texto', ...overrides };
}

function criarDiretorioTemporario() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'doc-repo-teste-'));
}

function limparDiretorio(diretorio) {
  if (diretorio && fs.existsSync(diretorio)) {
    fs.rmSync(diretorio, { recursive: true, force: true });
  }
}

describe('Núcleo de persistência dos documentos locais', () => {
  let diretorio;
  let repo;
  let relogioFixo;

  beforeEach(() => {
    diretorio = criarDiretorioTemporario();
    relogioFixo = () => 1700000000000;
    repo = criarRepositorioDocumentos({ diretorio, relogio: relogioFixo });
  });

  afterEach(() => {
    if (repo) {
      try { repo.fechar(); } catch {}
    }
    limparDiretorio(diretorio);
  });

  test('criar com valores padrão gera título Sem título, UUIDs v4 e revisão 1', () => {
    const opId = uuid();
    const resultado = repo.criar({ opId });

    assert.ok(resultado.docId);
    assert.match(resultado.docId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(resultado.rev, 1);

    const doc = repo.ler({ docId: resultado.docId });
    assert.equal(doc.schemaVersion, 1);
    assert.equal(doc.titulo, 'Sem título');
    assert.equal(doc.rev, 1);
    assert.equal(doc.frenteId, null);
    assert.equal(doc.atualizadoEm, new Date(relogioFixo()).toISOString());
    assert.equal(doc.blocos.length, 1);
    assert.equal(doc.blocos[0].tipo, 'paragrafo');
    assert.equal(doc.blocos[0].texto, '');
    assert.match(doc.blocos[0].blockId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test('idempotência normalizada: omitir título e passar Sem título retornam o mesmo documento', () => {
    const opId1 = uuid();
    const opId2 = uuid();

    const res1 = repo.criar({ opId: opId1 });
    const res2 = repo.criar({ opId: opId2, titulo: 'Sem título' });

    assert.notEqual(res1.docId, res2.docId, 'opIds diferentes geram documentos diferentes');

    const repo2 = criarRepositorioDocumentos({ diretorio, relogio: relogioFixo });
    try {
      const relido1 = repo2.criar({ opId: opId1, titulo: ' Sem título ' });
      assert.equal(relido1.docId, res1.docId);
      assert.equal(relido1.rev, res1.rev);

      const relido2 = repo2.criar({ opId: opId2 });
      assert.equal(relido2.docId, res2.docId);
      assert.equal(relido2.rev, res2.rev);
    } finally {
      repo2.fechar();
    }
  });

  test('idempotência após reinício da instância', () => {
    const opId = uuid();
    const original = repo.criar({ opId, titulo: 'Teste Reinício' });
    repo.fechar();

    const repoNovo = criarRepositorioDocumentos({ diretorio, relogio: relogioFixo });
    try {
      const duplicado = repoNovo.criar({ opId, titulo: 'Teste Reinício' });
      assert.deepEqual(duplicado, original);
      repo = repoNovo;
    } catch (err) {
      repoNovo.fechar();
      throw err;
    }
  });

  test('salvar deduplica quando baseRev se tornou velha mas opId é o mesmo', () => {
    const opCriar = uuid();
    const { docId } = repo.criar({ opId: opCriar });

    const opSalvar = uuid();
    const blocos = [blocoValido({ texto: 'v1' })];
    const res1 = repo.salvar({ docId, baseRev: 1, opId: opSalvar, titulo: 'Doc', blocos });
    assert.equal(res1.rev, 2);

    const res2 = repo.salvar({ docId, baseRev: 1, opId: opSalvar, titulo: 'Doc', blocos });
    assert.deepEqual(res2, res1);
  });

  test('blocos estáveis reordenados: mesma ordem de IDs preserva identidade', () => {
    const opCriar = uuid();
    const { docId } = repo.criar({ opId: opCriar });

    const b1 = blocoValido({ texto: 'A' });
    const b2 = blocoValido({ texto: 'B' });

    const opSalvar = uuid();
    const res1 = repo.salvar({ docId, baseRev: 1, opId: opSalvar, titulo: 'T', blocos: [b1, b2] });

    const res2 = repo.salvar({ opId: opSalvar, titulo: ' T ', baseRev: 1, docId, blocos: [
      { texto: b1.texto, tipo: b1.tipo, blockId: b1.blockId },
      { texto: b2.texto, blockId: b2.blockId, tipo: b2.tipo },
    ] });
    assert.deepEqual(res2, res1);

    const opDiferente = uuid();
    const err = capturarErro(() => {
      repo.salvar({ docId, baseRev: 1, opId: opDiferente, titulo: 'T', blocos: [b2, b1] });
    });
    assert.equal(err.status, 409);
    assert.equal(err.codigo, 'revisao_divergente');
    assert.throws(
      () => repo.salvar({ docId, baseRev: 1, opId: opSalvar, titulo: 'T', blocos: [b2, b1] }),
      { status: 409, codigo: 'op_id_reutilizado' },
    );
    const reordenado = repo.salvar({ docId, baseRev: 2, opId: opDiferente, titulo: 'T', blocos: [b2, b1] });
    assert.equal(reordenado.rev, 3);
    assert.deepEqual(repo.ler({ docId }).blocos, [b2, b1]);
    assert.deepEqual(repo.ler({ docId, rev: 2 }).blocos, [b1, b2]);
  });

  test('conflito de duas conexões independentes sob trava de escrita', () => {
    const opCriar = uuid();
    const { docId } = repo.criar({ opId: opCriar });

    const repo2 = criarRepositorioDocumentos({ diretorio, relogio: relogioFixo });
    try {
      const b1 = [blocoValido({ texto: 'conexao1' })];
      const b2 = [blocoValido({ texto: 'conexao2' })];

      repo.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos: b1 });

      const err = capturarErro(() => {
        repo2.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos: b2 });
      });
      assert.equal(err.status, 409);
      assert.equal(err.codigo, 'revisao_divergente');
    } finally {
      repo2.fechar();
    }
  });

  test('opId em outra mutação retorna 409 op_id_reutilizado', () => {
    const opCriar = uuid();
    const { docId } = repo.criar({ opId: opCriar });

    const err = capturarErro(() => {
      repo.salvar({ docId, baseRev: 1, opId: opCriar, titulo: 'T', blocos: [blocoValido()] });
    });
    assert.equal(err.status, 409);
    assert.equal(err.codigo, 'op_id_reutilizado');
  });

  test('opId com corpo diferente retorna 409 op_id_reutilizado', () => {
    const opCriar = uuid();
    repo.criar({ opId: opCriar, titulo: 'Original' });

    const err = capturarErro(() => {
      repo.criar({ opId: opCriar, titulo: 'Modificado' });
    });
    assert.equal(err.status, 409);
    assert.equal(err.codigo, 'op_id_reutilizado');
  });

  test('recibo salva a mesma identidade normalizada após reinício, mas não em outro documento', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const { docId: outro } = repo.criar({ opId: uuid() });
    const opId = uuid();
    const bloco = blocoValido({ texto: 'A\r\nB\rC' });
    const recibo = repo.salvar({ docId, baseRev: 1, opId, titulo: ' T ', blocos: [bloco] });
    repo.fechar();
    repo = criarRepositorioDocumentos({ diretorio, relogio: relogioFixo });
    const normalizado = { opId, docId, baseRev: 1, titulo: 'T', blocos: [{ ...bloco, texto: 'A\nB\nC' }] };
    assert.deepEqual(repo.salvar(normalizado), recibo);
    assert.throws(() => repo.salvar({ ...normalizado, docId: outro }), { status: 409, codigo: 'op_id_reutilizado' });
    assert.equal(repo.ler({ docId: outro }).rev, 1);
  });

  test('durante o commit de salvar outro leitor só vê a revisão publicada', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const anterior = repo.ler({ docId });
    const args = { docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos: [blocoValido()] };
    let falha = 'antes_commit';
    const escritor = criarRepositorioDocumentos({ diretorio, relogio: relogioFixo, pontoFalha: (fase) => {
      if (fase === 'antes_commit') assert.deepEqual(repo.ler({ docId }), anterior);
      if (fase === falha) throw new Error(fase);
    } });
    try {
      assert.throws(() => escritor.salvar(args), { message: 'antes_commit' });
      assert.deepEqual(repo.ler({ docId }), anterior);
      assert.throws(() => repo.ler({ docId, rev: 2 }), { status: 404, codigo: 'nao_encontrado' });
      falha = 'depois_commit';
      assert.throws(() => escritor.salvar(args), { message: 'depois_commit' });
    } finally {
      escritor.fechar();
    }
    repo.fechar();
    repo = criarRepositorioDocumentos({ diretorio, relogio: relogioFixo });
    assert.deepEqual(repo.salvar(args), { docId, rev: 2 });
    assert.deepEqual(repo.ler({ docId }).blocos, args.blocos);
    assert.deepEqual(repo.ler({ docId, rev: 1 }), anterior);
  });

  test('rollback antes do commit via pontoFalha não registra recibo', () => {
    const dirErro = criarDiretorioTemporario();
    const repoErro = criarRepositorioDocumentos({
      diretorio: dirErro,
      relogio: relogioFixo,
      pontoFalha: (fase) => {
        if (fase === 'antes_commit') throw new Error('abortado');
      }
    });

    try {
      const opId = uuid();
      assert.throws(() => repoErro.criar({ opId }), { message: 'abortado' });

      const repoVerificacao = criarRepositorioDocumentos({ diretorio: dirErro, relogio: relogioFixo });
      try {
        const res = repoVerificacao.criar({ opId });
        assert.equal(res.rev, 1, 'sem recibo prévio, criação ocorre normalmente');
      } finally {
        repoVerificacao.fechar();
      }
    } finally {
      try { repoErro.fechar(); } catch {}
      limparDiretorio(dirErro);
    }
  });

  test('resposta perdida depois do commit via pontoFalha mantém dados gravados', () => {
    const dirPerda = criarDiretorioTemporario();
    let commitOcorreu = false;
    const repoPerda = criarRepositorioDocumentos({
      diretorio: dirPerda,
      relogio: relogioFixo,
      pontoFalha: (fase) => {
        if (fase === 'depois_commit') {
          commitOcorreu = true;
          throw new Error('perda de resposta');
        }
      }
    });

    const opId = uuid();
    assert.throws(() => repoPerda.criar({ opId }), { message: 'perda de resposta' });
    assert.ok(commitOcorreu);

    try {
      const repoLeitura = criarRepositorioDocumentos({ diretorio: dirPerda, relogio: relogioFixo });
      try {
        const res = repoLeitura.criar({ opId });
        assert.equal(res.rev, 1, 'recibo persistiu apesar da exceção pós-commit');
      } finally {
        repoLeitura.fechar();
      }
    } finally {
      try { repoPerda.fechar(); } catch {}
      limparDiretorio(dirPerda);
    }
  });

  test('limite lógico de quota sem efeitos colaterais', () => {
    const dirLimite = criarDiretorioTemporario();
    const repoLimite = criarRepositorioDocumentos({
      diretorio: dirLimite,
      relogio: relogioFixo,
      limiteBytes: 12288
    });

    try {
      const opCriar = uuid();
      const { docId } = repoLimite.criar({ opId: opCriar });
      const anterior = repoLimite.ler({ docId });
      const opId = uuid();
      const err = capturarErro(() => {
        // Revisão e identidade cabem isoladamente, mas excedem juntas 12 KiB.
        repoLimite.salvar({ docId, baseRev: 1, opId, titulo: 'T', blocos: [blocoValido({ texto: 'x'.repeat(8000) })] });
      });
      assert.deepEqual(repoLimite.ler({ docId }), anterior);
      assert.equal(err.status, 507);
      assert.equal(err.codigo, 'espaco_documentos');

      const repoVerificacao = criarRepositorioDocumentos({ diretorio: dirLimite, relogio: relogioFixo, limiteBytes: 12288 });
      try {
        assert.deepEqual(repoVerificacao.criar({ opId: opCriar }), { docId, rev: 1 });
        assert.deepEqual(repoVerificacao.ler({ docId }), anterior);
        const res = repoVerificacao.salvar({ docId, baseRev: 1, opId, titulo: 'T', blocos: [blocoValido()] });
        assert.equal(res.rev, 2, 'operação falha não consumiu quota nem registrou recibo');
      } finally {
        repoVerificacao.fechar();
      }
    } finally {
      try { repoLimite.fechar(); } catch {}
      limparDiretorio(dirLimite);
    }
  });

  test('entrada inválida: NUL no título', () => {
    const err = capturarErro(() => repo.criar({ opId: uuid(), titulo: 'com\x00nul' }));
    assert.equal(err.status, 400);
    assert.equal(err.codigo, 'entrada_invalida');
  });

  test('entrada inválida: quebra de linha no título', () => {
    const err = capturarErro(() => repo.criar({ opId: uuid(), titulo: 'linha1\nlinha2' }));
    assert.equal(err.status, 400);
    assert.equal(err.codigo, 'entrada_invalida');
  });

  test('limite: título acima de 200 bytes', () => {
    const err = capturarErro(() => repo.criar({ opId: uuid(), titulo: 'a'.repeat(201) }));
    assert.equal(err.status, 413);
    assert.equal(err.codigo, 'limite_documento');
  });

  test('entrada inválida: título vazio após aparar', () => {
    const err = capturarErro(() => repo.criar({ opId: uuid(), titulo: '   ' }));
    assert.equal(err.status, 400);
    assert.equal(err.codigo, 'entrada_invalida');
  });

  test('limite: mais de 256 blocos', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const blocos = Array.from({ length: 257 }, () => blocoValido());
    const err = capturarErro(() => repo.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos }));
    assert.equal(err.status, 413);
    assert.equal(err.codigo, 'limite_documento');
  });

  test('limite: bloco acima de 16 KiB UTF-8', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const blocos = [blocoValido({ texto: 'a'.repeat(16385) })];
    const err = capturarErro(() => repo.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos }));
    assert.equal(err.status, 413);
    assert.equal(err.codigo, 'limite_documento');
  });

  test('entrada inválida: duplicata de blockId', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const id = uuid();
    const blocos = [blocoValido({ blockId: id }), blocoValido({ blockId: id })];
    const err = capturarErro(() => repo.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos }));
    assert.equal(err.status, 400);
    assert.equal(err.codigo, 'entrada_invalida');
  });

  test('entrada inválida: campo desconhecido no bloco', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const blocos = [{ blockId: uuid(), tipo: 'paragrafo', texto: 'ok', extra: 1 }];
    const err = capturarErro(() => repo.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos }));
    assert.equal(err.status, 400);
    assert.equal(err.codigo, 'entrada_invalida');
  });

  test('entrada inválida: tipo de bloco incorreto', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const blocos = [{ blockId: uuid(), tipo: 'imagem', texto: 'x' }];
    const err = capturarErro(() => repo.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos }));
    assert.equal(err.status, 400);
    assert.equal(err.codigo, 'entrada_invalida');
  });

  test('entrada inválida: NUL no texto do bloco', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const blocos = [blocoValido({ texto: 'abc\x00def' })];
    const err = capturarErro(() => repo.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos }));
    assert.equal(err.status, 400);
    assert.equal(err.codigo, 'entrada_invalida');
  });

  test('DocumentoV1 serializado acima de 128 KiB retorna 413', () => {
    const dir128 = criarDiretorioTemporario();
    const repo128 = criarRepositorioDocumentos({ diretorio: dir128, relogio: relogioFixo });
    try {
      const { docId } = repo128.criar({ opId: uuid() });
      const textoGrande = 'x'.repeat(16384);
      const blocos = Array.from({ length: 8 }, () => blocoValido({ texto: textoGrande }));
      const err = capturarErro(() => repo128.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos }));
      assert.equal(err.status, 413);
      assert.equal(err.codigo, 'limite_documento');
    } finally {
      try { repo128.fechar(); } catch {}
      limparDiretorio(dir128);
    }
  });

  test('revisões publicadas são imutáveis', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const b1 = [blocoValido({ texto: 'rev2' })];
    repo.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos: b1 });

    const docRev1 = repo.ler({ docId, rev: 1 });
    assert.equal(docRev1.rev, 1);
    assert.equal(docRev1.blocos[0].texto, '');

    const docRev2 = repo.ler({ docId, rev: 2 });
    assert.equal(docRev2.rev, 2);
    assert.equal(docRev2.blocos[0].texto, 'rev2');

    const docAtual = repo.ler({ docId });
    assert.equal(docAtual.rev, 2);
  });

  test('ler documento inexistente ou invisível retorna 404 igual', () => {
    const idInexistente = uuid();
    const err1 = capturarErro(() => repo.ler({ docId: idInexistente }));
    assert.equal(err1.status, 404);
    assert.equal(err1.codigo, 'nao_encontrado');

    const err2 = capturarErro(() => repo.ler({ docId: idInexistente, rev: 1 }));
    assert.equal(err2.status, 404);
    assert.equal(err2.codigo, 'nao_encontrado');

    assert.deepEqual({ status: err1.status, codigo: err1.codigo }, { status: err2.status, codigo: err2.codigo });
  });

  test('isolamento por pasta: instâncias em diretórios distintos não compartilham estado', () => {
    const dirA = criarDiretorioTemporario();
    const dirB = criarDiretorioTemporario();
    const repoA = criarRepositorioDocumentos({ diretorio: dirA, relogio: relogioFixo });
    const repoB = criarRepositorioDocumentos({ diretorio: dirB, relogio: relogioFixo });

    try {
      const opId = uuid();
      const { docId } = repoA.criar({ opId });

      const err = capturarErro(() => repoB.ler({ docId }));
      assert.equal(err.status, 404);

      const { docId: docB } = repoB.criar({ opId });
      assert.notEqual(docId, docB, 'mesmo opId em pastas distintas cria documentos independentes');
    } finally {
      try { repoA.fechar(); } catch {}
      try { repoB.fechar(); } catch {}
      limparDiretorio(dirA);
      limparDiretorio(dirB);
    }
  });

  test('normalização CRLF/CR interno dos parágrafos para LF', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const blocos = [blocoValido({ texto: 'linha1\r\nlinha2\rlinha3' })];
    repo.salvar({ docId, baseRev: 1, opId: uuid(), titulo: 'T', blocos });

    const doc = repo.ler({ docId });
    assert.equal(doc.blocos[0].texto, 'linha1\nlinha2\nlinha3');
  });

  test('título é aparado antes de persistir', () => {
    const opId = uuid();
    const { docId } = repo.criar({ opId, titulo: '  Com Espaços  ' });
    const doc = repo.ler({ docId });
    assert.equal(doc.titulo, 'Com Espaços');
  });

  test('normalização global antecede a medição UTF-8 e títulos nulos são inválidos', () => {
    assert.throws(() => repo.criar({ opId: uuid(), titulo: null }), { status: 400, codigo: 'entrada_invalida' });
    const titulo = 'á'.repeat(100);
    const { docId } = repo.criar({ opId: uuid(), titulo: `\r\n  ${titulo}\r` });
    const texto = `\r\n${'á'.repeat(8191)}\r`;
    repo.salvar({ docId, baseRev: 1, opId: uuid(), titulo, blocos: [blocoValido({ texto })] });
    const doc = repo.ler({ docId });
    assert.equal(doc.titulo, titulo);
    assert.equal(doc.blocos[0].texto, `\n${'á'.repeat(8191)}\n`);
    assert.equal(Buffer.byteLength(doc.blocos[0].texto), 16384);
    for (const rev of [0, -1, 1.2, null, '1', 2 ** 53]) {
      assert.throws(() => repo.ler({ docId, rev }), { status: 400, codigo: 'entrada_invalida' });
    }
  });

  test('teto de 128 KiB inclui o objeto de leitura completo com timestamp histórico', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const primeira = repo.ler({ docId });
    const outroInstante = 1700000012345;
    const escritor = criarRepositorioDocumentos({ diretorio, relogio: () => outroInstante });
    try {
      const blocos = Array.from({ length: 8 }, (_, i) => blocoValido({ texto: i < 7 ? 'x'.repeat(16384) : '' }));
      const futura = { ...primeira, rev: 2, blocos, atualizadoEm: new Date(outroInstante).toISOString() };
      const folga = 131072 - Buffer.byteLength(JSON.stringify(futura));
      assert.ok(folga > 0 && folga < 16384);
      const args = { docId, baseRev: 1, opId: uuid(), titulo: futura.titulo, blocos };
      blocos[7].texto = 'y'.repeat(folga + 1);
      assert.throws(() => escritor.salvar(args), { status: 413, codigo: 'limite_documento' });
      assert.deepEqual(repo.ler({ docId }), primeira);
      blocos[7].texto = 'y'.repeat(folga);
      assert.deepEqual(escritor.salvar(args), { docId, rev: 2 });
      const doc = repo.ler({ docId });
      assert.equal(Buffer.byteLength(JSON.stringify(doc)), 131072);
      assert.deepEqual(doc, futura);
      assert.deepEqual(repo.ler({ docId, rev: 1 }), primeira);
    } finally {
      escritor.fechar();
    }
  });

  test('quota exata conta o objeto de identidade e não roda hooks para replay ou erro', () => {
    const titulo = 'Sem título';
    const opId = uuid();
    const docIdExemplo = uuid();
    const exemplo = { schemaVersion: 1, docId: docIdExemplo, titulo, rev: 1,
      blocos: [blocoValido({ texto: '' })], frenteId: null, atualizadoEm: new Date(relogioFixo()).toISOString() };
    const recibo = { opId, identidade: { operacao: 'criar', titulo, frenteId: null }, docId: docIdExemplo, rev: 1 };
    const exato = Buffer.byteLength(JSON.stringify(exemplo)) + Buffer.byteLength(JSON.stringify(recibo));
    const fases = [];
    const config = { relogio: relogioFixo, pontoFalha: fase => fases.push(fase) };
    const menor = criarRepositorioDocumentos({ ...config, diretorio: path.join(diretorio, 'menor'), limiteBytes: exato - 1 });
    const limite = criarRepositorioDocumentos({ ...config, diretorio: path.join(diretorio, 'exato'), limiteBytes: exato });
    try {
      assert.throws(() => menor.criar({ opId }), { status: 507, codigo: 'espaco_documentos' });
      assert.deepEqual(fases, []);
      const original = limite.criar({ opId });
      assert.deepEqual(fases, ['antes_commit', 'depois_commit']);
      assert.deepEqual(limite.criar({ opId, titulo }), original);
      const args = { docId: original.docId, baseRev: 1, opId: uuid(), titulo, blocos: exemplo.blocos };
      assert.throws(() => limite.salvar({ ...args, baseRev: 3 }), { status: 409, codigo: 'revisao_divergente' });
      assert.throws(() => limite.salvar({ ...args, docId: uuid() }), { status: 404, codigo: 'nao_encontrado' });
      assert.throws(() => limite.salvar(args), { status: 507, codigo: 'espaco_documentos' });
      assert.deepEqual(fases, ['antes_commit', 'depois_commit']);
    } finally {
      menor.fechar();
      limite.fechar();
    }
  });

  test('timeout de escrita sob lock não ocupa um opId', () => {
    const { docId } = repo.criar({ opId: uuid() });
    const opOcupada = uuid();
    const args = { docId, baseRev: 1, opId: opOcupada, titulo: 'T', blocos: [blocoValido()] };
    const escritor = criarRepositorioDocumentos({ diretorio, relogio: relogioFixo, pontoFalha: (fase) => {
      if (fase === 'antes_commit') {
        assert.throws(() => repo.salvar(args), { status: 503, codigo: 'documentos_ocupados' });
        throw new Error('liberar trava');
      }
    } });
    try {
      assert.throws(() => escritor.salvar({ ...args, opId: uuid() }), { message: 'liberar trava' });
      assert.deepEqual(repo.salvar(args), { docId, rev: 2 });
    } finally {
      escritor.fechar();
    }
  });

  test('fechar solta o banco e impede operações subsequentes', () => {
    repo.fechar();
    repo.fechar();
    assert.throws(() => repo.criar({ opId: uuid() }));
    repo = null;
  });
});
