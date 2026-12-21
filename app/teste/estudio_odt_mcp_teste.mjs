import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMcpEstudio, protocoloMcpEstudio, iniciarServidorMcpEstudio } from '../servidor/estudio/mcp/index.mjs';
import { executarCLI } from '../servidor/estudio/cli/index.mjs';

test('OD170 · collect_brief cria rascunho local sem exigir gate de escrita', async () => {
  const estudio = { listarProjetos: () => ({ projetos: [] }) };
  const mcp = criarMcpEstudio({ estudio });
  const brief = await mcp.chamar('collect_brief', {
    artifactType: 'website',
    projectTitle: 'Criar um portfólio',
  });
  assert.equal(brief.artifactType, 'website');
  assert.equal(brief.projectTitle, 'Criar um portfólio');
  assert.ok(brief.briefDraftId);
  assert.ok(brief.nonce);
  assert.equal(brief.view, 'brief-form');
  assert.equal(mcp.estado().emVoo, 0);
  mcp.fechar();
});

test('OD170 · collect_brief exige tipo de artefato não vazio', async () => {
  const mcp = criarMcpEstudio({ estudio: { listarProjetos: () => ({ projetos: [] }) } });
  await assert.rejects(mcp.chamar('collect_brief', {}), /artifactType/);
  await assert.rejects(mcp.chamar('collect_brief', { artifactType: '  ' }), /artifactType/);
  mcp.fechar();
});

test('OD171 · brief exige nonce válido e respostas estruturadas', async () => {
  const estudio = { listarProjetos: () => ({ projetos: [] }) };
  const mcp = criarMcpEstudio({ estudio, gate: async () => ({ cartao: 'pendente' }) });
  const brief = await mcp.chamar('collect_brief', { artifactType: 'website' });
  await assert.rejects(mcp.chamar('confirm_brief', {
    briefDraftId: brief.briefDraftId,
    nonce: 'nonce incorreto',
    answers: Object.fromEntries(brief.questionForm.questions.map(question => [
      question.id,
      [question.defaultValue],
    ])),
  }), /nonce/);
  const confirmado = await mcp.chamar('confirm_brief', {
    briefDraftId: brief.briefDraftId,
    nonce: brief.nonce,
    answers: Object.fromEntries(brief.questionForm.questions.map(question => [
      question.id,
      [question.defaultValue],
    ])),
  });
  assert.equal(confirmado.view, 'brief-confirmed');
  mcp.fechar();
});

test('OD176 · caminho por symlink não atravessa a raiz do projeto', async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'odt-mcp-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const projeto = path.join(base, 'projeto');
  const externo = path.join(base, 'externo');
  fs.mkdirSync(projeto);
  fs.mkdirSync(externo);
  fs.writeFileSync(path.join(externo, 'segredo.txt'), 'segredo');
  fs.symlinkSync(externo, path.join(projeto, 'atalho'));
  const estudio = {
    listarProjetos: () => ({ projetos: [{ id: 'p1' }] }),
    obter: id => ({ projeto: { id }, arquivos: [], fase: 'producao' }),
  };
  const mcp = criarMcpEstudio({ estudio, raizProjetos: () => projeto });
  await assert.rejects(
    mcp.chamar('get_file', { id: 'p1', path: 'atalho/segredo.txt' }),
    /fora do projeto/,
  );
  mcp.fechar();
});

test('OD170-OD189 · JSON-RPC expõe schema MCP e erros de protocolo', async () => {
  const estudio = { listarProjetos: () => ({ projetos: [] }) };
  const mcp = criarMcpEstudio({ estudio });
  const rpc = protocoloMcpEstudio(mcp);
  const list = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(list.result.tools.length, 22);
  assert.deepEqual(
    list.result.tools.map(tool => tool.name),
    [
      'collect_brief', 'confirm_brief', 'list_projects', 'get_active_context',
      'get_artifact', 'get_project', 'create_project', 'get_file', 'search_files',
      'list_files', 'create_artifact', 'write_file', 'delete_file', 'start_run',
      'get_run', 'cancel_run', 'list_agents', 'list_skills', 'list_plugins',
      'generate_media', 'get_media_task', 'wait_media_task',
    ],
  );
  assert.deepEqual(list.result.tools.find(tool => tool.name === 'delete_file').inputSchema.required, ['path']);
  assert.equal((await rpc({ jsonrpc: '2.0', id: 2, method: 'missing' })).error.code, -32601);
  mcp.fechar();
});

test('OD191 · CLI chama MCP com transporte HTTP compatível com a instância do Estúdio', async () => {
  const estudio = { listarProjetos: () => ({ projetos: [{ id: 'p-ensaio' }] }) };
  const mcp = criarMcpEstudio({ estudio });
  const rpc = protocoloMcpEstudio(mcp);
  let stdout = '';
  const code = await executarCLI(['mcp', 'list_projects', '{}'], {
    endpoint: 'http://127.0.0.1:34567/mcp',
    fetchImpl: async (_url, init) => {
      const message = JSON.parse(init.body);
      const response = await rpc(message);
      return { ok: true, json: async () => response };
    },
    stdout: { write: value => { stdout += value; } },
  });
  assert.equal(code, 0);
  assert.match(stdout, /p-ensaio/);
  mcp.fechar();
});

test('OD191 · listener de ensaio usa porta livre e substitui socket quando sandbox retorna EPERM', async t => {
  const estudio = { listarProjetos: () => ({ projetos: [] }) };
  const mcp = criarMcpEstudio({ estudio });
  try {
    const server = await iniciarServidorMcpEstudio({ mcp, port: 0 });
    assert.notEqual(server.port, 3030);
    await server.close();
  } catch (error) {
    if (error.code !== 'EPERM') throw error;
    t.skip('recurso de plataforma: listener loopback bloqueado pelo sandbox; protocolo e cliente substitutos são exercitados no teste OD191 anterior');
  } finally {
    mcp.fechar();
  }
});
