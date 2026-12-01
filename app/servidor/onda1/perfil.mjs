// Onda 1 · Perfil de atividade (S02): mapa de 52 semanas, sequências e ações mais usadas, recalculado sobre eventos.jsonl
// ({ts, acao, ok, surface}). Cobre só o que o arquivo guarda: `desde` diz a partir de quando.
import fs from 'node:fs';
import { tenta } from './comum.mjs';

const dia = (ms) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10); // dia no horário de Brasília (UTC-3, sem horário de verão)

export function perfil(arquivo, { agora = Date.now() } = {}) {
  const txt = tenta(() => fs.readFileSync(arquivo, 'utf8'), null);
  if (txt === null) return { dias: null, fonte: null };
  const porDia = {}, porAcao = {}, porSuperficie = {};
  let total = 0, falhas = 0, primeiro = null;
  for (const l of txt.split('\n')) {
    const e = l && tenta(() => JSON.parse(l), null), ts = Date.parse(e?.ts);
    if (!e || !Number.isFinite(ts) || (e.acao === 'cli:decisao:listar' && e.ok)) continue; // mesma régua da Atividade: a sonda de 1 em 1 minuto não é trabalho
    total++; if (!e.ok) falhas++;
    if (primeiro === null || ts < primeiro) primeiro = ts;
    const d = dia(ts); porDia[d] = (porDia[d] || 0) + 1;
    const a = String(e.acao).slice(0, 80); porAcao[a] = (porAcao[a] || 0) + 1;
    const s = String(e.surface || 'desconhecida').slice(0, 40); porSuperficie[s] = (porSuperficie[s] || 0) + 1;
  }
  const dias = Array.from({ length: 364 }, (_, i) => { const d = dia(agora - (363 - i) * 86400e3); return { dia: d, n: porDia[d] || 0 }; });
  let atual = 0, maior = 0, corrente = 0;
  for (const d of dias) { corrente = d.n ? corrente + 1 : 0; maior = Math.max(maior, corrente); }
  for (let i = dias.length - 1; i >= 0 && (dias[i].n || i === dias.length - 1); i--) if (dias[i].n) atual++; // hoje ainda vazio não quebra a sequência
  const topo = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([nome, vezes]) => ({ nome, vezes }));
  return { dias, total, falhas, dias_ativos: dias.filter((d) => d.n).length, sequencia_atual: atual, maior_sequencia: maior, top_acoes: topo(porAcao, 10), por_superficie: topo(porSuperficie, 8),
    desde: primeiro, fonte: arquivo };
}
