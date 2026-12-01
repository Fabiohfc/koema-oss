// Rodada 10B (A9) · diferença por linha entre duas versões de um arquivo de texto. Sem dependência.
// Devolve { linhas: [{ t: ' ' | '-' | '+', s }], mais, menos, cortado }. `cortado` = arquivo grande demais para alinhar:
// nesse caso sai tudo o que saiu e depois tudo o que entrou, sem alinhamento, e a tela diz isso.
// shortcut: LCS quadrático com teto de 4 milhões de células (arquivo do harness tem até 256 KB); trocar por Myers se o teto subir.
const TETO = 4e6, CONTEXTO = 3;

export function diffLinhas(antes, depois) {
  const a = antes === '' ? [] : antes.replace(/\n$/, '').split('\n'), b = depois === '' ? [] : depois.replace(/\n$/, '').split('\n');
  let ini = 0, fa = a.length, fb = b.length;
  while (ini < fa && ini < fb && a[ini] === b[ini]) ini++;
  while (fa > ini && fb > ini && a[fa - 1] === b[fb - 1]) { fa--; fb--; }
  const ma = a.slice(ini, fa), mb = b.slice(ini, fb), meio = [];
  const cortado = ma.length * mb.length > TETO;
  if (cortado) meio.push(...ma.map((s) => ({ t: '-', s })), ...mb.map((s) => ({ t: '+', s })));
  else {
    const n = ma.length, m = mb.length, T = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = ma[i] === mb[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
    for (let i = 0, j = 0; i < n || j < m;) {
      if (i < n && j < m && ma[i] === mb[j]) { meio.push({ t: ' ', s: ma[i] }); i++; j++; }
      else if (i < n && (j >= m || T[i + 1][j] >= T[i][j + 1])) meio.push({ t: '-', s: ma[i++] });
      else meio.push({ t: '+', s: mb[j++] });
    }
  }
  // Só o entorno do que mudou: até CONTEXTO linhas iguais antes e depois de cada trecho; o resto vira uma linha "…".
  const todas = [...a.slice(0, ini).map((s) => ({ t: ' ', s })), ...meio, ...a.slice(fa).map((s) => ({ t: ' ', s }))];
  const perto = todas.map((_, i) => todas.slice(Math.max(0, i - CONTEXTO), i + CONTEXTO + 1).some((x) => x.t !== ' '));
  const linhas = [];
  todas.forEach((l, i) => { if (perto[i]) linhas.push(l); else if (linhas.at(-1)?.t !== '…') linhas.push({ t: '…', s: '' }); });
  return { linhas, mais: meio.filter((x) => x.t === '+').length, menos: meio.filter((x) => x.t === '-').length, cortado };
}
