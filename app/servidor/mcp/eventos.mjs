export async function lerTextoLimitado(body, teto) {
  if (!body) return '';
  const reader = body.getReader(), decoder = new TextDecoder(); let texto = '', bytes = 0;
  try { while (true) { const { done, value } = await reader.read(); if (done) return texto + decoder.decode(); bytes += value.byteLength; if (bytes > teto) throw new Error('a resposta veio grande demais'); texto += decoder.decode(value, { stream: true }); } }
  finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

// Leitura incremental: uma resposta SSE pode ficar aberta depois do JSON-RPC.
export async function lerEventos(body, recebe, teto = 4 << 20) {
  const reader = body.getReader(), decoder = new TextDecoder(); let resto = '', bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      bytes += value.byteLength; if (bytes > teto) throw new Error('a resposta veio grande demais');
      resto += decoder.decode(value, { stream: true });
      for (let m; (m = /\r?\n\r?\n/.exec(resto));) {
        const bloco = resto.slice(0, m.index); resto = resto.slice(m.index + m[0].length);
        const linhas = bloco.split(/\r?\n/), dados = linhas.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
        const evento = linhas.find((l) => l.startsWith('event:'))?.slice(6).trim() || 'message';
        const fim = await recebe({ evento, dados }); if (fim !== undefined) return fim;
      }
    }
    throw new Error('o fluxo terminou antes da resposta');
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

// SSE legado: GET anuncia endpoint; POST envia JSON-RPC; a resposta chega pelo GET.
export function transporteSse({ url, buscar, cabecalhos, teto }) {
  let endpoint, fluxo, fechou = false; const pendentes = new Map(), aborto = new AbortController();
  const iniciar = () => fluxo ??= (async () => {
    const r = await buscar(url, { redirect: 'manual', headers: { accept: 'text/event-stream', ...await cabecalhos() }, signal: AbortSignal.any([aborto.signal, AbortSignal.timeout(300_000)]) });
    if (!r.ok || !/text\/event-stream/i.test(r.headers.get('content-type') || '')) throw new Error('o endereço não abriu o fluxo SSE');
    let libera, rejeita; const pronto = new Promise((ok, falha) => { libera = ok; rejeita = falha; });
    lerEventos(r.body, ({ evento, dados }) => {
      if (fechou) return true;
      if (evento === 'endpoint') { const u = new URL(dados, url); if (u.origin !== new URL(url).origin || u.username || u.password || u.hash) throw new Error('o SSE anunciou destino fora do host declarado'); endpoint = u.href; libera(endpoint); }
      else { let m; try { m = JSON.parse(dados); } catch { return; } const p = pendentes.get(m.id); if (p) { pendentes.delete(m.id); p.ok(m); } }
    }, teto).catch(() => { rejeita(new Error('o fluxo SSE foi encerrado')); for (const p of pendentes.values()) p.falha(new Error('o fluxo SSE foi encerrado')); pendentes.clear(); });
    return pronto;
  })();
  const mandar = async (corpo, prazo) => {
    let timer, inicioTimer;
    const resultado = corpo.id === undefined ? Promise.resolve(null) : new Promise((ok, falha) => { pendentes.set(corpo.id, { ok, falha }); timer = setTimeout(() => { pendentes.delete(corpo.id); falha(new Error('tempo limite no SSE')); }, prazo); });
    // Instala o receptor antes do POST: o evento pode chegar antes da resposta HTTP.
    try {
      const dest = await Promise.race([iniciar(), new Promise((_, falha) => { inicioTimer = setTimeout(() => falha(new Error('tempo limite no endpoint SSE')), prazo).unref(); })]);
      const r = await buscar(dest, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(prazo), headers: { 'content-type': 'application/json', ...await cabecalhos() }, body: JSON.stringify(corpo) });
      if (!r.ok) throw new Error('o SSE recusou o pedido');
      return await resultado;
    } catch (e) { resultado.catch(() => {}); throw e; }
    finally { clearTimeout(timer); clearTimeout(inicioTimer); pendentes.delete(corpo.id); }
  };
  mandar.encerrar = () => { fechou = true; aborto.abort(); for (const p of pendentes.values()) p.falha(new Error('conexão encerrada')); pendentes.clear(); };
  return mandar;
}
