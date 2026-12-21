import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listarArquivosProjeto } from '../servidor/estudio/mcp/list-files.mjs';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-list-files-'));
const project = path.join(dir, 'project-1');
fs.mkdirSync(project, { recursive: true });

test('OD178 · listFiles inclui o caminho local absoluto de cada arquivo visível', () => {
  const filePath = path.join(project, 'alpha.html');
  fs.writeFileSync(filePath, '<!doctype html>');

  const files = listarArquivosProjeto({ root: project });
  assert.equal(files.length, 1);
  assert.equal(files[0].name, 'alpha.html');
  assert.equal(files[0].path, 'alpha.html');
  assert.equal(files[0].localPath, filePath);
  assert.equal(files[0].type, 'file');
  assert.equal(files[0].size, Buffer.byteLength('<!doctype html>'));
  assert.ok(Number.isFinite(files[0].mtime));
  assert.equal(files[0].kind, 'html');
  assert.equal(files[0].mime, 'text/html; charset=utf-8');
  assert.equal(files[0].artifactKind, 'html');
  assert.deepEqual(Object.keys(files[0]).sort(), [
    'artifactKind', 'artifactManifest', 'kind', 'localPath', 'mime', 'mtime',
    'name', 'path', 'size', 'type',
  ]);
  assert.equal(files[0].artifactManifest.kind, 'html');
  assert.equal(files[0].artifactManifest.entry, 'alpha.html');
});

test('OD178 · listFiles ignora raiz ausente como no OD', () => {
  const arquivos = listarArquivosProjeto({ root: path.join(dir, 'raiz-ausente') });
  assert.deepEqual(arquivos, []);
});

test('OD178 · listFiles propaga erros de leitura diferentes de ENOENT', () => {
  const io = {
    readdirSync() {
      const erro = new Error('permissão negada');
      erro.code = 'EACCES';
      throw erro;
    },
  };
  assert.throws(
    () => listarArquivosProjeto({ root: project, io }),
    { code: 'EACCES', message: 'permissão negada' },
  );
});

test('OD178 · listFiles retorna exatamente um registro por arquivo regular, incluindo subpastas', () => {
  const isolatedProject = path.join(dir, 'nested-project');
  const nestedDir = path.join(isolatedProject, 'catalogo');
  fs.mkdirSync(nestedDir, { recursive: true });
  fs.writeFileSync(path.join(nestedDir, 'menu.txt'), 'coado sintético');

  const files = listarArquivosProjeto({ root: isolatedProject });
  const menu = files.find(file => file.name === 'catalogo/menu.txt');
  assert.ok(menu);
  assert.equal(menu.path, 'catalogo/menu.txt');
  assert.equal(menu.localPath, path.join(nestedDir, 'menu.txt'));
  assert.equal(menu.type, 'file');
  assert.equal(menu.size, Buffer.byteLength('coado sintético'));
});

test('OD178 · list_files respeita since e devolve alterações mais recentes primeiro', () => {
  const oldPath = path.join(project, 'old.txt');
  const newPath = path.join(project, 'new.png');
  fs.writeFileSync(oldPath, 'old');
  fs.writeFileSync(newPath, 'new image');
  const oldTime = new Date(Date.now() - 60_000);
  const newTime = new Date(Date.now() - 1_000);
  const alphaTime = new Date(Date.now() - 120_000);
  fs.utimesSync(path.join(project, 'alpha.html'), alphaTime, alphaTime);
  fs.utimesSync(oldPath, oldTime, oldTime);
  fs.utimesSync(newPath, newTime, newTime);

  const all = listarArquivosProjeto({ root: project });
  assert.equal(all[0].name, 'new.png');
  assert.equal(all[0].kind, 'image');
  assert.equal(all[0].size, 9);
  assert.deepEqual(
    listarArquivosProjeto({ root: project, since: oldTime.getTime() })
      .map(file => file.name),
    ['new.png'],
  );
});

test('OD178 · list_files ignora dotfiles, sidecars, diretórios excluídos e symlinks', async () => {
  fs.writeFileSync(path.join(project, '.hidden.txt'), 'secret');
  fs.writeFileSync(path.join(project, 'alpha.html.artifact.json'), '{"kind":"website"}');
  fs.mkdirSync(path.join(project, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(project, 'node_modules', 'dep.js'), 'ignored');
  const outside = path.join(dir, 'outside.txt');
  fs.writeFileSync(outside, 'outside');
  fs.symlinkSync(outside, path.join(project, 'linked.txt'));

  const files = listarArquivosProjeto({ root: project });
  assert.equal(files.some(file => file.name.startsWith('.')), false);
  assert.equal(files.some(file => file.name.endsWith('.artifact.json')), false);
  assert.equal(files.some(file => file.name.startsWith('node_modules/')), false);
  assert.equal(files.some(file => file.name === 'linked.txt'), false);

  const estudio = {
    listarProjetos: () => ({ projetos: [{ id: 'project-1', nome: 'Projeto' }] }),
    obter: id => ({ projeto: { id, nome: 'Projeto' }, arquivos: [], fase: '', sessao: '' }),
  };
  const mcp = criarMcpEstudio({ estudio, raizProjetos: () => project });
  try {
    await assert.rejects(
      mcp.chamar('list_files', {}),
      /no active project/,
    );
  } finally {
    mcp.fechar();
  }
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
