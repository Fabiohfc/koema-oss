// Webhook local (Onda 18) · gatilho por POST em 127.0.0.1 + token. Só recebe; nunca envia para fora.
// Retorna um handler compatível com o roteador da ponte. Token é comparado em tempo constante.
import crypto from 'node:crypto';
import { recusa } from '../onda2/comum.mjs';

const soLocal = /^(?:127\.0\.0\.1|::1|localhost)$/i;

export function criarWebhook({ token, agora = Date.now, maxCorpo = 64 * 1024, onEvento } = {}) {
  if (typeof token !== 'string' || !token) recusa(400, 'webhook.token: texto obrigatório');
  if (typeof onEvento !== 'function') recusa(400, 'webhook.onEvento: função obrigatória');
  const esperado = Buffer.from(token, 'utf8');

  async function handler(req, res) {
    if (req.method !== 'POST') { res.statusCode = 405; res.end('só POST'); return; }
    const host = (req.headers.host || '').split(':')[0];
    if (!soLocal.test(host)) { res.statusCode = 403; res.end('só 127.0.0.1'); return; }
    const t = req.headers['x-koema-token'] || '';
    const recebido = Buffer.from(String(t), 'utf8');
    if (recebido.length !== esperado.length || !crypto.timingSafeEqual(recebido, esperado)) {
      res.statusCode = 401; res.end('token inválido'); return;
    }
    let corpo = '', n = 0;
    for await (const pedaco of req) {
      n += pedaco.length; if (n > maxCorpo) { res.statusCode = 413; res.end('corpo grande demais'); return; }
      corpo += pedaco.toString('utf8');
    }
    let evento;
    try { evento = JSON.parse(corpo || '{}'); } catch { res.statusCode = 400; res.end('JSON inválido'); return; }
    if (!evento || typeof evento !== 'object' || typeof evento.tipo !== 'string') {
      res.statusCode = 422; res.end('falta evento.tipo'); return;
    }
    try {
      const r = await onEvento({ tipo: evento.tipo, id: evento.id ?? null, dados: evento.dados ?? {}, em: agora() });
      res.statusCode = 200; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, ...(r || {}) }));
    } catch (e) {
      res.statusCode = 500; res.end(String(e?.message || 'falha interna').slice(0, 200));
    }
  }
  return { handler, tokenPrefixo: token.slice(0, 4) + '…' };
}