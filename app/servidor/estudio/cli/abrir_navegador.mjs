// OD190 · abrir o navegador na inicialização padrão.
// porta de apps/daemon/src/browser/browser-open.ts:1-78 (OD @ac476788b).
import { spawn as nodeSpawn } from 'node:child_process';

// porta de apps/daemon/src/browser/browser-open.ts:19
function citarArgumentoCmd(valor, { force = false } = {}) {
  if (valor.length === 0) return '""';
  if (!force && !/[\s"&<>|^%]/.test(valor)) return valor;
  const escapado = valor.replace(/"/g, '""').replace(/%/g, '"^%"');
  return `"${escapado}"`;
}

// porta de apps/daemon/src/browser/browser-open.ts:26
export function criarInvocacaoNavegador(plataforma, url, env = process.env) {
  if (plataforma === 'win32') {
    const comspec = env.ComSpec || env.COMSPEC || 'cmd.exe';
    // `start` é embutido do cmd.exe; o título vazio impede que a URL vire o título da janela.
    const interno = [
      'start',
      citarArgumentoCmd(''),
      citarArgumentoCmd(url, { force: true }),
    ].join(' ');
    return {
      command: comspec,
      args: ['/d', '/s', '/c', `"${interno}"`],
      options: { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true },
    };
  }

  return {
    command: plataforma === 'darwin' ? 'open' : 'xdg-open',
    args: [url],
    options: { detached: true, stdio: 'ignore' },
  };
}

// porta de apps/daemon/src/browser/browser-open.ts:57
export function abrirNavegador(url, deps = {}) {
  const plataforma = deps.platform ?? process.platform;
  const spawn = deps.spawn ?? nodeSpawn;
  const avisar = deps.warn ?? (mensagem => console.warn(mensagem));
  const invocacao = criarInvocacaoNavegador(plataforma, url, deps.env);

  try {
    const filho = spawn(invocacao.command, invocacao.args, invocacao.options);
    // Abrir o navegador é melhor esforço: sem abridor, o servidor já no ar não pode cair.
    filho.on('error', erro => {
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      avisar(`[koema-estudio] failed to open browser: ${detalhe}`);
    });
    filho.unref();
    return filho;
  } catch (erro) {
    const detalhe = erro instanceof Error ? erro.message : String(erro);
    avisar(`[koema-estudio] failed to open browser: ${detalhe}`);
    return null;
  }
}
