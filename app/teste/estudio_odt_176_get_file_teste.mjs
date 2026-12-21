import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

const projetoId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const quinhentasLinhas = Array.from(
  { length: 500 },
  (_, indice) => `line ${indice + 1}`,
).join('\n');

function fixture(t, conteudo = quinhentasLinhas, extensao = '.txt') {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'od176-get-file-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const raiz = path.join(base, 'projeto');
  fs.mkdirSync(raiz);
  fs.writeFileSync(path.join(raiz, `file${extensao}`), conteudo);
  const estudio = {
    listarProjetos: () => ({ projetos: [{ id: projetoId, nome: 'Active Project' }] }),
    obter: id => ({ projeto: { id }, arquivos: [], fase: 'producao' }),
  };
  const mcp = criarMcpEstudio({
    estudio,
    raizProjetos: () => raiz,
    idleMs: 0,
    obterContextoAtivoAtual: async () => ({ active: false }),
  });
  t.after(() => mcp.fechar());
  return { base, raiz, mcp };
}

function textos(resultado) {
  return resultado.content.map(parte => parte.text);
}

function ultimoTexto(partes) {
  const texto = partes.at(-1);
  assert.notEqual(texto, undefined, 'expected MCP text content');
  return texto;
}

test('OD176 · get_file default args return the full file without a window marker', async t => {
  const { mcp } = fixture(t);
  const resultado = await mcp.chamar('get_file', {
    project: projetoId,
    path: 'file.txt',
  });
  const partes = textos(resultado);
  assert.equal(partes.some(texto => texto.startsWith('[od:file-window')), false);
  const corpo = ultimoTexto(partes);
  assert.equal(corpo.split('\n').length, 500);
  assert.equal(corpo.split('\n')[0], 'line 1');
  assert.equal(corpo.split('\n')[499], 'line 500');
});

test('OD176 · get_file limit caps the slice and stamps totalLines', async t => {
  const { mcp } = fixture(t);
  const resultado = await mcp.chamar('get_file', {
    project: projetoId,
    path: 'file.txt',
    offset: 0,
    limit: 100,
  });
  const partes = textos(resultado);
  const marcador = partes.find(texto => texto.startsWith('[od:file-window'));
  assert.ok(marcador);
  assert.match(marcador, /offset=0/);
  assert.match(marcador, /returnedLines=100/);
  assert.match(marcador, /totalLines=500/);
  assert.match(marcador, /offset=100/);
  const corpo = ultimoTexto(partes);
  assert.equal(corpo.split('\n').length, 100);
  assert.equal(corpo.split('\n')[0], 'line 1');
  assert.equal(corpo.split('\n')[99], 'line 100');
});

test('OD176 · get_file offset returns a mid-file slice and reflects start', async t => {
  const { mcp } = fixture(t);
  const resultado = await mcp.chamar('get_file', {
    project: projetoId,
    path: 'file.txt',
    offset: 200,
    limit: 50,
  });
  const partes = textos(resultado);
  const marcador = partes.find(texto => texto.startsWith('[od:file-window'));
  assert.match(marcador, /offset=200/);
  assert.match(marcador, /returnedLines=50/);
  const corpo = ultimoTexto(partes);
  assert.equal(corpo.split('\n')[0], 'line 201');
  assert.equal(corpo.split('\n')[49], 'line 250');
});

test('OD176 · get_file offset past EOF returns an empty slice and marker', async t => {
  const { mcp } = fixture(t);
  const resultado = await mcp.chamar('get_file', {
    project: projetoId,
    path: 'file.txt',
    offset: 1000,
    limit: 50,
  });
  const partes = textos(resultado);
  const marcador = partes.find(texto => texto.startsWith('[od:file-window'));
  assert.match(marcador, /offset=500/);
  assert.match(marcador, /returnedLines=0/);
  assert.match(marcador, /totalLines=500/);
  assert.doesNotMatch(marcador, /call get_file again/);
  assert.equal(ultimoTexto(partes), '');
});

test('OD176 · get_file returns an error for binary files regardless of window', async t => {
  const { mcp, raiz } = fixture(t, 'binary-bytes', '.png');
  fs.renameSync(path.join(raiz, 'file.png'), path.join(raiz, 'logo.png'));
  const resultado = await mcp.chamar('get_file', {
    project: projetoId,
    path: 'logo.png',
    offset: 0,
    limit: 100,
  });
  assert.equal(resultado.isError, true);
  assert.match(textos(resultado).join('\n'), /binary content is not yet supported/);
});

test('OD176 · get_file defaults project and path from active context', async t => {
  const { raiz, mcp } = fixture(t, '<!doctype html><h1>Active file</h1>', '.html');
  fs.renameSync(path.join(raiz, 'file.html'), path.join(raiz, 'landing.html'));
  mcp.fechar();
  const ativo = criarMcpEstudio({
    estudio: {
      listarProjetos: () => ({ projetos: [{ id: projetoId, nome: 'Active Project' }] }),
      obter: id => ({ projeto: { id }, arquivos: [], fase: 'producao' }),
    },
    raizProjetos: () => raiz,
    idleMs: 0,
    obterContextoAtivoAtual: async () => ({
      active: true,
      projectId: projetoId,
      projectName: 'Active Project',
      fileName: 'landing.html',
      ageMs: 25,
    }),
  });
  t.after(() => ativo.fechar());
  const resultado = await ativo.chamar('get_file', {});
  const partes = textos(resultado);
  assert.match(partes[0], /\[od:active-context project="Active Project" file="landing.html"\]/);
  assert.match(ultimoTexto(partes), /<h1>Active file<\/h1>/);
});

test('OD176 · get_file requires a path when active context is inactive', async t => {
  const { mcp } = fixture(t);
  const resultado = await mcp.chamar('get_file', {});
  assert.equal(resultado.isError, true);
  assert.match(textos(resultado).join('\n'), /OpenDesign has no active project/);
});

test('OD176 · get_file does not stamp active context for explicit project and path', async t => {
  const { raiz, mcp } = fixture(t, '<!doctype html><h1>Explicit file</h1>', '.html');
  fs.renameSync(path.join(raiz, 'file.html'), path.join(raiz, 'explicit.html'));
  const ativo = criarMcpEstudio({
    estudio: {
      listarProjetos: () => ({ projetos: [{ id: projetoId }] }),
      obter: id => ({ projeto: { id }, arquivos: [], fase: 'producao' }),
    },
    raizProjetos: () => raiz,
    idleMs: 0,
    obterContextoAtivoAtual: async () => ({
      active: true,
      projectId: projetoId,
      projectName: 'Active Project',
      fileName: 'landing.html',
    }),
  });
  t.after(() => ativo.fechar());
  mcp.fechar();
  const resultado = await ativo.chamar('get_file', {
    project: projetoId,
    path: 'explicit.html',
  });
  const partes = textos(resultado);
  assert.equal(partes.some(texto => texto.startsWith('[od:active-context')), false);
  assert.match(ultimoTexto(partes), /<h1>Explicit file<\/h1>/);
});
