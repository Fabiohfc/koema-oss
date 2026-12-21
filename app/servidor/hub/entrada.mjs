import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';


const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const igual = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const COOKIE = '__Host-koema_celular';
const DIA = 86400000;

export function criarEstado(arquivo) {
  // nada nasce em disco antes do primeiro pareamento: arquivo ausente = estado vazio
  const ler = () => { try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return { sessoes: {}, convite: null }; throw e; } };
  const salvar = d => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    const tmp = `${arquivo}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(d), { mode: 0o600 });
    fs.renameSync(tmp, arquivo);
  };
  return { ler, salvar, convidar() {
    const d = ler(), codigo = crypto.randomBytes(24).toString('base64url');
    d.convite = { hash: hash(codigo), expira: Date.now() + 7 * DIA };
    salvar(d); return codigo;
  } };
}

function entrada(nonce) {
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#101319"><title>Entrar na Koema</title>
<style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#101319;color:#f2f4f6;font:17px system-ui;min-height:100dvh;display:grid;place-items:center;padding:24px}main{width:100%;max-width:410px}small{color:#b5c1cf}h1{font-size:38px;margin-bottom:12px}p{line-height:1.55;color:#b5c1cf}input,button{font:inherit;width:100%;border-radius:12px;padding:15px;margin-top:12px}input{background:#1b222c;color:white;border:1px solid #637085}button{background:#b5e4ce;color:#102a20;border:0;font-weight:650;cursor:pointer}#estado{min-height:52px;color:#edcb94}label{display:block;margin-top:28px}a{color:#b5e4ce}</style>
<main><small>KOEMA · ACESSO PESSOAL</small><h1>Koema no celular</h1><p>Suas conversas e ferramentas do Z13, neste aparelho.</p><form><label for="codigo">Código de acesso</label><input id="codigo" name="codigo" type="password" autocomplete="one-time-code" required maxlength="128"><button>Conectar este aparelho</button></form><p id="estado" role="status"></p><p>Ative o Tailscale no celular. O Z13 precisa estar ligado e conectado.</p></main>
<script nonce="${nonce}">const f=document.querySelector('form'),s=document.querySelector('#estado'),i=document.querySelector('input');async function entrar(){s.textContent='Conectando…';try{const r=await fetch('/_celular/entrar',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({codigo:i.value})});if(!r.ok){s.textContent=r.status===429?'Muitas tentativas. Aguarde 15 minutos.':'Código inválido, expirado ou já utilizado.';return}location.replace(destino)}catch{s.textContent='Sem conexão com o Z13. Confira o Tailscale e tente de novo.'}}f.addEventListener('submit',e=>{e.preventDefault();entrar()});const destino=location.hash.startsWith('#/')?'/'+location.hash:'/';const q=new URLSearchParams(location.hash.slice(1));async function retomar(){try{const r=await fetch('/_celular/status');const d=r.ok?await r.json():null;if(d?.conectado){history.replaceState(null,'',destino);location.replace(destino);return}}catch{}if(q.has('parear')){i.value=q.get('parear');history.replaceState(null,'','/');entrar()}}retomar()</script></html>`;
}

// D1043 · a entrada agora mora no app e sobe sozinha (ver hub_servidor.mjs). Pareamento automático: o `tailscale serve` põe em cada pedido
// o login de quem chega (Tailscale-User-Login); se for o login do DONO desta máquina (lido de `tailscale status`), o aparelho entra sem
// código. Como a entrada só ouve em 127.0.0.1, esse cabeçalho só chega de fora pelo serve. O convite com código continua para quem não usa Tailscale.
// Rotas próprias do hub (não vão à ponte): POST /hub/sync (o celular sincroniza) e GET /hub/sobre.
export function criarEntrada({ origem, upstream = 'http://127.0.0.1:3030', estado, agora = Date.now, dono = () => null, hub = null }) {
  const publico = new URL(origem), alvo = new URL(upstream);
  if (!['127.0.0.1', 'localhost'].includes(alvo.hostname) || alvo.protocol !== 'http:') throw new Error('A ponte deve ser local');
  const seguro = publico.protocol === 'https:';
  if (!seguro && publico.hostname !== '127.0.0.1') throw new Error('Acesso remoto exige HTTPS');
  const nomeCookie = seguro ? COOKIE : 'koema_celular_teste';
  const cookie = (v, idade) => `${nomeCookie}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${idade}${seguro ? '; Secure' : ''}`;
  const tentativas = [];
  const autorizado = req => {
    const v = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${nomeCookie}=`))?.slice(nomeCookie.length + 1);
    if (v && estado.ler().sessoes[hash(v)]?.expira > agora()) return true;
    const login = req.headers['tailscale-user-login'], meu = dono();
    return typeof login === 'string' && typeof meu === 'string' && meu.length > 0 && igual(login.toLowerCase(), meu.toLowerCase());
  };
  const contexto = req => {
    // Um link vindo do chat pode abrir a página de entrada. APIs, scripts e
    // WebSockets continuam exigindo o próprio site, inclusive na mesma tailnet.
    const navegacao = req.method === 'GET' && ['/', '/index.html'].includes(req.url?.split('?')[0])
      && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document' && !req.headers.origin;
    return req.headers.host === publico.host && (!req.headers.origin || req.headers.origin === publico.origin)
      && (navegacao || !['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']));
  };
  const responder = (res, status, dado, extra = {}) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...extra });
    res.end(JSON.stringify(dado));
  };
  const cabecalhos = (req, ws = false) => {
    const h = { ...req.headers, host: alvo.host };
    for (const k of Object.keys(h)) if (/^(cookie|authorization|forwarded|x-forwarded-|tailscale-|x-koema-celular-|x-koema-app$)/i.test(k)) delete h[k];
    if (!ws && /^\/api\/k\/o2\/confirmar\/(?:modo|abrir|liberar)$/.test(req.url?.split('?')[0]) && autorizado(req)) {
      h['x-koema-celular-sessao'] = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${nomeCookie}=`))?.slice(nomeCookie.length + 1);
    }
    if (h.origin) h.origin = alvo.origin;
    if (h.referer) h.referer = alvo.origin + '/';
    if (!ws) { delete h.connection; delete h.upgrade; }
    return h;
  };
  const servidor = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, publico.origin);
      const contextoValido = contexto(req);
      // Custom Tabs e navegadores embutidos podem omitir Fetch Metadata ou
      // informar a origem do aplicativo Android. A entrada pública pode abrir
      // nesses contextos; conteúdo privado e APIs continuam no contexto próprio.
      const entradaPublica = req.headers.host === publico.host && req.method === 'GET'
        && ['/', '/index.html'].includes(url.pathname);
      if (!contextoValido && !entradaPublica) return responder(res, 403, { erro: 'origem não permitida' });
      if (url.pathname === '/_celular/status' && req.method === 'GET')
        return responder(res, 200, { conectado: Boolean(autorizado(req)) });
      if (url.pathname === '/_celular/entrar' && req.method === 'POST') {
        if (req.headers.origin !== publico.origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return responder(res, 403, { erro: 'origem não permitida' });
        while (tentativas.length && tentativas[0] < agora() - 900000) tentativas.shift();
        if (tentativas.length >= 20) return responder(res, 429, { erro: 'muitas tentativas' }, { 'retry-after': '900' });
        let corpo = '';
        for await (const b of req) { corpo += b; if (corpo.length > 1024) return responder(res, 413, { erro: 'pedido grande demais' }); }
        tentativas.push(agora());
        const c = JSON.parse(corpo), d = estado.ler();
        if (typeof c.codigo !== 'string' || !d.convite || d.convite.expira <= agora() || !igual(hash(c.codigo), d.convite.hash)) return responder(res, 401, { erro: 'código inválido' });
        const sessao = crypto.randomBytes(32).toString('base64url');
        for (const [k, v] of Object.entries(d.sessoes)) if (v.expira <= agora()) delete d.sessoes[k];
        d.sessoes[hash(sessao)] = { criado: agora(), expira: agora() + 30 * DIA };
        d.convite = null; estado.salvar(d); tentativas.length = 0;
        return responder(res, 200, { conectado: true }, { 'set-cookie': cookie(sessao, 30 * 86400) });
      }
      if (!contextoValido || !autorizado(req)) {
        if (req.method !== 'GET' || (url.pathname !== '/' && url.pathname !== '/index.html')) return responder(res, 401, { erro: 'Conecte este aparelho à Koema.' });
        const nonce = crypto.randomBytes(18).toString('base64');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'` });
        return res.end(entrada(nonce));
      }
      if (url.pathname === '/_celular/sair' && req.method === 'POST') {
        if (req.headers.origin !== publico.origin) return responder(res, 403, { erro: 'origem não permitida' });
        const v = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${nomeCookie}=`))?.slice(nomeCookie.length + 1);
        const d = estado.ler(); delete d.sessoes[hash(v)]; estado.salvar(d);
        return responder(res, 200, { desconectado: true }, { 'set-cookie': cookie('', 0), 'clear-site-data': '"cache", "cookies", "storage"' });
      }
      if (url.pathname === '/hub/sobre' && req.method === 'GET') return responder(res, 200, hub ? hub.sobre() : { hub: false });
      if (url.pathname === '/hub/sync' && req.method === 'POST') {
        if (!hub) return responder(res, 404, { erro: 'hub desligado nesta máquina' });
        if (req.headers.origin !== publico.origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return responder(res, 403, { erro: 'origem não permitida' });
        let corpo = '';
        for await (const b of req) { corpo += b; if (corpo.length > 4 * 1024 * 1024) return responder(res, 413, { erro: 'pedido grande demais' }); }
        return responder(res, 200, hub.sync(JSON.parse(corpo)));
      }
      // O token do gateway legado nunca é publicado pela entrada móvel.
      if (url.pathname === '/api/gateway-token') return responder(res, 403, { erro: 'rota indisponível neste acesso' });
      const sobe = http.request(alvo, { method: req.method, path: req.url, headers: cabecalhos(req) }, r => {
        const h = { ...r.headers, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
        delete h['set-cookie']; delete h['access-control-allow-origin'];
        if (h.location?.startsWith(alvo.origin)) h.location = publico.origin + h.location.slice(alvo.origin.length);
        res.writeHead(r.statusCode, h); r.pipe(res);
      });
      sobe.on('error', () => { if (!res.headersSent) responder(res, 502, { erro: 'O app Koema no Z13 está desconectado. Tente novamente.' }); else res.destroy(); });
      res.on('close', () => { if (!res.writableFinished) sobe.destroy(); });
      req.pipe(sobe);
    } catch { if (!res.headersSent) responder(res, 400, { erro: 'pedido inválido' }); else res.destroy(); }
  });
  servidor.on('upgrade', (req, socket, head) => {
    if (!contexto(req) || req.headers.origin !== publico.origin || !autorizado(req)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return;
    }
    const sobe = http.request(alvo, { method: 'GET', path: req.url, headers: cabecalhos(req, true) });
    sobe.on('upgrade', (r, remoto, resto) => {
      socket.write(`HTTP/1.1 ${r.statusCode} ${r.statusMessage}\r\n` + Object.entries(r.headers).map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n');
      if (resto.length) socket.write(resto);
      if (head.length) remoto.write(head);
      socket.pipe(remoto).pipe(socket);
      remoto.on('error', () => socket.destroy()); socket.on('error', () => remoto.destroy());
      socket.on('close', () => remoto.destroy()); remoto.on('close', () => socket.destroy());
    });
    sobe.on('response', r => { r.resume(); socket.end(`HTTP/1.1 ${r.statusCode} Rejected\r\nConnection: close\r\n\r\n`); });
    sobe.on('error', () => socket.destroy()); socket.on('error', () => sobe.destroy()); sobe.end();
  });
  return servidor;
}
