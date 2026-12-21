// Terminal embutido (acréscimo do Fábio à D484, item "responder agente e terminal vivo").
// Cada terminal é uma sessão tmux própria com prefixo reservado (`kapp-`): sobrevive a fechar a janela, e o app só encerra o que criou.
// O que roda vem de um catálogo fixo (id + pasta); nenhum comando, argumento ou variável de ambiente vem do cliente.
// Canal ao vivo: WebSocket → `tmux -C attach` (modo controle). Não precisa de pseudo-terminal nem de dependência nativa:
// a saída chega como `%output`, as teclas vão por `send-keys -H` (bytes em hexa) e o tamanho por `refresh-client -C`.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { HOME, recusa, exigeConfirmacao, roda, tenta } from './comum.mjs';
import { permitidas, NOME } from './sessao.mjs';

export const CAMINHO_WS = '/api/k/o2/terminal/ws';
const BIN = path.join(HOME, '.local/bin');
const shell = () => { const s = process.env.SHELL || '/bin/bash'; return tenta(() => fs.readFileSync('/etc/shells', 'utf8'), '/bin/bash').split('\n').includes(s) ? s : '/bin/bash'; };
// Lista fechada. `hermes-acp` fica de fora de propósito: é servidor de protocolo, não tela.
export const LANCADORES = [
  { id: 'shell', nome: `Shell (${path.basename(shell())})`, bin: shell() },
  ...[['claude', 'Claude Code'], ['claude-8', 'Claude Code · claude-8'], ['claude-astra', 'Claude Code · astra'], ['claude-local', 'Claude Code · modelo local'], ['claude-p', 'Claude Code · claude-p'],
    ['codex', 'Codex'], ['codex-p', 'Codex · codex-p'], ['opencode', 'opencode'], ['opencode-p', 'opencode · opencode-p'], ['hermes', 'Hermes'], ['hermes-agent', 'Hermes · agent'],
    ['gemini', 'Gemini'], ['dsh', 'DeepSeek harness'],
    // 24/11: contas já configuradas nesta máquina (inventário do dia); cada lançador traz a própria configuração.
    ['claudep', 'Claude Code · pessoal (claudep)'], ['codex-kotas', 'Codex · kotas'], ['koema-gemini', 'Gemini · Antigravity (koema-gemini)'], ['kimi', 'Kimi']].map(([id, nome]) => ({ id, nome, bin: path.join(BIN, id) })),
];
// Frase inicial: lista FECHADA do servidor. O cliente manda só o id; o texto nunca vem do pedido. Vira UM argumento do lançador (sem shell).
export const FRASES = Object.freeze({
  predador: Object.freeze({ texto: 'Leia o arquivo BRIEFING.md desta pasta e siga-o com a skill koema-predador.', lancadores: /^claude(-|$)/, exige: 'BRIEFING.md' }),
  // D903: lançador Codex (sem ganchos nem skills): o BRIEFING.md traz o caminho do SKILL.md e o contrato da sessão. Só o lançador codex exato (nuvem).
  predador_codex: Object.freeze({ texto: 'Leia o arquivo BRIEFING.md desta pasta e siga-o; ele diz onde está a skill koema-predador e o contrato da sessão.', lancadores: /^codex$/, exige: 'BRIEFING.md' }),
});
const instalado = (bin) => tenta(() => { fs.accessSync(bin, fs.constants.X_OK); return fs.statSync(bin).isFile(); }, false);
const raizesPadrao = () => (process.env.KOEMA_UI_RAIZES_TERMINAL || HOME).split(path.delimiter).filter(Boolean).map((r) => tenta(() => fs.realpathSync(r), null)).filter(Boolean);
const tmuxReal = async (args) => { const r = await roda('tmux', args, { timeout: 5000 }); return r.ok ? r.saida : null; };

// --- WebSocket mínimo (RFC 6455): só texto, sem fragmentação, quadro do cliente até 64 KiB.
const quadro = (dado, op = 1) => { const b = Buffer.from(dado), n = b.length; return Buffer.concat([n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); return h; })(), b]); };
export function lerQuadros(buf) { // → { quadros: [{ op, dado }], resto } ou null se o cliente quebrou o protocolo
  const quadros = [];
  for (;;) {
    if (buf.length < 2) break;
    let n = buf[1] & 127, p = 2;
    if (!(buf[0] & 0x80) || !(buf[1] & 0x80)) return null; // fragmentado ou sem máscara
    if (n === 126) { if (buf.length < 4) break; n = buf.readUInt16BE(2); p = 4; } else if (n === 127) return null;
    if (buf.length < p + 4 + n) break;
    const m = buf.subarray(p, p + 4), dado = Buffer.from(buf.subarray(p + 4, p + 4 + n));
    for (let i = 0; i < n; i++) dado[i] ^= m[i & 3];
    quadros.push({ op: buf[0] & 15, dado }); buf = buf.subarray(p + 4 + n);
  }
  return { quadros, resto: buf };
}
// `%output` escapa em octal (\ooo) tudo abaixo de espaço e a própria barra; o resto são os bytes crus do programa.
export function desescapa(buf) {
  const s = Buffer.alloc(buf.length); let j = 0;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0x5c && i + 3 < buf.length && [1, 2, 3].every((k) => buf[i + k] >= 0x30 && buf[i + k] <= 0x37)) { s[j++] = parseInt(buf.toString('latin1', i + 1, i + 4), 8); i += 3; } else s[j++] = buf[i];
  }
  return s.subarray(0, j);
}

export const FRASE_EMPURRAR = 'Siga do ponto em que parou; se depende de mim, registre no painel'; /* D645: texto da D645 com "de mim" no lugar do nome do dono (o código do time não leva o nome) */
// D680 · 2º e 3º degraus do D626. Injetável (nunca chama o koema-sessao de verdade em teste): recebe o nome da frente
// e o caminho do arquivo de ordem já escrito em disco; o padrão é o mesmo comando que a sessão principal roda à mão.
const lancarFrentePadrao = (nome, caminhoOrdem) => { spawn('koema-sessao', [nome, caminhoOrdem], { detached: true, stdio: 'ignore' }).unref(); };
export function criarTerminal({ token, hosts, registro = () => {}, prefixo = 'kapp-', raizes = raizesPadrao(), maxSessoes = 6, maxCanais = 12, lancadores = LANCADORES,
  tmux = tmuxReal, estrangeiras = () => permitidas(), agora = Date.now, frentes = null, lancarFrente = lancarFrentePadrao,
  frentesDir = process.env.KOEMA_UI_FRENTES_DIR || path.join(HOME, 'work/terminais') } = {}) {
  // D626: `frentes` = { socket } do servidor tmux onde as frentes da Koema rodam (koema-sessao). O app as lista e anexa SÓ EM LEITURA:
  // escrever na sessão de controle de outra frente é decisão à parte. `frentes.tmux` existe só para teste.
  const tmuxF = frentes ? (frentes.tmux || ((args) => tmuxReal(['-S', frentes.socket, ...args]))) : null;
  const DO_APP = new RegExp(`^${prefixo}[a-z0-9]{1,24}$`);
  const bilhetes = new Map(); let canais = 0;
  // Passe da sessão: nasce numa confirmação forte (abrir, ou o primeiro anexar em escrita) e volta só na resposta dela. A janela guarda
  // em memória e apresenta nos anexos seguintes da MESMA sessão (assumir, dividir, tela cheia), que então não repetem o cartão.
  // Quem só tem o token de sessão nunca recebe o passe, então continua sem conseguir digitar (B5 da auditoria 13).
  const passes = new Map();
  const passeDe = (nome) => { if (!passes.has(nome)) passes.set(nome, crypto.randomBytes(24).toString('hex')); return passes.get(nome); };
  const temPasse = (nome, p) => { const g = passes.get(nome); return typeof p === 'string' && Boolean(g) && p.length === g.length && crypto.timingSafeEqual(Buffer.from(p), Buffer.from(g)); };
  const nota = (extra) => tenta(() => registro({ em: new Date(agora()).toISOString(), quem: 'tela local (token da sessão)', ...extra }));
  const FMT = '#{session_name}\t#{session_created}\t#{session_attached}\t#{@kapp_lancador}\t#{@kapp_pasta}';
  async function sessoes() {
    const linhas = ((await tmux(['list-sessions', '-F', FMT])) || '').split('\n').filter(Boolean).map((l) => l.split('\t'));
    const fora = new Set(await estrangeiras());
    const daqui = linhas.filter(([n]) => DO_APP.test(n) || fora.has(n)).map(([nome, criada, anexada, lanc, pasta]) => ({ nome, do_app: DO_APP.test(nome), lancador: lanc || null, pasta: pasta || null, criada: Number(criada) * 1000 || null, anexada: anexada !== '0' }));
    if (!tmuxF) return daqui;
    const nomes = new Set(daqui.map((s) => s.nome));
    const deFrentes = ((await tmuxF(['list-sessions', '-F', '#{session_name}\t#{session_created}\t#{session_attached}\t#{pane_current_path}'])) || '').split('\n').filter(Boolean)
      .map((l) => l.split('\t')).filter(([n]) => NOME.test(n) && !nomes.has(n))
      .map(([nome, criada, anexada, pasta]) => ({ nome, do_app: false, frente: true, lancador: null, pasta: pasta || null, criada: Number(criada) * 1000 || null, anexada: anexada !== '0' }));
    return [...daqui, ...deFrentes];
  }
  const acha = async (nome) => (typeof nome === 'string' && NOME.test(nome) && (await sessoes()).find((s) => s.nome === nome)) || recusa(404, 'sessão não existe ou está fora da lista do app');
  async function prepararAbrir(corpo) {
    const lancador = lancadores.find(item => item.id === corpo.lancador) || recusa(400, 'lançador fora do catálogo');
    const caminhoPedido = corpo.pasta;
    const pasta = typeof caminhoPedido === 'string' && !caminhoPedido.includes('\0') && path.isAbsolute(caminhoPedido) ? tenta(() => fs.realpathSync(caminhoPedido), null) : null;
    const conferir = async () => {
      if (!instalado(lancador.bin)) recusa(409, `${lancador.nome} não está instalado nesta máquina`);
      if (!pasta || tenta(() => fs.realpathSync(caminhoPedido), null) !== pasta || !tenta(() => fs.statSync(pasta).isDirectory(), false)) recusa(400, 'pasta inválida, alterada ou inexistente');
      if (!raizes.some(raiz => pasta === raiz || pasta.startsWith(raiz + path.sep))) recusa(403, 'pasta fora das raízes liberadas para o terminal');
      if ((await sessoes()).filter(sessao => sessao.do_app).length >= maxSessoes) recusa(409, `limite de ${maxSessoes} terminais do app; encerre um antes`);
    };
    await conferir();
    const f = corpo.frase == null ? null : (typeof corpo.frase === 'string' && Object.hasOwn(FRASES, corpo.frase) ? FRASES[corpo.frase] : recusa(400, 'frase inicial fora da lista do servidor'));
    if (f && !f.lancadores.test(lancador.id)) recusa(400, 'essa frase inicial não vale para este lançador');
    if (f && !tenta(() => fs.lstatSync(path.join(pasta, f.exige)).isFile(), false)) recusa(409, `falta o ${f.exige} nesta pasta: gere o briefing antes de abrir`);
    const resumo = `Abrir um terminal com ${lancador.nome} (${lancador.bin}) na pasta ${pasta}${f ? `, já com a frase inicial fixa: "${f.texto}"` : ''}. Ele roda com os seus poderes nesta máquina.`;
    let usado = false;
    return Object.freeze({ resumo, pasta, executar: async () => {
      if (usado) recusa(409, 'esta abertura de terminal já foi executada');
      usado = true;
      await conferir();
      const nome = prefixo + crypto.randomBytes(4).toString('hex');
      const envCli = [];
      for (const chave of ['KOEMA_ESTUDIO_SESSION_FILE', 'KOEMA_ESTUDIO_URL']) {
        if (process.env[chave]) envCli.push('-e', `${chave}=${process.env[chave]}`);
      }
      const comando = ['new-session', ...envCli, '-d', '-s', nome, '-x', '120', '-y', '32', '-c', pasta,
        '--', '/usr/bin/env', lancador.bin, ...(f ? [f.texto] : [])];
      if (await tmux(comando) === null) recusa(502, 'o tmux não criou a sessão');
      await tmux(['set-option', '-t', `=${nome}:`, '@kapp_lancador', lancador.id]);
      await tmux(['set-option', '-t', `=${nome}:`, '@kapp_pasta', pasta]);
      return { feito: resumo, sessao: nome, passe: passeDe(nome), desfazer: { rota: '/api/k/o2/terminal/encerrar', corpo: { sessao: nome } } };
    } });
  }

  const api = {
    catalogo: () => ({ lancadores: lancadores.map((l) => ({ id: l.id, nome: l.nome, comando: l.bin, instalado: instalado(l.bin) })), raizes, limite: maxSessoes }),
    sessoes,
    prepararAbrir,
    async abrir(corpo) {
      const preparo = await prepararAbrir(corpo);
      exigeConfirmacao(corpo, preparo.resumo);
      return preparo.executar();
    },
    // Só encerra o que o app criou (prefixo reservado). Sessão de fora nunca.
    async encerrar(corpo) {
      if (typeof corpo.sessao !== 'string' || !DO_APP.test(corpo.sessao)) recusa(403, 'o app só encerra os terminais que ele abriu');
      const s = await acha(corpo.sessao);
      const resumo = `Encerrar o terminal ${s.nome}${s.lancador ? ` (${s.lancador})` : ''}: o que estiver rodando nele para.`;
      exigeConfirmacao(corpo, resumo);
      if (await tmux(['kill-session', '-t', `=${s.nome}`]) === null) recusa(502, 'o tmux não encerrou a sessão');
      passes.delete(s.nome);
      return { feito: resumo, nota: 'não há como desfazer' };
    },
    // D645 (aprovada 18/11) · "Empurrar": manda à sessão de uma FRENTE (servidor tmux do koema-sessao) uma frase FIXA e Enter, com cartão.
    // Só frente, só a frase fixa (a tela não escolhe o texto), e nunca em terminal do app nem em sessão de fora.
    async empurrar(corpo) {
      if (!tmuxF) recusa(503, 'esta instância não vê as frentes');
      const s = await acha(corpo.sessao);
      if (!s.frente) recusa(403, 'só frente da Koema pode ser empurrada');
      const resumo = `Empurrar a frente ${s.nome}: escrever na sessão dela "${FRASE_EMPURRAR}" e apertar Enter.`;
      exigeConfirmacao(corpo, resumo);
      if (await tmuxF(['send-keys', '-t', `=${s.nome}:`, '-l', FRASE_EMPURRAR]) === null) recusa(502, 'o tmux não aceitou o texto');
      if (await tmuxF(['send-keys', '-t', `=${s.nome}:`, 'Enter']) === null) recusa(502, 'o tmux não aceitou o Enter');
      nota({ acao: 'empurrar', sessao: s.nome });
      return { feito: resumo, nota: 'não há como desfazer: a frase já foi para a sessão' };
    },
    // D680 (aprovada 19/11) · 3º degrau do D626, "escrever numa frente": como empurrar, mas com o texto que a pessoa
    // escreveu (não a frase fixa). Mesma trava: só frente, uma linha (sem quebra), teto de tamanho, cartão com o
    // texto exato que vai. `--` antes do texto: não deixa um texto começando com "-" virar opção do tmux.
    async escrever(corpo) {
      if (!tmuxF) recusa(503, 'esta instância não vê as frentes');
      const s = await acha(corpo.sessao);
      if (!s.frente) recusa(403, 'só frente da Koema pode receber texto pela Sala');
      const texto = typeof corpo.texto === 'string' ? corpo.texto : '';
      if (!texto.trim() || texto.length > 2000 || /[\x00-\x1f\x7f]/.test(texto)) recusa(400, 'texto: até 2.000 caracteres, numa linha só (sem quebra de linha nem caractere de controle)');
      const resumo = `Escrever na frente ${s.nome}: "${texto}" e apertar Enter.`;
      exigeConfirmacao(corpo, resumo);
      if (await tmuxF(['send-keys', '-t', `=${s.nome}:`, '-l', '--', texto]) === null) recusa(502, 'o tmux não aceitou o texto');
      if (await tmuxF(['send-keys', '-t', `=${s.nome}:`, 'Enter']) === null) recusa(502, 'o tmux não aceitou o Enter');
      nota({ acao: 'escrever', sessao: s.nome, tamanho: texto.length });
      return { feito: resumo, nota: 'não há como desfazer: o texto já foi para a sessão' };
    },
    // D773 (aprovada 26/11) · "Enviar a todos" da Sala: o mesmo `escrever`, em TODAS as frentes de uma vez. O alvo é decidido
    // aqui (nunca pelo cliente) e entra no resumo do cartão: se a lista mudar entre o cartão e o envio, a confirmação não bate (409).
    async escreverTodas(corpo) {
      if (!tmuxF) recusa(503, 'esta instância não vê as frentes');
      const texto = typeof corpo.texto === 'string' ? corpo.texto : '';
      if (!texto.trim() || texto.length > 2000 || /[\x00-\x1f\x7f]/.test(texto)) recusa(400, 'texto: até 2.000 caracteres, numa linha só (sem quebra de linha nem caractere de controle)');
      const alvos = (await sessoes()).filter((s) => s.frente).map((s) => s.nome);
      if (!alvos.length) recusa(409, 'nenhum terminal do koema-aba para receber');
      const resumo = `Enviar a todos os terminais do koema-aba (${alvos.length}): ${alvos.join(', ')}.\nEm cada um: escrever "${texto}" e apertar Enter.`;
      exigeConfirmacao(corpo, resumo);
      const enviados = [], falhas = [];
      for (const nome of alvos) {
        if (await tmuxF(['send-keys', '-t', `=${nome}:`, '-l', '--', texto]) === null) { falhas.push({ sessao: nome, erro: 'o tmux não aceitou o texto' }); continue; }
        if (await tmuxF(['send-keys', '-t', `=${nome}:`, 'Enter']) === null) { falhas.push({ sessao: nome, erro: 'o tmux não aceitou o Enter' }); continue; }
        enviados.push(nome);
      }
      nota({ acao: 'escrever-todas', sessoes: enviados, falhas: falhas.length, tamanho: texto.length });
      if (!enviados.length) recusa(502, 'nenhum terminal aceitou o texto', { falhas });
      return { feito: resumo, enviados, falhas, nota: 'não há como desfazer: o texto já foi para as sessões' };
    },
    // D680 · 2º degrau do D626, "despachar frente pela conversa": abre uma frente NOVA com uma ordem escrita pela
    // pessoa — o mesmo que a sessão principal faz à mão no terminal (`koema-sessao <nome> <arquivo-de-ordem.md>`).
    // Pasta e modelo ficam fixos (casa do dono, sonnet, dentro de lancarFrente): menos escolha na tela, menos
    // superfície de erro. A ordem vira um arquivo em `work/terminais/frentes_<data>/<nome>.md`, igual ao que a
    // sessão principal escreve à mão — é essa convenção que a Sala já lê (servidor/sala/sala.mjs#assuntoDaFrente).
    async despachar(corpo) {
      if (!frentes) recusa(503, 'esta instância não despacha frentes');
      if (typeof corpo.nome !== 'string' || !NOME.test(corpo.nome)) recusa(400, 'nome de frente inválido (letras, números, _.- ; até 64 caracteres)');
      if ((await sessoes()).some((s) => s.nome === corpo.nome)) recusa(409, `já existe uma sessão chamada "${corpo.nome}"`);
      const ordem = typeof corpo.ordem === 'string' ? corpo.ordem : '';
      if (!ordem.trim() || ordem.length > 20000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(ordem)) recusa(400, 'ordem: texto de até 20.000 caracteres (quebra de linha vale; outro caractere de controle, não)');
      const resumo = `Despachar a frente ${corpo.nome}: abrir uma sessão nova com a ordem escrita abaixo.\n\n${ordem}`;
      exigeConfirmacao(corpo, resumo);
      const dataHoje = new Date(agora()), p2 = (n) => String(n).padStart(2, '0');
      const pastaFrentes = path.join(frentesDir, `frentes_${dataHoje.getFullYear()}-${p2(dataHoje.getMonth() + 1)}-${p2(dataHoje.getDate())}`);
      fs.mkdirSync(pastaFrentes, { recursive: true, mode: 0o700 });
      const caminhoOrdem = path.join(pastaFrentes, `${corpo.nome}.md`);
      if (fs.existsSync(caminhoOrdem)) recusa(409, `já existe uma ordem escrita em ${caminhoOrdem}`);
      fs.writeFileSync(caminhoOrdem, `# Frente: ${corpo.nome} (sessão aberta em ${dataHoje.toLocaleString('pt-BR')} pela Sala do app)\n\n${ordem}\n`, { mode: 0o600 });
      lancarFrente(corpo.nome, caminhoOrdem);
      nota({ acao: 'despachar', sessao: corpo.nome });
      return { feito: `Despachar a frente ${corpo.nome}: ordem escrita, sessão sendo aberta.`, sessao: corpo.nome, ordem: caminhoOrdem };
    },
    // Bilhete de uso único (30 s) que o WebSocket apresenta. B5: anexar em modo ESCRITA sempre pede o cartão (mesmo em
    // sessão do_app) — o token de sessão sozinho é "fraco" (qualquer processo local o lê no GET /, comum.mjs) e não bastava
    // para autorizar "digitar" num terminal que pode ter um agente de IA dentro. A tela confirma uma vez ao abrir para
    // escrever, não a cada tecla (o bilhete devolvido aqui vale para o canal inteiro).
    async anexar(corpo) {
      const s = await acha(corpo.sessao), modo = corpo.modo === 'escrita' && !s.frente ? 'escrita' : 'leitura'; // D626: frente só em leitura
      const resumo = `Você vai digitar neste terminal: ${s.nome}${s.do_app ? '' : ' (sessão de fora do app: o que você digitar vai direto para o que roda nela)'}`;
      if (modo === 'escrita' && !temPasse(s.nome, corpo.passe)) exigeConfirmacao(corpo, resumo);
      if (canais >= maxCanais) recusa(409, 'muitos terminais abertos ao mesmo tempo');
      for (const [k, b] of bilhetes) if (b.expira < agora()) bilhetes.delete(k);
      const bilhete = crypto.randomBytes(24).toString('hex');
      bilhetes.set(bilhete, { sessao: s.nome, modo, do_app: s.do_app, frente: s.frente === true, expira: agora() + 30e3 });
      return { feito: resumo, bilhete, ...(modo === 'escrita' ? { passe: passeDe(s.nome) } : {}), caminho: CAMINHO_WS,
        protocolos: ['koema-term', 'tk64.<base64url>', `bilhete.${bilhete}`] };
    },
    // Devolve false se o caminho não é daqui. Token e bilhete vêm no cabeçalho Sec-WebSocket-Protocol (navegador não manda outro), nunca na URL.
    atendeUpgrade(req, soquete) {
      if (new URL(req.url, 'http://local').pathname !== CAMINHO_WS) return false;
      const nega = () => { soquete.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return true; };
      const protos = String(req.headers['sec-websocket-protocol'] || '').split(',').map((s) => s.trim());
      const novos = protos.filter((p) => p.startsWith('tk64.'));
      const antigos = protos.filter((p) => p.startsWith('tk.'));
      const codificado = novos.length === 1 ? novos[0].slice(5) : '';
      const decodificado = Buffer.from(codificado, 'base64url');
      const tk64Valido = novos.length === 1 && /^[A-Za-z0-9_-]+$/.test(codificado)
        && decodificado.toString('base64url') === codificado;
      const valores = [ ...(tk64Valido ? [decodificado] : []), ...(antigos.length === 1 ? [Buffer.from(antigos[0].slice(3))] : []) ];
      const certo = Buffer.from(token);
      const valido = valores.length > 0 && valores.every((v) => v.length === certo.length && crypto.timingSafeEqual(v, certo))
        && novos.length <= 1 && antigos.length <= 1 && (novos.length === 0 || tk64Valido);
      const b = bilhetes.get(protos.find((p) => p.startsWith('bilhete.'))?.slice(8) || '');
      const origem = req.headers.origin;
      if (!hosts.has(req.headers.host || '') || !origem || !hosts.has(origem.replace(/^http:\/\//, '')) || !protos.includes('koema-term') || !req.headers['sec-websocket-key']) return nega();
      if (!valido || !b || b.expira < agora()) return nega();
      bilhetes.delete(protos.find((p) => p.startsWith('bilhete.')).slice(8));
      const aceite = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      soquete.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${aceite}\r\nSec-WebSocket-Protocol: koema-term\r\n\r\n`);
      canal(soquete, b).catch(() => soquete.destroy());
      return true;
    },
  };

  async function canal(soquete, { sessao, modo: pedido, do_app, frente = false }) {
    const modo = frente ? 'leitura' : pedido, tm = frente ? tmuxF : tmux, servidor = frente ? ['-S', frentes.socket] : []; // D626: frente = outro servidor tmux, só leitura
    const manda = (o) => soquete.writable && soquete.write(quadro(JSON.stringify(o)));
    const painel = ((await tm(['display-message', '-p', '-t', `=${sessao}:`, '#{pane_id}'])) || '').trim();
    if (!/^%\d+$/.test(painel)) { manda({ t: 'fim', erro: 'sessão encerrada' }); return soquete.end(quadro('', 8)); }
    canais++; nota({ o_que: 'terminal anexado', sessao, modo });
    // Sessão de fora: nunca muda o tamanho dela (ignore-size) e, em leitura, o próprio tmux recusa comando (read-only).
    const marcas = do_app ? (modo === 'leitura' ? ['-f', 'read-only'] : []) : ['-f', modo === 'leitura' ? 'ignore-size,read-only' : 'ignore-size'];
    const filho = spawn('tmux', [...servidor, '-C', 'attach-session', '-t', `=${sessao}`, ...marcas], { stdio: ['pipe', 'pipe', 'ignore'] });
    const tela = await tm(['capture-pane', '-p', '-e', '-t', painel]); // shortcut: pinta a tela atual sem a posição do cursor; trocar por `-C` + cursor se o redesenho incomodar
    if (tela) manda({ t: 's', d: '\x1b[2J\x1b[H' + tela.replace(/\n+$/, '').replace(/\n/g, '\r\n') });
    const utf8 = new StringDecoder('utf8'), marca = Buffer.from(`%output ${painel} `);
    let pend = Buffer.alloc(0), entrada = Buffer.alloc(0), fechado = false;
    const fecha = () => { if (fechado) return; fechado = true; canais--; nota({ o_que: 'terminal desanexado', sessao, modo }); tenta(() => filho.stdin.end()); setTimeout(() => filho.kill(), 500).unref(); if (soquete.writable) soquete.end(quadro('', 8)); };
    filho.stdout.on('data', (d) => {
      pend = Buffer.concat([pend, d]);
      for (let i; (i = pend.indexOf(0x0a)) >= 0; pend = pend.subarray(i + 1)) {
        const linha = pend.subarray(0, i);
        if (linha.subarray(0, marca.length).equals(marca)) { const t = utf8.write(desescapa(linha.subarray(marca.length))); if (t) manda({ t: 's', d: t }); }
        // shortcut: só o painel ativo no momento de anexar; janela ou divisão criada depois não aparece. Subir para layout completo se o uso pedir.
      }
    });
    filho.on('close', () => { manda({ t: 'fim' }); fecha(); });
    soquete.on('close', fecha); soquete.on('error', fecha);
    soquete.on('data', (d) => {
      const r = lerQuadros(Buffer.concat([entrada, d]));
      if (!r || r.resto.length > 70e3) return fecha();
      entrada = r.resto;
      for (const q of r.quadros) {
        if (q.op === 8) return fecha();
        if (q.op === 9) { soquete.write(quadro(q.dado, 10)); continue; }
        const m = q.op === 1 ? tenta(() => JSON.parse(q.dado.toString('utf8')), null) : null;
        if (!m || fechado) continue;
        // Só dois comandos chegam ao tmux, montados aqui com hexa e inteiros: nada do cliente vira texto de comando.
        if (m.t === 'e' && modo === 'escrita' && typeof m.d === 'string' && m.d.length && m.d.length <= 8192) filho.stdin.write(`send-keys -t ${painel} -H ${[...Buffer.from(m.d)].map((x) => x.toString(16).padStart(2, '0')).join(' ')}\n`);
        else if (m.t === 'r' && do_app && modo === 'escrita' && Number.isInteger(m.c) && Number.isInteger(m.l) && m.c >= 20 && m.c <= 400 && m.l >= 5 && m.l <= 200) filho.stdin.write(`refresh-client -C ${m.c}x${m.l}\n`);
      }
    });
  }
  return api;
}
