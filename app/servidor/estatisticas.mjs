// Onda 18c (P1-4) · Estatísticas › Consumo e cotas, lido do disco. Cada número sai com fonte (pasta) e data (última escrita lida);
// "sem dado" (null) só quando a fonte não existe.
//   Claude Code  <casa>/.claude e <casa>/.claude-* (cada pasta de configuração = uma conta): projects/**/*.jsonl, message.usage.
//                Cada resposta conta uma vez (a mesma message.id se repete em várias linhas). Custo: só se a linha trouxer costUSD;
//                o app não tem tabela de preço conferida, e número inventado é pior que ausente (mesma régua de onda1/motor.mjs).
//   Codex        <casa>/.codex* /sessions/**/*.jsonl: uma sessão por arquivo. Onda 18d (P1-4): MESMA régua do Claude Code, por dia do
//                evento: cada token_count soma a diferença do total_token_usage no dia do seu timestamp. Evento sem data cai na data do
//                arquivo e a resposta diz quantos tokens entraram assim (`regua`).
//   Motor local  o que o servidor de modelos mede (consumoLocal, de onda1/motor.mjs).
//   Disco        statfs da casa e o tamanho da pasta de dados do app.
// Ler GBs de transcrição leva tempo: a leitura roda em segundo plano, com cache por arquivo (caminho + mtime + tamanho); enquanto não
// termina, a resposta diz `calculando` e mostra o que já foi somado.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { custoInformado } from './harness/log.mjs';
import { tenta } from './onda2/comum.mjs';

const DIA = 86400e3;
const arquivosJsonl = (raiz, corte) => tenta(() => fs.readdirSync(raiz, { recursive: true }), []).filter((f) => String(f).endsWith('.jsonl'))
  .map((f) => { const p = path.join(raiz, String(f)), st = tenta(() => fs.statSync(p), null); return st?.isFile() ? { p, m: st.mtimeMs, t: st.size } : null; }).filter((a) => a && a.m >= corte);

async function porLinha(p, fn) {
  const rl = readline.createInterface({ input: fs.createReadStream(p, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const l of rl) fn(l);
}
// O cache guarda os totais e modelos de cada dia UTC, após a mesma deduplicação.
async function lerClaude(p) {
  const vistos = new Set(), dias = {}; let ultimo = 0;
  await porLinha(p, (l) => {
    if (!l.includes('"usage"')) return;
    const d = tenta(() => JSON.parse(l), null), u = d?.message?.usage;
    if (!u || typeof u !== 'object') return;
    const id = d.message.id ? `${d.message.id}:${d.requestId ?? ''}` : null;
    if (id) { if (vistos.has(id)) return; vistos.add(id); }
    const t = Date.parse(d.timestamp) || 0, dia = new Date(t).toISOString().slice(0, 10), x = (dias[dia] ??= { entrada: 0, saida: 0, cache_leitura: 0, cache_escrita: 0, respostas: 0, custo: 0, sem_custo: 0, modelos: Object.create(null) });
    x.entrada += u.input_tokens || 0; x.saida += u.output_tokens || 0; x.cache_leitura += u.cache_read_input_tokens || 0; x.cache_escrita += u.cache_creation_input_tokens || 0; x.respostas++;
    if (custoInformado(d.costUSD)) x.custo += d.costUSD; else x.sem_custo++;
    const m = String(d.message.model || 'desconhecido').slice(0, 80); x.modelos[m] = (x.modelos[m] ?? 0) + (u.output_tokens || 0);
    if (t > ultimo) ultimo = t;
  });
  return { dias, ultimo };
}
async function lerCodex(p) {
  let anterior = 0, comTokens = false, semData = 0, ultimo = 0;
  const dias = {};
  await porLinha(p, (l) => {
    if (!l.includes('token_count')) return;
    const d = tenta(() => JSON.parse(l), null), tot = d?.payload?.info?.total_token_usage?.total_tokens ?? d?.info?.total_token_usage?.total_tokens;
    const t = Date.parse(d?.timestamp) || 0; if (t > ultimo) ultimo = t;
    if (typeof tot !== 'number') return;
    const delta = tot >= anterior ? tot - anterior : tot; // total que volta para trás = contador recomeçou
    anterior = tot; comTokens = true;
    if (t) { const dia = new Date(t).toISOString().slice(0, 10); dias[dia] = (dias[dia] || 0) + delta; } else semData += delta;
  });
  return { dias, semData, comTokens, ultimo };
}

export function criarEstatisticas({ casa, dados = null, consumoLocal = async () => null, agora = Date.now } = {}) {
  const cache = new Map(); // caminho → { m, t, v }
  const janelas = new Map(); // duração → cálculo e último resultado do mesmo corte UTC
  const doCache = (a, ler) => {
    const c = cache.get(a.p);
    if (c && c.m === a.m && c.t === a.t) return c.v;
    const v = ler(a.p).catch(() => null);
    cache.set(a.p, { m: a.m, t: a.t, v });
    return v;
  };
  const contas = (prefixo, sub) => tenta(() => fs.readdirSync(casa), []).filter((n) => n === prefixo || n.startsWith(`${prefixo}-`)).sort()
    .map((n) => ({ nome: `~/${n}`, dir: path.join(casa, n, sub) })).filter((c) => tenta(() => fs.statSync(c.dir).isDirectory(), false));
  const iso = (ms) => (ms ? new Date(ms).toISOString() : null);

  async function calcula(corte, diaCorte) {
    const inicioUTC = Date.parse(diaCorte + 'T00:00:00Z');
    const cc = [];
    for (const c of contas('.claude', 'projects')) {
      const arqs = arquivosJsonl(c.dir, inicioUTC), s = { conta: c.nome, fonte: c.dir, tokens_entrada: 0, tokens_saida: 0, cache_leitura: 0, cache_escrita: 0, respostas: 0, custo_usd: 0, sem_custo: 0, modelos: Object.create(null), ultimo: 0, arquivos: arqs.length };
      for (const a of arqs) {
        const v = await doCache(a, lerClaude); if (!v) continue;
        for (const [dia, x] of Object.entries(v.dias)) {
          if (dia < diaCorte) continue;
          s.tokens_entrada += x.entrada; s.tokens_saida += x.saida; s.cache_leitura += x.cache_leitura; s.cache_escrita += x.cache_escrita;
          s.respostas += x.respostas; s.custo_usd += x.custo; s.sem_custo += x.sem_custo;
          for (const [m, n] of Object.entries(x.modelos)) s.modelos[m] = (s.modelos[m] ?? 0) + n;
        }
        if (v.ultimo > s.ultimo) s.ultimo = v.ultimo;
      }
      // custo só quando TODA resposta trouxe o valor; parcial seria um número menor que o real apresentado como total
      cc.push({ ...s, custo_usd: s.respostas && !s.sem_custo ? Math.round(s.custo_usd * 100) / 100 : null, custo_motivo: !s.respostas ? 'sem resposta no período' : s.sem_custo ? 'as transcrições não trazem o custo e o app não tem tabela de preço conferida' : null, data: iso(s.ultimo) });
    }
    const cx = [];
    for (const c of contas('.codex', 'sessions')) {
      const arqs = arquivosJsonl(c.dir, corte); let tokens = 0, comTokens = 0, sessoes = 0, pelaDataDoArquivo = 0, ult = 0;
      for (const a of arqs) {
        const v = await doCache(a, lerCodex), noPeriodo = Object.entries(v?.dias ?? {}).filter(([dia]) => dia >= diaCorte);
        const temData = Object.keys(v?.dias ?? {}).length > 0;
        if (noPeriodo.length || !temData) sessoes++; // sessão sem evento datado conta pela data do arquivo (já filtrada pelo período)
        if (v?.comTokens) { comTokens++; tokens += noPeriodo.reduce((t, [, n]) => t + n, 0) + (v.semData || 0); pelaDataDoArquivo += v.semData || 0; }
        ult = Math.max(ult, v?.ultimo || 0);
      }
      cx.push({ conta: c.nome, fonte: c.dir, sessoes, tokens: comTokens ? tokens : null, data: iso(ult), tokens_pela_data_do_arquivo: pelaDataDoArquivo });
    }
    return { cc, cx };
  }

  return {
    // `espera`: quanto esperar a leitura terminar antes de responder com o que já existe (a tela relê sozinha enquanto `calculando`).
    async detalhado({ dias = 30, espera = 1500 } = {}) {
      const d = Math.min(90, Math.max(1, Number.parseInt(dias, 10) || 30));
      const instante = agora(), lidoEm = new Date(instante).toISOString(), corte = instante - d * DIA;
      const diaCorte = new Date(corte).toISOString().slice(0, 10);
      let janela = janelas.get(d);
      if (janela?.diaCorte !== diaCorte) {
        janela = { diaCorte, job: null, ultimo: null };
        janelas.set(d, janela);
      }
      if (!janela.job) {
        janela.job = calcula(corte, diaCorte).then(r => (janela.ultimo = r)).finally(() => { janela.job = null; });
      }
      let timer;
      const pronto = await Promise.race([janela.job, new Promise(ok => { timer = setTimeout(() => ok(null), espera); })])
        .finally(() => clearTimeout(timer));
      const r = pronto ?? janela.ultimo, soma = (lista, k) => (lista.length ? lista.reduce((t, x) => t + (x[k] ?? 0), 0) : null);
      const claude = r?.cc ?? [], codex = r?.cx ?? [];
      const local = await tenta(() => consumoLocal(), null)?.catch?.(() => null) ?? null;
      const st = tenta(() => fs.statfsSync(casa), null), gb = (b) => Math.round((b / 1e9) * 10) / 10;
      const tamDados = dados ? tenta(() => fs.readdirSync(dados, { recursive: true }).reduce((t, f) => t + (tenta(() => fs.lstatSync(path.join(dados, String(f))), null)?.isFile() ? fs.lstatSync(path.join(dados, String(f))).size : 0), 0), null) : null;
      return {
        calculando: !pronto, lido_em: lidoEm, dias: d,
        claude_code: !r ? { contas: [], calculando: true, dias: d } : claude.length ? { contas: claude, regua: 'por dia de cada resposta', tokens_entrada: soma(claude, 'tokens_entrada'), tokens_saida: soma(claude, 'tokens_saida'), custo_usd: claude.every((c) => c.custo_usd != null) ? soma(claude, 'custo_usd') : null,
          dias: d, fonte: claude.map((c) => c.fonte).join(' · '), data: claude.map((c) => c.data).filter(Boolean).sort().at(-1) ?? null } : null,
        codex: !r ? { contas: [], calculando: true } : codex.length ? { contas: codex, sessoes: soma(codex, 'sessoes'), tokens: codex.some((c) => c.tokens != null) ? soma(codex, 'tokens') : null,
          unidade: 'tokens no total da sessão, como o Codex registra (entrada, cache e saída juntos; não separa escritos de lidos)', regua: `por dia de cada evento${soma(codex, 'tokens_pela_data_do_arquivo') ? ` (${soma(codex, 'tokens_pela_data_do_arquivo')} tokens sem data no evento contados pela data do arquivo)` : ''}`, fonte: codex.map((c) => c.fonte).join(' · '), data: codex.map((c) => c.data).filter(Boolean).sort().at(-1) ?? null } : null,
        local: local?.modelos ? { modelos: local.modelos.map((m) => ({ id: m.id, tokens_gerados: m.tokens_gerados, tokens_lidos: m.tokens_lidos })), gpu_pct: null, fonte: local.fonte, data: lidoEm, desde: local.desde ?? null } : null,
        disco: st ? { usado_gb: gb((st.blocks - st.bfree) * st.bsize), total_gb: gb(st.blocks * st.bsize), livre_gb: gb(st.bavail * st.bsize), dados_app_gb: tamDados != null ? Math.round((tamDados / 1e9) * 100) / 100 : null, fonte: `${casa} (sistema de arquivos)${dados ? ` · dados do app: ${dados}` : ''}`, data: lidoEm } : null,
        cotas: { claude_code: null, motivo: 'o Claude Code não grava a cota da assinatura no disco: a cota só aparece no próprio programa' },
      };
    },
  };
}

export const registrar = (roteador, est) => roteador.leitura('/api/k/consumo/detalhado', (q) => est.detalhado({ dias: q.get('dias') ?? 30 }));
