// NAV4 · fatia 1 · o agente só LÊ. CDP FALSO (servidorWsUnix): nenhum navegador, nenhum podman, nenhuma rede.
// Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/nav4_leitura_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { servidorWsUnix } from '../servidor/navegador3/ws_unix.mjs';
import { decidirLeitura, validarUrlAbrir } from '../servidor/navegador4/decidir_leitura.mjs';
import { criarLeitor } from '../servidor/navegador4/leitor.mjs';

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'nav4-')));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const LISTA = ['exemplo.com', '*.docs.exemplo.org'];
const esp = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;

// ── o CDP falso: registra tudo que o leitor manda e deixa o teste empurrar eventos ─────────────────────────────
async function falso({ alvos = [{ id: 'T1', type: 'page', url: 'about:blank' }], semFetch = new Set(), navErro = null, avalia = () => undefined, semDownload = false, atrasoFetch = 0 } = {}) {
  // Windows: soquete local é pipe nomeado (\\.\pipe\…), não arquivo
  const sock = process.platform === 'win32' ? `\\\\.\\pipe\\${path.basename(TMP)}-cdp${++n}` : path.join(TMP, `cdp${++n}.sock`), chamadas = [], tempos = {}; let empurra = null;
  const srv = await servidorWsUnix(sock, (txt, resp) => {
    empurra = resp; const m = JSON.parse(txt); chamadas.push(m);
    const r = (result = {}) => resp(JSON.stringify({ id: m.id, result })), e = (message) => resp(JSON.stringify({ id: m.id, error: { message } }));
    const ev = (method, params, sessionId) => resp(JSON.stringify({ method, params, ...(sessionId ? { sessionId } : {}) }));
    switch (m.method) {
      case 'Browser.setDownloadBehavior': return semDownload ? e('não suportado') : r();
      case 'Target.getTargets': return r({ targetInfos: alvos.map((a) => ({ targetId: a.id, type: a.type, url: a.url, title: '' })) });
      case 'Target.setAutoAttach': r(); for (const a of alvos) setTimeout(() => ev('Target.attachedToTarget', { sessionId: `S${a.id}`, targetInfo: { targetId: a.id, type: a.type, url: a.url, title: '' } }), 20); return undefined;
      case 'Fetch.enable': if (semFetch.has(m.sessionId)) return e('Fetch indisponível'); if (atrasoFetch) { setTimeout(() => { tempos.fetch = Date.now(); r(); }, atrasoFetch); return undefined; } tempos.fetch = Date.now(); return r();
      case 'Page.navigate': {
        tempos.nav = Date.now();
        if (navErro) return r({ errorText: navErro });
        r({ frameId: 'F' }); const u = m.params.url; setTimeout(() => { ev('Target.targetInfoChanged', { targetInfo: { targetId: 'T1', url: u, title: `Título de ${new URL(u).hostname}` } }); ev('Page.loadEventFired', { timestamp: 1 }, m.sessionId); }, 10); return undefined;
      }
      case 'Runtime.evaluate': return r({ result: { value: avalia(m.params.expression) } });
      case 'Page.captureScreenshot': return r({ data: 'SU1BR0VN' });
      default: return r();
    }
  });
  return { sock, chamadas, tempos, srv, evento: (method, params, sessionId) => empurra(JSON.stringify({ method, params, ...(sessionId ? { sessionId } : {}) })), metodos: () => chamadas.map((c) => c.method) };
}
async function leitor(opcoes = {}, permitidos = LISTA) { const f = await falso(opcoes); const l = await criarLeitor({ apiSock: f.sock, permitidos }); await esp(80); return { f, l, fim: () => { l.fechar(); f.srv.fechar(); } }; }

test('decidirLeitura: só GET http(s) sem corpo, de destino da lista, fora de "nunca" e do loopback do Steel', () => {
  const d = (req) => decidirLeitura({ method: 'GET', resourceType: 'Other', ...req }, { permitidos: LISTA });
  assert.equal(d({ url: 'https://exemplo.com/a?b=1' }).ok, true); assert.equal(d({ url: 'http://exemplo.com/' }).ok, true); assert.equal(d({ url: 'https://x.docs.exemplo.org/p' }).ok, true);
  for (const [req, motivo] of [[{ url: 'https://exemplo.com/', method: 'POST' }, /só leitura/], [{ url: 'https://exemplo.com/', method: 'post' }, /só leitura/], [{ url: 'https://exemplo.com/', method: 'PUT' }, /só leitura/], [{ url: 'https://exemplo.com/', method: 'OPTIONS' }, /só leitura/],
    [{ url: 'https://exemplo.com/', hasPostData: true }, /corpo/], [{ url: 'https://exemplo.com/', postData: '' }, /corpo/], [{ url: 'https://outro.com/' }, /fora da lista/], [{ url: 'https://docs.exemplo.org/' }, /fora da lista/],
    [{ url: 'https://evilexemplo.com/' }, /fora da lista/], [{ url: 'https://exemplo.com.evil.test/' }, /fora da lista/], [{ url: 'https://app.empresa.example/' }, /nunca/], [{ url: 'https://x.sharepoint.com/' }, /nunca/],
    [{ url: 'https://u:p@exemplo.com/' }, /usuário/], [{ url: 'ws://exemplo.com/s' }, /esquema/], [{ url: 'file:///etc/passwd' }, /esquema/], [{ url: 'javascript:alert(1)' }, /esquema/], [{ url: 'blob:https://exemplo.com/x' }, /esquema/],
    [{ url: 'http://127.0.0.1:3000/v1/x' }, /interno/], [{ url: 'http://localhost:9222/json' }, /interno/], [{ url: 'não é url' }, /inválida/], [{ url: 'data:text/html,<h1>x</h1>', resourceType: 'Document' }, /data:/]]) {
    const r = d(req); assert.equal(r.ok, false, JSON.stringify(req)); assert.match(r.motivo, motivo, JSON.stringify(req));
  }
  assert.equal(d({ url: 'https://exemplo.com/x', method: 'get' }).ok, true, 'método minúsculo é GET'); assert.equal(d({ url: 'https://evildocs.exemplo.org/' }).ok, false, 'curinga exige o ponto'); assert.equal(decidirLeitura({ method: 'GET', url: 'https://app.empresa.example/' }, { permitidos: ['*.empresa.example', 'empresa.example'] }).ok, false, 'nunca vence a lista');
  assert.equal(d({ url: 'data:image/png;base64,AAAA', resourceType: 'Image' }).ok, true); assert.equal(decidirLeitura(null, { permitidos: LISTA }).ok, false);
});

test('validarUrlAbrir: só http(s) da lista, sem usuário/senha, tamanho limitado; "nunca" = 403 e fora da lista = 403', () => {
  assert.equal(validarUrlAbrir('https://exemplo.com/a', LISTA), 'https://exemplo.com/a');
  const quer = (u, status) => assert.throws(() => validarUrlAbrir(u, LISTA), (e) => e.status === status, String(u).slice(0, 60));
  quer('ftp://exemplo.com/', 400); quer('javascript:alert(1)', 400); quer('https://u:p@exemplo.com/', 400); quer('x'.repeat(2001), 400); quer('https://exemplo.com/' + 'a'.repeat(2001), 400); assert.throws(() => validarUrlAbrir('https://app.empresa.example/', ['empresa.example', '*.empresa.example']), (e) => e.status === 403 && /nunca/.test(e.message)); quer('', 400); quer(null, 400); quer('https://tenant.sharepoint.com/', 403); quer('https://app.empresa.example/', 403); quer('https://outro.com/', 403);
});

test('a SUPERFÍCIE do leitor é só leitura: nada de digitar, assumir, cartão, controle, formulário ou login', async () => {
  const { l, fim } = await leitor(); try {
    assert.deepEqual(Object.keys(l).sort(), ['abrir', 'estado', 'fechar', 'links', 'print', 'rolar', 'seguir', 'sessoes', 'texto'].sort());
    for (const proibido of ['digitar', 'assumir', 'devolver', 'pausar', 'gesto', 'dono', 'controle', 'responder', 'aprovacoes', 'clicar', 'enviar', 'login']) assert.equal(proibido in l, false, proibido);
  } finally { fim(); }
});

test('subida: downloads negados no navegador, Fetch em TODO alvo (aba, iframe, worker), bloqueio de WebSocket, e nenhum método de entrada é enviado em nenhuma operação', async () => {
  const { f, l, fim } = await leitor({ alvos: [{ id: 'T1', type: 'page', url: 'about:blank' }, { id: 'W1', type: 'worker', url: 'https://exemplo.com/w.js' }, { id: 'I1', type: 'iframe', url: 'https://exemplo.com/i' }],
    avalia: (x) => (/querySelectorAll/.test(x) ? { u: 'https://exemplo.com/', l: [{ t: 'Docs', h: 'https://exemplo.com/docs' }] } : /innerText.slice/.test(x) ? { u: 'https://exemplo.com/', t: 'texto da página' } : /scrollBy/.test(x) ? [100, 5000] : /^location\.href$/.test(x.trim()) ? 'https://exemplo.com/' : undefined) });
  try {
    const dl = f.chamadas.find((c) => c.method === 'Browser.setDownloadBehavior'); assert.equal(dl.params.behavior, 'deny');
    for (const sid of ['ST1', 'SI1']) assert.ok(f.chamadas.some((c) => c.method === 'Fetch.enable' && c.sessionId === sid), `sem Fetch em ${sid}`);
    for (const sid of ['ST1', 'SI1']) { const x = f.chamadas.find((c) => c.method === 'Page.addScriptToEvaluateOnNewDocument' && c.sessionId === sid); assert.ok(x && /WebSocket/.test(x.params.source) && x.params.runImmediately === true, `sem o script anti-WebSocket em ${sid}`); }
    assert.ok(f.chamadas.some((c) => c.method === 'Target.closeTarget' && c.params.targetId === 'W1'), 'worker não foi fechado'); assert.ok(!f.chamadas.some((c) => c.sessionId === 'SW1' && c.method === 'Fetch.enable'), 'worker recebeu Fetch em vez de ser fechado');
    assert.deepEqual(f.chamadas.find((c) => c.method === 'Network.setBlockedURLs').params.urls, ['ws://*', 'wss://*']);
    await l.abrir('https://exemplo.com/'); await l.texto(); const lk = await l.links(); await l.seguir({ i: 0, versao: lk.versao }); await l.rolar(300); await l.print();
    const proibidos = ['Input.insertText', 'Input.dispatchKeyEvent', 'Input.dispatchMouseEvent', 'Input.dispatchTouchEvent', 'Input.emulateTouchFromMouseEvent', 'DOM.setFileInputFiles'];
    assert.deepEqual(f.metodos().filter((m) => proibidos.includes(m)), [], 'enviou método de entrada');
  } finally { fim(); }
});

test('falha fechada: Fetch que não liga em um alvo = o alvo NÃO é liberado e é fechado; sem aba protegida não há leitura', async () => {
  const { f, fim } = await leitor({ alvos: [{ id: 'T1', type: 'page', url: 'about:blank' }, { id: 'I1', type: 'iframe', url: 'https://exemplo.com/i' }], semFetch: new Set(['SI1']) });
  try {
    assert.ok(f.chamadas.some((c) => c.method === 'Target.closeTarget' && c.params.targetId === 'I1'), 'o iframe sem Fetch não foi fechado');
    assert.ok(!f.chamadas.some((c) => c.method === 'Runtime.runIfWaitingForDebugger' && c.sessionId === 'SI1'), 'liberou o iframe sem Fetch');
    assert.ok(f.chamadas.some((c) => c.method === 'Runtime.runIfWaitingForDebugger' && c.sessionId === 'ST1'));
  } finally { fim(); }
  const so = await leitor({ semFetch: new Set(['ST1']) }); try { await assert.rejects(() => so.l.abrir('https://exemplo.com/'), (e) => e.status === 409, 'sem aba protegida não há leitura'); } finally { so.fim(); }
});

test('o portão por pedido: GET da lista continua; POST, fora da lista, "nunca" e erro de decisão são derrubados com BlockedByClient', async () => {
  const { f, l, fim } = await leitor(); try {
    const pausa = (id, request, resourceType = 'XHR') => f.evento('Fetch.requestPaused', { requestId: id, request, resourceType }, 'ST1');
    pausa('a', { url: 'https://exemplo.com/ok', method: 'GET' }); pausa('b', { url: 'https://exemplo.com/enviar', method: 'POST', hasPostData: true }); pausa('c', { url: 'https://tracker.net/x', method: 'GET' }); pausa('d', { url: 'https://app.empresa.example/x', method: 'GET' });
    pausa('e', { url: 'https://exemplo.com/beacon', method: 'GET', hasPostData: true }); pausa('f', null); await esp(150);
    const por = (id) => f.chamadas.find((c) => (c.method === 'Fetch.continueRequest' || c.method === 'Fetch.failRequest') && c.params.requestId === id);
    assert.equal(por('a').method, 'Fetch.continueRequest'); for (const id of ['b', 'c', 'd', 'e', 'f']) { assert.equal(por(id).method, 'Fetch.failRequest', id); assert.equal(por(id).params.errorReason, 'BlockedByClient', id); }
    const neg = l.estado().negados; assert.deepEqual(neg.map((x) => x.host), ['exemplo.com', 'tracker.net', 'app.empresa.example', 'exemplo.com', '?']); assert.match(neg[0].motivo, /só leitura/); assert.match(neg[2].motivo, /nunca/);
  } finally { fim(); }
});

test('abrir: URL inválida/"nunca"/fora da lista NÃO chega ao navegador; navegação bloqueada pelo portão vira 403; sucesso devolve URL e título', async () => {
  const a = await leitor(); try {
    for (const [u, st] of [['https://app.empresa.example/', 403], ['https://outro.com/', 403], ['javascript:alert(1)', 400], ['https://u:p@exemplo.com/', 400]]) await assert.rejects(() => a.l.abrir(u), (e) => e.status === st, u);
    assert.ok(!a.f.metodos().includes('Page.navigate'), 'a política não barrou antes do navegador');
    const r = await a.l.abrir('https://exemplo.com/p'); assert.equal(r.url, 'https://exemplo.com/p'); assert.match(r.titulo, /exemplo\.com/); assert.equal(r.carregou, true);
  } finally { a.fim(); }
  const b = await leitor({ navErro: 'net::ERR_BLOCKED_BY_CLIENT' }); try { await assert.rejects(() => b.l.abrir('https://exemplo.com/'), (e) => e.status === 403 && /política de leitura/.test(e.message)); } finally { b.fim(); }
  const c = await leitor({ navErro: 'net::ERR_NAME_NOT_RESOLVED' }); try { await assert.rejects(() => c.l.abrir('https://exemplo.com/'), (e) => e.status === 502); } finally { c.fim(); }
});

test('texto/links/seguir/rolar/print: limites, versão da lista (página mudou = 409) e seguir só o que é da lista', async () => {
  let links = [{ t: 'Docs', h: 'https://exemplo.com/docs' }, { t: 'Fora', h: 'https://outro.com/x' }, { t: 'Proibido', h: 'https://app.empresa.example/y' }, { t: 'Mail', h: 'tel:+5511000000' }];
  const { f, l, fim } = await leitor({ avalia: (x) => (/querySelectorAll/.test(x) ? { u: 'https://exemplo.com/', l: links } : /scrollBy/.test(x) ? [Number(/scrollBy\(0, (-?\d+)\)/.exec(x)[1]), 4000] : /innerText.slice/.test(x) ? { u: 'https://exemplo.com/', t: 'corpo' } : /^location\.href$/.test(x.trim()) ? 'https://exemplo.com/' : undefined) });
  try {
    await l.abrir('https://exemplo.com/'); const lk = await l.links();
    assert.deepEqual(lk.links.map((x) => [x.i, x.texto, x.seguivel]), [[0, 'Docs', true], [1, 'Fora', false], [2, 'Proibido', false]], 'tel: some; fora da lista e "nunca" aparecem como não seguíveis');
    await assert.rejects(() => l.seguir({ i: 1, versao: lk.versao }), (e) => e.status === 403); await assert.rejects(() => l.seguir({ i: 2, versao: lk.versao }), (e) => e.status === 403);
    await assert.rejects(() => l.seguir({ i: 9, versao: lk.versao }), (e) => e.status === 404); await assert.rejects(() => l.seguir({ i: '0', versao: lk.versao }), (e) => e.status === 404);
    await assert.rejects(() => l.seguir({ i: 0, versao: 'errada' }), (e) => e.status === 409);
    const antes = f.chamadas.filter((c) => c.method === 'Page.navigate').length; const s = await l.seguir({ i: 0, versao: lk.versao }); assert.equal(s.url, 'https://exemplo.com/docs'); assert.equal(f.chamadas.filter((c) => c.method === 'Page.navigate').length, antes + 1);
    links = [{ t: 'Docs', h: 'https://exemplo.com/OUTRA' }]; await assert.rejects(() => l.seguir({ i: 0, versao: lk.versao }), (e) => e.status === 409, 'a página mudou entre listar e seguir');
    assert.deepEqual(await l.rolar(-250), { y: -250, altura: 4000 }); for (const x of [Infinity, NaN, 5001, -5001, '10', null]) await assert.rejects(() => l.rolar(x), (e) => e.status === 400, String(x));
    assert.equal((await l.print()).imagem, 'SU1BR0VN'); assert.equal((await l.texto()).texto, 'corpo');
  } finally { fim(); }
});

test('leitura fora da lista: se a página atual saiu da lista (ou é "nunca"), texto/links/seguir/print recusam (nada é lido nem fotografado)', async () => {
  const { f, l, fim } = await leitor({ avalia: (x) => (/innerText/.test(x) ? { u: 'about:blank', t: '' } : undefined) }); try {
    await l.abrir('https://exemplo.com/'); f.evento('Target.targetInfoChanged', { targetInfo: { targetId: 'T1', url: 'https://tenant.sharepoint.com/x', title: 't' } }); await esp(60);
    for (const op of [() => l.texto(), () => l.links(), () => l.seguir({ i: 0, versao: 'x' }), () => l.print()]) await assert.rejects(op, (e) => e.status === 403);
    assert.ok(!f.chamadas.some((c) => c.method === 'Page.captureScreenshot'), 'fotografou página fora da lista');
    f.evento('Target.targetInfoChanged', { targetInfo: { targetId: 'T1', url: 'about:blank', title: '' } }); await esp(60); assert.equal((await l.texto()).texto, '', 'about:blank não tem host: lê vazio');
    for (const u of ['chrome-error://chromewebdata/', 'data:text/html,x', 'file:///etc/passwd']) { f.evento('Target.targetInfoChanged', { targetInfo: { targetId: 'T1', url: u, title: '' } }); await esp(60); await assert.rejects(() => l.texto(), (e) => e.status === 403, u); }
  } finally { fim(); }
});

test('uma aba só: aba nova (popup) é fechada; diálogo de JS é recusado; URL do estado sai mascarada; texto passa pelo limpar', async () => {
  const f = await falso({ avalia: (x) => (/innerText.slice/.test(x) ? { u: 'https://exemplo.com/p?token=ABC123&x=1', t: 'senha=SEGREDO123 fim' } : undefined) });
  const l = await criarLeitor({ apiSock: f.sock, permitidos: LISTA, mascararUrl: (u) => u.replace(/token=[^&]+/, 'token=•••'), limpar: (t) => t.replace(/SEGREDO\d+/g, '•••') }); await esp(80);
  try {
    f.evento('Target.attachedToTarget', { sessionId: 'SPOP', targetInfo: { targetId: 'POP', type: 'page', url: 'https://exemplo.com/popup', title: '' } }); await esp(80);
    assert.ok(f.chamadas.some((c) => c.method === 'Target.closeTarget' && c.params.targetId === 'POP')); assert.ok(!f.chamadas.some((c) => c.method === 'Fetch.enable' && c.sessionId === 'SPOP'));
    f.evento('Page.javascriptDialogOpening', { message: 'x', type: 'prompt' }, 'ST1'); await esp(60); const d = f.chamadas.find((c) => c.method === 'Page.handleJavaScriptDialog'); assert.equal(d.params.accept, false);
    f.evento('Target.targetInfoChanged', { targetInfo: { targetId: 'T1', url: 'https://exemplo.com/p?token=ABC123&x=1', title: 't' } }); await esp(60);
    assert.equal(l.estado().pagina, 'https://exemplo.com/p?token=•••&x=1'); assert.equal((await l.texto()).texto, 'senha=••• fim');
  } finally { l.fechar(); f.srv.fechar(); }
});

test('falha fechada na decisão e URL desconhecida: erro ao decidir derruba o pedido; página sem URL conhecida não é lida; rolar usa inteiro', async () => {
  const a = await leitor({}, { map() { throw new Error('boom'); } }); try { a.f.evento('Fetch.requestPaused', { requestId: 'x', request: { url: 'https://exemplo.com/', method: 'GET' }, resourceType: 'XHR' }, 'ST1'); await esp(120);
    const c = a.f.chamadas.find((k) => (k.method === 'Fetch.continueRequest' || k.method === 'Fetch.failRequest') && k.params.requestId === 'x'); assert.equal(c.method, 'Fetch.failRequest', 'erro na decisão liberou o pedido'); assert.match(a.l.estado().negados.at(-1).motivo, /erro na decisão/);
  } finally { a.fim(); }
  const b = await leitor({ avalia: (x) => (/scrollBy/.test(x) ? [10, 100] : 'x') }); try {
    b.f.evento('Target.targetInfoChanged', { targetInfo: { targetId: 'T1', url: '', title: '' } }); await esp(60); await assert.rejects(() => b.l.texto(), (e) => e.status === 403, 'URL desconhecida foi lida');
    b.f.evento('Target.targetInfoChanged', { targetInfo: { targetId: 'T1', url: 'about:blank', title: '' } }); await esp(60); await b.l.rolar(10.7); const ex = b.f.chamadas.filter((k) => k.method === 'Runtime.evaluate').at(-1).params.expression; assert.match(ex, /scrollBy\(0, 10\)/);
  } finally { b.fim(); }
});

test('uma operação por vez (fila) e leitor fechado recusa tudo; downloads que não dá para negar = o leitor nem sobe', async () => {
  const ordem = []; const { l, fim } = await leitor({ avalia: (x) => { if (/innerText.slice/.test(x)) { ordem.push('texto'); return { u: 'https://exemplo.com/1', t: 'x' }; } return 'x'; } });
  try {
    await Promise.all([l.abrir('https://exemplo.com/1').then(() => ordem.push('abrir1')), l.texto().then(() => ordem.push('texto-fim'))]);
    assert.deepEqual(ordem, ['abrir1', 'texto', 'texto-fim'], 'o texto não pode correr antes de a abertura terminar');
    l.fechar(); await assert.rejects(() => l.texto(), (e) => e.status === 409);
  } finally { fim(); }
  const f = await falso({ semDownload: true }); try { await assert.rejects(() => criarLeitor({ apiSock: f.sock, permitidos: LISTA }), /não suportado/); } finally { f.srv.fechar(); }
});

test('o script anti-WebSocket de verdade: remove WebSocket e WebSocketStream, não dá para recuperar, e `new WebSocket` lança', async () => {
  const f = await falso(); const l = await criarLeitor({ apiSock: f.sock, permitidos: LISTA }); await esp(80);
  try {
    const src = f.chamadas.find((c) => c.method === 'Page.addScriptToEvaluateOnNewDocument').params.source, vm = await import('node:vm'); const ctx = vm.createContext({ DOMException, globalThis: null }); ctx.globalThis = ctx; ctx.WebSocket = class {}; ctx.WebSocketStream = class {};
    vm.runInContext(src, ctx);
    assert.throws(() => vm.runInContext('new WebSocket("ws://x/")', ctx), /WebSocket bloqueado/); assert.equal(vm.runInContext('typeof WebSocketStream', ctx), 'undefined');
    vm.runInContext('try { WebSocket = class {}; } catch (e) {}', ctx); assert.throws(() => vm.runInContext('new WebSocket("ws://x/")', ctx), /bloqueado/, 'a página conseguiu trocar o WebSocket'); assert.throws(() => vm.runInContext('Object.defineProperty(globalThis, "WebSocket", { value: class {} })', ctx), (e) => e.name === 'TypeError');
  } finally { l.fechar(); f.srv.fechar(); }
});

// ── R1 do Codex (1 alto, 3 médios), cada um reproduzido antes de corrigir ─────────────────────────────────────────
test('R1·alto: o leitor só publica a aba como ATIVA depois de Fetch + script prontos (nenhum Page.navigate antes do portão); autoattach recursivo nas sessões filhas', async () => {
  const f = await falso({ atrasoFetch: 900 }); const l = await criarLeitor({ apiSock: f.sock, permitidos: LISTA });
  try {
    await l.abrir('https://exemplo.com/'); assert.ok(f.tempos.nav >= f.tempos.fetch, `Page.navigate (${f.tempos.nav}) antes de o Fetch estar ligado (${f.tempos.fetch})`);
    assert.ok(f.chamadas.some((c) => c.method === 'Target.setAutoAttach' && c.sessionId === 'ST1' && c.params.flatten === true && c.params.waitForDebuggerOnStart === true), 'sem autoattach recursivo na sessão da aba (iframe fora do processo e worker aninhados ficariam sem portão)');
  } finally { l.fechar(); f.srv.fechar(); }
});

test('R1·médio2: o resultado vem do MESMO documento que foi checado (a página navegou para fora da lista no meio): texto/links/print descartam o dado', async () => {
  const f = await falso({ avalia: (x) => (/location\.href/.test(x) && /innerText/.test(x) ? { u: 'https://tenant.sharepoint.com/x', t: 'SEGREDO DO OUTRO DOCUMENTO' } : /location\.href/.test(x) && /querySelectorAll/.test(x) ? { u: 'https://tenant.sharepoint.com/x', l: [{ t: 'x', h: 'https://exemplo.com/a' }] } : 'x') });
  const l = await criarLeitor({ apiSock: f.sock, permitidos: LISTA }); await esp(80);
  try {
    await l.abrir('https://exemplo.com/'); await assert.rejects(() => l.texto(), (e) => e.status === 403, 'o texto de outro documento saiu'); await assert.rejects(() => l.links(), (e) => e.status === 403);
  } finally { l.fechar(); f.srv.fechar(); }
  const g = await falso({ avalia: (x) => (/^location\.href$/.test(x.trim()) ? 'https://tenant.sharepoint.com/x' : 'x') }); const m = await criarLeitor({ apiSock: g.sock, permitidos: LISTA }); await esp(80);
  try { await m.abrir('https://exemplo.com/'); await assert.rejects(() => m.print(), (e) => e.status === 403, 'o print de outro documento saiu'); } finally { m.fechar(); g.srv.fechar(); }
});

test('R1·médio2b: a versão da lista inclui a URL do documento (mesmos hrefs em páginas diferentes = versões diferentes)', async () => {
  const mk = (u) => falso({ avalia: (x) => (/querySelectorAll/.test(x) ? { u, l: [{ t: 'Docs', h: 'https://exemplo.com/docs' }] } : 'x') });
  const a = await mk('https://exemplo.com/a'), b = await mk('https://exemplo.com/b'); const la = await criarLeitor({ apiSock: a.sock, permitidos: LISTA }), lb = await criarLeitor({ apiSock: b.sock, permitidos: LISTA }); await esp(80);
  try { await la.abrir('https://exemplo.com/a'); await lb.abrir('https://exemplo.com/b'); assert.notEqual((await la.links()).versao, (await lb.links()).versao); } finally { la.fechar(); lb.fechar(); a.srv.fechar(); b.srv.fechar(); }
});

test('R1·médio3: título e links saem LIMPOS/mascarados; sessoes() não expõe URL/título crus; o leitor não expõe o cdp cru', async () => {
  const f = await falso({ avalia: (x) => (/querySelectorAll/.test(x) ? { u: 'https://exemplo.com/p', l: [{ t: 'Entrar SEGREDO42', h: 'https://exemplo.com/x?token=ABC123' }] } : 'x') });
  const l = await criarLeitor({ apiSock: f.sock, permitidos: LISTA, mascararUrl: (u) => u.replace(/token=[^&]+/g, 'token=•••'), limpar: (t) => t.replace(/SEGREDO\d+/g, '•••') }); await esp(80);
  try {
    f.evento('Target.targetInfoChanged', { targetInfo: { targetId: 'T1', url: 'https://exemplo.com/p?token=ABC123', title: 'Painel SEGREDO42' } }); await esp(60);
    const lk = await l.links(); assert.equal(lk.links[0].href, 'https://exemplo.com/x?token=•••'); assert.equal(lk.links[0].texto, 'Entrar •••');
    const a = await l.abrir('https://exemplo.com/p'); assert.ok(!/SEGREDO42|ABC123/.test(JSON.stringify(a)), JSON.stringify(a)); assert.ok(!/SEGREDO42|ABC123/.test(JSON.stringify(l.sessoes())), 'sessoes() vazou'); assert.equal('cdp' in l, false, 'o leitor expõe o cdp cru (Input etc.)');
  } finally { l.fechar(); f.srv.fechar(); }
});

test('anexo repetido da mesma aba (troca de processo na navegação) é retomado e só então solto; a aba segue com UMA sessão', async () => {
  const f = await falso(); const l = await criarLeitor({ apiSock: f.sock, permitidos: LISTA }); await esp(80);
  try {
    f.evento('Target.attachedToTarget', { sessionId: 'SDUP', targetInfo: { targetId: 'T1', type: 'page', url: 'https://exemplo.com/', title: '' } }); await esp(100);
    const i = f.chamadas.findIndex((c) => c.method === 'Runtime.runIfWaitingForDebugger' && c.sessionId === 'SDUP'), j = f.chamadas.findIndex((c) => c.method === 'Target.detachFromTarget' && c.params.sessionId === 'SDUP');
    assert.ok(i >= 0 && j > i, 'o anexo repetido não foi retomado antes de ser solto'); assert.equal(l.sessoes().filter(([, v]) => v.tipo === 'page').length, 1);
  } finally { l.fechar(); f.srv.fechar(); }
});

test('título e sessoes() saem limpos/mascarados (abrir devolve título limpo; diagnóstico não mostra URL/título crus)', async () => {
  const f = await falso({});
  const l = await criarLeitor({ apiSock: f.sock, permitidos: LISTA, mascararUrl: (u) => u.replace(/token=[^&]+/, 'token=•••'), limpar: (t) => t.replace(/Título|SEGREDO\d+/g, '•••') }); await esp(80);
  try {
    const r = await l.abrir('https://exemplo.com/p'); assert.equal(r.titulo, '••• de exemplo.com');
    f.evento('Target.targetInfoChanged', { targetInfo: { targetId: 'T1', url: 'https://exemplo.com/p?token=ABC123', title: 'SEGREDO42 aqui' } }); await esp(60);
    const v = l.sessoes().map(([, x]) => x).find((x) => x.tipo === 'page'); assert.equal(v.url, 'https://exemplo.com/p?token=•••'); assert.equal(v.titulo, '••• aqui');
  } finally { l.fechar(); f.srv.fechar(); }
});

test('R2 · abrir só devolve com o documento pronto (readyState loading/interactive espera) e marca o documento anterior', async () => {
  let n = 0; const f = await falso({ avalia: (x) => (/document\.readyState/.test(x) ? (++n < 4 ? 'loading' : 'complete') : undefined) });
  const l = await criarLeitor({ apiSock: f.sock, permitidos: LISTA, prazoNavMs: 5000 }); await esp(80);
  try { await l.abrir('https://exemplo.com/p'); assert.ok(n >= 4, `devolveu com o documento ainda carregando (consultas: ${n})`); const marca = f.chamadas.find((c) => c.method === 'Runtime.evaluate' && /__nav4/.test(c.params.expression)); assert.ok(marca, 'não marcou o documento anterior antes de navegar'); } finally { l.fechar(); f.srv.fechar(); }
});

test('R2 · load event de carga ANTERIOR não encerra o abrir: enquanto o documento ainda tem a marca, espera o próximo load event', async () => {
  let marca = null, q = 0; const f = await falso({ avalia: (x) => { const m = /__nav4 = '(m\w+)'/.exec(x); if (m) { marca = m[1]; return undefined; } if (x === 'window.__nav4') { q++; return q === 1 ? marca : undefined; } return undefined; } });
  const l = await criarLeitor({ apiSock: f.sock, permitidos: LISTA, prazoNavMs: 5000 }); await esp(80);
  try { const p = l.abrir('https://exemplo.com/p'); await esp(300); f.evento('Page.loadEventFired', { timestamp: 2 }, 'ST1'); const r = await p; assert.ok(q >= 2, `aceitou o 1º load event com o documento antigo (consultas à marca: ${q})`); assert.equal(r.carregou, true); } finally { l.fechar(); f.srv.fechar(); }
});

test('R2·alto: o anexo repetido NÃO retoma o alvo enquanto o portão da sessão original (Fetch + script) ainda está subindo', async () => {
  const f = await falso({ atrasoFetch: 500 }); const l = await criarLeitor({ apiSock: f.sock, permitidos: LISTA }); await esp(60);
  try {
    f.evento('Target.attachedToTarget', { sessionId: 'SDUP2', targetInfo: { targetId: 'T1', type: 'page', url: 'https://exemplo.com/', title: '' } }); await esp(150);
    const retomou = () => f.chamadas.some((c) => c.method === 'Runtime.runIfWaitingForDebugger' && c.sessionId === 'SDUP2');
    assert.equal(retomou(), false, 'retomou o alvo antes do Fetch da sessão original estar ligado'); await esp(900); assert.equal(retomou(), true, 'nunca retomou o anexo repetido depois do portão pronto');
    assert.ok(f.chamadas.some((c) => c.method === 'Target.detachFromTarget' && c.params.sessionId === 'SDUP2'));
  } finally { l.fechar(); f.srv.fechar(); }
});

