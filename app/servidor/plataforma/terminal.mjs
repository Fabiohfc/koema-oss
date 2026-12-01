// Onda 19e · qual mecanismo de terminal o app tem nesta máquina. Com tmux, vale o terminal de sempre (onda2/terminal.mjs, que não muda).
// Sem tmux (Windows, ou Linux sem o pacote), o que existe aqui é o modo LINHA: um shell filho com entrada e saída por pipe. Serve para
// rodar comando e ler a saída; NÃO é um terminal de tela cheia (programa que desenha a tela, como editor ou o Claude Code interativo,
// não funciona nele). Terminal completo sem tmux pede uma dependência nativa (node-pty): proposta como desvio, não instalada.
import { spawn } from 'node:child_process';

export const MODOS = Object.freeze({
  tmux: { id: 'tmux', nome: 'Terminal completo (tmux)', completo: true },
  linha: { id: 'linha', nome: 'Terminal em modo linha', completo: false, limite: 'roda comandos e mostra a saída; programas de tela cheia não funcionam neste modo' },
});

/** → o modo que vale: tmux quando o programa existe, senão linha. `tmux` = caminho achado pela descoberta (ou null). */
export const escolherTerminal = ({ tmux = null } = {}) => (tmux ? { ...MODOS.tmux, programa: tmux } : { ...MODOS.linha });

/** O shell do modo linha em cada sistema. */
export function shellDaPlataforma({ plataforma = process.platform, env = process.env } = {}) {
  if (plataforma === 'win32') return { programa: env.ComSpec || 'cmd.exe', args: ['/Q', '/K'], fimDeLinha: '\r\n' };
  return { programa: env.SHELL && env.SHELL.startsWith('/') ? env.SHELL : '/bin/sh', args: [], fimDeLinha: '\n' };
}

/** Sessão em modo linha. → { enviar(linha), ler() → texto acumulado desde a última leitura, viva(), fechar(), aoSair(fn) }.
 *  `teto` limita o que fica guardado entre leituras (o começo é descartado e a leitura diz quantos bytes saíram). */
export function abrirLinha({ pasta, plataforma = process.platform, env = process.env, teto = 256 << 10, criar = spawn } = {}) {
  const sh = shellDaPlataforma({ plataforma, env });
  const filho = criar(sh.programa, sh.args, { cwd: pasta, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let guardado = '', cortados = 0, vivo = true, codigo = null;
  const ouvintes = [];
  const junta = (d) => { guardado += d; if (guardado.length > teto) { cortados += guardado.length - teto; guardado = guardado.slice(-teto); } };
  filho.stdout.setEncoding('utf8').on('data', junta); filho.stderr.setEncoding('utf8').on('data', junta);
  filho.on('error', (e) => { vivo = false; junta(`\n[o shell não abriu: ${e.message}]\n`); });
  filho.on('exit', (c) => { vivo = false; codigo = c; for (const f of ouvintes) f(c); });
  filho.stdin.on('error', () => {});
  return {
    modo: 'linha', pid: filho.pid,
    enviar(linha) { if (!vivo) return false; filho.stdin.write(String(linha).replace(/[\r\n]+$/, '') + sh.fimDeLinha); return true; },
    ler() { const t = guardado, c = cortados; guardado = ''; cortados = 0; return { texto: t, cortados: c, viva: vivo, codigo }; },
    viva: () => vivo,
    aoSair: (fn) => { ouvintes.push(fn); },
    fechar() { if (vivo) { filho.stdin.end(); filho.kill(); } },
  };
}
