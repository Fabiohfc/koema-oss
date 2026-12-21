import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od180-write-file-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const projectDir = path.join(dir, 'project-1');
fs.mkdirSync(projectDir);
fs.writeFileSync(path.join(projectDir, 'deck.html'), '<h1>v1</h1>');
const estudio = {
  listarProjetos: () => ({ projetos: [{ id: 'project-1', nome: 'Demo' }] }),
  obter: id => ({
    projeto: { id, nome: 'Demo', kind: 'prototype' },
    arquivos: ['deck.html'],
    fase: 'producao',
    sessao: 'session-1',
  }),
};

function criar(gate, obterContextoAtivoAtual) {
  return criarMcpEstudio({
    estudio,
    raizProjetos: () => projectDir,
    gate,
    obterContextoAtivoAtual,
    idleMs: 0,
  });
}

test('OD180 · write_file pede aprovação para sobrescrever pelo writer do Estúdio', async () => {
  let pedido;
  const mcp = criar(async value => {
    pedido = value;
    return { aprovacao: 'card' };
  });
  const result = await mcp.chamar('write_file', {
    project: 'Demo',
    path: 'deck.html',
    content: '<h1>v2</h1>',
  });

  assert.equal(result.aprovacao, 'card');
  assert.equal(pedido.servidor, 'estudio');
  assert.equal(pedido.ferramenta, 'escrever_arquivo');
  assert.deepEqual(pedido.argumentos, {
    caminho: 'deck.html',
    conteudo: '<h1>v2</h1>',
    shaAnterior: crypto.createHash('sha256').update('<h1>v1</h1>').digest('hex'),
    projeto: 'project-1',
  });
  assert.equal(fs.readFileSync(path.join(projectDir, 'deck.html'), 'utf8'), '<h1>v1</h1>');
});

test.skip(
  'OD180 · base64 — pulado: writer aprovado do Estúdio substitui escrita binária por UTF-8, coberta no caso de texto.',
  async () => {},
);

test('OD180 · write_file usa o projeto ativo e ecoa o contexto', async () => {
  let pedido;
  const mcp = criar(
    async value => {
      pedido = value;
      return { aprovacao: 'card' };
    },
    async () => ({
      active: true,
      projectId: 'project-1',
      projectName: 'Demo',
      fileName: 'deck.html',
      ageMs: 12,
    }),
  );
  const result = await mcp.chamar('write_file', {
    path: 'new.html',
    content: '<!doctype html>',
  });

  assert.equal(pedido.argumentos.projeto, 'project-1');
  assert.equal(pedido.argumentos.shaAnterior, null);
  assert.deepEqual(result.usedActiveContext, {
    projectId: 'project-1',
    projectName: 'Demo',
    fileName: 'deck.html',
    ageMs: 12,
  });
});

test('OD180 · write_file recusa path ou content ausentes sem pedir aprovação', async () => {
  let chamadas = 0;
  const mcp = criar(async () => {
    chamadas += 1;
    return {};
  });
  await assert.rejects(
    mcp.chamar('write_file', { project: 'Demo', content: 'x' }),
    /path is required/,
  );
  await assert.rejects(
    mcp.chamar('write_file', { project: 'Demo', path: 'new.html' }),
    /content is required/,
  );
  assert.equal(chamadas, 0);
});
