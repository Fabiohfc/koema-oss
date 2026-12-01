export function termosDaBuscaMemoria(texto, paradas) {
  const minusculas = texto.toLowerCase();
  const correspondencias = minusculas.match(/[\p{L}\p{N}_]{2,}/gu);
  if (!correspondencias) return [];

  const vistos = new Set();
  const unicos = [];

  for (const termo of correspondencias) {
    if (paradas.has(termo)) continue;
    if (vistos.has(termo)) continue;
    vistos.add(termo);
    unicos.push(termo);
  }

  const inicio = unicos.slice(0, 10);
  const fim = unicos.slice(-10);
  const conjuntoInicio = new Set(inicio);
  const resultado = [...inicio];

  for (const termo of fim) {
    if (!conjuntoInicio.has(termo)) {
      resultado.push(termo);
    }
  }

  return resultado.slice(0, 20);
}
