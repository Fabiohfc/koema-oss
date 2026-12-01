// N1 · horários livres (cal-diy: disponibilidade em fuso selecionado, com exceção pontual e horário de verão). Puro: quem chama dá o
// relógio, a configuração e o que está ocupado. Espec: evidencias/retomada-maquina-a/n1-disponibilidade/F3.md (S1).
import { paraMs } from './ics.mjs';

const DIA = 86_400_000;
const hm = (s) => { const [h, m] = s.split(':').map(Number); return { h, mi: m }; };
// Data (a, m, d) de um instante no fuso dado.
function dataNoFuso(ms, fuso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(new Date(ms)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return { a: p.year, m: p.month, d: p.day };
}
const chave = ({ a, m, d }) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Slots livres [{inicio, fim}] em [de, ate), a partir de `agora`, com o expediente em hora de parede do `fuso` do anfitrião. */
export function horariosLivres({ de, ate, agora, fuso, semana = {}, excecoes = {}, ocupados = [], duracaoMin, passoMin }) {
  const dur = duracaoMin * 60_000, passo = passoMin * 60_000, saida = [];
  const ocup = ocupados.filter((o) => !o.dia_inteiro);
  const ini = dataNoFuso(de, fuso), fimData = dataNoFuso(ate, fuso);
  for (let k = 0; ; k++) {
    const x = new Date(Date.UTC(ini.a, ini.m - 1, ini.d) + k * DIA), dia = { a: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() };
    if (Date.UTC(dia.a, dia.m - 1, dia.d) > Date.UTC(fimData.a, fimData.m - 1, fimData.d)) break;
    const semanaDia = String(((x.getUTCDay() + 6) % 7) + 1); // 1 = segunda … 7 = domingo
    const faixas = Object.hasOwn(excecoes, chave(dia)) ? excecoes[chave(dia)] : semana[semanaDia] ?? [];
    for (const [a, b] of faixas) {
      const t0 = paraMs({ ...dia, ...hm(a), s: 0 }, fuso), t1 = paraMs({ ...dia, ...hm(b), s: 0 }, fuso);
      for (let t = t0; t + dur <= t1; t += passo) {
        if (t < agora || t < de || t + dur > ate) continue;
        if (ocup.some((o) => o.inicio < t + dur && o.fim > t)) continue;
        saida.push({ inicio: t, fim: t + dur });
      }
    }
  }
  return saida.sort((p, q) => p.inicio - q.inicio);
}
