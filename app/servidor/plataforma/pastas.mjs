// Onda 19e · onde o app guarda dados, configuração, cache e registros em cada sistema. Funções puras: recebem a plataforma, o ambiente
// e a casa; nada é lido do disco nem criado aqui. Linux segue XDG; Windows usa %APPDATA% (dados e configuração) e %LOCALAPPDATA% (cache).
// O nome da pasta (`koema-canvas`) é identificador interno e não acompanha o nome visível do app.
import path from 'node:path';

export const NOME_PASTA = 'koema-canvas';

/** → { dados, config, cache, logs } (caminhos absolutos no estilo da plataforma pedida). */
export function pastasDoApp({ plataforma = process.platform, env = process.env, casa } = {}) {
  const p = plataforma === 'win32' ? path.win32 : path.posix;
  const abs = (v) => (typeof v === 'string' && p.isAbsolute(v) ? v : null); // XDG: valor relativo é ignorado (a especificação manda)
  if (plataforma === 'win32') {
    const roaming = abs(env.APPDATA) || p.join(casa, 'AppData', 'Roaming'), local = abs(env.LOCALAPPDATA) || p.join(casa, 'AppData', 'Local');
    const base = p.join(roaming, NOME_PASTA);
    return { dados: base, config: p.join(base, 'config'), cache: p.join(local, NOME_PASTA, 'cache'), logs: p.join(local, NOME_PASTA, 'logs') };
  }
  if (plataforma === 'darwin') {
    const base = p.join(casa, 'Library', 'Application Support', NOME_PASTA);
    return { dados: base, config: p.join(base, 'config'), cache: p.join(casa, 'Library', 'Caches', NOME_PASTA), logs: p.join(casa, 'Library', 'Logs', NOME_PASTA) };
  }
  const dados = p.join(abs(env.XDG_DATA_HOME) || p.join(casa, '.local', 'share'), NOME_PASTA);
  return { dados, config: p.join(abs(env.XDG_CONFIG_HOME) || p.join(casa, '.config'), NOME_PASTA),
    cache: p.join(abs(env.XDG_CACHE_HOME) || p.join(casa, '.cache'), NOME_PASTA), logs: p.join(abs(env.XDG_STATE_HOME) || p.join(casa, '.local', 'state'), NOME_PASTA, 'logs') };
}
