// Onda 19d · servidores FALSOS em 127.0.0.1 para os testes: um provedor de modelos compatível com OpenAI, um servidor MCP por endereço
// que exige OAuth (descoberta, registro dinâmico, código + PKCE, refresh) e responde em JSON ou em text/event-stream. Nada sai da máquina.
import http from 'node:http';
import crypto from 'node:crypto';

const sobe = (trata) => new Promise((ok) => { const s = http.createServer(trata); s.listen(0, '127.0.0.1', () => ok({ s, base: `http://127.0.0.1:${s.address().port}`, fecha: () => new Promise((f) => { s.closeAllConnections?.(); s.close(f); }) })); });
const corpo = async (q) => { let t = ''; for await (const p of q) t += p; return t; };
const json = (r, status, dado, cab = {}) => { r.writeHead(status, { 'content-type': 'application/json', ...cab }); r.end(JSON.stringify(dado)); };

/** Provedor de modelos: GET /v1/models com Bearer `chave`. /lento/models nunca responde; /torto/models devolve outra coisa. */
export async function provedorFalso({ chave, modelos = ['modelo-a', 'modelo-b'] }) {
  const vistos = [];
  const p = await sobe((q, r) => {
    vistos.push({ url: q.url, auth: q.headers.authorization || null });
    if (q.url.startsWith('/lento/')) return undefined;
    if (q.url === '/v1/models') return q.headers.authorization === `Bearer ${chave}` || !chave ? json(r, 200, { data: modelos.map((id) => ({ id })) }) : json(r, 401, { error: `chave ruim: ${q.headers.authorization}` }); // o corpo do erro repete a chave de propósito
    if (q.url === '/quebrado/models') return json(r, 500, { error: 'x' });
    return json(r, 404, { error: 'não há' });
  });
  return { ...p, vistos };
}

/** API OpenAPI falsa: nenhum dado real; credencial recebida só no cabeçalho. */
export async function apiFalsa({ chave }) {
  const chamadas = [];
  const p = await sobe((q, r) => {
    chamadas.push({ metodo: q.method, caminho: q.url });
    if (q.headers.authorization !== `Bearer ${chave}`) return json(r, 401, { erro: 'credencial recusada' });
    if (q.url === '/itens' && q.method === 'GET') return json(r, 200, { itens: [{ id: 'isca-1' }] });
    if (q.url === '/itens' && q.method === 'DELETE') return json(r, 200, { apagado: true });
    return json(r, 404, {});
  });
  return { ...p, chamadas };
}

/** Servidor MCP por endereço com OAuth. `sse: true` responde em text/event-stream. `vida`: segundos de validade do token de acesso. */
export async function mcpRemotoFalso({ sse = false, vida = 3600, registro = true } = {}) {
  const tokens = new Set(), refreshs = new Set(), codigos = new Map(), chamadas = [], emitidos = [];
  const novo = () => { const a = `ac-${crypto.randomBytes(18).toString('hex')}`, f = `rf-${crypto.randomBytes(18).toString('hex')}`; tokens.add(a); refreshs.add(f); emitidos.push(a, f); return { access_token: a, refresh_token: f, expires_in: vida, token_type: 'Bearer' }; };
  const p = await sobe(async (q, r) => {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/.well-known/oauth-authorization-server') return json(r, 200, { authorization_endpoint: `${p.base}/autorizar`, token_endpoint: `${p.base}/token`, ...(registro ? { registration_endpoint: `${p.base}/registrar` } : {}), code_challenge_methods_supported: ['S256'] });
    if (u.pathname === '/registrar' && q.method === 'POST') { const b = JSON.parse(await corpo(q)); return json(r, 201, { client_id: 'cliente-dinamico', redirect_uris: b.redirect_uris }); }
    if (u.pathname === '/autorizar') { // a "pessoa" já está logada: devolve o código direto para o endereço de volta
      if (u.searchParams.get('code_challenge_method') !== 'S256' || !u.searchParams.get('code_challenge')) return json(r, 400, { error: 'sem PKCE' });
      const c = `cod-${crypto.randomBytes(8).toString('hex')}`; codigos.set(c, { desafio: u.searchParams.get('code_challenge'), volta: u.searchParams.get('redirect_uri'), cliente: u.searchParams.get('client_id') });
      r.writeHead(302, { location: `${u.searchParams.get('redirect_uri')}?code=${c}&state=${encodeURIComponent(u.searchParams.get('state'))}` }); return r.end();
    }
    if (u.pathname === '/token' && q.method === 'POST') {
      const f = new URLSearchParams(await corpo(q));
      if (f.get('grant_type') === 'refresh_token') { if (!refreshs.delete(f.get('refresh_token'))) return json(r, 400, { error: 'invalid_grant' }); return json(r, 200, novo()); }
      const c = codigos.get(f.get('code')); codigos.delete(f.get('code'));
      const bate = c && crypto.createHash('sha256').update(f.get('code_verifier') || '').digest('base64url') === c.desafio && f.get('redirect_uri') === c.volta && f.get('client_id') === c.cliente;
      return bate ? json(r, 200, novo()) : json(r, 400, { error: 'invalid_grant' });
    }
    if (u.pathname === '/mcp' && q.method === 'POST') {
      const a = (q.headers.authorization || '').replace(/^Bearer /, '');
      if (!tokens.has(a)) return json(r, 401, { error: `token ruim ${a}` });
      const m = JSON.parse(await corpo(q)); chamadas.push(m);
      if (m.id === undefined) { r.writeHead(202); return r.end(); }
      const res = m.method === 'initialize' ? { protocolVersion: '2024-11-05', capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'remoto-falso', version: '0' } }
        : m.method === 'tools/list' ? { tools: [{ name: 'buscar', description: 'Busca no serviço de fora', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } }] }
          : m.method === 'resources/list' ? { resources: [{ uri: 'remoto://doc/1', name: 'Documento 1', mimeType: 'text/plain' }] }
            : m.method === 'ping' ? {} : m.method === 'tools/call' ? { content: [{ type: 'text', text: `achei: ${m.params?.arguments?.q ?? ''}` }] } : null;
      const resp = res ? { jsonrpc: '2.0', id: m.id, result: res } : { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'método desconhecido' } };
      if (!sse) return json(r, 200, resp, { 'mcp-session-id': 'sessao-falsa-1' });
      r.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': 'sessao-falsa-1' }); return r.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: {} })}\n\nevent: message\ndata: ${JSON.stringify(resp)}\n\n`);
    }
    return json(r, 404, {});
  });
  return { ...p, url: `${p.base}/mcp`, chamadas, emitidos, vence: () => tokens.clear() };
}
