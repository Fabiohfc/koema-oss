// Login comum para MCP e APIs. Tokens, refresh e client_secret existem só no cofre.
// Nenhum ID token é tratado como autenticação: OIDC fornece os endpoints, a API usa access_token.
import crypto from 'node:crypto';
import http from 'node:http';
import { normalizarBase } from '../fontes/fontes.mjs';
import { recusa, exigeConfirmacao } from '../onda2/comum.mjs';
import { lerTextoLimitado } from '../mcp/eventos.mjs';

export const PRESETS_OAUTH = Object.freeze({
  microsoft: { authorization_endpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token_endpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', device_authorization_endpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/devicecode' },
  google: { authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth', token_endpoint: 'https://oauth2.googleapis.com/token', device_authorization_endpoint: 'https://oauth2.googleapis.com/device/code' },
});
const visivel = (v) => typeof v === 'string' && /^[\x21-\x7e]{1,8192}$/.test(v);
export function validarOAuth(c = {}) {
  const p = { ...PRESETS_OAUTH[c.preset], ...c }, fluxo = p.fluxo ?? 'authorization_code';
  if (!['authorization_code', 'client_credentials', 'device_code'].includes(fluxo)) recusa(400, 'Escolha código com PKCE, credenciais de aplicativo ou código de dispositivo.');
  const r = { fluxo, escopos: Array.isArray(p.escopos) ? p.escopos.filter((s) => visivel(s) && s.length < 250).slice(0, 30) : [] };
  if (c.preset === 'google') r.parametros_autorizacao = { access_type: 'offline', prompt: 'consent' };
  else if (p.parametros_autorizacao?.access_type === 'offline') r.parametros_autorizacao = { access_type: 'offline', prompt: 'consent' };
  for (const k of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint', 'device_authorization_endpoint', 'issuer', 'resource']) if (p[k]) r[k] = normalizarBase(p[k], 'api', recusa).base;
  if (p.client_id) { if (!visivel(p.client_id) || p.client_id.length > 400) recusa(400, 'Identificador de cliente inválido.'); r.client_id = p.client_id; }
  if (!r.token_endpoint || fluxo === 'authorization_code' && !r.authorization_endpoint || fluxo === 'device_code' && !r.device_authorization_endpoint) recusa(422, 'Faltam os endereços de login para esse fluxo. Informe os endpoints ou escolha um preset.');
  return r;
}
export const permissaoOAuth = (escopos = []) => `O serviço não liberou o acesso. Peça ao TI estes escopos: ${escopos.join(', ') || 'os escopos da operação escolhida'}. Depois entre novamente.`;

export function criarOAuth({ cofre, id = (nome) => nome, buscar = fetch, agora = Date.now, timeout = 8000, loginMs = 300_000 } = {}) {
  const logins = new Map(), renovacoes = new Map();
  const ler = async (nome) => { const s = await cofre.ler(id(nome)); if (!s.ok) return null; try { const j = JSON.parse(s.segredo); return j.t === 'oauth' ? j : null; } catch { return null; } };
  const json = async (url, campos, tipo = 'form') => {
    const r = await buscar(url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(timeout), headers: { accept: 'application/json', 'content-type': tipo === 'form' ? 'application/x-www-form-urlencoded' : 'application/json' }, body: tipo === 'form' ? new URLSearchParams(campos).toString() : JSON.stringify(campos) });
    if (r.status >= 300 && r.status < 400) recusa(502, 'O login tentou redirecionar o envio da credencial. Informe o endpoint definitivo.');
    // Só interpreta códigos padronizados de erro; texto arbitrário do serviço nunca aparece.
    const t = await lerTextoLimitado(r.body, 100_000);
    let j; try { j = JSON.parse(t); } catch { recusa(502, 'O serviço não devolveu uma resposta de login válida. Confira o endpoint.'); }
    if (!r.ok && !['authorization_pending', 'slow_down'].includes(j.error)) recusa(r.status === 403 ? 403 : 502, ['invalid_scope', 'access_denied', 'unauthorized_client'].includes(j.error) ? permissaoOAuth(campos.scope?.split(' ')) : 'O serviço recusou o login. Confira o cliente, a credencial e as permissões e tente novamente.');
    return j;
  };
  const guardar = async (nome, j, cfg, anterior = {}) => {
    if (!visivel(j.access_token) || j.token_type && !/^bearer$/i.test(j.token_type)) recusa(502, 'O serviço não devolveu um token Bearer válido. Confira o tipo de autenticação.');
    const v = { ...anterior, ...cfg, t: 'oauth', access: j.access_token, refresh: visivel(j.refresh_token) ? j.refresh_token : anterior.refresh ?? null, expira: Number.isFinite(j.expires_in) ? agora() + j.expires_in * 1000 : null };
    const r = await cofre.guardar(id(nome), JSON.stringify(v), nome); if (!r.ok) recusa(503, `Login não guardado: cofre indisponível (${r.motivo}). Ative o cofre e entre novamente.`);
    return v;
  };
  const fechar = (nome) => { const l = logins.get(nome); if (l) { clearTimeout(l.timer); l.srv?.close(); logins.delete(nome); } };
  const renovar = async (nome, c) => {
    if (!renovacoes.has(nome)) renovacoes.set(nome, (async () => {
      if (!c.refresh && c.fluxo === 'client_credentials' && c.client_secret) return guardar(nome, await json(c.token_endpoint, { grant_type: 'client_credentials', client_id: c.client_id, client_secret: c.client_secret, scope: (c.escopos ?? []).join(' ') }), c, c);
      if (!c.refresh) recusa(401, 'O acesso venceu. Entre novamente na tela Conexões.');
      const j = await json(c.token_endpoint, { grant_type: 'refresh_token', refresh_token: c.refresh, client_id: c.client_id, ...(c.resource ? { resource: c.resource } : {}), ...(c.client_secret ? { client_secret: c.client_secret } : {}) });
      return guardar(nome, j, c, c);
    })().finally(() => renovacoes.delete(nome)));
    return renovacoes.get(nome);
  };
  const api = {
    ler, renovar, ativo: (nome) => logins.has(nome),
    async acesso(nome) { let c = await ler(nome); if (c?.expira && c.expira - agora() < 30_000) c = await renovar(nome, c); return c; },
    async descobrir(base) {
      const recurso = normalizarBase(base, 'api', recusa).base, u = new URL(recurso); let origem = u.origin;
      // RFC 9728: o servidor MCP pode anunciar um servidor de autorização separado.
      for (const caminho of [...new Set([`/.well-known/oauth-protected-resource${u.pathname === '/' ? '' : u.pathname}`, '/.well-known/oauth-protected-resource'])]) {
        const r = await buscar(u.origin + caminho, { redirect: 'manual', signal: AbortSignal.timeout(timeout), headers: { accept: 'application/json' } });
        if (!r.ok) continue; const texto = await lerTextoLimitado(r.body, 100_000);
        let j; try { j = JSON.parse(texto); } catch { continue; }
        if (j.authorization_servers?.[0]) { origem = normalizarBase(j.authorization_servers[0], 'api', recusa).base.replace(/\/$/, ''); break; }
      }
      for (const caminho of ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration']) {
        const r = await buscar(origem + caminho, { redirect: 'manual', signal: AbortSignal.timeout(timeout), headers: { accept: 'application/json' } });
        if (!r.ok) continue;
        const t = await lerTextoLimitado(r.body, 100_000);
        try { return validarOAuth({ ...JSON.parse(t), resource: recurso }); } catch { /* tenta OIDC */ }
      }
      recusa(422, 'O serviço não anuncia os endereços de login. Informe os endpoints e o client_id, ou use um token.');
    },
    async iniciar(c = {}) {
      const cfg = validarOAuth(c.config), destinos = [cfg.authorization_endpoint, cfg.token_endpoint, cfg.registration_endpoint, cfg.device_authorization_endpoint].filter(Boolean).map((u) => new URL(u).host);
      exigeConfirmacao(c, [`Entrar em "${c.nome}" com OAuth (${cfg.fluxo}).`, `Saem deste computador: identificador do cliente, escopos e código de login para ${[...new Set(destinos)].join(', ')}.`, `Escopos: ${cfg.escopos.join(', ') || 'nenhum informado'}.`, 'Access token e refresh ficam só no cofre. A resposta da API entra como dado não confiável.'].join('\n'));
      fechar(c.nome);
      const privado = visivel(c.client_secret) ? { client_secret: c.client_secret } : {};
      if (cfg.fluxo !== 'authorization_code' && !cfg.client_id) recusa(422, 'Falta o identificador do cliente. Peça ao administrador do serviço o client_id.');
      if (cfg.fluxo === 'client_credentials') {
        if (!privado.client_secret) recusa(422, 'Falta a credencial de aplicativo. Peça ao TI um client_secret próprio para este app.');
        await guardar(c.nome, await json(cfg.token_endpoint, { grant_type: 'client_credentials', client_id: cfg.client_id, scope: cfg.escopos.join(' '), ...(cfg.resource ? { resource: cfg.resource } : {}), ...privado }), { ...cfg, ...privado });
        return { feito: 'Login de aplicativo concluído; acesso no cofre.' };
      }
      if (cfg.fluxo === 'device_code') {
        const j = await json(cfg.device_authorization_endpoint, { client_id: cfg.client_id, scope: cfg.escopos.join(' ') });
        const url = normalizarBase(j.verification_uri, 'api', recusa).base;
        if (!visivel(j.device_code) || !visivel(j.user_code)) recusa(502, 'O serviço não devolveu um código de dispositivo válido. Confira o endpoint.');
        logins.set(c.nome, { cfg, privado, device: j.device_code, vence: agora() + Math.min(Number(j.expires_in) || 300, 900) * 1000, intervalo: Math.max(Number(j.interval) || 5, 5) * 1000, proxima: agora(), timer: setTimeout(() => fechar(c.nome), loginMs).unref() });
        return { feito: 'Abra a página, informe o código e depois clique em Conferir login.', url, codigo: j.user_code };
      }
      const state = crypto.randomBytes(24).toString('base64url'), verifier = crypto.randomBytes(32).toString('base64url');
      const srv = http.createServer();
      try { await new Promise((ok, falha) => { srv.once('error', falha); srv.listen(0, '127.0.0.1', ok); }); } catch { recusa(503, 'Não consegui abrir a volta do login em 127.0.0.1. Libere o loopback e tente novamente.'); }
      const redirect_uri = `http://127.0.0.1:${srv.address().port}/volta`;
      try {
        if (!cfg.client_id && cfg.registration_endpoint) { const j = await json(cfg.registration_endpoint, { client_name: 'Koema', redirect_uris: [redirect_uri], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }, 'json'); if (visivel(j.client_id)) cfg.client_id = j.client_id; }
        if (!cfg.client_id) recusa(422, 'O serviço não registra clientes automaticamente. Informe o client_id fornecido pelo administrador.');
      } catch (e) { srv.close(); throw e; }
      let ocupado = false;
      srv.on('request', async (req, res) => {
        const u = new URL(req.url, redirect_uri), recebido = Buffer.from(u.searchParams.get('state') || ''), certo = Buffer.from(state);
        const responde = (status, texto) => { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end(texto); };
        if (req.method !== 'GET' || u.pathname !== '/volta' || recebido.length !== certo.length || !crypto.timingSafeEqual(recebido, certo) || ocupado) return responde(400, 'Pedido de login não reconhecido. Volte ao app e tente novamente.');
        ocupado = true;
        try {
          if (u.searchParams.has('error')) recusa(403, permissaoOAuth(cfg.escopos));
          const code = u.searchParams.get('code'); if (!visivel(code)) recusa(422, 'O serviço não devolveu o código. Entre novamente.');
          await guardar(c.nome, await json(cfg.token_endpoint, { grant_type: 'authorization_code', code, redirect_uri, client_id: cfg.client_id, code_verifier: verifier, ...(cfg.resource ? { resource: cfg.resource } : {}), ...privado }), { ...cfg, ...privado });
          responde(200, 'Login concluído. O acesso está no cofre. Volte ao Koema para testar a conexão.');
        } catch { responde(403, permissaoOAuth(cfg.escopos)); }
        fechar(c.nome);
      });
      logins.set(c.nome, { srv, timer: setTimeout(() => fechar(c.nome), loginMs).unref() });
      const u = new URL(cfg.authorization_endpoint); u.search = new URLSearchParams({ response_type: 'code', client_id: cfg.client_id, redirect_uri, state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...cfg.parametros_autorizacao, ...(cfg.resource ? { resource: cfg.resource } : {}), ...(cfg.escopos.length ? { scope: cfg.escopos.join(' ') } : {}) }).toString();
      return { feito: 'Login iniciado. Abra a página do serviço e depois teste a conexão.', url: u.href, vale_s: Math.round(loginMs / 1000) };
    },
    async conferir(nome) {
      const l = logins.get(nome); if (!l?.device) return { feito: await ler(nome) ? 'Login concluído; teste a conexão.' : 'Ainda sem login. Entre com sua conta.', concluido: Boolean(await ler(nome)) };
      if (agora() > l.vence) { fechar(nome); recusa(410, 'O código venceu. Inicie o login novamente.'); }
      if (agora() < l.proxima) return { feito: 'Aguarde alguns segundos antes de conferir novamente.', concluido: false };
      l.proxima = agora() + l.intervalo;
      const j = await json(l.cfg.token_endpoint, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: l.device, client_id: l.cfg.client_id, ...l.privado });
      if (j.error) { if (j.error === 'slow_down') l.intervalo += 5000; return { feito: 'Aguardando sua autorização na página do serviço.', concluido: false }; }
      await guardar(nome, j, { ...l.cfg, ...l.privado }); fechar(nome); return { feito: 'Login concluído; teste a conexão.', concluido: true };
    },
    encerrar() { for (const n of logins.keys()) fechar(n); },
  };
  return api;
}
