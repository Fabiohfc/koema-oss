// Rodada 10C (D512 e item C) · a conversa enxerga e opera os terminais ABERTOS PELO APP (prefixo reservado, `kapp-`).
// Sessão de fora (dos outros agentes) não entra aqui: nem lista, nem lê, nem escreve. Tudo por lista de argumentos ao tmux, sem shell.
// Mora fora de servidor/harness de propósito: o harness não executa processo; recebe isto pronto em `efeitos.terminais` (e as leituras em `leitura`).
import { ler as lerSessao, TECLAS, NOME } from './sessao.mjs';
import { recusa, Recusa } from './comum.mjs';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Sistema da máquina para o modelo escolher o comando certo (missão s_668d seq 2478: apt-cache num Fedora). Lido uma vez.
const GERENCIADORES = ['dnf', 'apt', 'pacman', 'zypper', 'apk', 'brew'];
// Conferir instalado é local: `dnf info` como usuário pede a chave de cada repositório (missão s_668d seq 2715).
const CONFERIR = { dnf: 'rpm -q <pacote>', zypper: 'rpm -q <pacote>', apt: 'dpkg -s <pacote>', pacman: 'pacman -Q <pacote>', apk: 'apk info -e <pacote>', brew: 'brew list <pacote>' };
export function sistemaDaMaquina({ io = fs, plataforma = process.platform, caminho = process.env.PATH || '' } = {}) {
  if (plataforma !== 'linux') return { nome: plataforma };
  const nome = (/^PRETTY_NAME="?([^"\n]*)/m.exec((() => { try { return io.readFileSync('/etc/os-release', 'utf8'); } catch { return ''; } })()) || [])[1] || 'Linux';
  const pacotes = GERENCIADORES.find((g) => caminho.split(':').some((d) => { try { return io.statSync(`${d}/${g}`).isFile(); } catch { return false; } }));
  return { nome, ...(pacotes ? { pacotes, conferir_instalado: CONFERIR[pacotes] } : {}) };
}

export const ROTULO = 'aberto por você no app';
// Medido (10C, tmux de verdade): `list-sessions` devolve o painel ativo de CADA sessão. Logo depois de a sessão nascer, a pasta atual ainda
// pode ser a do servidor tmux (o shell não trocou de pasta): nesse instante o envio pede cartão, que é o lado seguro.
const FMT = '#{session_name}\t#{@kapp_lancador}\t#{pane_current_command}\t#{pane_current_path}';

export function criarTerminaisDoApp({ tmux, prefixo = 'kapp-', prepararAbrir = null, raizes = () => [], casa = os.homedir() }) {
  const DO_APP = new RegExp(`^${prefixo}[a-z0-9]{1,24}$`);
  async function listar() {
    return ((await tmux(['list-sessions', '-F', FMT])) || '').split('\n').filter(Boolean).map((l) => l.split('\t')).filter(([n]) => DO_APP.test(n))
      .map(([nome, lancador, comando, pasta]) => ({ nome, rotulo: ROTULO, lancador: lancador || null, comando: comando || null, pasta: pasta || null }));
  }
  const ver = async (nome) => (nome === undefined || nome === '' ? recusa(400, `falta o argumento terminal; os abertos pelo app são: ${(await listar()).map((t) => t.nome).join(', ') || 'nenhum'}`) : null) // missão s_668d seq 2719
    || (typeof nome === 'string' && NOME.test(nome) && DO_APP.test(nome) && (await listar()).find((t) => t.nome === nome)) || recusa(404, 'esse terminal não existe ou não foi aberto pelo app');
  return {
    rotulo: ROTULO, listar, ver,
    async ler(nome) { const t = await ver(nome), r = await lerSessao(t.nome, { tmux, manifesto: () => [t.nome] }); return { ...t, tela: r.tela, visto: r.visto, precisa: r.precisa }; },
    // Mesma régua de `sessao.enviar`: texto de uma linha sem caractere de controle, teclas de lista fechada.
    validar(texto = '', teclas = []) {
      if (typeof texto !== 'string' || texto.length > 2000 || /[\u0000-\u001f\u007f]/.test(texto)) recusa(400, "texto: até 2.000 caracteres, em uma linha (Enter vai como tecla; heredoc não cabe). Para gravar um arquivo de várias linhas, use uma linha só com printf e \\n: printf 'linha 1\\nlinha 2\\n' > arquivo; se passar de 2.000, grave a primeira parte com > e acrescente as outras com >> em chamadas seguintes. gravar_arquivo só serve para .md .txt .csv .json .yaml dentro da pasta de trabalho da Koema."); // missão s_668d seq 2926
      if (!Array.isArray(teclas) || teclas.length > 8 || !teclas.every((k) => TECLAS.has(k))) recusa(400, `teclas permitidas: ${[...TECLAS].join(', ')}`);
      if (!texto && !teclas.length) recusa(400, 'nada a enviar');
      return { texto, teclas };
    },
    // `limpar`: apaga o que estiver digitado na linha antes (C-u), para o comando conferido ser o comando inteiro que roda.
    async enviar(nome, texto, teclas, { limpar = false } = {}) {
      const alvo = `=${(await ver(nome)).nome}:`;
      if (limpar && await tmux(['send-keys', '-t', alvo, 'C-u']) === null) recusa(502, 'o tmux não respondeu');
      if (texto && await tmux(['send-keys', '-t', alvo, '-l', '--', texto]) === null) recusa(502, 'o tmux recusou o texto');
      if (teclas.length && await tmux(['send-keys', '-t', alvo, ...teclas]) === null) recusa(502, 'o tmux recusou as teclas');
    },
    async prepararAbrir(pasta) {
      if (!prepararAbrir) recusa(503, 'esta instância não abre terminal');
      // D994b: `~` vira a casa do dono; recusa de pasta diz quais são liberadas (sem isso o modelo chuta /home/<outro>, /, /tmp).
      const real = typeof pasta === 'string' && (pasta === '~' || pasta.startsWith('~/')) ? path.join(casa, pasta.slice(1)) : pasta;
      try { return await prepararAbrir({ lancador: 'shell', pasta: real }); } catch (e) {
        const lista = e instanceof Recusa && (e.status === 400 || e.status === 403) ? (() => { try { return raizes(); } catch { return []; } })() : [];
        if (!lista.length) throw e;
        throw new Recusa(e.status, `${e.message} · pastas liberadas: ${lista.join(', ')} (use caminho absoluto dentro de uma delas)`, e.extra);
      }
    },
  };
}

// Estado do terminal pela tela + programa em primeiro plano: shell parado com prompt vazio = pronto; com texto depois do prompt = digitado sem rodar.
// Pedido de senha na última linha: o app nunca digita senha (missão s_668d, noite 03/12: sudo dnf esperou senha sem ninguém).
const SENHA = /(^\[sudo\] |^)(password|senha)[^:]*:\s*$/i;
const SHELLS = /^-?(bash|zsh|fish|sh|dash)$/, PROMPT = /^[\w.-]+@[\w.-]+:[^\n]*?[$#] ?/;
export function situacao(r) {
  if (SENHA.test(String((r?.tela || []).findLast((l) => String(l).trim()) || '').trim())) return 'pede_senha';
  if (!SHELLS.test(String(r?.comando || ''))) return 'rodando';
  const linhas = r.tela || [], i = linhas.findLastIndex((l) => PROMPT.test(l));
  if (i < 0) return 'desconhecida';
  const depois = [linhas[i].replace(PROMPT, ''), ...linhas.slice(i + 1)].join('').trim();
  return depois ? 'comando_digitado_sem_rodar' : 'pronto_no_prompt';
}

// Textos fixos do app por situação: o harness os põe FORA do envelope de conteúdo externo (notaSistema).
const NOTAS = Object.freeze({
  comando_digitado_sem_rodar: 'a última linha do prompt tem um comando digitado que NÃO rodou (o shell está parado); para rodar, envie a tecla Enter (terminal_enviar com teclas ["Enter"]); esperar não muda a tela',
  pede_senha: 'o terminal está pedindo uma senha, e o app nunca digita senha. Envie teclas ["C-c"]; depois peça ao dono com perguntar, passando o comando exato para ele rodar (ele digita a senha), ou instale sem sudo numa pasta do usuário (~/.local, pip install --user, tarball)',
  sem_mudar: 'o comando segue rodando mas a tela não muda há mais de 45 s: pode estar esperando uma resposta que não aparece (pergunta [y/N] engolida por | head, paginador, senha). Envie teclas ["C-c"] e rode de novo sem o pipe e em modo não interativo (-y, --assumeno, --non-interactive), ou siga outro caminho; se for mesmo tarefa longa (compilação, download), espere de novo',
  pronto_no_prompt: 'o comando terminou: o que você vai precisar desta saída, anote agora com tarefas.achado (uma linha por fato); o contexto antigo perde as saídas e você não deve rodar isto de novo',
});

// Leituras que entram no registro do harness. A tela de terminal é conteúdo de fora: contamina a sessão e volta em envelope, como toda leitura externa.
// O harness corta toda saída de ferramenta em 3500 caracteres pela FRENTE; na tela do terminal o que vale é o fim (saída do último
// comando). Missão s_668d seq 1507: README longo na tela, a saída do ls/file nova ficava cortada e o modelo relia em laço.
const TETO_TELA = 2400;
const cauda = (t, n) => t.slice(t.indexOf('\n', t.length - n) + 1 || t.length - n);
// Saída do último comando maior que o teto: fica o COMEÇO dela (primeiro erro do compilador) e o fim com o prompt.
// Missão s_668d turnos 56-58: `g++ ... | head -60` perdia o primeiro erro e o modelo regravava o compat.h em laço.
const fimDaTela = (t) => {
  if (t.length <= TETO_TELA) return t;
  const linhas = t.split('\n'), i = linhas.findLastIndex((l, k) => k < linhas.length - 1 && PROMPT.test(l) && l.replace(PROMPT, '').trim());
  const bloco = i < 0 ? '' : linhas.slice(i).join('\n');
  if (i < 0 || bloco.length <= TETO_TELA) return `…(início da tela cortado)\n${i < 0 ? cauda(t, TETO_TELA) : bloco}`;
  const cab = bloco.slice(0, bloco.lastIndexOf('\n', Math.floor(TETO_TELA * 0.6)));
  return `…(início da tela cortado)\n${cab}\n…(meio da saída cortado: para ler tudo, mande a saída para um arquivo e leia por partes com sed -n)\n${cauda(bloco, Math.floor(TETO_TELA * 0.3))}`;
};
// Tela parada com programa rodando: missão s_668d seq 2555, `dnf info | head` esperava [y/N] invisível e o modelo esperou 30 s em laço.
const PARADO_MS = 45_000;
export const leiturasDeTerminal = (t, { agora = Date.now, sistema = sistemaDaMaquina } = {}) => { const vistoEm = new Map(); let sis; const maquina = () => (sis ??= sistema()); return {
  terminal_listar: { descricao: `Lista os terminais abertos pelo dono no app (rótulo: "${ROTULO}"), com o que roda em cada um e a pasta atual.`, parametros: {}, obrigatorios: [],
    roda: async () => ({ terminais: await t.listar(), sistema: maquina() }), resumo: (r) => (r.terminais.length ? `${r.terminais.length} terminal(is) ${ROTULO}: ${r.terminais.map((x) => x.nome).join(', ')}` : `nenhum terminal ${ROTULO}`) },
  terminal_ler: { notaSistema: (r) => NOTAS[r?.situacao] ?? null, descricao: 'Lê a tela de um terminal aberto pelo dono no app. Após terminal_enviar, use esperar_ms para aguardar saída nova e releia se o comando ainda estiver em andamento. Na resposta, diga de qual terminal leu.',
    parametros: { terminal: { type: 'string', description: 'nome do terminal, como veio de terminal_listar' }, esperar_ms: { type: 'integer', minimum: 0, maximum: 30000, description: 'espera até a tela mudar ou este prazo terminar (máximo 30000 ms)' } }, obrigatorios: ['terminal'],
    roda: async (a) => {
      const ms = a?.esperar_ms ?? 0;
      if (!Number.isInteger(ms) || ms < 0 || ms > 30000) recusa(400, 'esperar_ms deve ser inteiro entre 0 e 30000');
      let r = await t.ler(a?.terminal); const inicial = r.visto, fim = Date.now() + ms;
      // Shell parado no prompt não vai mudar a tela sozinho: esperar só gasta o turno (missão 02/12: 23 leituras, várias de 30 s à toa).
      const parado = situacao(r) !== 'rodando'; // pede_senha também: esperar não muda a tela
      while (ms && !parado && Date.now() < fim) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(200, Math.max(0, fim - Date.now()))));
        r = await t.ler(a?.terminal);
        if (r.visto !== inicial) break;
      }
      const antes = vistoEm.get(r.nome);
      if (!antes || antes.visto !== r.visto) vistoEm.set(r.nome, { visto: r.visto, desde: agora() });
      let sit = situacao(r);
      if (sit === 'rodando' && antes && antes.visto === r.visto && agora() - antes.desde >= PARADO_MS) sit = 'sem_mudar';
      return { terminal: r.nome, rotulo: ROTULO, lancador: r.lancador, pasta: r.pasta, espera_tecla: r.precisa, situacao: sit,
        ...(sit === 'comando_digitado_sem_rodar' || sit === 'sem_mudar' || sit === 'pede_senha' ? { aviso: NOTAS[sit] } : {}), sistema: maquina(),
        // Comando terminou: a saída some do contexto na compactação; o lembrete vem na hora em que o modelo decide (missão 02/12: mesmo ls 4 vezes).
        ...(sit === 'pronto_no_prompt' ? { anotar: NOTAS[sit] } : {}),
        tela: fimDaTela(r.tela.join('\n')) };
    },
    resumo: (r) => `lido do terminal ${r.terminal} (${ROTULO})` },
}; };
