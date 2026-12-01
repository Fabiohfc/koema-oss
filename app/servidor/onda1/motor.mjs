// Onda 1 · motor local: lista de modelos para o seletor (F05), consumo de tokens (F53, S21), série de CPU/RAM (F48)
// e a verificação com inferência real (F51, função pronta e SEM rota: é POST ao motor e usa GPU).
// llama-swap e llama-server: só GET, só loopback.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { busca, tenta, inteiro } from './comum.mjs';

const LOOPBACK = /^http:\/\/(?:localhost|127\.0\.0\.1):(\d{2,5})$/;

// F05 · modelos que o llama-swap conhece e qual está carregado. Trocar de modelo NÃO acontece aqui.
export async function modelos(llm, { fetchFn } = {}) {
  const [lista, rodando] = await Promise.all([busca(`${llm}/v1/models`, { fetchFn }), busca(`${llm}/running`, { fetchFn })]);
  if (!lista && !rodando) return { modelos: null, carregados: null, fonte: llm };
  const carregados = (rodando?.running || []).map((r) => ({ id: String(r.model), estado: String(r.state) })); // sem `cmd`: tem caminho e parâmetro
  return { fonte: `${llm} (/v1/models, /running)`, carregados,
    modelos: (lista?.data || []).map((m) => ({ id: String(m.id), nome: m.name ? String(m.name) : null, estado: m.status?.value || null, carregado: carregados.some((c) => c.id === m.id && c.estado === 'ready') })) };
}

// F53 · tokens do motor local, do /metrics do llama-server de cada modelo carregado. Contador zera quando o modelo recarrega.
export async function consumoLocal(llm, { fetchFn } = {}) {
  const rodando = await busca(`${llm}/running`, { fetchFn });
  if (!rodando) return { modelos: null, fonte: llm };
  const saida = [];
  for (const r of rodando.running || []) {
    const porta = LOOPBACK.exec(r.proxy || '')?.[1];
    const met = porta ? await busca(`http://127.0.0.1:${porta}/metrics`, { texto: true, fetchFn }) : null;
    const m = (nome) => { const x = met && met.match(new RegExp(`^llamacpp:${nome} ([0-9.eE+-]+)`, 'm')); return x ? Number(x[1]) : null; };
    saida.push({ id: String(r.model), tokens_gerados: m('tokens_predicted_total'), tokens_lidos: m('prompt_tokens_total'), seg_gerando: m('tokens_predicted_seconds_total'), seg_lendo: m('prompt_seconds_total'), custo: 0, custo_nota: 'roda na máquina: sem custo por token' });
  }
  return { modelos: saida, fonte: `${llm}/running + /metrics do llama-server`, desde: 'última carga de cada modelo' };
}

// F53 · uso por modelo nas transcrições do Claude Code (message.usage). Devolve TOKENS; custo fica null: não há tabela de preço
// conferida aqui, e número inventado é pior que ausente. Cada resposta conta uma vez (a mesma message.id aparece em várias linhas).
let usoGuardado = null;
export async function usoTranscricoes(raiz, { dias, agora = Date.now(), maxArquivos = 600, validadeMs = 300e3 } = {}) {
  const d = inteiro(dias, 7, 1, 90);
  if (usoGuardado && usoGuardado.chave === `${raiz}:${d}` && agora - usoGuardado.em < validadeMs) return usoGuardado.v;
  const corte = agora - d * 86400e3;
  // recursivo: as transcrições de subagente ficam em <projeto>/<sessão>/subagents/*.jsonl
  const arquivos = tenta(() => fs.readdirSync(raiz, { recursive: true }), []).filter((f) => f.endsWith('.jsonl'))
    .map((f) => { const p = path.join(raiz, f); return { p, m: tenta(() => fs.statSync(p).mtimeMs, 0) }; }).filter((a) => a.m >= corte).sort((a, b) => b.m - a.m);
  const porModelo = {}, porDia = {}, vistos = new Set();
  for (const { p } of arquivos.slice(0, maxArquivos)) {
    const rl = readline.createInterface({ input: fs.createReadStream(p, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const l of rl) {
      if (!l.includes('"usage"')) continue;
      const o = tenta(() => JSON.parse(l), null), u = o?.message?.usage, ts = Date.parse(o?.timestamp);
      if (!u || o.type !== 'assistant' || !(ts >= corte)) continue;
      const id = o.message.id || o.uuid;
      if (id) { if (vistos.has(id)) continue; vistos.add(id); }
      const modelo = String(o.message.model || 'desconhecido').slice(0, 60);
      const t = (porModelo[modelo] ||= { respostas: 0, entrada: 0, saida: 0, cache_escrita: 0, cache_leitura: 0 });
      t.respostas++; t.entrada += u.input_tokens || 0; t.saida += u.output_tokens || 0; t.cache_escrita += u.cache_creation_input_tokens || 0; t.cache_leitura += u.cache_read_input_tokens || 0;
      const dia = new Date(ts).toISOString().slice(0, 10);
      porDia[dia] = (porDia[dia] || 0) + (u.input_tokens || 0) + (u.output_tokens || 0);
    }
  }
  const v = { dias: d, arquivos_lidos: Math.min(arquivos.length, maxArquivos), arquivos_no_periodo: arquivos.length, por_modelo: porModelo, por_dia: porDia, custo: null,
    custo_nota: 'tokens medidos; custo em dinheiro não calculado (falta tabela de preço conferida)', fonte: raiz, medido_em: agora };
  usoGuardado = { chave: `${raiz}:${d}`, em: agora, v };
  return v;
}

// F48 · série de CPU e RAM: cada leitura acrescenta um ponto a um anel na memória da ponte (some ao reiniciar a ponte).
export function criarSerie({ max = 720, meminfo = '/proc/meminfo', minIntervaloMs = 4000 } = {}) {
  const pontos = [];
  return () => {
    const agora = Date.now();
    if (!pontos.length || agora - pontos.at(-1).ts >= minIntervaloMs) {
      const mem = tenta(() => fs.readFileSync(meminfo, 'utf8'), ''), kb = (k) => { const m = mem.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm')); return m ? Number(m[1]) : null; };
      const total = kb('MemTotal'), livre = kb('MemAvailable');
      pontos.push({ ts: agora, carga: os.loadavg()[0], ram_usada_pct: total && livre !== null ? Math.round((1 - livre / total) * 1000) / 10 : null });
      if (pontos.length > max) pontos.shift();
    }
    return { pontos, nucleos: os.cpus().length, fonte: `${meminfo}, loadavg (amostra a cada leitura da tela)` };
  };
}

// F51 · "verificar com uma inferência real". SEM rota na onda 1: é POST ao motor e ocupa a GPU; a líder liga com as travas de escrita.
export async function verificar(llm, { fetchFn = fetch, ms = 30000 } = {}) {
  const pronto = (await busca(`${llm}/running`, { fetchFn }))?.running?.find((r) => r.state === 'ready');
  if (!pronto) return { ok: false, erro: 'nenhum modelo carregado no motor local' };
  const t0 = Date.now();
  try {
    const r = await fetchFn(`${llm}/v1/chat/completions`, { method: 'POST', signal: AbortSignal.timeout(ms), headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: pronto.model, max_tokens: 8, messages: [{ role: 'user', content: 'Responda apenas: ok' }] }) });
    const d = r.ok ? await r.json() : null, texto = d?.choices?.[0]?.message?.content;
    return { ok: Boolean(r.ok && typeof texto === 'string'), modelo: String(pronto.model), respondeu: typeof d?.model === 'string' ? d.model.slice(0, 120) : null, ms: Date.now() - t0, tokens: d?.usage?.completion_tokens ?? null, erro: r.ok ? undefined : `motor devolveu ${r.status}` };
  } catch { return { ok: false, modelo: String(pronto.model), ms: Date.now() - t0, erro: 'motor local não respondeu' }; }
}
