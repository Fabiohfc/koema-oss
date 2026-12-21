import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarMcpEstudio, iniciarServidorMcpEstudio } from '../servidor/estudio/mcp/index.mjs';
import { criarEstudio } from '../servidor/estudio/estudio.mjs';

const raiz = path.dirname(fileURLToPath(import.meta.url));
const cli = path.resolve(raiz, '../servidor/estudio/cli/index.mjs');

function chamarCli(endpoint, pedido) {
  return new Promise((resolve, reject) => {
    const processo = spawn(process.execPath, [cli, 'mcp', '--daemon-url', endpoint]);
    let stdout = '';
    let stderr = '';
    processo.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    processo.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    processo.once('error', reject);
    processo.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`CLI MCP saiu ${code}: ${stderr}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim().split('\n').at(-1)));
      } catch (error) {
        reject(error);
      }
    });
    processo.stdin.end(`${JSON.stringify(pedido)}\n`);
  });
}

test('OD170–177 · MCP CLI real chama o runtime local por JSON-RPC', async (t) => {
  const projeto = {
    id: 'p10-projeto-sintetico',
    nome: 'Projeto Sintético P10',
    kind: 'prototype',
    metadata: { kind: 'prototype', entryFile: 'index.html' },
  };
  const estudio = {
    listarProjetos: () => ({ projetos: [projeto] }),
    obter: (id) => ({
      projeto: { ...projeto, id }, arquivos: ['index.html'], fase: 'producao',
    }),
  };
  const mcp = criarMcpEstudio({
    estudio,
    raizProjetos: () => raiz,
    obterContextoAtivoAtual: async () => ({ active: false }),
  });
  const server = await iniciarServidorMcpEstudio({ mcp, port: 0 });
  t.after(async () => {
    await server.close();
    mcp.fechar();
  });

  const listed = await chamarCli(server.endpoint, {
    jsonrpc: '2.0', id: 1, method: 'tools/list',
  });
  const names = listed.result.tools.map((tool) => tool.name);
  for (const name of [
    'collect_brief', 'confirm_brief', 'list_projects', 'get_active_context',
    'get_artifact', 'get_project', 'get_file', 'search_files',
  ]) assert.ok(names.includes(name), `${name} ausente em tools/list`);

  const collected = await chamarCli(server.endpoint, {
    jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: {
      name: 'collect_brief',
      arguments: { artifactType: 'website', projectTitle: 'Projeto Sintético P10' },
    },
  });
  const draft = JSON.parse(collected.result.content[0].text);
  assert.equal(draft.view, 'brief-form');
  assert.equal(draft.projectTitle, 'Projeto Sintético P10');

  const answers = Object.fromEntries(draft.questionForm.questions.map((question) => [
    question.id,
    [question.defaultValue ?? question.options[0].value],
  ]));
  const confirmed = await chamarCli(server.endpoint, {
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: {
      name: 'confirm_brief',
      arguments: {
        briefDraftId: draft.briefDraftId,
        nonce: draft.nonce,
        answers,
      },
    },
  });
  assert.equal(confirmed.result.structuredContent.view, 'brief-confirmed');
  assert.doesNotMatch(confirmed.result.content[0].text, new RegExp(draft.nonce));

  const projects = await chamarCli(server.endpoint, {
    jsonrpc: '2.0', id: 4, method: 'tools/call',
    params: { name: 'list_projects', arguments: {} },
  });
  assert.equal(JSON.parse(projects.result.content[0].text)[0].id, projeto.id);
});

test('OD173 · abrir projeto no runtime nativo atualiza o contexto ativo do MCP', async (t) => {
  const temporario = fs.mkdtempSync(path.join(os.tmpdir(), 'p10-contexto-'));
  t.after(() => fs.rmSync(temporario, { recursive: true, force: true }));
  const estudio = criarEstudio({
    raiz: path.join(temporario, 'estudio'),
    harness: () => ({
      novaSessao: () => ({ sessao: 'sessao-p10' }),
      desde: () => ({ eventos: [] }),
    }),
  });
  const criado = estudio.criarProjeto({
    nome: 'Projeto Sintético P10',
    kind: 'prototype',
  });
  const aberto = await estudio.abrir(criado.id);
  const contexto = estudio.contextoAtivo();
  assert.equal(aberto.projeto.id, criado.id);
  assert.equal(contexto.active, true);
  assert.equal(contexto.projectId, criado.id);
  assert.equal(contexto.projectName, 'Projeto Sintético P10');
  assert.equal(contexto.fileName, null);
});
