// Porta de apps/daemon/src/cli.ts:4-365 e ~/.koema/bin/{od,od-mcp,od-up}: referências comportamentais.
import http from 'node:http';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';

import { iniciarCLIpadrao } from './inicio_padrao.mjs';
import { acompanharTarefa, executarMediaGenerate } from './media_generate.mjs';
import { executarArtifacts } from './artifacts.mjs';
import { executarDeploy } from './deploy.mjs';
import { executarAutomation } from './automation.mjs';
import { executarMemory } from './memory.mjs';
import { executarBrand } from './brand.mjs';
import { executarFigma } from './figma.mjs';
import { executarTemplates } from './templates.mjs';

const ajuda = 'koema-estudio [mcp|media generate|artifacts|deploy|automation|memory|brand|figma|plugin|templates|research search]';
const semCredencial = new Set(['deploy', 'research search']);

export { executarDeploy } from './deploy.mjs';

// OD190: `koema-estudio` sem subcomando sobe o servidor do Estúdio (cli/inicio_padrao.mjs).
export { analisarInicioPadrao, iniciarCLIpadrao } from './inicio_padrao.mjs';

export async function executarCLI(argv = process.argv.slice(2), {
  chamar,
  servidor,
  credenciais = {},
  stdout = process.stdout,
  stderr = process.stderr,
  stdin,
  portaTeste,
  endpoint,
  fetchImpl,
  approvalPort,
  processo,
} = {}) {
  let args = [...argv], bin = 'koema-estudio';
  if (['od', 'od-mcp', 'od-up'].includes(args[0])) {
    bin = args.shift();
    if (bin === 'od-mcp') args.unshift('mcp');
    if (bin === 'od-up') args = ['server', ...args];
  }
  // porta de apps/daemon/src/cli.ts:1042-1098: sem subcomando (só opções), cai na inicialização padrão.
  if (!args.length || args[0].startsWith('-')) {
    const printHelp = () => stdout.write(`${ajuda}\n`);
    return iniciarCLIpadrao(args, { servidor, portaTeste, processo, stderr, printHelp });
  }
  if (['--help', '-h', 'help'].includes(args[0])) {
    stdout.write(`${ajuda}\n`);
    return 0;
  }
  if (args[0] === 'server') {
    const port = Number(portaTeste ?? args[1]);
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 3030) {
      throw new Error('informe porta de ensaio entre 1024 e 65535 (3030 é reservada)');
    }
    if (!servidor) throw new Error('servidor do Estúdio indisponível');
    const runtime = await servidor({ port });
    stdout.write(`Estúdio em ensaio na porta ${runtime.port}\n`);
    return runtime;
  }
  const subcomando = args[0] === 'media' ? args[1] : args[0] === 'research' ? args[1] : '';
  const comando = subcomando ? `${args[0]} ${subcomando}` : args[0];
  if (args[0] === 'media' && ['help', '--help', '-h'].includes(args[1])) {
    return executarMediaGenerate(args.slice(1), { stdout });
  }
  if (args[0] === 'media' && args[1] === 'scaffold' && args[2]?.startsWith('--')) {
    return executarMediaGenerate(args.slice(1), { stdout });
  }
  if (comando === 'media generate') {
    const endpointMcp = endpoint || process.env.KOEMA_ESTUDIO_MCP_URL;
    const chamarMcp = chamar || (endpointMcp
      ? criarChamadaMcpHttp(endpointMcp, { fetchImpl })
      : null);
    if (!chamarMcp) throw new Error('MCP do Estúdio indisponível; configure KOEMA_ESTUDIO_MCP_URL.');
    return executarMediaGenerate(args.slice(2), {
      chamarMcp,
      stdout,
      stderr,
      env: process.env,
      stdin,
      acompanhar: true,
    });
  }
  if (comando === 'media wait' || comando === 'media status') {
    const endpointMcp = endpoint || process.env.KOEMA_ESTUDIO_MCP_URL;
    const chamarMcp = chamar || (endpointMcp
      ? criarChamadaMcpHttp(endpointMcp, { fetchImpl })
      : null);
    if (!chamarMcp) throw new Error('MCP do Estúdio indisponível; configure KOEMA_ESTUDIO_MCP_URL.');
    const taskId = args[2];
    if (!taskId) throw new Error(`usage: koema-estudio media ${args[1]} <taskId>`);
    const result = comando === 'media status'
      ? await chamarMcp('get_media_task', { taskId })
      : await acompanharTarefa({ taskId }, chamarMcp, { stdout, stderr });
    stdout.write(`${JSON.stringify(result)}\n`);
    return result.status === 'failed' ? 5 : 0;
  }
  if (comando === 'artifacts') {
    const endpointMcp = endpoint || process.env.KOEMA_ESTUDIO_MCP_URL;
    const chamarMcp = chamar || (endpointMcp
      ? criarChamadaMcpHttp(endpointMcp, { fetchImpl })
      : null);
    return executarArtifacts(args.slice(1), {
      chamarMcp,
      stdout,
      stderr,
      criarChamada: url => criarChamadaMcpHttp(url, { fetchImpl }),
    });
  }
  if (comando === 'deploy') {
    return executarDeploy(args.slice(1), {
      chamarMcp: chamar,
      credencial: credenciais.deploy,
      stdout,
      stderr,
    });
  }
  if (comando === 'automation') {
    return executarAutomation(args.slice(1), {
      fetchImpl: fetchImpl || fetch,
      approvalPort,
      endpoint,
      stdout,
      stderr,
      stdin: stdin || process.stdin,
    });
  }
  if (comando === 'memory') {
    return executarMemory(args.slice(1), {
      endpoint: endpoint || process.env.KOEMA_ESTUDIO_API_URL,
      env: process.env,
      fetchImpl: fetchImpl || fetch,
      stdin: stdin || process.stdin,
      stdout,
      stderr,
      approvalPort,
    });
  }
  if (comando === 'brand') {
    return executarBrand(args.slice(1), {
      endpoint: endpoint || process.env.KOEMA_ESTUDIO_API_URL,
      env: process.env,
      fetchImpl: fetchImpl || fetch,
      stdout,
      stderr,
    });
  }
  if (comando === 'figma') {
    return executarFigma(args.slice(1), {
      credencial: credenciais.figma,
      chamarMcp: chamar,
      stdin: stdin || process.stdin,
      stdout,
      stderr,
    });
  }
  if (comando === 'templates') {
    return executarTemplates(args.slice(1), {
      endpoint: endpoint || process.env.KOEMA_ESTUDIO_API_URL,
      env: process.env,
      fetchImpl: fetchImpl || fetch,
      stdout,
      stderr,
    });
  }
  if (comando === 'mcp' && (args.length === 1 || args[1]?.startsWith('-'))) {
    return executarMcpStdio(args.slice(1), {
      endpoint,
      env: process.env,
      stdin: stdin || process.stdin,
      stdout,
      stderr,
      fetchImpl,
    });
  }
  if (semCredencial.has(comando) && !credenciais[comando]) {
    throw new Error(`${comando}: recusado; configure a credencial no cofre da Koema antes de usar.`);
  }
  const endpointMcp = endpoint || process.env.KOEMA_ESTUDIO_MCP_URL;
  const chamarMcp = chamar || (endpointMcp
    ? criarChamadaMcpHttp(endpointMcp, { fetchImpl })
    : null);
  if (!chamarMcp) throw new Error('MCP do Estúdio indisponível; configure KOEMA_ESTUDIO_MCP_URL.');
  const mapa = {
    plugin: 'list_plugins',
    'research search': 'research_search',
    'media generate': 'generate_media',
    deploy: 'deploy',
    figma: 'figma',
  };
  const mcpTool = args[0] === 'mcp' ? args[1] : mapa[comando];
  if (!mcpTool) throw new Error(`subcomando não reconhecido. ${ajuda}`);
  const payload = args[0] === 'mcp' ? JSON.parse(args[2] || '{}') : { id: args[1], query: args.slice(2).join(' '), comando };
  const r = await chamarMcp(mcpTool, payload); stdout.write(`${JSON.stringify(r)}\n`); return 0;
}

// Porta de apps/daemon/src/cli.ts:2689-2723 e apps/daemon/src/mcp.ts:1878-2076.
export async function executarMcpStdio(args = [], {
  ...opcoes
} = {}) {
  const removerHandlers = instalarHandlersFataisMcp();
  try {
    return await executarMcpStdioInterno(args, opcoes);
  } finally {
    removerHandlers();
  }
}

export function instalarHandlersFataisMcp(opcoes = {}) {
  const eventos = opcoes.process || process;
  const escreverErro = opcoes.writeStderr
    ?? (mensagem => process.stderr.write(mensagem));
  const sair = opcoes.exit ?? (codigo => process.exit(codigo));
  let encerrando = false;

  const finalizar = () => {
    try {
      sair(1);
    } catch {
      process.exitCode = 1;
    }
  };
  const encerrarAposFlush = () => {
    if (opcoes.writeStderr || opcoes.exit) {
      finalizar();
      return;
    }
    let timeout;
    const concluir = () => {
      if (timeout) clearTimeout(timeout);
      finalizar();
    };
    try {
      timeout = setTimeout(concluir, 250);
      timeout.unref?.();
      process.stderr.write('', concluir);
    } catch {
      concluir();
    }
  };
  const reportar = (tipo, motivo) => {
    if (encerrando) return;
    encerrando = true;
    try {
      const erro = motivo instanceof Error ? motivo : new Error(String(motivo));
      escreverErro(`[koema-estudio mcp] ${tipo}: ${erro.stack ?? erro.message}\n`);
    } catch {
      // A falha ao registrar não deve impedir a saída com erro.
    } finally {
      encerrarAposFlush();
    }
  };
  const onUncaughtException = erro => reportar('uncaught exception', erro);
  const onUnhandledRejection = motivo => reportar('unhandled rejection', motivo);
  eventos.on('uncaughtException', onUncaughtException);
  eventos.on('unhandledRejection', onUnhandledRejection);
  return () => {
    eventos.off('uncaughtException', onUncaughtException);
    eventos.off('unhandledRejection', onUnhandledRejection);
  };
}

async function executarMcpStdioInterno(args = [], {
  endpoint,
  env = process.env,
  stdin = process.stdin,
  stdout = process.stdout,
  stderr = process.stderr,
  fetchImpl = fetch,
} = {}) {
  let endereco;
  for (let i = 0; i < args.length; i++) {
    const argumento = args[i];
    if (argumento === '--help' || argumento === '-h') {
      stdout.write(`${ajuda}\nUso: koema-estudio mcp [--daemon-url <url>]\n`);
      return 0;
    }
    if (argumento === '--daemon-url') {
      const valor = args[++i];
      if (!valor) {
        stderr.write('flag --daemon-url requires a value\n');
        return 2;
      }
      endereco = valor;
      continue;
    }
    if (argumento.startsWith('--')) {
      stderr.write(`unknown flag: ${argumento}. Use --help for the list of accepted flags.\n`);
      return 2;
    }
  }

  endereco ||= endpoint || env.KOEMA_ESTUDIO_MCP_URL;
  if (!endereco) {
    stderr.write('MCP do Estúdio indisponível; configure KOEMA_ESTUDIO_MCP_URL.\n');
    return 2;
  }
  let url;
  try {
    url = new URL(endereco);
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new TypeError('endpoint MCP deve usar HTTP ou HTTPS');
    }
  } catch (error) {
    stderr.write(`${error.message}\n`);
    return 2;
  }

  const linhas = readline.createInterface({ input: stdin, crlfDelay: Infinity });
  for await (const linha of linhas) {
    if (!linha.trim()) continue;
    let request;
    try {
      request = JSON.parse(linha);
    } catch {
      stdout.write(`${JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'JSON inválido' },
      })}\n`);
      continue;
    }
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(request),
      });
      if (!response.ok) throw new Error(`MCP HTTP ${response.status}`);
      const payload = await response.json();
      if (request.id != null && payload != null) stdout.write(`${JSON.stringify(payload)}\n`);
    } catch (error) {
      if (request.id != null) {
        stdout.write(`${JSON.stringify({
          jsonrpc: '2.0',
          id: request.id,
          error: { code: -32000, message: error.message || 'falha MCP' },
        })}\n`);
      }
    }
  }
  return 0;
}

export function criarChamadaMcpHttp(endpoint, { fetchImpl = fetch } = {}) {
  const url = new URL(endpoint);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new TypeError('endpoint MCP deve usar HTTP ou HTTPS');
  }
  let requestId = 0;
  return async (name, args = {}) => {
    const id = ++requestId;
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      });
    } catch (erroOriginal) {
      if (name !== 'generate_media') throw erroOriginal;
      const erro = new Error('local media dispatcher could not be reached');
      erro.code = 'MEDIA_DISPATCHER_UNREACHABLE';
      throw erro;
    }
    if (!response.ok) throw new Error(`MCP HTTP ${response.status}`);
    const payload = await response.json();
    if (payload.error) throw new Error(payload.error.message || 'falha MCP');
    const result = payload.result;
    if (result?.isError) {
      const message = result.content?.map(item => item.text || '').join('\n');
      let detalhe;
      try { detalhe = JSON.parse(message); } catch { detalhe = null; }
      const erro = detalhe?.error && typeof detalhe.error === 'object'
        ? detalhe.error
        : { message: message || 'ferramenta MCP recusou a chamada' };
      const falha = new Error(erro.message || 'ferramenta MCP recusou a chamada');
      Object.assign(falha, {
        code: erro.code,
        retryable: erro.retryable,
      });
      throw falha;
    }
    const text = result?.content?.find(item => item.type === 'text')?.text;
    if (text === undefined) return result;
    try { return JSON.parse(text); } catch { return text; }
  };
}

export async function iniciarServidorEnsaio({ port, handler = async () => ({ ok: true }) }) {
  if (port === 3030) throw new Error('porta 3030 proibida para ensaio');
  const server = http.createServer(async (req, res) => { try { const value = await handler(req); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); } catch { res.writeHead(500); res.end(); } });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { port: server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) executarCLI().then(code => { if (typeof code === 'number') process.exitCode = code; }).catch(e => { process.stderr.write(`${e.message}\n`); process.exitCode = 2; });
