// Ondas 2 e 3 (D484) · o que toda escrita divide: travas (Host, Origin, token, só leitura), confirmação pelo resumo exato,
// log próprio e execução sem shell. Sem dependência; nada aqui toca em estado real sozinho.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import { execFile } from 'node:child_process';

export const HOME = os.homedir();
// Mesma régua de `limpa` da ponte (koema-ui.mjs:50), repetida aqui para o módulo não importar a ponte (import circular).
const SEGREDO = /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|\d{8,10}:AA[A-Za-z0-9_-]{30,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b|((?:token|senha|password|secret|api[_-]?key|authorization)\s*[=:]\s*)\S{6,}/gi;
export const limpa = (s) => String(s ?? '').replace(SEGREDO, (_m, _a, k) => (k || '') + '•••');
export const sha = (dado) => crypto.createHash('sha256').update(dado).digest('hex');
export const tenta = (fn, alt) => { try { return fn(); } catch { return alt; } };

// Caminho absoluto com só os links do SISTEMA resolvidos (dono root, ex.: /var → /private/var e /tmp → /private/tmp no macOS),
// para comparar com o realpath. Link de qualquer outro dono fica no caminho e a comparação segue recusando. Rodando como root,
// ou no Windows (sem uid; lá o lstat diz uid 0 para tudo), nada é resolvido: a régua antiga vale inteira.
export function semLinkDoSistema(p) {
  let fila = path.resolve(p), atual = path.parse(fila).root, saltos = 0;
  if (typeof process.getuid !== 'function' || process.getuid() === 0) return fila;
  fila = fila.slice(atual.length).split(path.sep).filter(Boolean);
  while (fila.length) {
    const prox = path.join(atual, fila.shift()), st = tenta(() => fs.lstatSync(prox), null);
    if (!st) return path.join(prox, ...fila);
    if (st.isSymbolicLink() && st.uid === 0 && ++saltos <= 40) {
      fila = [...path.resolve(atual, fs.readlinkSync(prox)).split(path.sep).filter(Boolean), ...fila]; atual = path.sep;
    } else atual = prox;
  }
  return atual;
}

// Windows: troca componente em nome curto 8.3 (RUNNER~1) pelo nome longo, para o caminho bater com o realpath nativo.
// Link/junção não é seguido (segue recusado por quem compara com o real). Fora do Windows: o próprio caminho.
export function semNomeCurto(p, plataforma = process.platform) {
  if (plataforma !== 'win32' || !p.includes('~')) return p;
  let atual = path.parse(path.resolve(p)).root;
  const partes = path.resolve(p).slice(atual.length).split(path.sep).filter(Boolean);
  while (partes.length) {
    const nome = partes.shift(), prox = path.join(atual, nome), st = tenta(() => fs.lstatSync(prox), null);
    if (!st) return path.join(prox, ...partes);
    atual = nome.includes('~') && !st.isSymbolicLink() ? path.join(atual, path.basename(tenta(() => fs.realpathSync.native(prox), prox))) : prox;
  }
  return atual;
}

export class Recusa extends Error {
  constructor(status, erro, extra = {}) { super(erro); this.status = status; this.extra = extra; }
}
export const recusa = (status, erro, extra) => { throw new Recusa(status, erro, extra); };

// Confirmação em dois passos. Onda 18e (P2-7): devolver o resumo do 428 NÃO confirma mais (o eco não prova gesto nenhum). O pedido sem
// `confirmacao` volta 428 com o resumo exato e um `pedido` (id). A tela, ao MOSTRAR o diálogo, chama `confirmar/abrir` com o pedido; no
// clique do botão, `confirmar/liberar` devolve um token de uso único, válido por 2 minutos e preso ao resumo. O pedido volta com
// `confirmacao` = token. O resumo continua recalculado a cada chamada a partir do pedido e do estado real: mudou, o token não bate (409).
const PEDIDOS = new Map(), TOKENS = new Map(); // pedido → { sha, em, aberto }; token → { sha, em }
const TOKENS_AGENDA = new Map();
const TTL = { pedido: 10 * 60e3, token: 2 * 60e3 }, TETO = 500;
const varre = (agora = Date.now()) => {
  for (const [k, v] of PEDIDOS) if (agora - v.em > TTL.pedido) PEDIDOS.delete(k);
  for (const tokens of [TOKENS, TOKENS_AGENDA]) {
    for (const [k, v] of tokens) if (agora - v.em > TTL.token) tokens.delete(k);
  }
  for (const m of [PEDIDOS, TOKENS, TOKENS_AGENDA]) while (m.size > TETO) m.delete(m.keys().next().value);
};
const novoPedido = (resumo, agenda) => { varre(); const id = crypto.randomBytes(16).toString('hex'); PEDIDOS.set(id, { sha: sha(resumo), em: Date.now(), aberto: false, agenda }); return id; };
const pedidoDe = (id) => (typeof id === 'string' && PEDIDOS.get(id)) || recusa(404, 'pedido de confirmação inexistente ou vencido: peça de novo');
/** Pedido de confirmação para quem não responde 428 (ex.: git/acao devolve `precisaConfirmar`). */
export const pedirConfirmacao = (resumo) => novoPedido(resumo);
/** A tela abriu o diálogo com este pedido (só marca; não libera nada). */
export function abrirConfirmacao(id) { varre(); pedidoDe(id).aberto = true; return { aberto: true }; }
/** O botão do diálogo foi clicado: troca o pedido (que tem de estar aberto) por um token de uso único. O pedido some. */
export function liberarConfirmacao(id) { return liberarPedido(id); }
function liberarPedido(id, roteador) {
  varre(); const p = pedidoDe(id);
  if (p.agenda && p.agenda.roteador !== roteador) recusa(403, PRECISA_APP);
  if (!p.aberto) recusa(409, 'o diálogo de confirmação não foi aberto na tela');
  PEDIDOS.delete(id);
  const token = `cf_${crypto.randomBytes(24).toString('hex')}`;
  const tokens = p.agenda ? TOKENS_AGENDA : TOKENS;
  tokens.set(token, { sha: p.sha, em: Date.now(), agenda: p.agenda });
  return { token, vale_ms: TTL.token };
}
/** Rotas do diálogo (POST com as mesmas travas de toda escrita: Host, Origin, token da sessão, fora do modo só leitura).
 *  Onda 18f (P1-1): o token da sessão está no HTML (qualquer processo local o pega no GET /), então ele NÃO basta para liberar.
 *  `liberar` exige também o cabeçalho `x-koema-app` = chave do app. Onda 18h (P1-3): a 6ª auditoria roubou a chave do socket Unix da 18g
 *  (connect, fork, exec do executável do app: o exame de /proc/<pid>/exe vê o app, e o filho lê a resposta). O socket saiu. A chave
 *  agora nasce no processo principal do Electron, que sobe esta ponte como filha e a entrega por um pipe herdado (fd em
 *  KOEMA_UI_CHAVE_FD). Ponte subida por outro caminho (unidade systemd, terminal) não tem chave e recusa liberar fora do ensaio. */
export const novaChaveApp = () => crypto.randomBytes(32).toString('hex');
/** Lê a chave do pipe herdado do pai (o app). null = sem pai que entregou chave (falha segura: liberar fica recusado). */
// Só pipe herdado: o Socket recusa já na criação o fd que é arquivo, terminal ou inválido (mesmo critério nos três sistemas; no
// Windows o fstat não distingue pipe de arquivo). Lê só até a primeira quebra de linha: no Windows o fim do pipe não chega
// enquanto o pai mantém a outra ponta aberta.
export async function chaveDoPai(fd, prazoMs = 5000) {
  if (!/^\d{1,3}$/.test(String(fd ?? ''))) return null;
  let s;
  try { s = new net.Socket({ fd: Number(fd), readable: true, writable: false }); } catch { return null; }
  return new Promise((ok) => {
    let t = '';
    const fim = (v) => { clearTimeout(prazo); s.destroy(); ok(/^[0-9a-f]{64}$/.test(v) ? v : null); };
    const prazo = setTimeout(() => fim(''), prazoMs);
    s.setEncoding('utf8');
    s.on('data', (d) => { t += d; const i = t.indexOf('\n'); if (i >= 0) fim(t.slice(0, i).trim()); else if (t.length > 128) fim(''); });
    s.on('end', () => fim(t.trim())); s.on('error', () => fim(''));
  });
}
const igual = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };
export const PRECISA_APP = 'esta confirmação precisa do app Koema no computador: no navegador a ação não pode ser aprovada';
const viaCelular = ctx => Object.hasOwn(ctx.req.headers, 'x-koema-celular-sessao');
const ciclosAgenda = new WeakMap();
function documentoDaAgenda(roteador, ctx) {
  const estado = ciclosAgenda.get(roteador);
  if (!estado) return null; // contrato anterior dos ensaios sem processo utilitário
  const id = ctx?.req?.headers?.['x-koema-agenda-documento'];
  if (!estado.chaveApp || !igual(ctx?.req?.headers?.['x-koema-app'], estado.chaveApp) || !estado.agendaCiclo.vigente(id)) {
    recusa(403, PRECISA_APP, { precisa_app: true });
  }
  return id;
}
export function registrarConfirmacao(roteador, prefixo = '/api/k/o2/confirmar', { chaveApp = null, ensaio = false, navegador = false, estadoCelular = null, agendaCiclo = null } = {}) {
  // 11/12 (Fábio): sem app desktop (instalação pelo navegador, como no Windows), o diálogo da própria página aprova; a tela avisa e a pessoa decide.
  const peloNavegador = navegador && !chaveApp;
  if (agendaCiclo) ciclosAgenda.set(roteador, { chaveApp, agendaCiclo });
  const aparelho = (ctx) => {
    const credencial = ctx?.req?.headers?.['x-koema-celular-sessao'];
    if (!estadoCelular || typeof credencial !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(credencial)) return null;
    const id = sha(credencial), estado = tenta(() => JSON.parse(fs.readFileSync(estadoCelular, 'utf8')), null);
    return estado?.sessoes?.[id]?.expira > Date.now() ? id : null;
  };
  function pedidoDoDialogo(c, ctx, abrindo = false) {
    const p = pedidoDe(c.pedido), a = p.agenda;
    if (a && (a.roteador !== roteador || viaCelular(ctx) || a.documento !== documentoDaAgenda(roteador, ctx) || (abrindo && a.janela !== ctx.origem.id))) {
      recusa(403, PRECISA_APP, { precisa_app: true });
    }
    return p;
  }
  roteador.escrita(`${prefixo}/abrir`, (c, ctx) => {
    const id = aparelho(ctx), pedido = pedidoDoDialogo(c, ctx, true);
    if (pedido.celular && (pedido.celular !== id || pedido.janela !== ctx?.req?.headers?.['x-koema-origem'])) recusa(403, 'confirmação pertence a outro aparelho ou janela');
    const resultado = abrirConfirmacao(c.pedido);
    if (id) {
      pedido.celular = id;
      pedido.janela = ctx?.req?.headers?.['x-koema-origem'];
    }
    return resultado;
  });
  roteador.escrita(`${prefixo}/liberar`, (c, ctx) => {
    const id = aparelho(ctx), pedido = pedidoDoDialogo(c, ctx);
    if (pedido.celular && (pedido.celular !== id || pedido.janela !== ctx?.req?.headers?.['x-koema-origem'])) recusa(403, 'confirmação pertence a outro aparelho ou janela');
    const celular = id && pedido.celular === id && typeof pedido.janela === 'string' && pedido.janela.length > 0;
    const aceitaEnsaio = (ensaio || peloNavegador) && (!pedido.agenda || !chaveApp);
    if (!aceitaEnsaio && !celular && !(chaveApp && igual(ctx?.req?.headers?.['x-koema-app'], chaveApp))) recusa(403, PRECISA_APP, { precisa_app: true });
    return liberarPedido(c.pedido, roteador);
  });
  roteador.leitura(`${prefixo}/modo`, (_params, ctx) => ({ http_libera: Boolean(ensaio || peloNavegador || aparelho(ctx)) }));
}
/** Encadeamento DENTRO do servidor, depois de uma confirmação humana já consumida (ex.: a forja aprovada instala o módulo): token
 *  para o resumo interno. Não há rota para isto; só código do próprio servidor chama. */
export function tokenInterno(resumo) { varre(); const token = `cf_${crypto.randomBytes(24).toString('hex')}`; TOKENS.set(token, { sha: sha(resumo), em: Date.now() }); return token; }
/** O pedido ainda vale (não venceu nem foi liberado)? Para quem guarda um pedido por cartão (aprovação do harness). */
export const pedidoValido = (id) => { varre(); return PEDIDOS.has(id); };
// `consome: false` só confere (quem confere duas coisas na mesma resposta e consome o token na segunda, ex.: "Sempre" do cartão).
export function exigeConfirmacao(corpo, resumo, { consome = true } = {}) {
  const c = typeof corpo?.confirmacao === 'string' ? corpo.confirmacao : '';
  if (!c) recusa(428, 'falta confirmar na tela', { resumo, pedido: novoPedido(resumo) });
  varre(); const t = TOKENS.get(c); if (consome || !t || t.sha !== sha(resumo)) TOKENS.delete(c); // uso único: some mesmo quando não bate
  if (!t) recusa(428, 'confirmação inválida, vencida ou já usada: confirme de novo na tela', { resumo, pedido: novoPedido(resumo) });
  if (t.sha !== sha(resumo)) recusa(409, 'a confirmação não bate com o pedido; confira de novo', { resumo, pedido: novoPedido(resumo) });
}

// A Agenda chama esta guarda dentro da exclusão do perfil, inclusive para a prévia.
export function exigeConfirmacaoAgenda(token, resumo, { roteador, ctx, sessao, identidade, consome = true }) {
  const t = TOKENS_AGENDA.get(token);
  if (viaCelular(ctx)) recusa(token ? 428 : 403, PRECISA_APP, { precisa_app: true });
  const janela = ctx.origem.id;
  const documento = documentoDaAgenda(roteador, ctx);
  if (!identidade) recusa(409, 'O arquivo da sessão mudou.');
  if (!token) {
    const pedido = novoPedido(resumo, { roteador, sessao, identidade, janela, documento });
    recusa(428, 'falta confirmar na tela', { resumo, pedido });
  }
  const a = t?.agenda, assinatura = sha(resumo);
  const invalida = () => recusa(428, 'confirmação inválida, vencida ou já usada');
  if (!a || a.roteador !== roteador || a.sessao !== sessao || a.identidade !== identidade
    || a.janela !== janela || a.documento !== documento || Date.now() >= t.em + TTL.token) {
    invalida();
  }
  if (assinatura !== t.sha) recusa(409, 'a confirmação não bate com o pedido');
  // O prazo também precisa cobrir a retirada do registro de uso único.
  if (consome && (!TOKENS_AGENDA.delete(token) || Date.now() >= t.em + TTL.token)) invalida();
}

// Sempre lista de argumentos, nunca shell: nome de sessão, caminho ou modelo jamais viram comando.
export const roda = (cmd, args, { timeout = 8000, entrada } = {}) => new Promise((ok) => {
  let filho; // .cmd/.bat no Windows faz o execFile lançar (spawn EINVAL): vira falha deste comando, não da tela inteira
  try { filho = execFile(cmd, args, { timeout, maxBuffer: 4 << 20, windowsHide: true }, (e, out, err) => ok({ ok: !e, saida: out || '', erro: (err || '').trim() })); } catch (e) { ok({ ok: false, saida: '', erro: String(e?.code || e?.message || e) }); return; }
  if (entrada != null) filho.stdin.end(entrada);
});

// Log próprio das escritas: quem (a tela, por token; ip), quando, o quê (o resumo confirmado) e o desfecho. Nunca o conteúdo de arquivo.
export const LOG_PADRAO = path.join(HOME, '.koema/logs/canvas_escritas.jsonl');
export const criarRegistro = (arquivo = LOG_PADRAO) => (linha) => {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.appendFileSync(arquivo, JSON.stringify(linha) + '\n', { mode: 0o600 });
};

// Rodada 10B (A8) · de ONDE veio o clique. Não é identidade de pessoa: é a janela/cliente (id que a página sorteia ao abrir e manda em
// `x-koema-origem`) e o tipo lido do User-Agent. O tipo é rótulo de melhor esforço (quem forja o cabeçalho forja o rótulo); o que a
// trava usa é o id, para saber se a resposta veio da mesma janela que abriu o pedido.
export function origemDoPedido(req) {
  const id = String(req.headers?.['x-koema-origem'] || ''), ua = String(req.headers?.['user-agent'] || '');
  const tipo = /Electron\//.test(ua) ? 'janela do app' : !ua || /HeadlessChrome|Playwright|python|curl|node|undici/i.test(ua) ? 'automação' : 'navegador';
  return { id: /^[A-Za-z0-9-]{8,64}$/.test(id) ? id : 'sem-id', tipo };
}

// Roteador com as mesmas travas da escrita de decisão da ponte. `hosts` é o Set de "127.0.0.1:PORTA" aceitos.
// leitura(caminho, fn(parametros)) → GET; escrita(caminho, fn(corpo)) → POST com Origin local, JSON, token e fora do modo só leitura.
export function criarRoteador({ token, hosts, soLeitura = false, registro = () => {}, cabecalhos = {}, limiteCorpo = 400e3, agora = Date.now }) {
  const leituras = new Map(), escritas = new Map(), limitesPorRota = new Map();
  const json = (res, status, dado) => { res.writeHead(status, { ...cabecalhos, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(dado)); return true; };
  const local = (v) => typeof v === 'string' && hosts.has(v.replace(/^http:\/\//, ''));
  return {
    soLeitura, token, hosts, registro, agora,
    leitura: (caminho, fn) => leituras.set(caminho, fn),
    // limiteCorpo por rota: override opcional para envelopes maiores (ex.: deck). Não altera o teto padrão das demais rotas.
    escrita: (caminho, fn, { limiteCorpo: limiteRota } = {}) => { escritas.set(caminho, fn); if (typeof limiteRota === 'number' && limiteRota > 0) limitesPorRota.set(caminho, limiteRota); },
    rotas: () => ({ leitura: [...leituras.keys()], escrita: [...escritas.keys()] }),
    // Devolve false quando a rota não é daqui (a ponte segue o fluxo dela).
    async atende(req, res) {
      const url = new URL(req.url, 'http://local');
      const le = leituras.get(url.pathname), escreve = escritas.get(url.pathname);
      if (!le && !escreve) return false;
      if (!hosts.has(req.headers.host || '')) return json(res, 403, { erro: 'host não permitido' });
      // Onda 18h (P0-1): leitura também exige o token da sessão (cabeçalho ou `kt` na URL) e recusa Origin/site estrangeiro.
      const o = req.headers.origin, site = req.headers['sec-fetch-site'];
      if ((o && !local(o)) || (site && site !== 'same-origin' && site !== 'none')) return json(res, 403, { erro: 'origem não permitida' });
      if (le && req.method === 'GET') {
        const tk = Buffer.from(String(req.headers['x-koema-token'] || url.searchParams.get('kt') || '')), certo = Buffer.from(token);
        if (tk.length !== certo.length || !crypto.timingSafeEqual(tk, certo)) return json(res, 403, { erro: 'token ausente ou inválido' });
      }
      try {
        if (le && req.method === 'GET') return json(res, 200, await le(url.searchParams, { req }));
        if (!escreve || req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
      } catch (e) {
        if (e instanceof Recusa) return json(res, e.status, { erro: e.message, ...e.extra });
        console.error(e); return json(res, 500, { erro: 'falha interna' });
      }
      const origem = origemDoPedido(req);
      const nota = (status, extra) => tenta(() => registro({ em: new Date(agora()).toISOString(), quem: 'tela local (token da sessão)', origem, ip: req.socket?.remoteAddress, rota: url.pathname, status, ...extra }));
      if (!local(req.headers.origin) || !/^application\/json/.test(req.headers['content-type'] || '')) { nota(403, { erro: 'origem' }); return json(res, 403, { erro: 'origem não permitida' }); }
      if (soLeitura) { nota(403, { erro: 'só leitura' }); return json(res, 403, { erro: 'modo só leitura: escrita desligada nesta instância' }); }
      const tk = Buffer.from(String(req.headers['x-koema-token'] || '')), certo = Buffer.from(token);
      if (tk.length !== certo.length || !crypto.timingSafeEqual(tk, certo)) { nota(403, { erro: 'token' }); return json(res, 403, { erro: 'token ausente ou inválido' }); }
      // Limite por rota (se definido) vence o padrão; contagem em bytes reais (Buffer.byteLength) para evitar falso positivo com UTF-8 multibyte.
      // p143 (correção): acumula buffers e decodifica UTF-8 SOMENTE após juntar tudo. Concatenar strings com `+=` em chunks pode partir
      // um caractere multibyte no meio e corromper o texto; o parser então falha ou aceita lixo silenciosamente.
      const teto = limitesPorRota.get(url.pathname) ?? limiteCorpo;
      const partes = [];
      let bytes = 0;
      for await (const parte of req) {
        const buf = Buffer.isBuffer(parte) ? parte : Buffer.from(parte);
        bytes += buf.length;
        if (bytes > teto) return json(res, 413, { erro: 'pedido grande demais' });
        partes.push(buf);
      }
      const bruto = Buffer.concat(partes).toString('utf8');
      const corpo = tenta(() => JSON.parse(bruto), null);
      if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return json(res, 400, { erro: 'pedido inválido' });
      try {
        const feito = await escreve(corpo, { origem, req });
        nota(200, { feito: limpa(feito?.feito || '') });
        return json(res, 200, { ok: true, ...feito });
      } catch (e) {
        if (!(e instanceof Recusa)) { console.error(e); nota(500, { erro: 'falha interna' }); return json(res, 500, { erro: 'falha interna' }); }
        if (e.status !== 428) nota(e.status, { erro: e.message, pedido: limpa(e.extra?.resumo || '') }); // 428 é só a prévia: não é tentativa de escrita
        return json(res, e.status, { erro: e.message, ...e.extra });
      }
    },
  };
}

// Abrir sem seguir link. POSIX: O_NOFOLLOW no próprio open (o kernel recusa com ELOOP). Windows não tem O_NOFOLLOW
// (fs.constants.O_NOFOLLOW é undefined e `flags | undefined` abria SEGUINDO o link): lá recusa link/junction pelo lstat
// antes de abrir e confere depois que o nome ainda é o arquivo do descritor (dev:ino), como capacidades.mjs já fazia.
// Nada é destruído antes da conferência: O_TRUNC vira ftruncate depois dela, e criação vira O_EXCL (link que aparecer no meio dá EEXIST, não é seguido).

const eloop = (caminho) => Object.assign(new Error(`ELOOP: too many symbolic links encountered, open '${caminho}'`), { code: 'ELOOP', errno: -40, syscall: 'open', path: caminho });

export function abreSemLink(caminho, flags = fs.constants.O_RDONLY, modo, F = fs, nofollow = fs.constants.O_NOFOLLOW) {
  if (nofollow) return F.openSync(caminho, flags | nofollow, modo);
  let antes = null;
  try { antes = F.lstatSync(caminho); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (antes?.isSymbolicLink()) throw eloop(caminho);
  const { O_TRUNC, O_CREAT, O_EXCL } = fs.constants, trunca = (flags & O_TRUNC) !== 0;
  let seguro = flags & ~O_TRUNC;
  if (!antes && (flags & O_CREAT)) seguro |= O_EXCL;
  const fd = F.openSync(caminho, seguro, modo);
  try {
    const a = F.lstatSync(caminho), f = F.fstatSync(fd);
    if (a.isSymbolicLink() || a.ino !== f.ino || a.dev !== f.dev) throw eloop(caminho);
    if (trunca) F.ftruncateSync(fd, 0);
  } catch (e) { F.closeSync(fd); throw e; }
  return fd;
}
