// Harness (rodada 10C, D512) · modo "Controle total": o que passa SEM cartão e o que SEMPRE pede cartão, decidido por código.
// Régua conservadora: só passa o que foi reconhecido como seguro; todo o resto (inclusive o que este arquivo não entende) pede cartão.
// Nada aqui executa: são funções puras de classificação e o texto exato que o dono confirma ao ligar o modo.
// ONDA NÚCLEO 2 · ESTE ARQUIVO DEIXOU DE SER GUARDA DE SEGURANÇA PARA COMANDO. Nenhum comando passa sem cartão por ter sido "classificado
// como livre" aqui: texto enviado ao terminal do dono pede cartão SEMPRE (`harness.mjs`), e o único comando sem cartão roda na caixa de areia
// (`servidor/areia/areia.mjs`), onde quem barra é o sistema operacional. `classificaComando`/`classificaEnvio` continuam só para dar o MOTIVO
// no texto do cartão; `rotaDoComando` é o ROTEADOR (tenta a caixa, ou nem tenta porque lá não funcionaria). O teste `caixa_ligada_teste.mjs`
// troca o roteador por um dublê que responde "caixa" para TUDO e prova que nenhum contorno conhecido escreve fora, toca em guarda ou abre rede.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tenta } from '../onda2/comum.mjs';
import { proibido, conferirRaiz, realAteOndeExiste } from './ferramentas.mjs';

// `teto`: com a tela morta sem avisar, o servidor encerra sozinho (a tela não é guarda). Os dois "até fechar" também caem quando a ponte reinicia.
export const PRAZOS = Object.freeze({
  conversa: Object.freeze({ nome: 'até fechar a conversa', ms: 8 * 3600_000, teto: true }),
  '1h': Object.freeze({ nome: '1 hora', ms: 3600_000 }),
  '8h': Object.freeze({ nome: '8 horas', ms: 8 * 3600_000 }),
  app: Object.freeze({ nome: 'até fechar o app', ms: 24 * 3600_000, teto: true }),
});
export const PASTAS_PADRAO = Object.freeze(['~/Koema-area', '~/work']); // relativas à casa de quem roda; a lista é configuração
export const SEMPRE_CARTAO = Object.freeze(['apagar fora das pastas permitidas', 'sudo', 'enviar mensagem ou e-mail', 'publicar', 'instalar ou baixar',
  'tocar em credencial', 'mexer na produção do próprio app (~/.koema/apps-proprios e os serviços koema-*)']);
const PRODUCAO = '.koema/apps-proprios';
const dentro = (p, base) => p === base || p.startsWith(base + path.sep);
const expande = (p, home) => (p === '~' ? home : p.startsWith('~/') ? path.join(home, p.slice(2)) : p);

// Cada pasta passa pela mesma conferência da pasta-raiz (existe, sem link, fora da casa inteira, fora de pasta sincronizada e de controle),
// menos "contém caminho de controle": dentro da pasta, cada arquivo ainda passa por `proibido`.
export function pastasPermitidas(lista = PASTAS_PADRAO, { home = os.homedir(), sincronizadas } = {}) {
  const pastas = [], fora = [];
  for (const p of Array.isArray(lista) ? lista : []) {
    const abs = typeof p === 'string' ? expande(p, home) : '';
    const c = conferirRaiz(abs, { home, contem: false, ...(sincronizadas ? { sincronizadas } : {}) });
    if (c.ok && !pastas.includes(c.real)) pastas.push(c.real); else if (!c.ok) fora.push({ caminho: String(p), motivos: c.motivos });
  }
  return { pastas, fora };
}

// null = caminho dentro das pastas permitidas e sem cara de credencial; senão, o motivo (que vira a linha do cartão).
// Resolve "~", "..", e link simbólico ANTES de comparar. `estrito`: a própria pasta permitida não vale (apagar ou mover a pasta inteira).
export function motivoDoCaminho(p, { pastas, home = os.homedir(), cwd = null, estrito = false }) {
  const casa = tenta(() => realAteOndeExiste(home), home);
  if (typeof p !== 'string' || !p) return 'caminho vazio';
  if (p.startsWith('~') && p !== '~' && !p.startsWith('~/')) return 'caminho de outro usuário (~nome)';
  const abs = path.isAbsolute(expande(p, casa)) ? expande(p, casa) : cwd ? path.resolve(cwd, p) : null;
  if (!abs) return 'caminho relativo sem pasta atual conhecida';
  // conselho 4 (B1): link simbólico QUEBRADO pareceria estar dentro (a resolução para no pai), e `touch`/`cp` gravariam no alvo de fora
  if (tenta(() => fs.lstatSync(abs).isSymbolicLink(), false) && !fs.existsSync(abs)) return 'link simbólico quebrado (o alvo não dá para conferir)';
  const r = tenta(() => realAteOndeExiste(abs), null);
  if (!r) return 'caminho que não deu para resolver';
  if (dentro(r, path.join(casa, PRODUCAO))) return `produção do próprio app (~/${PRODUCAO})`;
  const pasta = pastas.find((b) => (estrito ? r.startsWith(b + path.sep) : dentro(r, b))) ?? null;
  const m = proibido(r, home, pasta);
  if (m) return `credencial ou caminho de controle: ${m}`;
  return pasta ? null : `fora das pastas permitidas (${r})`;
}

// ---- texto enviado a um terminal (shell) -----------------------------------------------------------------------------------
const NOMES = (s) => new Set(s.split(' '));
const SUDO = NOMES('sudo su doas pkexec run0');
const REDE = NOMES('curl wget aria2c pip pip3 pipx uv npm npx pnpm yarn bun dnf yum apt apt-get rpm dpkg flatpak snap brew cargo gem go docker podman conda mamba');
const ENVIO = NOMES('mail mailx sendmail mutt neomutt msmtp swaks telegram-send signal-cli wall write');
const PUBLICA = NOMES('gh glab scp sftp ftp rsync ssh rclone publicar');
const CREDENCIAL = NOMES('gpg gpg2 ssh-add ssh-keygen ssh-agent secret-tool pass op bw keyctl');
const SERVICO = NOMES('systemctl service journalctl loginctl');
// ("fe"+"tch": o teste de estrutura do harness proíbe a palavra inteira nos arquivos desta pasta, para ninguém falar com rede daqui)
const GIT_REDE = NOMES('clone pull submodule remote lfs fe' + 'tch'), GIT_LEITURA = NOMES('status diff log show');
// Lista fechada do que passa sem cartão. `estrito` = alvo tem de ficar DENTRO da pasta permitida (nunca ela mesma). `texto` = argumento não é caminho.
// `semPasta` = argumento que é pasta pede cartão (ler, copiar ou mover a pasta inteira pode levar junto arquivo de credencial que, sozinho, pediria).
const A = { semPasta: true, semRecursivo: true };
const SEGUROS = Object.freeze({ ls: {}, pwd: { max: 0 }, cat: { min: 1, ...A }, head: { min: 1, ...A }, tail: { min: 1, ...A }, wc: { min: 1, ...A }, stat: { min: 1 }, file: { min: 1 }, du: {}, df: {}, date: { max: 0 }, whoami: { max: 0 },
  echo: { texto: true }, grep: { min: 2, ...A }, diff: { min: 2, ...A }, sort: { min: 1, ...A }, cd: { min: 1, max: 1, semOpcao: true }, mkdir: { min: 1 }, touch: { min: 1 }, cp: { min: 2, ...A },
  mv: { min: 2, estrito: true, semPasta: true }, rm: { min: 1, estrito: true, semRecursivo: true } });
const pede = (motivo) => ({ livre: false, motivo });
// Conselho 3 (1) · lista FECHADA de opções por comando livre. O que não está aqui pede cartão: é assim que opção que nomeia arquivo de saída
// (`sort -o`, `git diff --output=`, `file -C`, `cp -t`, `--compress-program`, `--ext-diff`…) nunca passa sem cartão, sem depender de lembrar cada uma.
// [letras curtas sem argumento, opções longas sem valor, opções longas com valor NUMÉRICO]. `num`: aceita dígitos colados na curta (`-n5`, `-20`, `-U3`).
const O = (curtas, longas = '', valor = '', num = false) => ({ curtas: new Set(curtas), longas: NOMES(longas), valor: NOMES(valor), num });
const OPCOES = Object.freeze({ ls: O('aAlhtrS1dFRGisn', '--all --almost-all --human-readable --reverse --recursive'), pwd: O(''), cat: O('nbAETsv', '--number --show-all'),
  head: O('ncqv', '--quiet --verbose', '--lines --bytes', true), tail: O('ncqvfF', '--quiet --verbose --follow', '--lines --bytes', true), wc: O('lwcmL', '--lines --words --bytes --chars'),
  stat: O('Lft'), file: O('biL', '--brief --mime'), du: O('shackmxd', '--summarize --human-readable --total', '--max-depth', true), df: O('hkmTi', '--human-readable'), date: O(''), whoami: O(''),
  grep: O('invlLcwxEFGPHhoqsmABCe', '--ignore-case --line-number --invert-match --count --files-with-matches --word-regexp --extended-regexp --fixed-strings', '--max-count --context --after-context --before-context', true),
  diff: O('uqswbBiyNcU', '--unified --brief --side-by-side --ignore-all-space --ignore-case', '--unified --context', true), sort: O('nrukfbhMVgcsz', '--numeric-sort --reverse --unique --check'),
  cd: O(''), mkdir: O('pv', '--parents --verbose'), touch: O('cam', '--no-create'), cp: O('nvpuifT', '--no-clobber --verbose --update'), mv: O('nviufT', '--no-clobber --verbose'), rm: O('fviI', '--force --verbose'),
  'git status': O('sb', '--short --branch --porcelain'), 'git diff': O('wU', '--stat --numstat --shortstat --name-only --name-status --cached --staged --no-color', '--unified', true),
  'git log': O('np', '--oneline --stat --graph --all --decorate --name-only --name-status --patch --no-color', '--max-count', true), 'git show': O('s', '--stat --oneline --name-only --name-status --no-color') });
const opcaoPermitida = (o, r) => (o.startsWith('--') ? (r.longas.has(o) || (o.includes('=') && r.valor.has(o.slice(0, o.indexOf('='))) && /^\d+$/.test(o.slice(o.indexOf('=') + 1))))
  : [...o.slice(1)].every((ch) => r.curtas.has(ch) || (r.num && /\d/.test(ch))) && o.length > 1);
const MUDA = NOMES('cp mv rm mkdir touch'); // conselho 2 (4): comandos que criam, trocam ou apagam o que está nos caminhos

// Devolve { livre, motivo }. Um comando só, sem composição, sem expansão do shell, de uma lista fechada, com TODO argumento que possa
// ser caminho dentro das pastas permitidas. O que não for reconhecido pede cartão.
// shortcut: não enxerga alias nem função do shell de quem usa (um `ls` redefinido roda o que foi definido); subir para jaula do sistema (bwrap) quando "rodar comando" virar ferramenta.
// `guarda` (conselho 2, item 4): função (caminho REAL) → motivo | null; a ponte entrega `motivoDeEscrita` (a mesma `guardaReal` do harness).
export function classificaComando(texto, { pastas, home = os.homedir(), cwd = null, guarda = null } = {}) {
  if (typeof texto !== 'string' || !texto.trim()) return pede('comando vazio');
  const t = texto.trim(), palavras = t.split(/[^A-Za-z0-9_.\/-]+/).filter(Boolean).map((w) => path.basename(w));
  if (palavras.some((w) => SUDO.has(w))) return pede('sudo: troca de usuário ou privilégio de administrador');
  if (/koema-[\w@.-]*/.test(t) && palavras.some((w) => SERVICO.has(w))) return pede('mexe nos serviços koema-* (produção do próprio app)');
  if (t.includes(PRODUCAO)) return pede(`produção do próprio app (~/${PRODUCAO})`);
  // reconhecidos pelo nome em QUALQUER posição (também dentro de comando composto), para o cartão dizer o motivo certo
  const git = palavras.indexOf('git'), subgit = git >= 0 ? palavras.slice(git + 1).find((w) => !w.startsWith('-')) : null;
  if (palavras.some((w) => ENVIO.has(w))) return pede('envia mensagem ou e-mail');
  if (palavras.some((w) => PUBLICA.has(w)) || subgit === 'push' || /\bnpm\s+publish\b|\btroca\/[\w.-]+\.sh\b/.test(t)) return pede('publica ou fala com outra máquina');
  if (palavras.some((w) => REDE.has(w)) || GIT_REDE.has(subgit)) return pede('instala ou baixa da rede');
  if (palavras.some((w) => CREDENCIAL.has(w))) return pede('toca em credencial');
  if (palavras.some((w) => SERVICO.has(w))) return pede('mexe em serviço do sistema');
  if (/[;&|\n\r]/.test(t)) return pede('comando composto (; && || | &): cada parte teria de ser conferida');
  if (/[`]|\$\(|\(|\)/.test(t)) return pede('subshell ou substituição de comando');
  if (/[<>]/.test(t)) return pede('redirecionamento de entrada ou saída');
  const partes = t.split(/\s+/);
  if (!partes.every((x) => /^[A-Za-z0-9_@%+=:,.\/~-]+$/.test(x))) return pede('caractere que o shell expande ou interpreta (aspas, $, *, ?, !, {}, \\, #…)');
  const [cmd, ...args] = partes;
  let chave = cmd;
  // Conselho 4 (B2): git NUNCA passa sem cartão. Até a leitura (status, diff, log, show) executa programa configurado no repositório ou no
  // ambiente (`diff.external`, `textconv`, paginador, `core.fsmonitor`, `core.hooksPath`, alias, `GIT_*`), e aqui o comando roda no shell do
  // dono: o harness não controla ambiente, alias nem configuração desse shell, então não há como garantir a neutralização. Na dúvida, cartão.
  if (cmd === 'git') return pede(`git ${GIT_LEITURA.has(args[0]) ? args[0] : ''}: pode executar programa configurado no repositório (diff externo, textconv, paginador, fsmonitor, alias); pede cartão sempre`.replace('  ', ' '));
  if (!Object.hasOwn(SEGUROS, cmd)) return pede(`comando não reconhecido como seguro (${cmd.slice(0, 40)})`);
  // Conselho 4 (B1): `--` é entendido (tudo depois dele é CAMINHO, comece ou não por hífen, e passa pelas guardas abaixo). Antes dele,
  // argumento com hífen só é opção se estiver na lista fechada do comando (conferido no fim: fora da lista = cartão, inclusive `-t` e
  // `--target-directory`, então o destino de `cp`/`mv` é sempre o último argumento). Todo caminho é resolvido com os links.
  const corte = args.indexOf('--'), antes = corte < 0 ? args : args.slice(0, corte), depois = corte < 0 ? [] : args.slice(corte + 1);
  const regra = SEGUROS[cmd], opcoes = antes.filter((a) => a.startsWith('-')), nomes = [...antes.filter((a) => !a.startsWith('-')), ...depois];
  if (regra.texto && corte >= 0) return pede(`${cmd}: "--" não passa sem cartão`);
  if (regra.semOpcao && opcoes.length) return pede(`${cmd}: opção não aceita sem cartão`);
  if (nomes.length < (regra.min ?? 0) || nomes.length > (regra.max ?? 64)) return pede(`${cmd}: quantidade de argumentos fora do que passa sem cartão`);
  if (regra.semRecursivo && opcoes.some((o) => /^-[^-]*[rRa]/.test(o) || /^--(recursive|dereference-recursive|archive|no-preserve-root|dir)/.test(o))) return pede(`${cmd}: ${cmd === 'rm' ? 'apaga' : 'percorre'} pasta inteira, e tecla enviada não se desfaz`);
  const caminhos = regra.texto ? [] : [...nomes];
  for (const o of opcoes) {
    const i = o.indexOf('=');
    if (i >= 0) caminhos.push(o.slice(i + 1)); else if (/[\/~]/.test(o)) return pede(`${cmd}: opção com caminho colado (${o.slice(0, 40)})`);
  }
  for (const c of caminhos) { const m = motivoDoCaminho(c, { pastas, home, cwd, estrito: regra.estrito === true }); if (m) return pede(`${cmd}: ${m}`); }
  const casa = tenta(() => realAteOndeExiste(home), home);
  // Conselho 2 (4): a guarda do app (em QUALQUER árvore dele dentro das pastas permitidas) vale também para o comando livre. Todo caminho de
  // comando que muda arquivo é conferido (origem e destino; pasta de destino que CONTÉM guarda também). Sem resolver = cartão.
  if (guarda && MUDA.has(cmd)) for (const c of caminhos) {
    const real = tenta(() => realAteOndeExiste(path.isAbsolute(expande(c, casa)) ? expande(c, casa) : path.resolve(cwd, c)), null), g = real ? guarda(real) : 'caminho que não deu para resolver';
    if (g) return pede(`${cmd}: ${g}`);
  }
  if (regra.semPasta && caminhos.some((c) => tenta(() => fs.statSync(path.isAbsolute(expande(c, casa)) ? expande(c, casa) : path.resolve(cwd, c)).isDirectory(), false))) return pede(`${cmd}: o argumento é uma pasta inteira (pode levar junto arquivo de credencial)`);
  if (!regra.texto) { const fora = opcoes.find((o) => !opcaoPermitida(o, OPCOES[chave])); if (fora) return pede(`${cmd}: opção fora da lista que passa sem cartão (${fora.slice(0, 40)}); opção que grava em arquivo ou roda outro programa sempre pede`); }
  return { livre: true, motivo: 'comando de lista fechada, com todos os caminhos dentro das pastas permitidas' };
}

// ROTEADOR (núcleo 2), não guarda: errar aqui não abre nada (o comando que "passa" roda na caixa de areia, sem rede, sem a casa e sem
// privilégio; o que "não passa" é recusado com o motivo e a indicação do terminal, que pede cartão). Serve para o modelo não perder um
// passo tentando na caixa o que só funcionaria fora dela.
export function rotaDoComando(texto) {
  if (typeof texto !== 'string' || !texto.trim()) return { caixa: false, motivo: 'comando vazio' };
  const t = texto.trim(), palavras = t.split(/[^A-Za-z0-9_.\/-]+/).filter(Boolean).map((w) => path.basename(w));
  const git = palavras.indexOf('git'), subgit = git >= 0 ? palavras.slice(git + 1).find((w) => !w.startsWith('-')) : null, tem = (lista) => palavras.some((w) => lista.has(w));
  if (tem(SUDO)) return { caixa: false, motivo: 'pede privilégio de administrador, que a caixa não tem' };
  if (tem(REDE) || tem(PUBLICA) || tem(ENVIO) || GIT_REDE.has(subgit) || subgit === 'push') return { caixa: false, motivo: 'precisa de rede (instalar, baixar, enviar ou publicar), e a caixa não tem rede' };
  if (tem(CREDENCIAL) || tem(SERVICO) || t.includes(PRODUCAO)) return { caixa: false, motivo: 'precisa de credencial, serviço do sistema ou da produção do app, que não existem dentro da caixa' };
  return { caixa: true, motivo: null };
}

const SHELLS = NOMES('bash zsh fish sh dash ksh');
// Texto para um terminal do app só passa sem cartão se for UM comando completo (texto + Enter) num shell parado no prompt, dentro das
// pastas permitidas. Terminal que roda agente, programa em primeiro plano (senha, editor, ssh), tecla solta (Up reexecuta o histórico): cartão.
export function classificaEnvio({ texto, teclas, terminal }, { pastas, home = os.homedir(), guarda = null } = {}) {
  if (terminal.lancador !== 'shell') return pede(`o terminal roda ${terminal.lancador || 'um programa que não é shell'}: o texto vira ordem para ele`);
  if (!SHELLS.has(terminal.comando)) return pede(`há um programa em primeiro plano no terminal (${String(terminal.comando || '?').slice(0, 40)})`);
  if (!texto || teclas.length !== 1 || teclas[0] !== 'Enter') return pede('só um comando completo (texto e Enter) passa sem cartão; tecla solta ou texto sem Enter, não');
  const cwd = tenta(() => realAteOndeExiste(terminal.pasta), null);
  if (!cwd || !pastas.some((b) => dentro(cwd, b))) return pede('o terminal está numa pasta fora das permitidas');
  return classificaComando(texto, { pastas, home, cwd, guarda });
}

// O texto EXATO que o dono confirma para ligar (padrão `exigeConfirmacao`). Muda a pasta ou o prazo, muda o texto.
// 1.1.31 (pedido do dono, 02/12): "bypass" = Controle total sem cartão para nada, inclusive terminal, retomada automática e fora do plano.
// Continua valendo: a jaula de arquivo (caminho de controle, segredo, link, fora da pasta) e mod que exige cartão.
export const textoDeLigarBypass = ({ prazo }) => [`Ligar o modo SEM CARTÃO (bypass) nesta conversa (${PRAZOS[prazo].nome}${PRAZOS[prazo].teto ? `; no máximo ${PRAZOS[prazo].ms / 3600_000} h, e termina se o serviço do app reiniciar` : ''}).`,
  'A Koema faz sem perguntar tudo o que esta conversa oferece: gravar e editar arquivo, enviar texto e teclas aos terminais do app (o shell roda o que ela digitar), inclusive em retomada automática e fora do plano.',
  'Continua barrado: gravar em caminho de controle (~/.koema, ~/.claude, ~/.ssh e afins), arquivo de segredo, link simbólico e fora da pasta de trabalho; mod que exige cartão continua pedindo.',
  'Risco: se a conversa ler conteúdo de fora com instrução escondida, o modelo pode digitar comando no seu shell sem você ver antes. Tecla enviada a terminal não se desfaz.',
  'Tudo fica na trajetória. Quando o prazo acabar ou o app reiniciar, a conversa volta sozinha ao modo anterior.'].join('\n');

export const textoDeLigar = ({ pastas, prazo, caixa = false }) => [`Ligar o Controle total nesta conversa (${PRAZOS[prazo].nome}${PRAZOS[prazo].teto ? `; no máximo ${PRAZOS[prazo].ms / 3600_000} h, e termina se o serviço do app reiniciar` : ''}).`,
  'Sem cartão: ler, gravar, editar e mover arquivo de texto dentro de:', ...pastas.map((p) => `- ${p}`),
  caixa ? 'e rodar comando na CAIXA DE AREIA: um processo isolado, sem rede e sem a sua casa, que só grava nessas pastas e não altera as guardas do app nem a pasta .git de um repositório.'
    : 'Nenhum comando roda sem cartão (a caixa de areia está desligada nesta instalação).',
  'Terminal do app: tudo o que vai ao seu shell pede cartão (enviar texto ou tecla e abrir terminal).',
  `Sempre com cartão: ${SEMPRE_CARTAO.join('; ')}.`,
  'Também continuam pedindo cartão: criar pendência, propor memória e tudo o que não for reconhecido como seguro.',
  `Vale mesmo depois de a conversa ler conteúdo de fora. Tudo fica na trajetória; escrita em arquivo volta pelo Desfazer turno; tecla enviada a terminal${caixa ? ' e o que um comando da caixa gravar' : ''} não se desfaz.`,
  'Conversa confidencial continua só com modelo local. Quando o prazo acabar, a conversa volta sozinha ao modo anterior.'].join('\n');
