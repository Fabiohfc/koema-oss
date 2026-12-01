// Recibo exclusivamente de metadados da página já observados no processo isolado.
// As referências privadas existem só durante a observação e nunca saem da comparação.
const NAO_OBSERVADO = 'nao_observado';
const INDISPONIVEL = Object.freeze({ contexto: 'indisponivel', abas: null });
const CONTEXTOS = new Set(['fechado', 'em_branco', 'sem_pagina', 'web', 'arquivo_local', 'indisponivel']);
const SESSOES = new Set(['abriu', 'fechou', 'mesma', 'trocou', NAO_OBSERVADO]);
const RELACOES = new Set(['igual', 'mudou', NAO_OBSERVADO]);
const RETORNOS = new Set(['ok', 'falha']);
const qtdValida = n => Number.isSafeInteger(n) && n >= 0;

export function amostraContexto(nav) {
  try {
    const d = nav.observarContexto();
    if (!d || typeof d !== 'object' || !qtdValida(d.abas) || (d.id !== null && typeof d.id !== 'string'))
      return { publico: INDISPONIVEL };
    if (d.id === null) return { id: null, publico: { contexto: 'fechado', abas: 0 } };
    const aba = typeof d.aba === 'string' && d.aba ? d.aba : null;
    let contexto = 'sem_pagina', endereco = null;
    if (aba && d.endereco === 'about:blank') { contexto = 'em_branco'; endereco = 'about:blank'; }
    else if (aba && typeof d.endereco === 'string' && d.endereco.length <= 8192) {
      try {
        const u = new URL(d.endereco);
        if (['http:', 'https:', 'file:'].includes(u.protocol)) {
          contexto = u.protocol === 'file:' ? 'arquivo_local' : 'web';
          endereco = u.protocol + '//' + u.host + u.pathname;
        }
      } catch { /* Endereço não observado. Não o incluímos no recibo. */ }
    }
    return { id: d.id, aba, endereco, publico: { contexto, abas: d.abas } };
  } catch { return { publico: INDISPONIVEL }; }
}

export function compararContexto(antes, depois, ok) {
  const observadas = antes.id !== undefined && depois.id !== undefined;
  const mesma = observadas && antes.id !== null && antes.id === depois.id;
  const sessao = !observadas ? NAO_OBSERVADO : mesma ? 'mesma' : antes.id === null
    ? depois.id === null ? NAO_OBSERVADO : 'abriu' : depois.id === null ? 'fechou' : 'trocou';
  const compara = (a, b) => mesma && a && b ? a === b ? 'igual' : 'mudou' : NAO_OBSERVADO;
  return { versao: 1, antes: antes.publico, depois: depois.publico,
    observado: { sessao, aba: compara(antes.aba, depois.aba), endereco: compara(antes.endereco, depois.endereco) },
    retorno: ok ? 'ok' : 'falha' };
}

/** Projeção estrita de recibos lidos ou a gravar. O JSON antigo só ganha a forma se válida. */
export function filtrarRecibo(r) {
  const parte = x => {
    if (!x || !CONTEXTOS.has(x.contexto)) return null;
    if (x.contexto === 'indisponivel') return x.abas === null ? { contexto: x.contexto, abas: null } : null;
    if (!qtdValida(x.abas) || (x.contexto === 'fechado' && x.abas !== 0)) return null;
    return { contexto: x.contexto, abas: x.abas };
  };
  if (r?.versao !== 1 || !RETORNOS.has(r.retorno)) return null;
  const antes = parte(r.antes), depois = parte(r.depois);
  const { sessao, aba, endereco } = r.observado ?? {};
  if (!antes || !depois || !SESSOES.has(sessao) || !RELACOES.has(aba) || !RELACOES.has(endereco)
    || (sessao !== 'mesma' && (aba !== NAO_OBSERVADO || endereco !== NAO_OBSERVADO))) return null;
  return { versao: 1, antes, depois, observado: { sessao, aba, endereco }, retorno: r.retorno };
}
