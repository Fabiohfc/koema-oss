// NAV4 · fatia 1 · a decisão da leitura é UMA função pura: pedido de rede do navegador do agente passa só se for GET, http(s), sem corpo, sem usuário/senha na URL,
// de destino na lista e fora de "nunca" (empresa/Microsoft 365) e do loopback do próprio Steel. Qualquer outra coisa é negada com o motivo. Sem cartão, sem aprovação, sem estado.
import { hostNorm } from '../comum_host.mjs';
import { ehNunca } from '../navegador3/nunca.mjs';

const INTERNOS_STEEL = Object.freeze(['localhost:3000', '127.0.0.1:3000', 'localhost:9222', '127.0.0.1:9222']);
export const noLista = (host, permitidos) => { const h = hostNorm(host); return permitidos.map(hostNorm).some((p) => h === p || (p.startsWith('*.') && h.endsWith(p.slice(1)) && h.length > p.length - 1)); };
const nega = (motivo) => ({ ok: false, motivo });

// req = { url, method, hasPostData, postData, resourceType } (o `request` do Fetch.requestPaused + resourceType)
export function decidirLeitura(req, { permitidos = [] } = {}) {
  let u; try { u = new URL(String(req?.url)); } catch { return nega('url inválida'); }
  if (u.protocol === 'data:') return req.resourceType === 'Document' ? nega('documento data: não') : { ok: true }; // data: de recurso é inerte (não vai à rede)
  if (!/^https?:$/.test(u.protocol)) return nega(`esquema ${u.protocol} não`);
  if (u.username || u.password) return nega('usuário/senha na URL não');
  if (String(req.method).toUpperCase() !== 'GET') return nega(`só leitura: ${String(req.method).toUpperCase().slice(0, 12)} não`);
  if (req.hasPostData || req.postData != null) return nega('só leitura: pedido com corpo não');
  if (INTERNOS_STEEL.includes(u.host)) return nega('interno do Steel');
  if (ehNunca(u.hostname)) return nega('domínio em nunca (empresa/Microsoft 365)');
  if (!noLista(u.hostname, permitidos)) return nega('destino fora da lista');
  return { ok: true };
}

// O que o agente pode pedir para ABRIR (mais estrito que o pedido de rede: só http(s), tamanho limitado). Devolve a URL normalizada ou lança { status, message }.
export function validarUrlAbrir(url, permitidos) {
  const falha = (status, msg) => Object.assign(new Error(msg), { status });
  if (typeof url !== 'string' || !url || url.length > 2000) throw falha(400, 'url: texto de até 2000 caracteres');
  let u; try { u = new URL(url); } catch { throw falha(400, 'url inválida'); }
  if (!/^https?:$/.test(u.protocol)) throw falha(400, 'só http/https');
  if (u.username || u.password) throw falha(400, 'url com usuário/senha não');
  if (ehNunca(u.hostname)) throw falha(403, 'domínio em nunca (empresa/Microsoft 365)');
  if (!noLista(u.hostname, permitidos)) throw falha(403, 'destino fora da lista');
  return u.href;
}
