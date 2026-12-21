import test, { after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';
import { buscarArquivosProjeto } from '../servidor/estudio/mcp/search-files.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od177-search-'));
const projectRoot = path.join(dir, 'project');
fs.mkdirSync(projectRoot);

const estudio = {
  listarProjetos: () => ({ projetos: [{ id: 'p1', nome: 'Projeto' }] }),
  obter: id => ({ projeto: { id, nome: 'Projeto' }, arquivos: [] }),
};
const mcp = criarMcpEstudio({
  estudio,
  raizProjetos: () => projectRoot,
  idleMs: 0,
});

function gravar(relativo, conteudo) {
  const arquivo = path.join(projectRoot, relativo);
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, conteudo);
  return arquivo;
}

after(() => {
  mcp.fechar();
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  for (const entrada of fs.readdirSync(projectRoot)) {
    fs.rmSync(path.join(projectRoot, entrada), { recursive: true, force: true });
  }
});

describe('OD177 · search_files', () => {
  test('busca substring literal sem diferenciar maiúsculas e retorna linha/snippet', async () => {
    gravar('src/app.ts', 'Primeira linha\nUse A+B[1] aqui\núltima');

    const resultado = await mcp.chamar('search_files', {
      project: 'p1',
      query: 'a+b[1]',
    });

    assert.deepEqual(resultado, {
      query: 'a+b[1]',
      matches: [{ file: 'src/app.ts', line: 2, snippet: 'Use A+B[1] aqui' }],
    });
  });

  test('aplica glob de arquivo e max sem interpretar query como regex', async () => {
    gravar('a/one.ts', 'needle\nneedle');
    gravar('b/two.md', 'needle');

    const resultado = await mcp.chamar('search_files', {
      id: 'p1',
      query: 'needle',
      pattern: '*.md',
      max: 1,
    });

    assert.equal(resultado.matches.length, 1);
    assert.equal(resultado.matches[0].file, 'b/two.md');
    assert.equal(resultado.matches[0].line, 1);
  });

  test('ordena arquivos pela alteração mais recente e retorna lista vazia sem ocorrências', async () => {
    const antigo = gravar('old.txt', 'needle old');
    const recente = gravar('new.txt', 'needle new');
    fs.utimesSync(antigo, new Date(1_000), new Date(1_000));
    fs.utimesSync(recente, new Date(2_000), new Date(2_000));

    const resultado = await mcp.chamar('search_files', {
      id: 'p1',
      query: 'needle',
    });
    const vazio = await mcp.chamar('search_files', {
      id: 'p1',
      query: 'absent',
    });

    assert.deepEqual(resultado.matches.map(match => match.file), ['new.txt', 'old.txt']);
    assert.deepEqual(vazio.matches, []);
  });

  test('ignora arquivo que falha durante a leitura', () => {
    gravar('unreadable.txt', 'needle');
    const resultado = buscarArquivosProjeto({
      root: projectRoot,
      query: 'needle',
      io: { readFileSync: () => { throw new Error('read failure'); } },
    });
    assert.deepEqual(resultado.matches, []);
  });

  test('limita a 200 resultados por padrão e nunca excede 1000', async () => {
    for (let index = 0; index < 1001; index += 1) {
      gravar(`batch/${String(index).padStart(4, '0')}.txt`, 'hit');
    }

    const padrao = await mcp.chamar('search_files', { id: 'p1', query: 'hit' });
    const limitado = await mcp.chamar('search_files', {
      id: 'p1',
      query: 'hit',
      max: 5000,
    });

    assert.equal(padrao.matches.length, 200);
    assert.equal(limitado.matches.length, 1000);
  });

  test('ignora binários, arquivos ocultos, sidecars, dependências e symlinks', async () => {
    gravar('image.png', 'hidden needle');
    gravar('.secret.txt', 'hidden needle');
    gravar('item.artifact.json', 'hidden needle');
    gravar('node_modules/pkg/index.js', 'hidden needle');
    gravar('visible.txt', 'visible needle');
    const exterior = path.join(dir, 'outside.txt');
    fs.writeFileSync(exterior, 'outside needle');
    fs.symlinkSync(exterior, path.join(projectRoot, 'linked.txt'));

    const resultado = await mcp.chamar('search_files', {
      id: 'p1',
      query: 'needle',
    });

    assert.deepEqual(resultado.matches.map(match => match.file), ['visible.txt']);
  });

  test('trunca snippets longos em 220 caracteres e exige query não vazia', async () => {
    gravar('long.txt', `${'x'.repeat(230)}needle`);

    const resultado = await mcp.chamar('search_files', {
      id: 'p1',
      query: 'needle',
    });

    assert.equal(resultado.matches[0].snippet.length, 221);
    await assert.rejects(
      mcp.chamar('search_files', { id: 'p1', query: '' }),
      /query is required \(string\)/,
    );
  });

  test('usa contexto ativo quando project foi omitido e informa a resolução', async () => {
    gravar('active.txt', 'active needle');
    const activeMcp = criarMcpEstudio({
      estudio,
      raizProjetos: () => projectRoot,
      obterContextoAtivoAtual: async () => ({
        active: true,
        projectId: 'p1',
        projectName: 'Projeto',
        fileName: 'active.txt',
        ageMs: 12,
      }),
      idleMs: 0,
    });

    try {
      const resultado = await activeMcp.chamar('search_files', {
        project: '',
        query: 'needle',
      });
      assert.equal(resultado.matches[0].file, 'active.txt');
      assert.equal(resultado.usedActiveContext.projectName, 'Projeto');
    } finally {
      activeMcp.fechar();
    }

    await assert.rejects(
      mcp.chamar('search_files', { query: 'needle' }),
      /no active project/,
    );
  });
});
