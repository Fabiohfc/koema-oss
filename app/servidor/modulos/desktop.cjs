// Mesmo host no app e no teste Electron. Nenhum token da interface entra aqui.
const crypto = require('node:crypto');
const PREFIXO = /^\/m\/(?:[a-z][a-z0-9-]{1,30}[a-z0-9]\/\d{1,4}\.\d{1,4}\.\d{1,4}|~[a-f0-9]{16}\/p)\/$/;
const ARQUIVO = /^(?:[a-z0-9][a-z0-9_-]{0,30}\/){0,2}[a-z0-9][a-z0-9_-]{0,40}\.(html|js|css|json|png|txt)$/;
function politica(origem, prefixo) {
  if (new URL(origem).origin !== origem || !PREFIXO.test(prefixo)) throw new Error('Endereço de módulo inválido.');
  return (bruta) => {
    try {
      const u = new URL(bruta);
      return u.origin === origem && !u.username && !u.password && !u.search && !u.hash
        && bruta === origem + u.pathname && u.pathname.startsWith(prefixo) && ARQUIVO.test(u.pathname.slice(prefixo.length));
    } catch { return false; }
  };
}
function recorta(b, area) {
  const n = (v) => typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
  const x = Math.max(0, Math.min(area.width, n(b?.x))), y = Math.max(0, Math.min(area.height, n(b?.y)));
  return { x, y, width: Math.max(0, Math.min(area.width - x, n(b?.width))), height: Math.max(0, Math.min(area.height - y, n(b?.height))) };
}
function politicaRede(hosts = []) {
  if (!Array.isArray(hosts) || hosts.length > 10 || hosts.some((h) => typeof h !== 'string' || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h))) throw new Error('Lista de sites inválida.');
  const aprovados = new Set(hosts);
  return (bruta) => { try { const u = new URL(bruta); return u.protocol === 'https:' && !u.username && !u.password && !u.port && aprovados.has(u.hostname); } catch { return false; } };
}
async function criarVista({ electron, janela, origem, prefixo, entrada, chave, preload, hosts = [], aoEstado = () => {} }) {
  const permite = politica(origem, prefixo), url = origem + prefixo + entrada;
  if (!chave || !permite(url)) throw new Error('Abra pela ponte que o próprio app iniciou.');
  const s = electron.session.fromPartition(`modulo-${crypto.randomUUID()}`, { cache: false });
  const permiteRede = politicaRede(hosts);
  await s.setProxy({ proxyRules: 'socks5://127.0.0.1:9', proxyBypassRules: [`<-loopback>`, new URL(origem).host, ...hosts.map((h) => `https://${h}:443`)].join(';') });
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !(permite(d.url) && d.method === 'GET') && !permiteRede(d.url) }));
  s.webRequest.onBeforeSendHeaders((d, cb) => {
    const h = {};
    for (const [k, v] of Object.entries(d.requestHeaders)) if (!/^(cookie|authorization|x-koema-)/i.test(k)) h[k] = v;
    if (permite(d.url) && d.method === 'GET') { h['x-koema-app'] = chave; h['x-koema-modulo'] = prefixo; }
    cb({ requestHeaders: h });
  });
  s.setPermissionRequestHandler((_w, _p, cb) => cb(false)); s.setPermissionCheckHandler(() => false);
  s.on('will-download', (e) => e.preventDefault());
  const vista = new electron.WebContentsView({ webPreferences: { session: s, sandbox: true, contextIsolation: true,
    nodeIntegration: false, webSecurity: true, devTools: false, disableDialogs: true, ...(preload ? { preload } : {}) } });
  const wc = vista.webContents;
  wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'); wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  const navegar = (e, u) => { if (!permite(typeof u === 'string' ? u : u.url)) e.preventDefault(); };
  wc.on('will-navigate', navegar); wc.on('will-redirect', navegar);
  wc.on('will-frame-navigate', (e) => { if (!e.isMainFrame || !permite(e.url)) e.preventDefault(); });
  wc.on('will-attach-webview', (e) => e.preventDefault());
  wc.on('content-bounds-updated', (e) => e.preventDefault());
  let fechada = false, anexada = false, bloqueada = false, bounds = { x: 0, y: 0, width: 0, height: 0 };
  function esconder() { if (anexada && !janela.isDestroyed()) janela.contentView.removeChildView(vista); anexada = false; }
  function posicionar(b) {
    bounds = recorta(b, janela.getContentBounds());
    if (fechada || bloqueada || !bounds.width || !bounds.height || !janela.isVisible()) return esconder();
    vista.setBounds(bounds); if (!anexada) { janela.contentView.addChildView(vista); anexada = true; }
  }
  const hostNavega = () => fechar(), resize = () => esconder();
  function fechar() {
    if (fechada) return;
    fechada = true; esconder(); janela.off('resize', resize); janela.off('hide', esconder); janela.off('closed', fechar);
    janela.webContents.off('did-start-navigation', hostNavega);
    if (!wc.isDestroyed()) wc.close({ waitForBeforeUnload: false });
    void s.clearStorageData().catch(() => {}); void s.closeAllConnections().catch(() => {});
  }
  janela.on('resize', resize); janela.on('hide', esconder); janela.once('closed', fechar);
  janela.webContents.on('did-start-navigation', hostNavega);
  wc.on('unresponsive', () => { esconder(); aoEstado('O módulo parou de responder. Feche e abra outro.'); });
  wc.on('render-process-gone', () => { esconder(); aoEstado('O módulo encerrou. O app continua disponível.'); });
  const pronta = wc.loadURL(url).catch(() => { if (!fechada) aoEstado('Não deu para abrir o módulo. Confira se está ligado.'); });
  return { vista, wc, s, pronta, prefixo, permite, posicionar, fechar, esconder,
    bloquear(v) { bloqueada = Boolean(v); if (bloqueada) esconder(); else posicionar(bounds); }, get anexada() { return anexada; } };
}
module.exports = { criarVista, politica, politicaRede, recorta, PREFIXO };
