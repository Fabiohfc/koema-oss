// Escala numérica compartilhada entre renderizadores HTML (render.mjs) e OOXML (grafico_pptx.mjs).
// Regras idênticas para barra e linha; barras sempre incluem zero e comportam negativos/mistos/todos-zero.
// Linhas preservam os limites proporcionais já usados no HTML.

/** Limites do eixo Y para gráfico de barras. Sempre inclui 0. */
export function escalaBarra(series) {
  const vs = series.flatMap((s) => s.valores);
  if (vs.length === 0) return { lo: 0, hi: 1 };
  let lo = Math.min(0, ...vs);
  let hi = Math.max(0, ...vs);
  if (lo === hi) {
    // todos zero ou valor único: garante faixa mínima centrada em zero
    if (lo === 0) return { lo: -1, hi: 1 };
    const abs = Math.abs(lo);
    return { lo: lo < 0 ? lo : 0, hi: hi > 0 ? hi : abs * 2 || 1 };
  }
  // espaço para rótulos nas extremidades
  const faixa = hi - lo;
  if (hi > 0) hi += faixa * 0.08;
  if (lo < 0) lo -= faixa * 0.08;
  return { lo, hi };
}

/** Limites do eixo Y para gráfico de linhas. Preserva margem proporcional do HTML. */
export function escalaLinha(series) {
  const vs = series.flatMap((s) => s.valores);
  if (vs.length === 0) return { lo: 0, hi: 1 };
  let lo = Math.min(...vs);
  let hi = Math.max(...vs);
  if (lo === hi) {
    if (lo === 0) return { lo: -1, hi: 1 };
    const abs = Math.abs(lo);
    return { lo: lo - abs * 0.1, hi: hi + abs * 0.1 };
  }
  if (lo >= 0 && lo < hi * 0.5) lo = 0;
  else lo -= (hi - lo) * 0.1;
  hi += (hi - lo) * 0.08;
  if (lo === hi) hi += 1;
  return { lo, hi };
}

/** Escolhe a escala conforme a forma do gráfico. */
export function escalaGrafico(forma, series) {
  return forma === 'linha' ? escalaLinha(series) : escalaBarra(series);
}