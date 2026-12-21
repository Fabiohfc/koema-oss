import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import {
  executarCLI,
  executarMcpStdio,
  instalarHandlersFataisMcp,
} from '../servidor/estudio/cli/index.mjs';

function streams(input = '') {
  let output = '';
  let errors = '';
  return {
    stdin: Readable.from([input]),
    stdout: { write: value => { output += value; } },
    stderr: { write: value => { errors += value; } },
    output: () => output,
    errors: () => errors,
  };
}

test('OD191 · mcp help não abre transporte', async () => {
  const io = streams();
  const code = await executarMcpStdio(['--help'], io);
  assert.equal(code, 0);
  assert.match(io.output(), /Uso: koema-estudio mcp/);
  assert.equal(io.errors(), '');
});

test('OD191 · mcp rejeita flag desconhecida e --daemon-url sem valor', async () => {
  const unknown = streams();
  assert.equal(await executarMcpStdio(['--wat'], unknown), 2);
  assert.match(unknown.errors(), /unknown flag: --wat/);

  const missing = streams();
  assert.equal(await executarMcpStdio(['--daemon-url'], missing), 2);
  assert.match(missing.errors(), /requires a value/);
});

test('OD191 · mcp exige endpoint e recusa protocolo não HTTP', async () => {
  const missing = streams();
  assert.equal(await executarMcpStdio([], { ...missing, env: {} }), 2);
  assert.match(missing.errors(), /KOEMA_ESTUDIO_MCP_URL/);

  const invalid = streams();
  assert.equal(await executarMcpStdio([], {
    ...invalid,
    endpoint: 'stdio://local',
  }), 2);
  assert.match(invalid.errors(), /HTTP ou HTTPS/);
});

test('OD191 · alias od-mcp encaminha initialize e tools/call por JSON-RPC', async () => {
  const io = streams([
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'list_projects', arguments: {} },
    }),
  ].join('\n'));
  const pedidos = [];
  const code = await executarCLI(['od-mcp', '--daemon-url', 'http://127.0.0.1:9000/mcp'], {
    ...io,
    fetchImpl: async (url, init) => {
      pedidos.push({ url: String(url), body: JSON.parse(init.body) });
      return {
        ok: true,
        json: async () => ({
          jsonrpc: '2.0',
          id: pedidos.length,
          result: { content: [{ type: 'text', text: 'ok' }] },
        }),
      };
    },
  });
  assert.equal(code, 0);
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[1].body.method, 'tools/call');
  assert.equal(pedidos[1].body.params.name, 'list_projects');
  assert.equal(JSON.parse(io.output().split('\n')[1]).id, 2);
});

test('OD191 · mcp usa endpoint de ambiente e preserva id e resposta remota', async () => {
  const io = streams('{"jsonrpc":"2.0","id":"abc","method":"tools/list"}\n');
  let destino;
  await executarMcpStdio([], {
    ...io,
    env: { KOEMA_ESTUDIO_MCP_URL: 'https://localhost:9001/mcp' },
    fetchImpl: async url => {
      destino = String(url);
      return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 'abc', result: { tools: [] } }) };
    },
  });
  assert.equal(destino, 'https://localhost:9001/mcp');
  assert.deepEqual(JSON.parse(io.output()), {
    jsonrpc: '2.0',
    id: 'abc',
    result: { tools: [] },
  });
});

test('OD191 · mcp retorna erro de parse e continua lendo', async () => {
  const io = streams('not-json\n{"jsonrpc":"2.0","id":7,"method":"tools/list"}\n');
  await executarMcpStdio([], {
    ...io,
    endpoint: 'http://localhost:9002/mcp',
    fetchImpl: async () => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: 7, result: {} }) }),
  });
  const respostas = io.output().trim().split('\n').map(JSON.parse);
  assert.equal(respostas[0].error.code, -32700);
  assert.equal(respostas[1].id, 7);
});

test('OD191 · mcp não responde notificações e devolve status HTTP como erro JSON-RPC', async () => {
  const io = streams([
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/list' }),
  ].join('\n'));
  let chamadas = 0;
  await executarMcpStdio([], {
    ...io,
    endpoint: 'http://localhost:9003/mcp',
    fetchImpl: async () => {
      chamadas += 1;
      return { ok: false, status: 503 };
    },
  });
  assert.equal(chamadas, 2);
  const resposta = JSON.parse(io.output());
  assert.equal(resposta.id, 8);
  assert.match(resposta.error.message, /MCP HTTP 503/);
});

test('OD191 · handler fatal relata exceção e encerra com status 1', () => {
  const processo = new EventEmitter();
  let diagnostic = '';
  let exitCode;
  const remover = instalarHandlersFataisMcp({
    process: processo,
    writeStderr: value => { diagnostic += value; },
    exit: code => { exitCode = code; },
  });
  processo.emit('uncaughtException', new Error('stdio crashed'));
  remover();
  assert.match(diagnostic, /stdio crashed/);
  assert.equal(exitCode, 1);
});

test('OD191 · handler fatal usa stderr sem contaminar stdout MCP', () => {
  const processo = new EventEmitter();
  let diagnostic = '';
  let protocol = '';
  let exitCode;
  const originalErr = process.stderr.write;
  const originalOut = process.stdout.write;
  process.stderr.write = value => { diagnostic += value; return true; };
  process.stdout.write = value => { protocol += value; return true; };
  const remover = instalarHandlersFataisMcp({
    process: processo,
    exit: code => { exitCode = code; },
  });
  try {
    processo.emit('uncaughtException', new Error('report on stderr'));
  } finally {
    remover();
    process.stderr.write = originalErr;
    process.stdout.write = originalOut;
  }
  assert.match(diagnostic, /report on stderr/);
  assert.equal(protocol, '');
  assert.equal(exitCode, 1);
});

test('OD191 · handler fatal encerra mesmo quando stderr falha', () => {
  const processo = new EventEmitter();
  let exitCode;
  const remover = instalarHandlersFataisMcp({
    process: processo,
    writeStderr: () => { throw new Error('ERR_STREAM_DESTROYED'); },
    exit: code => { exitCode = code; },
  });
  processo.emit('uncaughtException', new Error('stdio crashed'));
  remover();
  assert.equal(exitCode, 1);
});

test('OD191 · handler fatal encerra se o motivo rejeitado não pode virar texto', () => {
  const processo = new EventEmitter();
  let diagnostic = '';
  let exitCode;
  const remover = instalarHandlersFataisMcp({
    process: processo,
    writeStderr: value => { diagnostic += value; },
    exit: code => { exitCode = code; },
  });
  processo.emit('unhandledRejection', {
    toString() { throw new Error('unstringifiable reason'); },
  });
  remover();
  assert.equal(diagnostic, '');
  assert.equal(exitCode, 1);
});

test('OD191 · handler fatal relata rejeição e remove listeners', () => {
  const processo = new EventEmitter();
  const exceptionsBefore = processo.listenerCount('uncaughtException');
  const rejectionsBefore = processo.listenerCount('unhandledRejection');
  let diagnostic = '';
  let exitCode;
  const remover = instalarHandlersFataisMcp({
    process: processo,
    writeStderr: value => { diagnostic += value; },
    exit: code => { exitCode = code; },
  });
  assert.equal(processo.listenerCount('uncaughtException'), exceptionsBefore + 1);
  assert.equal(processo.listenerCount('unhandledRejection'), rejectionsBefore + 1);
  processo.emit('unhandledRejection', 'rejected value');
  remover();
  assert.match(diagnostic, /rejected value/);
  assert.equal(exitCode, 1);
  assert.equal(processo.listenerCount('uncaughtException'), exceptionsBefore);
  assert.equal(processo.listenerCount('unhandledRejection'), rejectionsBefore);
});

test('OD191 · mcp remove handlers se inicialização do transporte falhar', async () => {
  const exceptionsBefore = process.listenerCount('uncaughtException');
  const rejectionsBefore = process.listenerCount('unhandledRejection');
  const stdin = new Proxy({}, {
    get() {
      assert.equal(process.listenerCount('uncaughtException'), exceptionsBefore + 1);
      assert.equal(process.listenerCount('unhandledRejection'), rejectionsBefore + 1);
      throw new Error('transport initialization failed');
    },
  });
  await assert.rejects(executarMcpStdio([], {
    endpoint: 'http://localhost:9004/mcp',
    stdin,
  }), /transport initialization failed/);
  assert.equal(process.listenerCount('uncaughtException'), exceptionsBefore);
  assert.equal(process.listenerCount('unhandledRejection'), rejectionsBefore);
});
