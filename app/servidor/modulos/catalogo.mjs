// D490 · catálogo FECHADO de leituras que um módulo pode pedir. Único lugar onde uma leitura nasce.
// Regra para acrescentar: só o que a ponte já mostra sem token e que não carrega conteúdo de terceiros
// (nada de arquivo, log, mensagem, memória, nota, sessão). Cada item RECORTA a fonte: o módulo nunca recebe o objeto inteiro.
// `fonte` é o nome da função que a ponte injeta em criarModulos({ fontes }); `frase` é o que o Fábio lê no cartão de instalação.
const n = (v) => (Array.isArray(v) ? v.length : 0);
const txt = (s, max) => String(s ?? '').slice(0, max);

export const CATALOGO = Object.freeze({
  'espera.contagem': {
    frase: 'ver QUANTAS decisões e pendências esperam você (só os números, nenhum texto)',
    fonte: 'hoje',
    recorta: (h) => ({ decisoes: n(h?.decisoes), pendencias: n(h?.pendencias), total: n(h?.decisoes) + n(h?.pendencias) }),
  },
  'quadro.frentes': {
    frase: 'ver as frentes do quadro: título e etapas feitas (sem situação, sem próximo passo, sem comentário)',
    fonte: 'hoje',
    recorta: (h) => ({ frentes: (Array.isArray(h?.frentes) ? h.frentes : []).slice(0, 40).map((f) => ({ id: txt(f?.id, 40), assunto: txt(f?.assunto, 120),
      etapas: f?.etapas ? { feitas: Number(f.etapas.feitas) || 0, total: Number(f.etapas.total) || 0 } : null })) }),
  },
  'motor.estado': {
    frase: 'ver se o motor local está carregado e ocupado (nome do modelo e estado)',
    fonte: 'motor',
    recorta: (m) => ({ ativos: (Array.isArray(m?.ativos) ? m.ativos : []).slice(0, 8).map((a) => ({ nome: txt(a?.nome || a?.id, 80), estado: txt(a?.estado, 30), ocupado: a?.ocupado === true })) }),
  },
});
export const temLeitura = (id) => typeof id === 'string' && Object.hasOwn(CATALOGO, id);
