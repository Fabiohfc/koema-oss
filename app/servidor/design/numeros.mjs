// servidor/design/numeros.mjs
const MIN_INTL_DIGITS = 0;
const MAX_INTL_FRACTION = 20;
const MENOS_TIPOGRAFICO = '\u2212';

export function casas(vs) {
  const arr = Array.isArray(vs) ? vs : [vs];
  let max = 0;
  for (const v of arr) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const [mantissa, expoente = '0'] = String(v).split('e');
    const fracao = mantissa.split('.')[1] || '';
    max = Math.max(max, fracao.length - Number(expoente));
  }
  return Math.min(Math.max(max, MIN_INTL_DIGITS), MAX_INTL_FRACTION);
}

export function fmtBase(v, d = casas([v])) {
  if (typeof v === 'string') return v;
  if (typeof v !== 'number') return String(v);
  if (!Number.isFinite(v)) return String(v);

  const sinal = v < 0 || Object.is(v, -0) ? MENOS_TIPOGRAFICO : '';
  const abs = Math.abs(v);
  if (abs > 0 && abs < 1e-20) return sinal + abs.toExponential().replace('.', ',');
  const dec = Math.max(0, Math.min(d, MAX_INTL_FRACTION));

  try {
    const fmt = new Intl.NumberFormat('pt-BR', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
      useGrouping: true,
    });
    const texto = fmt.format(abs);
    return `${sinal}${texto}`;
  } catch {
    // Fallback: notação científica original se Intl falhar ou valor fora do intervalo suportado
    const raw = String(abs);
    return `${sinal}${raw}`;
  }
}
