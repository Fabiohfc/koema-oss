// Regra pura da próxima saída, compartilhada pelo rascunho, pelo grafo e pelo motor.
export const PASSO_FIM = '@fim';

/** Só um destino ausente ativa a ordem legada. Um destino informado deve ir para a frente ou ao Fim. */
export function destinoSeguinte(passos, i) {
  const alvo = passos[i]?.proximo;
  if (alvo === undefined) return passos[i + 1]?.id ?? PASSO_FIM;
  return alvo === PASSO_FIM || (typeof alvo === 'string' && passos.findIndex(p => p?.id === alvo) > i) ? alvo : null;
}
