import { isIP } from 'node:net';
import crypto from 'node:crypto';

// porta de apps/daemon/src/server.ts:3231
export function exigirTokenHost(host, env = process.env) {
  const token = String(env.KOEMA_UI_TOKEN || '');
  if (token && !/^[\x20-\x7e]+$/.test(token)) {
    throw new Error('KOEMA_UI_TOKEN must contain only printable ASCII (0x20-0x7E); internal spaces are allowed.');
  }
  const normalizado = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const loopback = normalizado === 'localhost' || normalizado === '::1' || normalizado === '0:0:0:0:0:0:0:1'
    || (isIP(normalizado) === 4 && normalizado.startsWith('127.'));
  if (!loopback && !token.trim() && !flagVerdadeira(env.KOEMA_UI_DISABLE_API_AUTH)) {
    throw new Error(`KOEMA_UI_HOST=${host} requires KOEMA_UI_TOKEN to be set. Set KOEMA_UI_DISABLE_API_AUTH=1 only behind a trusted reverse proxy.`);
  }
}

// porta de apps/daemon/src/api-token-auth.ts:11-16
export function flagVerdadeira(valor) {
  return ['1', 'true', 'yes', 'on'].includes(String(valor || '').trim().toLowerCase());
}

// porta de apps/daemon/src/http/local-daemon-request.ts:44-51
export function peerLoopback(endereco) {
  const ip = String(endereco || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (ip.startsWith('::ffff:')) return peerLoopback(ip.slice(7));
  return ip === '::1' || ip === '0:0:0:0:0:0:0:1' || (isIP(ip) === 4 && ip.startsWith('127.'));
}

// porta de apps/daemon/src/api-token-auth.ts:21-59
export function authorizationTokenOk(valor, token) {
  if (typeof valor !== 'string' || !token) return false;
  const bearer = /^Bearer[\t ]+(\S+)[\t ]*$/i.exec(valor);
  let recebido = bearer?.[1] || '';
  if (!recebido) {
    const basic = /^Basic[\t ]+((?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)[\t ]*$/i.exec(valor);
    if (!basic?.[1]) return false;
    const bytes = Buffer.from(basic[1], 'base64');
    if (bytes.toString('base64') !== basic[1]) return false;
    const texto = bytes.toString('utf8');
    if (!Buffer.from(texto, 'utf8').equals(bytes)) return false;
    const separador = texto.indexOf(':');
    if (separador < 0 || texto.slice(0, separador) !== 'open-design') return false;
    recebido = texto.slice(separador + 1);
  }
  const a = Buffer.from(recebido), b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
