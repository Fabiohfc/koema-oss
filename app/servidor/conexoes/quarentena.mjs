import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BWRAP, planoDaCaixa } from '../areia/areia.mjs';

export function protecaoPrograma({ plataforma = process.platform, existe = fs.existsSync, rede = 'sem_rede' } = {}) {
  const isolado = plataforma === 'linux' && existe(BWRAP);
  return { isolado, nota: isolado
    ? `${rede === 'livre' ? 'REDE LIBERADA: qualquer site pode receber dados. Não há filtro por site. Proteção de arquivos ligada' : 'Proteção do sistema ligada: sem internet'}, pasta do programa só para leitura, área temporária própria e sem seus arquivos pessoais.`
    : 'SEM PROTEÇÃO DO SISTEMA: este programa pode ler e alterar seus arquivos e usar a internet com as permissões da sua conta. Casa temporária e ambiente reduzido não impedem isso.' };
}

// Conexão que declara "sessaoGrafica": true (o koema-tela) VÊ e CONTROLA a tela. A caixa abre só o necessário: o D-Bus passa por um filtro
// (xdg-dbus-proxy) que só fala com o compositor, o descanso de tela e a acessibilidade; o PipeWire (captura) e o barramento de acessibilidade;
// e a pasta das travas da tela, para a chave PAUSAR valer dentro e fora da caixa.
export const SESSAO_GRAFICA_AVISO = 'SESSÃO GRÁFICA: este programa VÊ e CONTROLA a sua tela (mouse, teclado e o texto das janelas pela acessibilidade). O D-Bus passa por um filtro que só fala com o compositor, o descanso de tela e a acessibilidade; a captura vem pelo PipeWire; a pasta ~/.koema/tela (chave de pausa) fica gravável.';
const PROXY = '/usr/bin/xdg-dbus-proxy';
const NOMES_TELA = ['org.gnome.Mutter.RemoteDesktop', 'org.gnome.Mutter.ScreenCast', 'org.gnome.Mutter.DisplayConfig', 'org.gnome.Mutter.IdleMonitor', 'org.gnome.ScreenSaver', 'org.a11y.Bus'];
function abrirSessaoGrafica(casa, ambiente, esperarMs = 3000) {
  const endereco = ambiente.DBUS_SESSION_BUS_ADDRESS ?? '', run = ambiente.XDG_RUNTIME_DIR ?? '';
  if (!/^unix:path=/.test(endereco) || !path.isAbsolute(run)) throw new Error('Sessão gráfica: o app não está numa sessão com D-Bus por arquivo e XDG_RUNTIME_DIR.');
  if (!fs.existsSync(PROXY)) throw new Error(`Sessão gráfica: falta ${PROXY} para filtrar o D-Bus.`);
  const sock = path.join(casa, 'bus'), proxy = spawn(PROXY, [endereco, sock, '--filter', ...NOMES_TELA.map((n) => `--talk=${n}`)], { stdio: 'ignore' });
  for (const t0 = Date.now(); !fs.existsSync(sock);) {
    if (Date.now() - t0 > esperarMs || proxy.exitCode != null) { proxy.kill(); throw new Error('Sessão gráfica: o filtro do D-Bus não subiu.'); }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  const travas = path.join(os.homedir(), '.koema', 'tela'), dentro = path.join(casa, '.koema', 'tela');
  fs.mkdirSync(travas, { recursive: true }); fs.mkdirSync(dentro, { recursive: true });
  const argv = ['--setenv', 'DBUS_SESSION_BUS_ADDRESS', `unix:path=${sock}`, '--bind', travas, dentro];
  // shortcut: os soquetes diretos de acessibilidade (at-spi2-*) entram só os que existem ao ligar; app aberto depois cai no barramento e o
  // estado "ativa" pode faltar. Religar a conexão resolve; subir para um filtro do diretório se isso incomodar no uso real.
  const diretos = fs.readdirSync(run).filter((n) => n.startsWith('at-spi2-')).map((n) => path.join(run, n));
  for (const p of [path.join(run, 'pipewire-0'), path.join(run, 'at-spi'), ...diretos]) if (fs.existsSync(p)) argv.push('--bind', p, p);
  return { argv, fechar: () => proxy.kill() };
}

// Reusa a caixa já existente. Só o pacote declarado fica visível para leitura;
// a casa é vazia, a rede é fechada e não há D-Bus/keyring/arquivos do usuário.
export function programaEmQuarentena(pedido, { tmp = os.tmpdir(), ambiente = process.env, rede = 'sem_rede', protecao = protecaoPrograma({ rede }) } = {}) {
  if (!['sem_rede', 'livre'].includes(rede)) throw new Error('Decisão de rede inválida.');
  const ligada = protecao.isolado; // obrigatório quando disponível; nunca cai para fora da caixa se bwrap falhar
  const casa = fs.mkdtempSync(path.join(tmp, 'koema-mcp-'));
  const apagar = () => fs.rmSync(casa, { recursive: true, force: true });
  if (!ligada) return { comando: pedido.comando, args: pedido.args ?? [], cwd: casa, casa, apagar, nota: protecao.nota };
  try {
    const plano = planoDaCaixa({ pastas: [casa], cwd: casa, home: '/home/mcp' });
    const argv = plano.argv, absolutos = [pedido.comando, ...(pedido.args ?? []).filter((p) => /\.(mjs|cjs|js|py|sh)$/.test(p))].filter((p) => path.isAbsolute(p) && fs.existsSync(p));
    argv.push(rede === 'livre' ? '--share-net' : '--unshare-net');
    // O plano limpa o ambiente. Reintroduz somente os nomes aprovados; HOME
    // continua sendo uma casa vazia, montada pela caixa, nunca a casa do dono.
    argv.push('--setenv', 'HOME', casa);
    for (const nome of pedido.variaveis ?? []) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(nome) && typeof ambiente[nome] === 'string'
      && !/^(HOME|PATH|TMPDIR|NODE_OPTIONS|LD_.*|DYLD_.*|DBUS_.*|SSH_.*)$/.test(nome)) argv.push('--setenv', nome, ambiente[nome]);
    for (const p of absolutos) {
      const real = fs.realpathSync(p); if (real.startsWith('/usr/')) continue;
      // Monta o diretório do programa para imports relativos. Segredos não são montados por nome.
      const dir = fs.statSync(real).isDirectory() ? real : path.dirname(real);
      if (dir === os.homedir() || dir === '/' || /\/(\.koema|\.ssh|\.aws|\.claude)(\/|$)/.test(dir)) throw new Error('O programa fica junto de dados privados. Instale-o numa pasta própria de pacote e tente novamente.');
      argv.push('--ro-bind', dir, dir);
    }
    const tela = pedido.sessaoGrafica ? abrirSessaoGrafica(casa, ambiente) : null;
    if (tela) argv.push(...tela.argv);
    return { comando: BWRAP, args: [...argv, '--', pedido.comando, ...(pedido.args ?? [])], cwd: casa, casa, apagar: () => { tela?.fechar(); apagar(); }, nota: protecao.nota };
  } catch (e) { apagar(); throw e; }
}
