// Onda 19e · escolhe uma porta livre em 127.0.0.1: a preferida se der, senão as seguintes, senão a que o sistema sortear.
import net from 'node:net';

/** A porta está livre para escutar em 127.0.0.1? (abre e fecha um servidor de verdade: é a única resposta que não mente) */
export const portaEstaLivre = (porta, host = '127.0.0.1') => new Promise((ok) => {
  const s = net.createServer();
  s.once('error', () => ok(false));
  s.listen({ port: porta, host, exclusive: true }, () => s.close(() => ok(true)));
});

/** → { porta, preferida: boolean }. `tentativas` vizinhas da preferida antes de pedir uma qualquer ao sistema (porta 0). */
export async function portaLivre(preferida, { tentativas = 20, host = '127.0.0.1', livre = portaEstaLivre } = {}) {
  const p = Number(preferida);
  if (Number.isInteger(p) && p > 0 && p < 65536) for (let i = 0; i < tentativas && p + i < 65536; i++) if (await livre(p + i, host)) return { porta: p + i, preferida: i === 0 };
  const porta = await new Promise((ok, falha) => { const s = net.createServer(); s.once('error', falha); s.listen(0, host, () => { const n = s.address().port; s.close(() => ok(n)); }); });
  return { porta, preferida: false };
}
