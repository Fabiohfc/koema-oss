// Adaptador do contrato do terminal existente. Sem tmux: pseudo-terminal de verdade (node-pty, ConPTY no Windows) quando o pacote
// nativo carrega; senão, shell em modo linha.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import crypto from 'node:crypto';
import { abrirLinha, shellDaPlataforma } from './terminal.mjs';
import { achar } from './binarios.mjs';
import { PARTIDA } from './partida.mjs';
import { separarRaizes } from './ambiente.mjs';
import { recusa, exigeConfirmacao, tenta } from '../onda2/comum.mjs';
import { lerQuadros, CAMINHO_WS } from '../onda2/terminal.mjs';

// Opcional: o .node da plataforma pode faltar ou ser barrado (antivírus); aí vale o modo linha, como antes.
const PTY = tenta(() => createRequire(import.meta.url)('@lydell/node-pty'), null);
// Teclas nomeadas do harness (onda2/sessao.mjs TECLAS + C-u) em bytes de terminal.
const TECLA = { Enter: '\r', Escape: '\x1b', Tab: '\t', Up: '\x1b[A', Down: '\x1b[B', Right: '\x1b[C', Left: '\x1b[D', BSpace: '\x7f', 'C-c': '\x03', 'C-u': '\x15' };
const semAnsi = (s) => s.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[()][\x20-\x7e]|\x1b[\x20-\x7e]|\r(?!\n)/g, '');
const sessoes = new Map();
const semTmux = () => PARTIDA.portatil && !achar('tmux', { casa: PARTIDA.casa }).caminho;
const quadro = (d, op = 1) => {
  const b = Buffer.from(d), h = b.length < 126 ? Buffer.from([0x80 | op, b.length]) : b.length < 65536 ? Buffer.from([0x80 | op, 126, b.length >> 8, b.length & 255]) : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(b.length), 2); return h; })();
  return Buffer.concat([h, b]);
};
const mandarLinha = (s, texto) => { s.tela = (s.tela + texto).slice(-(256 << 10)); s.linha.enviar(texto); };

/** Mesmo vetor de comandos usado pelas ferramentas do harness, limitado às sessões que este adaptador criou. */
export const tmuxDoTerminal = (original, { usarLinha = semTmux } = {}) => async (args) => {
  if (!usarLinha()) return original(args);
  if (args[0] === 'list-sessions') {
    const fmt = args[args.indexOf('-F') + 1] || '#{session_name}';
    // Pipes não revelam o comando/cwd ATUAL do shell. Não fingir que a pasta inicial ainda vale: desconhecido força cartão no harness.
    return [...sessoes.values()].filter((s) => s.linha.viva()).map((s) => fmt.replace(/#\{([^}]+)\}/g, (_, k) => ({ session_name: s.nome, '@kapp_lancador': s.lancador, pane_current_command: s.pty ? path.basename(s.comando).replace(/\.(exe|cmd|bat)$/i, '') : 'modo-linha', pane_current_path: '' }[k] || ''))).join('\n');
  }
  const alvo = args[args.indexOf('-t') + 1]?.replace(/^=/, '').replace(/:$/, ''), s = sessoes.get(alvo);
  if (!s?.linha.viva()) return null;
  if (args[0] === 'capture-pane') return s.pty ? semAnsi(s.tela) : s.tela;
  if (args[0] !== 'send-keys') return null;
  if (s.pty) { // pty: texto e teclas vão direto, como no tmux
    if (args.includes('-l')) { s.linha.escrever(args.at(-1)); return ''; }
    const teclas = args.slice(args.indexOf('-t') + 2);
    if (teclas.some((k) => !TECLA[k])) return null;
    for (const k of teclas) s.linha.escrever(TECLA[k]);
    return '';
  }
  if (args.includes('-l')) { s.entrada += args.at(-1); return ''; }
  const teclas = args.slice(args.indexOf('-t') + 2);
  if (teclas.some((k) => !['C-u', 'Enter', 'BSpace'].includes(k))) return null;
  for (const k of teclas) { if (k === 'C-u') s.entrada = ''; if (k === 'BSpace') s.entrada = s.entrada.slice(0, -1); if (k === 'Enter') { mandarLinha(s, s.entrada); s.entrada = ''; } }
  return '';
};

export function criarTerminalDaPlataforma(original, opcoes) {
  return semTmux() ? criarTerminalLinha(opcoes) : original(opcoes);
}

export function criarTerminalLinha({ token, hosts, registro = () => {}, prefixo = 'kapp-', raizes = process.env.KOEMA_UI_RAIZES_TERMINAL ? separarRaizes(process.env.KOEMA_UI_RAIZES_TERMINAL) : [PARTIDA.casa], maxSessoes = 6, maxCanais = 12, agora = Date.now, pty = PTY } = {}) {
  const permitidas = raizes.map((p) => tenta(() => fs.realpathSync(p), null)).filter(Boolean), bilhetes = new Map();
  let canais = 0;
  // Passe da sessão: nasce numa confirmação forte (abrir, ou o primeiro anexar em escrita) e volta só na resposta dela. A janela guarda
  // em memória e apresenta nos anexos seguintes da MESMA sessão (assumir, dividir, tela cheia), que então não repetem o cartão.
  // Quem só tem o token de sessão nunca recebe o passe, então continua sem conseguir digitar (B5 da auditoria 13).
  const passes = new Map();
  const passeDe = (nome) => { if (!passes.has(nome)) passes.set(nome, crypto.randomBytes(24).toString('hex')); return passes.get(nome); };
  const temPasse = (nome, p) => { const g = passes.get(nome); return typeof p === 'string' && Boolean(g) && p.length === g.length && crypto.timingSafeEqual(Buffer.from(p), Buffer.from(g)); };
  const nota = (d) => tenta(() => registro({ em: new Date(agora()).toISOString(), quem: 'tela local (token da sessão)', ...d }));
  // Sessão em pseudo-terminal: mesma forma da linha (viva/aoSair/fechar) + bytes crus e tamanho.
  const abrirPty = (l, pasta) => {
    const p = pty.spawn(l.programa, l.args, { name: 'xterm-256color', cols: 100, rows: 30, cwd: pasta, env: process.env });
    let vivo = true; const fins = [];
    p.onExit(() => { vivo = false; for (const f of fins) f(); });
    return { onData: (fn) => p.onData(fn), viva: () => vivo, aoSair: (fn) => fins.push(fn), escrever: (d) => { if (vivo) p.write(d); }, redimensionar: (c, r) => { if (vivo) p.resize(c, r); }, fechar: () => { if (vivo) p.kill(); } };
  };
  const lancadoresPty = () => {
    const sh = shellDaPlataforma(), cl = achar('claude', { casa: PARTIDA.casa }).caminho;
    // .cmd/.bat (npm no Windows) só roda por meio do cmd.exe.
    const via = (bin) => (/\.(cmd|bat)$/i.test(bin) ? { programa: sh.programa, args: ['/d', '/c', bin] } : { programa: bin, args: [] });
    return [{ id: 'shell', nome: `Shell (${path.basename(sh.programa)})`, comando: sh.programa, programa: sh.programa, args: [] },
      ...(cl ? [{ id: 'claude', nome: 'Claude Code', comando: cl, ...via(cl) }] : [])];
  };
  const acharSessao = (nome) => { const s = sessoes.get(nome); if (!s || !s.nome.startsWith(prefixo) || !s.linha.viva()) recusa(404, 'terminal encerrado ou fora da lista do app'); return s; };
  const api = {
    catalogo: () => (pty
      ? { lancadores: lancadoresPty().map(({ id, nome, comando }) => ({ id, nome, comando, instalado: true })), raizes: permitidas, limite: maxSessoes, modo: 'pty' }
      : { lancadores: [{ id: 'shell', nome: 'Shell · modo linha (sem programas de tela cheia)', comando: shellDaPlataforma().programa, instalado: true }], raizes: permitidas, limite: maxSessoes, modo: 'linha' }),
    sessoes: async () => [...sessoes.values()].filter((s) => s.nome.startsWith(prefixo) && s.linha.viva()).map((s) => ({ nome: s.nome, pasta: s.pasta, do_app: true, lancador: s.lancador, criada: s.criada, anexada: false })),
    // r25b: mesmo contrato do terminal com tmux (onda2/terminal.mjs). Sem ele a ferramenta terminal_abrir da conversa
    // quebrava com "prepararAbrir is not a function" (achado no Windows do time, 01/12). Confere, devolve o resumo e um executar de uso único.
    async prepararAbrir(c = {}) {
      const lanc = pty ? lancadoresPty().find((l) => l.id === c.lancador) : null;
      if (pty ? !lanc : c.lancador !== 'shell') recusa(409, pty ? 'lançador indisponível neste computador' : 'este computador tem terminal em modo linha: escolha Shell');
      const pasta = typeof c.pasta === 'string' && path.isAbsolute(c.pasta) ? tenta(() => fs.realpathSync(c.pasta), null) : null;
      const conferir = async () => {
        if (!pasta || !tenta(() => fs.statSync(pasta).isDirectory(), false)) recusa(400, 'pasta inválida ou inexistente');
        if (!permitidas.some((r) => pasta === r || pasta.startsWith(r + path.sep))) recusa(403, 'pasta fora das raízes liberadas para o terminal');
        if ((await api.sessoes()).length >= maxSessoes) recusa(409, 'encerre um terminal antes de abrir outro');
      };
      await conferir();
      const resumo = pty
        ? `Abrir um terminal com ${lanc.nome} (${lanc.comando}) na pasta ${pasta}. Ele roda com os seus poderes nesta máquina.`
        : `Abrir um shell em modo linha na pasta ${pasta}. Comandos só rodam ao pressionar Enter; programas de tela cheia não funcionam.`;
      let usado = false;
      return Object.freeze({ resumo, pasta, executar: async () => {
        if (usado) recusa(409, 'esta abertura de terminal já foi executada');
        usado = true; await conferir();
        return abrirJa(lanc, pasta, resumo);
      } });
    },
    async abrir(c = {}) {
      const preparo = await api.prepararAbrir(c);
      exigeConfirmacao(c, preparo.resumo);
      return preparo.executar();
    },
  };
  function abrirJa(lanc, pasta, resumo) {
      const nome = prefixo + crypto.randomBytes(4).toString('hex');
      const linha = pty ? tenta(() => abrirPty(lanc, pasta), null) : abrirLinha({ pasta });
      if (!linha) recusa(502, 'o terminal não abriu neste computador');
      const s = { nome, pasta, linha, pty: Boolean(pty), lancador: pty ? lanc.id : 'shell', comando: pty ? lanc.comando : '', criada: agora(), tela: '', entrada: '', ouvintes: new Set() }; sessoes.set(nome, s);
      let timer = null;
      // pty: saída crua (o xterm da tela interpreta); linha: lida por sondagem e com \n trocado por \r\n.
      if (pty) linha.onData((d) => { s.tela = (s.tela + d).slice(-(256 << 10)); for (const fn of s.ouvintes) fn({ t: 's', d }); });
      else { timer = setInterval(() => { const d = linha.ler().texto; if (d) { s.tela = (s.tela + d).slice(-(256 << 10)); for (const fn of s.ouvintes) fn({ t: 's', d: d.replace(/\r?\n/g, '\r\n') }); } }, 100); timer.unref(); }
      linha.aoSair(() => { clearInterval(timer); for (const fn of s.ouvintes) fn({ t: 'fim' }); sessoes.delete(nome); passes.delete(nome); });
      nota({ o_que: pty ? 'terminal pty aberto' : 'terminal linha aberto', sessao: nome, lancador: s.lancador });
      return { feito: resumo, sessao: nome, passe: passeDe(nome), desfazer: { rota: '/api/k/o2/terminal/encerrar', corpo: { sessao: nome } } };
  }
  Object.assign(api, {
    async encerrar(c = {}) {
      const s = acharSessao(c.sessao), resumo = `Encerrar o terminal ${s.nome}: o comando em execução será interrompido.`;
      exigeConfirmacao(c, resumo); s.linha.fechar(); return { feito: resumo };
    },
    async anexar(c = {}) {
      const s = acharSessao(c.sessao), modo = c.modo === 'escrita' ? 'escrita' : 'leitura';
      // Mesma classe do B5 da auditoria (servidor/onda2/terminal.mjs): anexar em modo ESCRITA pede o cartão também aqui.
      if (modo === 'escrita' && !temPasse(s.nome, c.passe)) exigeConfirmacao(c, `Você vai digitar neste terminal${s.pty ? '' : ' (modo linha)'}: ${s.nome}`);
      if (canais >= maxCanais) recusa(409, 'muitos terminais abertos ao mesmo tempo');
      for (const [k, b] of bilhetes) if (b.expira < agora()) bilhetes.delete(k);
      if (bilhetes.size >= 500) recusa(429, 'aguarde os bilhetes de terminal vencerem');
      const bilhete = crypto.randomBytes(24).toString('hex'); bilhetes.set(bilhete, { nome: s.nome, modo, expira: agora() + 30000 });
      return { feito: s.pty ? 'Terminal anexado' : 'Terminal em modo linha anexado', bilhete,
        ...(modo === 'escrita' ? { passe: passeDe(s.nome) } : {}), caminho: CAMINHO_WS,
        protocolos: ['koema-term', 'tk64.<base64url>', `bilhete.${bilhete}`] };
    },
    atendeUpgrade(req, socket) {
      if (new URL(req.url, 'http://local').pathname !== CAMINHO_WS) return false;
      const negar = () => { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return true; };
      const p = String(req.headers['sec-websocket-protocol'] || '').split(',').map((x) => x.trim()), id = p.find((x) => x.startsWith('bilhete.'))?.slice(8), b = bilhetes.get(id);
      const novos = p.filter((x) => x.startsWith('tk64.')), antigos = p.filter((x) => x.startsWith('tk.'));
      const codificado = novos.length === 1 ? novos[0].slice(5) : '';
      const decodificado = Buffer.from(codificado, 'base64url');
      const tk64Valido = novos.length === 1 && /^[A-Za-z0-9_-]+$/.test(codificado)
        && decodificado.toString('base64url') === codificado;
      const valores = [ ...(tk64Valido ? [decodificado] : []), ...(antigos.length === 1 ? [Buffer.from(antigos[0].slice(3))] : []) ];
      const esperado = Buffer.from(token || '');
      const origem = String(req.headers.origin || '').replace(/^http:\/\//, '');
      const valido = valores.length > 0 && valores.every((v) => v.length === esperado.length && crypto.timingSafeEqual(v, esperado))
        && novos.length <= 1 && antigos.length <= 1 && (novos.length === 0 || tk64Valido);
      if (!hosts.has(req.headers.host) || !hosts.has(origem) || !p.includes('koema-term')
        || !req.headers['sec-websocket-key'] || !esperado.length || !valido || !b
        || b.expira < agora() || canais >= maxCanais) return negar();
      let s; try { s = acharSessao(b.nome); } catch { return negar(); } bilhetes.delete(id);
      const aceite = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${aceite}\r\nSec-WebSocket-Protocol: koema-term\r\n\r\n`);
      const manda = (d) => { if (socket.writable) socket.write(quadro(JSON.stringify(d))); };
      canais++; s.ouvintes.add(manda); manda({ t: 's', d: s.pty ? s.tela.slice(-12000) : '[Modo linha: digite um comando e pressione Enter.]\r\n' + s.tela.slice(-12000).replace(/\r?\n/g, '\r\n') });
      let fechado = false, entrada = Buffer.alloc(0);
      const fecha = () => { if (fechado) return; fechado = true; canais--; s.ouvintes.delete(manda); socket.end(); };
      socket.on('close', fecha); socket.on('error', fecha);
      socket.on('data', (d) => {
        const r = lerQuadros(Buffer.concat([entrada, d])); if (!r || r.resto.length > 70000) return fecha(); entrada = r.resto;
        for (const q of r.quadros) {
          if (q.op === 8) return fecha(); if (q.op === 9) { socket.write(quadro(q.dado, 10)); continue; }
          const m = q.op === 1 ? tenta(() => JSON.parse(q.dado.toString()), null) : null;
          if (s.pty) { // bytes crus para o pty; tamanho só de quem escreve (mesmos limites do onda2/terminal.mjs)
            if (b.modo !== 'escrita') continue;
            if (m?.t === 'e' && typeof m.d === 'string' && m.d.length && m.d.length <= 8192) s.linha.escrever(m.d);
            else if (m?.t === 'r' && Number.isInteger(m.c) && Number.isInteger(m.l) && m.c >= 20 && m.c <= 400 && m.l >= 5 && m.l <= 200) s.linha.redimensionar(m.c, m.l);
            continue;
          }
          if (m?.t !== 'e' || b.modo !== 'escrita' || typeof m.d !== 'string' || m.d.length > 8192) continue;
          for (const c of m.d.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')) {
            if (c === '\r' || c === '\n') { mandarLinha(s, s.entrada); s.entrada = ''; manda({ t: 's', d: '\r\n' }); }
            else if (c === '\x7f' || c === '\b') { s.entrada = s.entrada.slice(0, -1); manda({ t: 's', d: '\b \b' }); }
            else if (c >= ' ' && s.entrada.length < 2000) { s.entrada += c; manda({ t: 's', d: c }); }
          }
        }
      });
      return true;
    },
    fechar: () => { for (const s of sessoes.values()) if (s.nome.startsWith(prefixo)) s.linha.fechar(); },
  });
  process.once('exit', api.fechar);
  return api;
}
