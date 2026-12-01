// NAV2 · (4) saída de rede IMPOSTA: proxy local com lista de destinos, PORTAS, validação de TODOS os IPs resolvidos e log próprio.
// O nome permitido é resolvido UMA vez aqui, todos os IPs passam por `ehInterno`, e a conexão usa o IP validado (sem segunda resolução).
// r3: nome só passa exato ou por "*.dominio" explícito; autoridade do CONNECT estrita (porta 1-65535); Host reconstruído; Connection nomeia cabeçalhos a remover;
// `conexoes()` registra a conexão REAL (ip, porta, resultado), separado do log de autorização; escuta também em socket unix (ponte do namespace sem rede).
import http from 'node:http';
import net from 'node:net';
import dns from 'node:dns/promises';
import { hostNorm, ehInterno } from '../comum_host.mjs';
const hopByHop = ['connection', 'proxy-connection', 'proxy-authorization', 'proxy-authenticate', 'keep-alive', 'te', 'trailer', 'transfer-encoding', 'upgrade'];
const semHop = (cab) => { const extra = String(cab.connection ?? '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean); return Object.fromEntries(Object.entries(cab).filter(([k]) => !hopByHop.includes(k) && !extra.includes(k))); };
const autoridade = (host, porta, padrao) => `${net.isIPv6(host) ? `[${host}]` : host}${Number(porta) === padrao ? '' : `:${porta}`}`;
export function criarProxy({ permitidos = [], negados = [], portas = [80, 443], internoPermitido = [], resolver = async (h) => (await dns.lookup(h, { all: true, verbatim: true })).map((x) => x.address), conectar = (ip, porta, cb) => net.connect(porta, ip, cb), somenteLeitura = false } = {}) {
  const lista = permitidos.map(hostNorm), exceto = internoPermitido.map(hostNorm), log = [], conns = [];
  const nunca = negados.map(hostNorm), ehNuncaNome = (h) => nunca.some((p) => h === p || h.endsWith('.' + p)); // NAV3: "nunca" vence a lista de permitidos (EmpresaX, Microsoft 365)
  const noNome = (h) => lista.some((p) => h === p || (p.startsWith('*.') && h.endsWith(p.slice(1)) && h.length > p.length - 1));
  const reg = (host, porta, metodo, decisao, motivo) => { log.push({ em: Date.now(), host, porta: Number(porta) || 0, metodo, decisao, ...(motivo ? { motivo } : {}) }); return decisao === 'permitido'; };
  const conn = (host, ip, porta, metodo, resultado, codigo) => conns.push({ em: Date.now(), host, ip, porta: Number(porta), metodo, resultado, ...(codigo ? { codigo } : {}) });
  /** Devolve { ip } validado ou { motivo }. Literal de IP também passa pela checagem. */
  async function valida(host, porta) {
    if (ehNuncaNome(host)) return { motivo: 'dominio em nunca (empresa/Microsoft 365)' };
    if (!noNome(host)) return { motivo: 'destino fora da lista' };
    if (!portas.includes(Number(porta))) return { motivo: 'porta fora da lista' };
    let ips; try { ips = net.isIP(host) ? [host] : await resolver(host); } catch { return { motivo: 'nome não resolve' }; }
    if (!ips?.length) return { motivo: 'nome não resolve' };
    if (!exceto.includes(host) && ips.some((ip) => ehInterno(ip))) return { motivo: 'ip interno' };
    return { ip: ips[0] };
  }
  const server = http.createServer(async (req, res) => {
    let u; try { u = new URL(req.url); } catch { res.writeHead(400); return res.end(); }
    if (u.protocol !== 'http:') { res.writeHead(400); return res.end(); }
    const host = hostNorm(u.hostname), porta = Number(u.port || 80), v = await valida(host, porta);
    if (somenteLeitura && !['GET', 'HEAD'].includes(req.method)) { reg(host, porta, req.method, 'negado', 'só leitura (GET/HEAD)'); res.writeHead(405); return res.end('somente leitura'); } // host-8: HTTP puro com método de escrita nem sai do proxy
    if (!reg(host, porta, req.method, v.ip ? 'permitido' : 'negado', v.motivo)) { res.writeHead(403); return res.end('negado pelo proxy'); }
    const cab = semHop(req.headers); cab.host = autoridade(host, porta, 80);
    const up = http.request({ host: v.ip, port: porta, path: u.pathname + u.search, method: req.method, headers: cab }, (r) => { res.writeHead(r.statusCode, semHop(r.headers)); r.pipe(res); });
    up.on('socket', (s) => s.once('connect', () => conn(host, v.ip, porta, req.method, 'ok')));
    up.on('error', (e) => { conn(host, v.ip, porta, req.method, 'erro', e.code); if (!res.headersSent) res.writeHead(502); res.end(); }); req.pipe(up);
  });
  const tuneis = new Set();
  server.on('connect', async (req, sock, head) => {
    sock.on('error', () => {});
    const m = /^(\[[0-9a-f:.]+\]|[^:\s\[\]@\/]+):(\d{1,5})$/i.exec(req.url || '');
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 65535) { reg('?', 0, 'CONNECT', 'negado', 'autoridade inválida'); sock.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
    const host = hostNorm(m[1]), porta = Number(m[2]), v = await valida(host, porta);
    if (!reg(host, porta, 'CONNECT', v.ip ? 'permitido' : 'negado', v.motivo)) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    const up = conectar(v.ip, porta, () => { conn(host, v.ip, porta, 'CONNECT', 'ok'); sock.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head?.length) up.write(head); up.pipe(sock); sock.pipe(up); });
    tuneis.add(sock).add(up); const solta = () => { tuneis.delete(sock); tuneis.delete(up); }; up.on('close', solta); sock.on('close', solta);
    up.on('error', (e) => { conn(host, v.ip, porta, 'CONNECT', 'erro', e.code); sock.destroy(); }); sock.on('error', () => up.destroy());
  });
  /** `ouvir()` → porta TCP em 127.0.0.1; `ouvir(caminho)` → socket unix. */
  return { ouvir: (caminho) => new Promise((r) => (typeof caminho === 'string' ? server.listen(caminho, () => r(caminho)) : server.listen(0, '127.0.0.1', () => r(server.address().port)))), fechar: () => new Promise((r) => { for (const t of tuneis) t.destroy(); server.closeAllConnections?.(); server.close(r); }), log: () => [...log], negados: () => log.filter((x) => x.decisao === 'negado'), conexoes: () => [...conns] };
}
