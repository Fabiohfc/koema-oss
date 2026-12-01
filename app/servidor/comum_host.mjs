// Nome de servidor em forma única para COMPARAR (varredura "host sem normalizar", 28/11). O parser de URL já põe em minúsculas e converte IDN, %2E,
// ponto ideográfico, formas numéricas de IPv4 e comprime IPv6; o que ele NÃO faz é tirar o ponto final (`host.` é o mesmo servidor que `host`) nem
// desmapear IPv6 (`[::ffff:a00:1]` é 10.0.0.1). Sem isto, lista de bloqueio por nome ou por faixa era contornada só com um ponto a mais.
// Chamadas diretas (sem passar pelo parser de URL) também funcionam: o IPv6 é recanonizado aqui.
import net from 'node:net';

const semPonto = (h) => String(h ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
/** Minúsculas, sem colchetes, sem ponto final e, se for IPv6, na forma canônica comprimida (`0:0:0:0:0:ffff:7f00:1` → `::ffff:7f00:1`). */
export function hostNorm(h) {
  const x = semPonto(h);
  if (!net.isIPv6(x)) return x;
  try { return new URL(`http://[${x}]/`).hostname.replace(/^\[|\]$/g, ''); } catch { return x; }
}

const v4 = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
/** IPv6 canônico (sem dotted) em 8 hextetos numéricos, com o `::` expandido; null se não for IPv6. */
function hextetos(x) {
  if (!net.isIPv6(x)) return null;
  const [esq, dir = null] = x.split('::'), p = (s) => (s ? s.split(':').map((h) => parseInt(h, 16)) : []);
  const a = p(esq), b = p(dir ?? '');
  return dir === null ? a : [...a, ...Array(8 - a.length - b.length).fill(0), ...b];
}
/** IPv4 de um IPv6 NATIVAMENTE mapeado (`::ffff:a.b.c.d`); o traduzido (`::ffff:0:a.b.c.d`) NÃO conta. */
const mapeado = (x) => { const h = hextetos(x); return h && h.slice(0, 5).every((n) => n === 0) && h[5] === 0xffff ? v4(h[6], h[7]) : null; };
/** IPv4 escondido num IPv6, por posição: mapeado, traduzido (`::ffff:0:a.b.c.d`), compatível (`::a.b.c.d`), NAT64 (`64:ff9b::a.b.c.d`) e 6to4 (`2002:aabb:ccdd::`, com hextetos comprimidos). */
export function ipv4Embutidos(h) {
  const x = hostNorm(h), n = hextetos(x);
  if (!n) return [];
  const zeros = (de, ate) => n.slice(de, ate).every((v) => v === 0);
  if (zeros(0, 5) && n[5] === 0xffff) return [v4(n[6], n[7])];
  if (zeros(0, 4) && n[4] === 0xffff && n[5] === 0) return [v4(n[6], n[7])];
  if (zeros(0, 6)) return [v4(n[6], n[7])];
  if (n[0] === 0x64 && n[1] === 0xff9b && zeros(2, 6)) return [v4(n[6], n[7])];
  if (n[0] === 0x2002) return [v4(n[1], n[2])];
  return [];
}

/** O host como o destino vai ver: IPv6 NATIVAMENTE mapeado em IPv4 vira o IPv4; qualquer outro sai só normalizado. */
export function hostEfetivo(h) {
  const x = hostNorm(h);
  return mapeado(x) ?? x;
}

/** "Esta máquina": o nome `localhost`, qualquer 127.x.x.x COMO NÚMERO, ::1 e o mesmo mapeado. Nome DNS que só começa por `127.` ou `localhost` NÃO é. */
export function ehLoopback(h) {
  const x = hostEfetivo(h);
  return x === 'localhost' || x === '::1' || (net.isIPv4(x) && x.startsWith('127.'));
}

// Rede interna: faixas privadas, loopback, link-local (fe80::/10, não só o prefixo textual `fe80`) e ULA (fc00::/7) valem para ENDEREÇO LITERAL; nome DNS pelo sufixo, pelo prefixo de faixa e por IPv4 embutido (abaixo).
const INTERNAS = new net.BlockList();
for (const [ip, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]]) INTERNAS.addSubnet(ip, n, 'ipv4');
for (const [ip, n] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10]]) INTERNAS.addSubnet(ip, n, 'ipv6');
const NOME_INTERNO = /\.(local|lan|internal|intranet)$/;
// NOME (não literal): o comportamento antigo barrava quem COMEÇA por faixa privada (`10.example.com`); mantido para não liberar nada que a base barrava. E o wildcard DNS
// (`10.0.0.1.nip.io`, `app.169-254-169-254.sslip.io`) embute o IPv4 no nome: qualquer quadra completa em faixa interna barra, em qualquer posição, com `.` ou `-`.
const PREFIXO_FAIXA = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/;
const QUADRA = /(?<!\d)(\d{1,3})[.-](\d{1,3})[.-](\d{1,3})[.-](\d{1,3})(?!\d)/g;
const embuteInterno = (x) => [...x.matchAll(QUADRA)].some((m) => m.slice(1).every((n) => Number(n) <= 255) && INTERNAS.check(m.slice(1).map(Number).join('.'), 'ipv4'));
/** shortcut: não resolve DNS (nome público que aponta para IP interno passa); resolver antes de sondar se isto for exposto além do dono. */
export function ehInterno(h) {
  const x = hostNorm(h);
  if (net.isIPv4(x)) return INTERNAS.check(x, 'ipv4');
  if (net.isIPv6(x)) return INTERNAS.check(x, 'ipv6') || ipv4Embutidos(x).some((a) => INTERNAS.check(a, 'ipv4'));
  return NOME_INTERNO.test(x) || PREFIXO_FAIXA.test(x) || embuteInterno(x);
}
