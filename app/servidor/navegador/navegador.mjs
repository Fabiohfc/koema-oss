// Navegador controlado pelo agente (onda 18) · Chrome/Chromium via CDP, perfil isolado do app.
// Cada ação é ferramenta de ESCRITA_LOCAL no harness: pede cartão de aprovação antes de executar.
// Nada sai da máquina sem o dono ligar; o perfil fica na pasta de dados do app.
// Sem dependência nova: usa `ws` (já instalado) e `child_process` do Node.
//
// Onda 19c (seção 12) · uma ligação só com o navegador inteiro (sessões planas do CDP). Toda aba e todo quadro de outro site nascem PARADOS
// (`waitForDebuggerOnStart`) e só andam depois de o portão estar ligado neles: assim nenhuma navegação escapa da regra de sites.
// O `portao` (quem decide) vem de fora (vivo.mjs): navegação de documento, envio de formulário e download passam por ele ANTES de acontecer.
// Console e rede ficam num anel em memória, já mascarados na captura (segredo não fica guardado nem em memória).
import { achar } from '../plataforma/binarios.mjs';
import { classeWebSocket } from '../comum_ws.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { limpa } from '../onda2/comum.mjs';
import { guardarDownload } from './downloads.mjs';

const HOME = os.homedir();
const noPath = (nomes, env = process.env) => {
  for (const d of String(env.PATH || '').split(path.delimiter))
    for (const n of nomes) { const p = path.join(d, n); if (d && fs.existsSync(p)) return p; }
  return null;
};

export class NavegadorIndisponivel extends Error {
  constructor(motivo) { super(`navegador indisponível: ${motivo}`); this.indisponivel = true; }
}

const TIMEOUT_ACAO_MS = 30000;
const TIMEOUT_PRINT_MS = 15000;
const TETO_ANEL = 300;
const VISTA = Object.freeze({ width: 1280, height: 800 }); // tamanho fixo: a coordenada do clique do dono no painel é a do print

let sessao = null, abrindo = null;

// ── máscaras (puras; teste em onda19c_sec12_teste.mjs)
const CHAVE_SENSIVEL = /tok|key|senha|pass|pwd|secret|sig|auth|code|sess|jwt|cred/i;
/** Endereço para mostrar ou devolver ao modelo: sem usuário:senha, sem valor de parâmetro sensível, sem o que vem depois de `#` com `=`. */
export function mascararUrl(u) {
  const t = String(u ?? '');
  if (/^data:/i.test(t)) return `${t.slice(0, 30)}…`;
  try {
    const x = new URL(t);
    // valor a valor: a régua geral (`limpa`) no endereço inteiro comeria os parâmetros seguintes
    const decodifica = (v) => { try { return decodeURIComponent(v); } catch { return v; } };
    const busca = x.search.replace(/([?&])([^=&]+)=([^&]*)/g, (m, s, k, v) => (v && (CHAVE_SENSIVEL.test(decodifica(k)) || limpa(decodifica(v)) !== decodifica(v)) ? `${s}${k}=•••` : m));
    const resto = x.hash.includes('=') ? '#•••' : x.hash;
    return `${x.protocol}//${x.host}${limpa(x.pathname)}${busca}${resto}`.slice(0, 300);
  } catch { return mascarar(t); }
}
// "Bearer xxx" vai antes da régua geral: ela mascararia a palavra "Bearer" e deixaria a credencial à vista
export const mascarar = (t, max = 300) => limpa(String(t ?? '')
  .replace(/\b(bearer|basic)\s+\S+/gi, '$1 •••')
  .replace(/(["']?(?:[\w-]*(?:token|key|senha|pass(?:word)?|pwd|secret|auth|credential)[\w-]*)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}]+)/gi, '$1•••'))
  .replace(/\s+/g, ' ').trim().slice(0, max);

function acharChrome(env = process.env) {
  // PATH e os lugares conhecidos do app (Windows: Program Files; macOS: /Applications), o mesmo achador da onda 19e
  return env.KOEMA_NAVEGADOR_CHROME || noPath(['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'], env) || achar('chrome', { env }).caminho;
}

async function httpGet(url, timeoutMs = 5000) {
  return new Promise((ok, falha) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let d = ''; res.on('data', (c) => d += c);
      res.on('end', () => { try { ok(JSON.parse(d)); } catch { falha(new Error('CDP: resposta inválida')); } });
    });
    req.on('error', falha);
    req.on('timeout', () => { req.destroy(); falha(new Error('CDP: timeout')); });
  });
}

async function conectarWs(url, timeoutMs = 8000) {
  const WebSocket = await classeWebSocket(); // onda 26: no app instalado não há o pacote ws; vale o WebSocket do próprio Node
  if (!WebSocket) throw new NavegadorIndisponivel('este computador não tem como falar com o navegador (sem WebSocket)');
  return new Promise((ok, falha) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => { ws.close(); falha(new Error('WS: timeout')); }, timeoutMs);
    ws.on('open', () => { clearTimeout(timer); ok(ws); });
    ws.on('error', (e) => { clearTimeout(timer); falha(e); });
  });
}

// Um pedido CDP na ligação do navegador; `sid` escolhe a aba (sessão plana). A resposta volta por `aoReceber`.
function cdp(s, method, params = {}, sid, timeoutMs = TIMEOUT_ACAO_MS) {
  const id = s.seq++;
  return new Promise((ok, falha) => {
    const timer = setTimeout(() => { s.espera.delete(id); falha(new Error(`CDP ${method}: timeout ${timeoutMs}ms`)); }, timeoutMs);
    s.espera.set(id, { ok, falha, timer, method });
    try { s.bw.send(JSON.stringify({ id, method, params, ...(sid ? { sessionId: sid } : {}) })); }
    catch (e) { clearTimeout(timer); s.espera.delete(id); falha(e); }
  });
}
function aoReceber(s, raw) {
  let m; try { m = JSON.parse(String(raw)); } catch { return; }
  if (m.id !== undefined) {
    const p = s.espera.get(m.id); if (!p) return;
    clearTimeout(p.timer); s.espera.delete(m.id);
    if (m.error) p.falha(new Error(`CDP ${p.method}: ${m.error.message || JSON.stringify(m.error)}`)); else p.ok(m.result);
  } else if (m.method) void aoEvento(s, m).catch(() => {});
}
const guarda = (anel, item) => { anel.push(item); if (anel.length > TETO_ANEL) anel.shift(); };
const negarDownloads = (s) => cdp(s, 'Browser.setDownloadBehavior', { behavior: 'deny', eventsEnabled: true });

// Alvo novo (aba, janela aberta pela página, quadro de outro site): liga o portão e as escutas e SÓ ENTÃO deixa andar.
async function anexou(s, { sessionId: sid, targetInfo: t, waitingForDebugger }) {
  const solta = () => (waitingForDebugger ? cdp(s, 'Runtime.runIfWaitingForDebugger', {}, sid).catch(() => {}) : null);
  if (t.type !== 'page' && t.type !== 'iframe') return solta();
  const pagina = t.type === 'page';
  if (pagina) s.abas.set(t.targetId, { id: t.targetId, sid, url: t.url, titulo: t.title });
  else s.quadros.add(sid);
  // Os pedidos vão em fila e o "pode andar" vai por último: o Chrome os atende em ordem, então o portão já vale quando o alvo anda.
  // (Esperar a resposta de cada um ANTES de soltar trava: alvo parado não responde a alguns deles.)
  const pedidos = [
    s.portao ? cdp(s, 'Fetch.enable', { patterns: [{ requestStage: 'Request' }, { resourceType: 'Document', requestStage: 'Response' }] }, sid) : Promise.resolve(),
    cdp(s, 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sid),
    cdp(s, 'Network.enable', {}, sid),
    cdp(s, 'Network.setBypassServiceWorker', { bypass: true }, sid),
    ...(pagina ? [cdp(s, 'Page.enable', {}, sid), cdp(s, 'Runtime.enable', {}, sid), cdp(s, 'Log.enable', {}, sid),
      cdp(s, 'Emulation.setDeviceMetricsOverride', { ...VISTA, deviceScaleFactor: 1, mobile: false }, sid)] : []),
  ];
  const solto = solta(), [portaoLigado] = await Promise.allSettled(pedidos); await solto;
  if (portaoLigado.status === 'rejected' && s.portao) { // sem portão ligado o alvo não fica aberto (falha segura)
    if (pagina) { s.abas.delete(t.targetId); await cdp(s, 'Target.closeTarget', { targetId: t.targetId }).catch(() => {}); s.portao.aviso?.('aba_fechada', { motivo: mascarar(portaoLigado.reason?.message, 120) }); }
    return;
  }
  if (pagina) { if (s.ativa) s.portao?.aviso?.('aba_nova', { url: mascararUrl(t.url) }); s.ativa = t.targetId; } // a aba nova vira a aba em uso
}

// Pedido de documento parado pelo portão: navegação (pedido) ou download (resposta com anexo).
async function pausou(s, p, sid) {
  const segue = () => cdp(s, 'Fetch.continueRequest', { requestId: p.requestId }, sid).catch(() => {});
  // barrar = responder 204 (sem conteúdo): a aba fica na página em que estava, em vez de cair na tela de erro do Chrome
  const barra = () => cdp(s, 'Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 204 }, sid).catch(() => {});
  if (!s.portao) return segue();
  const url = p.request?.url || '';
  if (p.responseStatusCode !== undefined || p.responseErrorReason) {
    const cd = (p.responseHeaders || []).find((h) => /^content-disposition$/i.test(h.name))?.value || '';
    const mime = (p.responseHeaders || []).find((h) => /^content-type$/i.test(h.name))?.value || '';
    if (!/attachment/i.test(cd) && !/^(?:application\/octet-stream|text\/csv)(?:;|$)/i.test(mime)) return segue();
    const nome = mascarar(/filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(cd)?.[1] || 'arquivo', 120);
    if (!(await Promise.resolve(s.portao.download({ url, nome })).catch(() => false))) return barra();
    try {
      const { stream } = await cdp(s, 'Fetch.takeResponseBodyAsStream', { requestId: p.requestId }, sid);
      await guardarDownload({ pasta: s.pastaDownloads, nome,
        ler: () => cdp(s, 'IO.read', { handle: stream, size: 65536 }, sid),
        fechar: () => cdp(s, 'IO.close', { handle: stream }, sid) });
      s.portao.aviso?.('download', { url: mascararUrl(url), nome });
    } catch (e) { s.portao.aviso?.('download_barrado', { motivo: mascarar(e.message, 120) }); }
    return barra();
  }
  const aba = [...s.abas.values()].find((a) => a.sid === sid);
  const formulario = s.formularios.get(p.frameId) === url;
  if (formulario) s.formularios.delete(p.frameId);
  const v = await Promise.resolve(s.portao.navegacao({ url, metodo: p.request?.method || 'GET', formulario, principal: Boolean(p.resourceType === 'Document' && aba && p.frameId === aba.id) })).catch(() => 'barrar');
  return v === 'seguir' ? segue() : barra();
}

async function aoEvento(s, { method, params: p = {}, sessionId: sid }) {
  const em = Date.now();
  switch (method) {
    case 'Target.attachedToTarget': return anexou(s, p);
    case 'Target.detachedFromTarget': {
      s.quadros.delete(p.sessionId);
      for (const [id, a] of s.abas) if (a.sid === p.sessionId) s.abas.delete(id);
      if (!s.abas.has(s.ativa)) s.ativa = [...s.abas.keys()].at(-1) ?? null;
      return;
    }
    case 'Target.targetInfoChanged': { const a = s.abas.get(p.targetInfo?.targetId); if (a) { a.url = p.targetInfo.url; a.titulo = p.targetInfo.title; } return; }
    case 'Page.frameNavigated': { const a = !p.frame?.parentId && [...s.abas.values()].find((x) => x.sid === sid); if (a) a.url = p.frame.url; return; }
    case 'Page.frameRequestedNavigation':
    case 'Page.frameScheduledNavigation': {
      if (/^formSubmission(?:Get|Post)$/.test(p.reason)) s.formularios.set(p.frameId, p.url);
      return;
    }
    case 'Page.loadEventFired': { // o título certo só existe depois de a página carregar
      const a = [...s.abas.values()].find((x) => x.sid === sid), r = a && await cdp(s, 'Runtime.evaluate', { expression: 'document.title', returnByValue: true }, sid).catch(() => null);
      if (a && typeof r?.result?.value === 'string') a.titulo = r.result.value;
      return;
    }
    case 'Fetch.requestPaused': return pausou(s, p, sid);
    case 'Runtime.consoleAPICalled': return guarda(s.console, { em, nivel: p.type || 'log', texto: mascarar((p.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ')) });
    case 'Runtime.exceptionThrown': return guarda(s.console, { em, nivel: 'erro', texto: mascarar(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'erro') });
    case 'Log.entryAdded': return guarda(s.console, { em, nivel: p.entry?.level || 'log', texto: mascarar(`${p.entry?.text || ''}${p.entry?.url ? ` (${mascararUrl(p.entry.url)})` : ''}`) });
    case 'Network.requestWillBeSent': return /^data:/i.test(p.request?.url || '') ? null : guarda(s.rede, { id: p.requestId, em, metodo: p.request?.method || 'GET', url: mascararUrl(p.request?.url), tipo: p.type || '', status: null });
    case 'Network.responseReceived': { const r = s.rede.findLast((x) => x.id === p.requestId); if (r) { r.status = p.response?.status ?? null; r.mime = mascarar(p.response?.mimeType, 60); } return; }
    case 'Network.loadingFailed': { const r = s.rede.findLast((x) => x.id === p.requestId); if (r) r.erro = mascarar(p.blockedReason || p.errorText, 80); return; }
    case 'Browser.downloadWillBegin': {
      await cdp(s, 'Browser.cancelDownload', { guid: p.guid }).catch(() => {});
      return s.portao?.aviso?.('download_barrado', { url: mascararUrl(p.url), nome: mascarar(p.suggestedFilename, 120) });
    }
    default:
  }
}

// Onda 19c: a porta do CDP é escolhida pelo Chrome (porta 0) e lida do arquivo que ELE grava no perfil deste app. Com porta fixa, se
// outro Chrome já estivesse nela (outra instância do app, um teste em paralelo), o app se ligava ao navegador errado.
async function lancarChrome(chrome, perfil) {
  const arqPorta = path.join(perfil, 'DevToolsActivePort');
  fs.rmSync(arqPorta, { force: true });
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-sync',
    '--disable-component-update', '--disable-default-apps', '--no-sandbox',
    `--user-data-dir=${perfil}`, '--remote-debugging-port=0',
    'about:blank',
  ];
  return new Promise((ok, falha) => {
    const proc = spawn(chrome, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: false });
    let saida = '';
    const timer = setTimeout(() => { clearInterval(check); proc.kill('SIGKILL'); falha(new Error('Chrome não abriu após 10s')); }, 10000);
    proc.stderr.on('data', (c) => { saida += c.toString(); });
    const check = setInterval(() => {
      let l; try { l = fs.readFileSync(arqPorta, 'utf8').split('\n'); } catch { return; }
      if (!/^\d+$/.test(l[0] || '') || !/^\/devtools\/browser\//.test(l[1] || '')) return;
      clearInterval(check); clearTimeout(timer);
      ok({ processo: proc, porta: Number(l[0]), urlCdp: `ws://127.0.0.1:${l[0]}${l[1].trim()}` });
    }, 150);
    proc.on('exit', (code) => { clearInterval(check); clearTimeout(timer); falha(new Error(`Chrome saiu com código ${code}: ${saida.slice(0, 300)}`)); });
  });
}

const ate = async (fn, ms) => { const fim = Date.now() + ms; while (Date.now() < fim) { if (fn()) return true; await new Promise((r) => setTimeout(r, 40)); } return Boolean(fn()); };

async function abrirSessao({ dadosDir, env = process.env, portao = null } = {}) {
  const chrome = acharChrome(env);
  if (!chrome) throw new NavegadorIndisponivel('Chrome ou Chromium não encontrado nesta máquina');
  const dados = dadosDir || path.join(HOME, '.koema/canvas-v2'), perfil = path.join(dados, 'navegador-perfil'), pastaDownloads = path.join(dados, 'navegador-downloads');
  fs.mkdirSync(perfil, { recursive: true, mode: 0o700 });
  {
    let processo = null;
    try {
      let urlCdp, porta; ({ processo, urlCdp, porta } = await lancarChrome(chrome, perfil));
      const bw = await conectarWs(urlCdp);
      const s = { id: String(Date.now()), processo, porta, perfil, pastaDownloads, bw, seq: 1, espera: new Map(), abas: new Map(), quadros: new Set(), formularios: new Map(), ativa: null, console: [], rede: [], portao };
      bw.on('message', (raw) => aoReceber(s, raw));
      processo.on('exit', () => { if (sessao === s) sessao = null; for (const p of s.espera.values()) { clearTimeout(p.timer); p.falha(new Error('o navegador fechou')); } s.espera.clear(); });
      await cdp(s, 'Target.setDiscoverTargets', { discover: true });
      await negarDownloads(s); // download só com aprovação: o padrão é negar
      await cdp(s, 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
      if (!(await ate(() => s.ativa, 2000))) { // a aba inicial já existia: anexa à mão
        const alvo = (await cdp(s, 'Target.getTargets')).targetInfos?.find((t) => t.type === 'page');
        if (alvo) await cdp(s, 'Target.attachToTarget', { targetId: alvo.targetId, flatten: true });
        if (!(await ate(() => s.ativa, 3000))) throw new Error('nenhuma aba encontrada');
      }
      // ligação direta com a aba inicial: só para quem já usava `sessao.ws`/`idRef` (teste da onda 18)
      const alvos = await httpGet(`http://127.0.0.1:${porta}/json`), direto = Array.isArray(alvos) && alvos.find((t) => t.id === s.ativa);
      if (direto?.webSocketDebuggerUrl) { s.ws = await conectarWs(direto.webSocketDebuggerUrl); s.idRef = { current: 1 }; }
      return s;
    } catch (e) { try { processo?.kill('SIGKILL'); } catch {} throw new NavegadorIndisponivel(e.message); }
  }
}

export async function garantirSessao(opts = {}) {
  if (sessao) return sessao;
  abrindo ||= abrirSessao(opts).then((s) => { sessao = s; return s; }).finally(() => { abrindo = null; });
  return abrindo;
}

export function fecharSessao() {
  if (!sessao) return;
  const s = sessao; sessao = null;
  try { s.ws?.close(); } catch {}
  try { s.bw.close(); } catch {}
  try { s.processo.kill('SIGTERM'); } catch {}
}

const sidAtivo = (s) => s.abas.get(s.ativa)?.sid ?? (() => { throw new Error('nenhuma aba aberta no navegador do app'); })();
const naAba = (s, method, params, timeoutMs) => cdp(s, method, params, sidAtivo(s), timeoutMs);

// --- Ações ---

export async function abrir(url, opts = {}) {
  const s = await garantirSessao(opts);
  const r = await naAba(s, 'Page.navigate', { url });
  if (r?.errorText) return { ok: false, erro: /ERR_ABORTED|BLOCKED_BY_CLIENT/.test(r.errorText) ? 'a navegação não aconteceu (barrada pela regra de sites, ou virou download)' : `a página não abriu: ${mascarar(r.errorText, 120)}` };
  await new Promise((r2) => setTimeout(r2, 1000));
  return { ok: true, url };
}

export async function lerTexto(opts = {}) {
  const s = await garantirSessao(opts);
  const r = await naAba(s, 'Runtime.evaluate', {
    expression: 'document.body ? document.body.innerText : ""',
    returnByValue: true,
  });
  return { texto: (r?.result?.value || '').slice(0, 50000) };
}

export async function clicar(seletor, opts = {}) {
  const s = await garantirSessao(opts);
  const geo = await naAba(s, 'Runtime.evaluate', {
    expression: `(() => { const el = document.querySelector(${JSON.stringify(seletor)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width/2, y: r.y + r.height/2 }; })()`,
    returnByValue: true,
  });
  const box = geo?.result?.value;
  if (!box) return { ok: false, erro: `elemento não encontrado: ${seletor}` };
  await cliqueNoPonto(s, box.x, box.y);
  await new Promise((r) => setTimeout(r, 500));
  return { ok: true, seletor, x: box.x, y: box.y };
}
async function cliqueNoPonto(s, x, y) {
  await naAba(s, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await naAba(s, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

export async function digitar(seletor, texto, opts = {}) {
  const s = await garantirSessao(opts);
  const foco = await naAba(s, 'Runtime.evaluate', {
    expression: `(() => { const el = document.querySelector(${JSON.stringify(seletor)}); if (!el) return false; el.focus(); if ('value' in el) el.value = ''; el.dispatchEvent(new Event('input', {bubbles:true})); return true; })()`,
    returnByValue: true,
  });
  if (!foco?.result?.value) return { ok: false, erro: `elemento não encontrado: ${seletor}` };
  for (const ch of String(texto)) {
    await naAba(s, 'Input.dispatchKeyEvent', { type: 'keyDown', text: ch });
    await naAba(s, 'Input.dispatchKeyEvent', { type: 'keyUp', text: ch });
  }
  await new Promise((r) => setTimeout(r, 300));
  return { ok: true, seletor, caracteres: texto.length };
}

export async function tirarPrint(opts = {}) {
  const s = await garantirSessao(opts);
  const r = await naAba(s, 'Page.captureScreenshot', { format: 'png' }, TIMEOUT_PRINT_MS);
  if (!r?.data) return { ok: false, erro: 'screenshot vazia' };
  const dirPrints = path.join(opts.dadosDir || path.join(HOME, '.koema/canvas-v2'), 'navegador-prints');
  fs.mkdirSync(dirPrints, { recursive: true, mode: 0o700 });
  const nome = `print-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
  const arquivo = path.join(dirPrints, nome);
  fs.writeFileSync(arquivo, Buffer.from(r.data, 'base64'), { mode: 0o600 });
  return { ok: true, arquivo, bytes: fs.statSync(arquivo).size };
}

export async function estado(opts = {}) {
  try {
    const s = sessao || await garantirSessao(opts);
    const urlR = await naAba(s, 'Runtime.evaluate', { expression: 'location.href', returnByValue: true });
    const tituloR = await naAba(s, 'Runtime.evaluate', { expression: 'document.title', returnByValue: true });
    return { ligado: true, url: urlR?.result?.value || '', titulo: tituloR?.result?.value || '', porta: s.porta, perfil: s.perfil };
  } catch (e) {
    return { ligado: false, erro: e.message };
  }
}

// --- Onda 19c · o que o painel ao vivo e as ferramentas de leitura usam. NADA aqui abre o Chrome: sem sessão, devolve vazio. ---

/** A sessão em curso (ou null). `id` muda a cada Chrome aberto: é a chave da gravação de passos. */
export const sessaoAtual = () => (sessao ? { id: sessao.id, porta: sessao.porta } : null);
export const abas = () => (sessao ? [...sessao.abas.values()].map((a) => ({ id: a.id, titulo: mascarar(a.titulo, 120), url: mascararUrl(a.url), ativa: a.id === sessao.ativa })) : []);
export function ativarAba(id) { if (!sessao?.abas.has(id)) return { ok: false, erro: 'aba não encontrada' }; sessao.ativa = id; return { ok: true }; }
/** Endereço da aba em uso SEM máscara: só para a regra de sites decidir (nunca vai à tela nem ao modelo). */
export const urlAtual = () => sessao?.abas.get(sessao.ativa)?.url || '';

// Leitura passiva de memória da própria instância, sem falar com o Chrome.
export function observarContexto() {
  const s = sessao, ativa = s?.abas.get(s.ativa);
  return { id: s?.id ?? null, aba: ativa?.id ?? null, endereco: ativa?.url ?? null, abas: s?.abas.size ?? 0 };
}
/** Print JPEG (base64) da aba em uso, para o painel e para a gravação de passos. */
export async function capturar({ qualidade = 55 } = {}) {
  if (!sessao?.abas.has(sessao.ativa)) return null;
  const r = await naAba(sessao, 'Page.captureScreenshot', { format: 'jpeg', quality: qualidade }, TIMEOUT_PRINT_MS).catch(() => null);
  return r?.data || null;
}
export const lerConsole = (n = 60) => (sessao ? sessao.console.slice(-n) : []);
export const lerRede = (n = 60) => (sessao ? sessao.rede.slice(-n).map(({ id: _id, ...r }) => r) : []);
// Gestos do dono quando ele assume o controle (coordenada = pixel do print, vista fixa).
export async function cliqueEm(x, y) { if (!sessao) return { ok: false, erro: 'o navegador do app não está aberto' }; await cliqueNoPonto(sessao, x, y); return { ok: true }; }
export async function inserirTexto(texto) { if (!sessao) return { ok: false, erro: 'o navegador do app não está aberto' }; await naAba(sessao, 'Input.insertText', { text: String(texto) }); return { ok: true }; }
export async function teclaEnter() {
  if (!sessao) return { ok: false, erro: 'o navegador do app não está aberto' };
  for (const type of ['keyDown', 'keyUp']) await naAba(sessao, 'Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  return { ok: true };
}

export function urlSegura(url) {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'file:';
  } catch { return false; }
}

export function seletorSeguro(sel) {
  if (typeof sel !== 'string' || sel.length > 200) return false;
  if (/expression\s*\(|javascript:|url\s*\(/i.test(sel)) return false;
  return true;
}
