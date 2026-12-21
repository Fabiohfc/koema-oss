// OD190 · `od` sem subcomando (inicialização padrão): porta de apps/daemon/src/daemon-startup.ts (OD @ac476788b).
// Infra traduzida: o daemon do OD é o startServer no mesmo processo; o servidor do Estúdio na Koema é a ponte
// servidor/koema-ui.mjs (onde criarEstudio/registrarEstudio já estão ligados), subida como filha do jeito de scripts/iniciar.mjs.
import { spawn as nodeSpawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { abrirNavegador } from './abrir_navegador.mjs';
import { exigirTokenHost } from '../../seguranca/host_auth.mjs';

const PONTE = fileURLToPath(new URL('../../koema-ui.mjs', import.meta.url));

// porta de apps/daemon/src/daemon-startup.ts:31
export const HOST_PADRAO = '127.0.0.1';

// porta de apps/daemon/src/daemon-startup.ts:33
export function normalizarHost(entrada) {
  const host = String(entrada ?? '').trim();
  return host || HOST_PADRAO;
}

// porta de apps/daemon/src/daemon-startup.ts:38
function valorObrigatorio(flag, valor, rotulo) {
  if (valor == null || valor.startsWith('-')) {
    return { ok: false, tipo: 'erro', mensagem: `${flag} requires ${rotulo}` };
  }
  return valor;
}

// porta de apps/daemon/src/daemon-startup.ts:45
export function analisarInicioPadrao(argv, env = process.env) {
  // Sondagem crua de um agente vira ajuda, não licença para subir um segundo servidor sobre a raiz herdada.
  if (argv.length === 0 && env.OD_DAEMON_URL?.trim()
    && (env.OPEN_DESIGN_RUN_ID?.trim() || env.OD_TOOL_TOKEN?.trim())) {
    return { ok: false, tipo: 'ajuda' };
  }
  let port = Number(env.OD_PORT) || 7456;
  let host = normalizarHost(env.OD_BIND_HOST);
  let abrir = true;

  for (let i = 0; i < argv.length; i++) {
    const argumento = argv[i];
    if (argumento == null) continue;
    if (argumento === '-p' || argumento === '--port') {
      const proximo = valorObrigatorio(argumento, argv[++i], 'a port');
      if (typeof proximo !== 'string') return proximo;
      const numero = Number(proximo);
      if (!Number.isInteger(numero) || numero <= 0 || numero > 65535) {
        return { ok: false, tipo: 'erro', mensagem: `invalid port: ${proximo}` };
      }
      port = numero;
    } else if (argumento === '--host') {
      const proximo = valorObrigatorio(argumento, argv[++i], 'an address');
      if (typeof proximo !== 'string') return proximo;
      host = normalizarHost(proximo);
    } else if (argumento === '--no-open') {
      abrir = false;
    } else if (argumento === '-h' || argumento === '--help') {
      return { ok: false, tipo: 'ajuda' };
    } else if (argumento.startsWith('-')) {
      return { ok: false, tipo: 'erro', mensagem: `unknown option: ${argumento}` };
    } else {
      return { ok: false, tipo: 'erro', mensagem: `unknown command: od ${argumento}` };
    }
  }

  return { ok: true, config: { host, abrir, port } };
}

// porta de apps/daemon/src/daemon-startup.ts:88 (closeHttpServer). server.close → SIGTERM na ponte; closeAllConnections no
// prazo → SIGKILL. idleCloseMs não tem equivalente: processo filho não tem conexão ociosa para fechar daqui.
export async function fecharServidor(filho, { closeTimeoutMs = 5_000 } = {}) {
  if (filho.exitCode !== null || filho.signalCode !== null) return;
  await new Promise(resolve => {
    const prazo = setTimeout(() => filho.kill('SIGKILL'), closeTimeoutMs);
    prazo.unref?.();
    filho.once('exit', () => {
      clearTimeout(prazo);
      resolve();
    });
    filho.kill('SIGTERM');
  });
}

function esperarEscuta(filho) {
  return new Promise((resolve, reject) => {
    let lido = '';
    const aoLer = pedaco => {
      lido += pedaco;
      const achado = /Koema em (http:\/\/\S+)/.exec(lido);
      if (!achado) return;
      filho.stdout.off('data', aoLer);
      resolve(achado[1]);
    };
    filho.stdout.on('data', aoLer);
    filho.once('error', reject);
    filho.once('exit', (codigo, sinal) => reject(new Error(`servidor do Estúdio saiu antes de escutar (${sinal || codigo})`)));
  });
}

// porta de apps/daemon/src/daemon-startup.ts:124 (startDaemonRuntime)
export async function iniciarRuntimeEstudio({
  host = HOST_PADRAO,
  port,
  abrir = false,
  logEscuta = false,
  env = process.env,
  spawn = nodeSpawn,
  ponte = PONTE,
  abrirUrl = abrirNavegador,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  exigirTokenHost(host, env);
  const filho = spawn(process.execPath, [ponte], {
    env: { ...env, KOEMA_UI_HOST: host, KOEMA_UI_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  filho.stdout.setEncoding?.('utf8');
  filho.stdout.on('data', pedaco => stdout.write(pedaco));
  filho.stderr.on('data', pedaco => stderr.write(pedaco));
  const url = await esperarEscuta(filho);

  const stop = () => fecharServidor(filho);
  if (logEscuta) stdout.write(`Estúdio em ${url}\n`);
  if (abrir) abrirUrl(url);
  return { url, filho, stop };
}

// porta de apps/daemon/src/daemon-startup.ts:157 (runDaemonCliStartup)
export async function iniciarCLIpadrao(argv, {
  servidor = iniciarRuntimeEstudio,
  env = process.env,
  portaTeste,
  printHelp,
  stderr = process.stderr,
  processo = process,
} = {}) {
  const analisado = analisarInicioPadrao(argv, env);
  if (!analisado.ok) {
    if (analisado.tipo === 'erro') {
      stderr.write(`${analisado.mensagem}\n`);
      printHelp?.();
      return 2;
    }
    printHelp?.();
    return 0;
  }
  const { host, abrir } = analisado.config;
  const port = Number(portaTeste ?? analisado.config.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || port === 3030) {
    throw new Error('informe porta de ensaio entre 1 e 65535 (3030 é reservada)');
  }

  const runtime = await servidor({ host, port, abrir, logEscuta: true });
  let encerrando = false;
  const parar = () => {
    if (encerrando) {
      processo.exit(0);
      return;
    }
    encerrando = true;
    void runtime.stop().finally(() => processo.exit(0));
  };
  processo.on('SIGINT', parar);
  processo.on('SIGTERM', parar);
  // No OD o servidor morre junto com o processo; aqui a ponte é filha, então a queda dela encerra a CLI com o mesmo código.
  runtime.filho?.once('exit', codigo => {
    if (!encerrando) processo.exit(codigo ?? 1);
  });
  return runtime;
}
