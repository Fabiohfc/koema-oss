// D1034 · Bake-off automático: com a máquina ociosa, mede os modelos locais na suíte fixa (3 casos × 3 repetições por tarefa,
// temperatura 0, um aquecimento) e grava um `local-task-evaluation` por modelo e tarefa, com tempo até a primeira resposta e tok/s.
// Só mede. A tabela do Automático muda pelo clique (editarPolitica), que exige esta avaliação válida e o ganho mínimo.
import fs from 'node:fs';
import path from 'node:path';
import { sha } from '../onda2/comum.mjs';
import SUITE from './suite_auto.mjs';
const mediana = (l) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Normalização declarada no perfil: ignora negrito/crase markdown, espaços e ponto final; compara sem caixa.
export const normaliza = (t) => String(t ?? '').replace(/[*`_]/g, '').trim().replace(/[.。]$/, '').trim().toLocaleLowerCase('pt-BR');

export function criarBakeoffAuto({ loja, llm = 'http://127.0.0.1:8091', suite = SUITE, buscar = fetch, agora = Date.now,
  maxTokens = 2048, intervaloH = 24, ocioso = async () => true, log = () => {}, arquivo = null }) {
  const S = suite, suiteSha = sha(JSON.stringify(S));
  const tarefas = [...new Set(S.cases.map((c) => c.task))];
  const BACKEND = `llama-swap ${llm} (streaming)`, CONTEXTO = `${S.name} | sequencial-aquece1-rep3-temp0-max${maxTokens} | resposta normalizada (markdown, espaço, ponto final, caixa)`;
  let rodando = null, ultimo = arquivo ? (() => { try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return null; } })() : null; // sobrevive ao reinício

  async function caso(modelo, prompt) {
    const t0 = performance.now();
    const r = await buscar(`${llm}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelo, messages: [{ role: 'user', content: prompt }], temperature: 0, max_tokens: maxTokens, stream: true }), signal: AbortSignal.timeout(600_000) });
    if (!r.ok) throw new Error(`${modelo}: HTTP ${r.status}`);
    let primeiro = null, texto = '', fim = null, quem = null, tps = null, resto = '';
    const dec = new TextDecoder();
    for await (const pedaco of r.body) {
      resto += dec.decode(pedaco, { stream: true });
      const linhas = resto.split('\n'); resto = linhas.pop();
      for (const l of linhas) {
        if (!l.startsWith('data: ') || l === 'data: [DONE]') continue;
        const d = JSON.parse(l.slice(6)), c = d.choices?.[0];
        quem ??= d.model; if (d.timings?.predicted_per_second) tps = d.timings.predicted_per_second;
        if (c?.delta?.content || c?.delta?.reasoning_content) primeiro ??= performance.now();
        if (c?.delta?.content) texto += c.delta.content;
        if (c?.finish_reason) fim = c.finish_reason;
      }
    }
    const s = (performance.now() - t0) / 1000;
    return { response_model: quem, answer: texto, finish_reason: fim, seconds: s, ttft_seconds: primeiro ? (primeiro - t0) / 1000 : null, tok_s: tps };
  }

  // Um modelo, todas as tarefas da suíte. Devolve os registros (um por tarefa), já gravados pela loja.
  async function medirModelo(modelo) {
    const aq = await caso(modelo, S.cases[0].prompt);
    if (aq.finish_reason !== 'stop') throw new Error(`${modelo}: aquecimento não terminou (${aq.finish_reason})`);
    const feitos = [];
    for (const tarefa of tarefas) {
      const casos = S.cases.filter((c) => c.task === tarefa), medidos = [];
      const quando = new Date(agora()).toISOString();
      for (const c of casos) {
        const amostras = [];
        for (let i = 0; i < 3; i++) amostras.push(await caso(modelo, c.prompt));
        medidos.push({ c, amostras });
      }
      const todas = medidos.flatMap((m) => m.amostras);
      const passou = medidos.map(({ c, amostras }) => amostras.every((a) => a.response_model === modelo && a.finish_reason === 'stop' && normaliza(a.answer) === normaliza(c.expected)));
      const reg = { kind: 'local-task-evaluation', model: modelo, task: tarefa, measured_at: quando, case_count: casos.length, repetitions_per_case: 3,
        case_ids: casos.map((c) => c.id).sort(), pass_rate: passou.filter(Boolean).length / passou.length,
        median_seconds: mediana(medidos.map((m) => mediana(m.amostras.map((a) => a.seconds)))),
        ttft_median_seconds: mediana(todas.map((a) => a.ttft_seconds).filter((x) => x != null)),
        tok_s_median: mediana(todas.map((a) => a.tok_s).filter((x) => x != null)),
        suite_sha256: suiteSha, backend_profile: BACKEND, context_profile: CONTEXTO, origem: 'bake-off automático do app (D1034)',
        falhas: medidos.filter((_, i) => !passou[i]).map(({ c, amostras }) => ({ caso: c.id, respostas: amostras.map((a) => `${a.finish_reason}: ${a.answer.slice(0, 40)}`) })) };
      feitos.push({ ...reg, gravado: loja.registrarAvaliacao(reg) });
      log(`bake-off automático: ${modelo} ${tarefa} ${reg.pass_rate * 100}% em ${reg.median_seconds.toFixed(2)} s, ttft ${reg.ttft_median_seconds?.toFixed(2)} s, ${reg.tok_s_median?.toFixed(1)} tok/s`);
    }
    const tps = mediana(feitos.map((f) => f.tok_s_median).filter((x) => x != null));
    if (tps) loja.registrarMedicaoReal?.({ modelo, tok_s: Math.round(tps * 10) / 10, fonte: `bake-off automático (D1034), suíte ${S.name}` });
    return feitos;
  }

  // Candidatos primeiro, padrão por último: ao fim, o residente fica carregado.
  async function alvos() {
    const p = loja.politica(), v = await loja.vivo(), cat = loja.catalogo();
    const ok = Object.keys(v.modelos).filter((id) => cat.modelos[id] && !['descartado', 'rebaixado'].includes(cat.modelos[id].estado));
    return [...ok.filter((id) => id !== p.default_model), ...(ok.includes(p.default_model) ? [p.default_model] : [])];
  }

  async function rodar({ motivo = 'manual', modelos } = {}) {
    if (rodando) return { ja_rodando: rodando };
    rodando = { desde: new Date(agora()).toISOString(), motivo, modelos: modelos ?? await alvos(), feitos: [], erros: [] };
    try {
      for (const m of rodando.modelos) {
        try { rodando.feitos.push(...(await medirModelo(m)).map(({ falhas, gravado, ...r }) => ({ ...r, falhas, arquivo: gravado.arquivo }))); }
        catch (e) { rodando.erros.push(`${m}: ${e.message}`); log(`bake-off automático: ${m} falhou: ${e.message}`); }
      }
      ultimo = { ...rodando, ate: new Date(agora()).toISOString() };
      if (arquivo) { fs.mkdirSync(path.dirname(arquivo), { recursive: true }); fs.writeFileSync(arquivo, JSON.stringify(ultimo, null, 1) + '\n', { mode: 0o600 }); }
      return ultimo;
    } finally { rodando = null; }
  }

  // Relógio: a cada 15 min confere se a última rodada tem mais de `intervaloH` horas e se a máquina está ociosa.
  const vencido = () => !ultimo || agora() - Date.parse(ultimo.ate) > intervaloH * 3600e3;
  async function tique() {
    if (rodando || !vencido() || !(await ocioso().catch(() => false))) return null;
    return rodar({ motivo: `automático: última rodada ${ultimo ? `em ${ultimo.ate}` : 'nunca'}, máquina ociosa` });
  }
  function iniciar(ms = 15 * 60e3) { const t = setInterval(() => tique().catch((e) => log(`bake-off automático: ${e.message}`)), ms); t.unref?.(); return t; }
  const situacao = () => ({ rodando, ultimo, suite: { nome: S.name, sha256: suiteSha, casos: S.cases.length, tarefas }, intervalo_horas: intervaloH,
    proxima: rodando ? 'rodando agora' : vencido() ? 'na próxima janela ociosa (conferência a cada 15 min)' : new Date(Date.parse(ultimo.ate) + intervaloH * 3600e3).toISOString() });

  return { rodar, tique, iniciar, situacao, medirModelo };
}
