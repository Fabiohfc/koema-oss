// NAV3 · lado do HOST do túnel: mantém `n` conexões ociosas até o socket criado dentro do contêiner; na 1ª chunk de uma delas, liga ao socket local do proxy (lista de destinos) e repõe a ociosa.
import net from 'node:net';
export function ligarTunel({ pool, proxy, n = 8, max = 64, espiar = null }) {
  let parado = false, ativas = 0; const abertas = new Set();
  const nova = () => {
    if (parado) return;
    const s = net.connect(pool); abertas.add(s); let usada = false;
    s.once('connect', () => {});
    s.once('data', (d) => { usada = true; espiar?.('ida', d);  setImmediate(nova); if (ativas >= max) return s.destroy(); ativas++; let solta = false; const libera = () => { if (!solta) { solta = true; ativas--; } }; s.on('close', libera); const p = net.connect(proxy); p.on('close', libera); if (espiar) p.on('data', (c) => espiar('volta', c)); p.write(d); s.pipe(p); p.pipe(s); p.on('error', () => s.destroy()); s.on('error', () => p.destroy()); s.on('close', () => p.destroy()); p.on('close', () => s.destroy()); });
    const cai = () => { abertas.delete(s); if (!usada) setTimeout(nova, 300); };
    s.on('close', cai); s.on('error', () => {});
  };
  for (let i = 0; i < n; i++) nova();
  return { fechar: () => { parado = true; for (const s of abertas) s.destroy(); } };
}
