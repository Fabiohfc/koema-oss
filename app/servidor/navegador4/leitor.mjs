// NAV4 · fatia 1 · o agente SÓ LÊ. Abrir URL, ler o texto, listar e seguir links, rolar e tirar print — nada além disso existe aqui: sem digitar, sem formulário, sem login,
// sem Assumir/Devolver, sem cartão, sem controle compartilhado com o dono (os 3 altos da NAV3 nasceram dessas camadas). O isolamento é o da NAV3 (Steel em contêiner sem rede +
// proxy com lista); o portão é uma decisão pura por pedido (decidirLeitura) aplicada pelo Fetch em TODO alvo, falhando fechado.
import crypto from 'node:crypto';
import { conectarWsUnix } from '../navegador3/ws_unix.mjs';
import { ehNunca } from '../navegador3/nunca.mjs';
import { decidirLeitura, validarUrlAbrir, noLista } from './decidir_leitura.mjs';

const falha = (status, msg) => Object.assign(new Error(msg), { status });
const TETO_TEXTO = 20000, TETO_LINKS = 100, TETO_ROLAR = 5000;
const BLOQUEAR_WS = ['ws://*', 'wss://*']; // best-effort (não basta: a prova no host mostrou que o WebSocket chegou ao site mesmo assim)
// WebSocket NÃO passa pelo Fetch do CDP (o Chrome o leva pelo túnel CONNECT do proxy) e URLBlocklist só vale para navegação. O que fecha: (1) este script, injetado em TODO documento novo de aba e de iframe ANTES dos scripts da página, remove o construtor; (2) workers são FECHADOS ao anexar (o script não vale dentro deles).
const NEUTRALIZA_WS = `(() => { const ruim = function WebSocket() { throw new DOMException('WebSocket bloqueado: o navegador do agente só lê', 'SecurityError'); };
  for (const k of ['WebSocket', 'WebSocketStream']) { try { Object.defineProperty(globalThis, k, { value: k === 'WebSocket' ? ruim : undefined, writable: false, configurable: false }); } catch (e) { /* já definido */ } } })();`;
const TIPOS_WORKER = ['worker', 'service_worker', 'shared_worker'];

export async function criarLeitor({ apiSock, permitidos = [], observar = () => {}, mascararUrl = (u) => u, limpar = (t) => t, prazoNavMs = 20000 } = {}) {
  const ws = await conectarWsUnix({ socketPath: apiSock, caminho: '/' });
  const pend = new Map(), sessoes = new Map(), ouvintes = new Set(), negados = [];
  let seq = 1, ativa = null, fechado = false, fila = Promise.resolve();
  const cdp = (method, params = {}, sessionId, ms = 8000) => new Promise((ok, no) => {
    const id = seq++, t = setTimeout(() => { pend.delete(id); no(new Error(`CDP: timeout em ${method}`)); }, ms);
    pend.set(id, { ok: (r) => { clearTimeout(t); ok(r); }, no: (e) => { clearTimeout(t); no(e); } });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const aguardar = (method, sid, ms) => new Promise((ok) => { const o = { method, sid, ok: (v) => { clearTimeout(t); ouvintes.delete(o); ok(v); } }, t = setTimeout(() => { ouvintes.delete(o); ok(null); }, ms); ouvintes.add(o); });
  const negar = (p, sid, motivo) => {
    let host = '?'; try { host = new URL(p.request?.url).hostname; } catch { /* url inválida */ }
    negados.push({ em: Date.now(), host, metodo: String(p.request?.method ?? '?').slice(0, 12), motivo }); if (negados.length > 50) negados.shift(); observar({ evento: 'negado', host, motivo });
    cdp('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }, sid).catch(() => {});
  };
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.id != null && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); return m.error ? p.no(new Error(m.error.message || 'CDP erro')) : p.ok(m.result); }
    const sid = m.sessionId;
    for (const o of [...ouvintes]) if (o.method === m.method && o.sid === sid) o.ok(m.params ?? {});
    if (m.method === 'Target.attachedToTarget') {
      const ti = m.params.targetInfo, s2 = m.params.sessionId;
      if (ti.type === 'page') {
        const jaTem = [...sessoes.values()].find((x) => x.tipo === 'page');
        if (jaTem && jaTem.targetId === ti.targetId) { void Promise.resolve(jaTem.pronto).catch(() => {}).then(() => (sessoes.has(jaTem.sid) ? cdp('Runtime.runIfWaitingForDebugger', {}, s2).catch(() => {}) : null)).then(() => cdp('Target.detachFromTarget', { sessionId: s2 }).catch(() => {})); return; } // só retoma depois que o portão da sessão ORIGINAL subiu (se ela falhou e foi fechada, só solta) // uma sessão por aba; o anexo repetido (troca de processo na navegação) é RETOMADO antes de soltar, senão o documento novo fica parado
        if (jaTem) { void cdp('Target.closeTarget', { targetId: ti.targetId }).catch(() => {}); observar({ evento: 'aba-extra-fechada' }); return; } // popup/aba nova: o leitor tem UMA aba
      }
      if (TIPOS_WORKER.includes(ti.type)) { void cdp('Target.closeTarget', { targetId: ti.targetId }).catch(() => {}); observar({ evento: 'worker-fechado', tipo: ti.type }); return; } // o script anti-WebSocket não vale em worker: o leitor não os tem
      const ent = { targetId: ti.targetId, tipo: ti.type, url: ti.url, titulo: ti.title, sid: s2, pronto: null }; sessoes.set(s2, ent);
      // Fetch em TODO alvo (aba, iframe fora do processo, worker). Sem Fetch ligado o alvo NÃO é liberado e é fechado (falha fechada).
      ent.pronto = (async () => {
        try {
          if (ti.type === 'page' || ti.type === 'iframe') await cdp('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, s2); // alvos ANINHADOS (iframe fora do processo, worker) desta sessão também passam pelo portão
          if (ti.type === 'page') { await cdp('Network.enable', {}, s2); await cdp('Network.setBlockedURLs', { urls: BLOQUEAR_WS }, s2); }
          if (ti.type === 'page' || ti.type === 'iframe') { await cdp('Page.enable', {}, s2); await cdp('Page.addScriptToEvaluateOnNewDocument', { source: NEUTRALIZA_WS, runImmediately: true }, s2); } // sem o script a aba/iframe NÃO é liberada
          await cdp('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, s2);
        } catch { observar({ evento: 'sem-fetch', alvo: ti.targetId, tipo: ti.type }); sessoes.delete(s2); if (ativa === s2) ativa = null; void cdp('Target.closeTarget', { targetId: ti.targetId }).catch(() => {}); return; }
        if (ti.type === 'page' && sessoes.has(s2)) ativa = s2; // só agora a aba pode receber operações do agente (antes: Page.navigate podia sair antes do portão)
        cdp('Runtime.runIfWaitingForDebugger', {}, s2).catch(() => {});
      })();
    } else if (m.method === 'Target.detachedFromTarget') { sessoes.delete(m.params.sessionId); if (ativa === m.params.sessionId) ativa = [...sessoes.entries()].filter(([, v]) => v.tipo === 'page').map(([k]) => k).at(-1) ?? null; }
    else if (m.method === 'Target.targetInfoChanged') { for (const s of sessoes.values()) if (s.targetId === m.params.targetInfo.targetId) { s.url = m.params.targetInfo.url; s.titulo = m.params.targetInfo.title; } }
    else if (m.method === 'Page.javascriptDialogOpening') void cdp('Page.handleJavaScriptDialog', { accept: false }, sid).catch(() => {}); // alert/confirm/prompt nunca prendem a aba nem recebem resposta
    else if (m.method === 'Fetch.requestPaused') {
      let d; try { d = decidirLeitura({ ...m.params.request, resourceType: m.params.resourceType }, { permitidos }); } catch { d = { ok: false, motivo: 'erro na decisão' }; } // falha fechada
      if (d.ok) cdp('Fetch.continueRequest', { requestId: m.params.requestId }, sid).catch(() => negar(m.params, sid, 'continuar falhou')); else negar(m.params, sid, d.motivo);
    }
  });
  ws.on('close', () => { fechado = true; for (const p of pend.values()) p.no(new Error('CDP: ligação fechada')); pend.clear(); });
  // Downloads fechados no navegador inteiro: se não der para fechar, o leitor nem sobe (e a ligação CDP não fica aberta).
  try {
    await cdp('Browser.setDownloadBehavior', { behavior: 'deny' });
    await cdp('Target.setDiscoverTargets', { discover: true });
    await cdp('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    const existentes = (await cdp('Target.getTargets')).targetInfos.filter((t) => t.type === 'page');
    { const fim = Date.now() + 1500; while (!sessoes.size && Date.now() < fim) await new Promise((r) => setTimeout(r, 40)); } // o autoattach anexa as abas existentes; só se nada anexou é que se anexa à mão
    for (const t of existentes.slice(0, 1)) if (![...sessoes.values()].some((x) => x.targetId === t.targetId)) await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true });
    for (const t of existentes.slice(1)) void cdp('Target.closeTarget', { targetId: t.targetId }).catch(() => {}); // abas que já existiam além da primeira: fechadas
  } catch (e) { fechado = true; try { ws.close(); } catch { /* já fechada */ } throw e; }
  const esperaAtiva = async () => { const fim = Date.now() + 5000; while (!ativa && Date.now() < fim) await new Promise((r) => setTimeout(r, 40)); if (!ativa) throw falha(409, 'nenhuma aba aberta'); return ativa; };
  const viva = () => { if (fechado) throw falha(409, 'o leitor está fechado'); };
  const serie = (fn) => { const p = fila.then(() => { viva(); return fn(); }); fila = p.catch(() => {}); return p; }; // uma operação por vez
  const urlAtual = (sid) => String(sessoes.get(sid)?.url ?? '');
  // só about:blank é lido sem host; qualquer outro esquema, URL desconhecida/inválida ou host fora da lista = proibido (falha fechada)
  const hostProibido = (u) => { try { const x = new URL(u); if (!/^https?:$/.test(x.protocol)) return u !== 'about:blank'; return ehNunca(x.hostname) || !noLista(x.hostname, permitidos); } catch { return true; } };
  const avaliar = async (expr, sid) => (await cdp('Runtime.evaluate', { expression: expr, returnByValue: true }, sid)).result?.value;

  const abrirInterno = async (url) => {
    const alvo = validarUrlAbrir(url, permitidos), sid = await esperaAtiva(), marca = `m${crypto.randomBytes(6).toString('hex')}`, limite = Date.now() + prazoNavMs;
    await avaliar(`window.__nav4 = '${marca}'`, sid).catch(() => {}); // marca o documento de agora: se ele ainda a tem quando o load event chega, o evento era de uma carga ANTERIOR (ex.: página de erro do ataque anterior)
    const carregou = aguardar('Page.loadEventFired', sid, prazoNavMs);
    const r = await cdp('Page.navigate', { url: alvo }, sid, 30000);
    if (r.errorText) throw falha(/BLOCKED_BY_CLIENT/i.test(r.errorText) ? 403 : 502, /BLOCKED_BY_CLIENT/i.test(r.errorText) ? 'bloqueado pela política de leitura (destino, método ou lista)' : r.errorText);
    let fim = await carregou;
    while (fim !== null && Date.now() < limite && (await avaliar('window.__nav4', sid).catch(() => null)) === marca) fim = await aguardar('Page.loadEventFired', sid, Math.max(1, limite - Date.now()));
    while (fim !== null && Date.now() < limite && ['loading', 'interactive'].includes(await avaliar('document.readyState', sid).catch(() => null))) await new Promise((r) => setTimeout(r, 80)); // o load event pode ter sido de outra carga: só devolve com o documento de agora pronto
    return { url: mascararUrl(urlAtual(sid)), titulo: limpar(String(sessoes.get(sid)?.titulo ?? '')).slice(0, 200), carregou: fim !== null };
  };
  const linksBrutos = async (sid) => {
    const v = await avaliar(`({ u: location.href, l: [...document.querySelectorAll('a[href]')].slice(0, 300).map((a) => ({ t: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 80), h: a.href })) })`, sid);
    if (hostProibido(v?.u ?? '')) throw falha(403, 'o documento mudou para fora da lista durante a leitura');
    const l = (Array.isArray(v?.l) ? v.l : []).filter((x) => typeof x?.h === 'string' && /^https?:\/\//i.test(x.h)).slice(0, TETO_LINKS); l.doc = String(v.u); return l;
  };
  const versaoDe = (l) => crypto.createHash('sha1').update(JSON.stringify([l.doc ?? '', l.map((x) => x.h)])).digest('hex').slice(0, 12); // inclui a URL do documento: mesmos hrefs em páginas diferentes = versões diferentes

  return {
    abrir: (url) => serie(() => abrirInterno(url)),
    texto: () => serie(async () => {
      const sid = await esperaAtiva(); if (hostProibido(urlAtual(sid))) throw falha(403, 'a página atual está fora da lista');
      const r = await avaliar(`({ u: location.href, t: document.body ? document.body.innerText.slice(0, ${TETO_TEXTO}) : '' })`, sid); if (hostProibido(r?.u ?? '')) throw falha(403, 'o documento mudou para fora da lista durante a leitura'); // o dado vem do MESMO documento que foi checado
      return { url: mascararUrl(String(r.u)), texto: limpar(String(r.t ?? '')) }; // innerText não traz o valor de campos
    }),
    links: () => serie(async () => {
      const sid = await esperaAtiva(); if (hostProibido(urlAtual(sid))) throw falha(403, 'a página atual está fora da lista'); const l = await linksBrutos(sid);
      return { versao: versaoDe(l), links: l.map((x, i) => { let h = ''; try { h = new URL(x.h).hostname; } catch { /* inválido */ } return { i, texto: limpar(x.t), href: mascararUrl(x.h), seguivel: Boolean(h) && !ehNunca(h) && noLista(h, permitidos) }; }) };
    }),
    // seguir = abrir o href daquele link (não clica: handler de JS da página não roda). `versao` precisa bater com a lista de agora; senão 409 (a página mudou).
    seguir: ({ i, versao } = {}) => serie(async () => {
      const sid = await esperaAtiva(); if (hostProibido(urlAtual(sid))) throw falha(403, 'a página atual está fora da lista');
      const l = await linksBrutos(sid); if (!Number.isInteger(i) || i < 0 || i >= l.length) throw falha(404, 'link inexistente'); if (versaoDe(l) !== versao) throw falha(409, 'a página mudou: liste os links de novo');
      return abrirInterno(l[i].h);
    }),
    rolar: (dy) => serie(async () => {
      if (typeof dy !== 'number' || !Number.isFinite(dy) || Math.abs(dy) > TETO_ROLAR) throw falha(400, `rolar: número entre -${TETO_ROLAR} e ${TETO_ROLAR}`);
      const sid = await esperaAtiva(); const r = await avaliar(`(window.scrollBy(0, ${Math.trunc(dy)}), [Math.round(window.scrollY), document.documentElement.scrollHeight])`, sid);
      return { y: Array.isArray(r) ? r[0] : null, altura: Array.isArray(r) ? r[1] : null };
    }),
    print: () => serie(async () => {
      const sid = await esperaAtiva(); if (hostProibido(urlAtual(sid))) throw falha(403, 'a página atual está fora da lista');
      const r = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 55 }, sid, 15000);
      if (hostProibido(String(await avaliar('location.href', sid) ?? ''))) throw falha(403, 'o documento mudou para fora da lista durante o print'); // a imagem de outro documento não sai
      return { imagem: r.data };
    }),
    estado: () => ({ ligado: !fechado, pagina: sessoes.get(ativa)?.url ? mascararUrl(sessoes.get(ativa).url) : null, alvos: sessoes.size, negados: negados.slice() }),
    sessoes: () => [...sessoes.entries()].map(([k, v]) => [k, { tipo: v.tipo, url: mascararUrl(String(v.url ?? '')), titulo: limpar(String(v.titulo ?? '')) }]), // diagnóstico mascarado; o CDP cru NÃO é exposto (daria acesso a Input etc.)
    fechar() { fechado = true; try { ws.close(); } catch { /* fechado */ } },
  };
}
