// Índice de busca em memória para sessões importadas e nativas.
// Reconstrói a cada partida; zero dependência externa.
const semAcento = (t) => String(t).split('').map((c) => c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()[0] ?? c).join('');

/** Extrai textos indexáveis de um evento do harness. */
function textosDoEvento(e) {
  if (e.type === 'message.user') return [{ papel: 'voce', texto: e.payload?.text }];
  if (e.type === 'message.end') return [{ papel: 'koema', texto: e.payload?.text }];
  if (e.type === 'ui.assinatura') return [
    { papel: 'voce', texto: e.payload?.pergunta },
    { papel: 'koema', texto: e.payload?.texto },
  ];
  return [];
}

/** Constrói índice invertido: termo → [{sessao, titulo, turno, seq, papel, trecho}]. */
export function construirIndice(harness) {
  const indice = new Map();
  const sessoes = harness.sessoes();
  for (const s of sessoes) {
    const eventos = harness.logDe(s.sessao).eventos();
    for (const e of eventos) {
      for (const { papel, texto } of textosDoEvento(e)) {
        if (typeof texto !== 'string' || !texto) continue;
        const norm = semAcento(texto);
        // Indexa por tokens de ≥2 chars
        const tokens = norm.split(/\s+/).filter(t => t.length >= 2);
        for (const token of tokens) {
          if (!indice.has(token)) indice.set(token, []);
          const de = Math.max(0, norm.indexOf(token) - 20);
          const ate = Math.min(texto.length, de + token.length + 100);
          indice.get(token).push({
            sessao: s.sessao,
            titulo: s.titulo || '',
            turno: e.turn ?? null,
            seq: e.seq,
            papel,
            trecho: `${de ? '…' : ''}${texto.slice(de, ate).replace(/\s+/g, ' ')}${ate < texto.length ? '…' : ''}`,
          });
        }
      }
    }
  }
  return indice;
}

/** Busca no índice. Teto: 3 por sessão, 30 total. */
export function buscarNoIndice(indice, q) {
  const termo = semAcento(String(q ?? '').trim());
  if (termo.length < 2 || termo.length > 100) throw Object.assign(new Error('busca: de 2 a 100 letras'), { status: 400 });
  const resultados = [];
  const porSessao = new Map();
  // Busca exata no termo normalizado
  const candidatos = indice.get(termo) || [];
  for (const c of candidatos) {
    if (resultados.length >= 30) break;
    const n = porSessao.get(c.sessao) || 0;
    if (n >= 3) continue;
    resultados.push(c);
    porSessao.set(c.sessao, n + 1);
  }
  // Se poucos resultados, tenta prefixo
  if (resultados.length < 5) {
    for (const [token, entradas] of indice) {
      if (resultados.length >= 30) break;
      if (token === termo || !token.startsWith(termo)) continue;
      for (const c of entradas) {
        if (resultados.length >= 30) break;
        const n = porSessao.get(c.sessao) || 0;
        if (n >= 3) continue;
        if (resultados.some(r => r.sessao === c.sessao && r.seq === c.seq)) continue;
        resultados.push(c);
        porSessao.set(c.sessao, n + 1);
      }
    }
  }
  return { q: String(q).trim(), resultados, sessoes_olhadas: new Set(resultados.map(r => r.sessao)).size, cortado: resultados.length >= 30 };
}