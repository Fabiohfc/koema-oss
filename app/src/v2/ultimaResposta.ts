/** "Última resposta vence" (triagem Codex, classe A: corrida de resposta assíncrona na tela). Cada `nova()` invalida as anteriores; depois do `await`, só aplica o estado quem ainda `vale(t)`. */
export function criarUltimaResposta() {
  let n = 0;
  return { nova: (): number => ++n, vale: (t: number): boolean => t === n };
}
