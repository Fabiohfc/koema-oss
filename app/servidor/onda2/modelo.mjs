// F50 · carregar e descarregar modelo no llama-swap (127.0.0.1:8091). Trava: enquanto houver fila de bake-off viva
// (um bash rodando o fila.sh de ~/work/bakeoff_*, ou um fila.log de lá gravado há menos de 3 min), nada é trocado.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, recusa, exigeConfirmacao, tenta } from './comum.mjs';

const LLM = process.env.KOEMA_LLM_URL || 'http://127.0.0.1:8091';
const WORK = path.join(HOME, 'work');
const LOG_VIVO_MS = 180e3;

export function filasVivas({ agora = Date.now(), work = WORK, proc = '/proc' } = {}) {
  const vivas = new Map();
  for (const d of tenta(() => fs.readdirSync(proc), []).filter((x) => /^\d+$/.test(x))) tenta(() => {
    const c = fs.readFileSync(`${proc}/${d}/cmdline`, 'utf8').split('\0');
    const f = /(^|\/)bash$/.test(c[0]) && c.find((x) => x.endsWith('fila.sh'));
    const pasta = f && path.dirname(path.resolve(fs.readlinkSync(`${proc}/${d}/cwd`), f));
    if (pasta && path.dirname(pasta) === work && path.basename(pasta).startsWith('bakeoff_')) vivas.set(pasta, { pasta, pid: Number(d), sinal: 'processo' });
  });
  for (const d of tenta(() => fs.readdirSync(work), []).filter((x) => x.startsWith('bakeoff_'))) {
    const pasta = path.join(work, d), m = tenta(() => fs.statSync(path.join(pasta, 'fila.log')).mtimeMs, 0);
    if (!vivas.has(pasta) && agora - m < LOG_VIVO_MS) vivas.set(pasta, { pasta, pid: null, sinal: 'log recente' });
  }
  return [...vivas.values()];
}
const get = async (url) => { try { const r = await fetch(url, { signal: AbortSignal.timeout(2500) }); return r.ok ? await r.json() : null; } catch { return null; } };
const REAL = {
  filas: () => filasVivas(),
  modelos: async () => (await get(`${LLM}/v1/models`))?.data?.map((m) => m.id) ?? null,
  rodando: async () => (await get(`${LLM}/running`))?.running ?? null,
  ocupado: async (r) => { const p = /^http:\/\/(?:localhost|127\.0\.0\.1):(\d{2,5})$/.exec(r.proxy || '')?.[1]; const s = p && await get(`http://127.0.0.1:${p}/slots`); return Array.isArray(s) && s.some((x) => x.is_processing); },
  // Carregar = primeiro pedido ao modelo (o llama-swap sobe sob demanda). Não espera: a carga leva minutos; a tela acompanha em /api/k/motor.
  carrega: (id) => { fetch(`${LLM}/upstream/${encodeURIComponent(id)}/health`, { signal: AbortSignal.timeout(900e3) }).catch(() => {}); return true; },
  descarrega: async (id) => { try { return (await fetch(`${LLM}/api/models/unload/${encodeURIComponent(id)}`, { method: 'POST', signal: AbortSignal.timeout(20000) })).ok; } catch { return false; } },
};

async function prepara(corpo, ef) {
  const id = typeof corpo.modelo === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(corpo.modelo) ? corpo.modelo : recusa(400, 'nome de modelo inválido');
  const [lista, rodando] = await Promise.all([ef.modelos(), ef.rodando()]);
  if (!lista || !rodando) recusa(502, 'o motor local não respondeu');
  if (!lista.includes(id)) recusa(404, 'modelo fora da lista do motor local');
  const filas = ef.filas();
  if (filas.length) recusa(423, `há fila de bake-off viva (${filas.map((f) => path.basename(f.pasta)).join(', ')}): o modelo não é trocado enquanto ela roda`, { filas });
  const ocupados = [];
  for (const r of rodando) if (await ef.ocupado(r)) ocupados.push(r.model);
  return { id, rodando, aviso: ocupados.length ? ` ATENÇÃO: ${ocupados.join(', ')} está respondendo agora; a resposta em curso é interrompida.` : '' };
}

export async function carregar(corpo, ef = REAL) {
  const { id, rodando, aviso } = await prepara(corpo, ef);
  if (rodando.some((r) => r.model === id)) recusa(409, 'esse modelo já está carregado');
  const saem = rodando.map((r) => r.model);
  const resumo = `Carregar o modelo ${id} no motor local.${saem.length ? ` Sai da memória: ${saem.join(', ')}.` : ''}${aviso}`;
  exigeConfirmacao(corpo, resumo);
  ef.carrega(id);
  return { feito: resumo, estado: 'carregando', acompanhar: '/api/k/motor', desfazer: saem[0] ? { rota: '/api/k/o2/modelo/carregar', corpo: { modelo: saem[0] } } : { rota: '/api/k/o2/modelo/descarregar', corpo: { modelo: id } } };
}

/** Modelo que o dono marcou para subir sozinho quando o app abre (achado onda29d/onda30e: 14 modelos instalados, 0 em uso depois de
 *  reiniciar o computador — nada carregava sozinho). Só pede a carga (como "Usar este"); nunca baixa nem troca o modelo escolhido.
 *  Sem confirmação: é a mesma ação que o dono já ligou de propósito, antes, na preferência. */
export async function carregarNaPartida(id, ef = REAL) {
  try {
    const [lista, rodando] = await Promise.all([ef.modelos(), ef.rodando()]);
    if (!lista) return { ok: false, motivo: 'o motor local não respondeu' };
    if (!lista.includes(id)) return { ok: false, motivo: `"${id}" não está mais na lista do motor local` };
    if (rodando?.some((r) => r.model === id)) return { ok: true, motivo: 'já estava carregado' };
    ef.carrega(id);
    return { ok: true, motivo: 'carga pedida ao motor local' };
  } catch (e) { return { ok: false, motivo: String(e?.message || e) }; }
}

export async function descarregar(corpo, ef = REAL) {
  const { id, rodando, aviso } = await prepara(corpo, ef);
  if (!rodando.some((r) => r.model === id)) recusa(409, 'esse modelo não está carregado');
  const resumo = `Descarregar o modelo ${id} do motor local. Quem depende dele (conversa, voz no Telegram) fica sem resposta até outro subir.${aviso}`;
  exigeConfirmacao(corpo, resumo);
  if (!await ef.descarrega(id)) recusa(502, 'o motor local não descarregou o modelo');
  return { feito: resumo, desfazer: { rota: '/api/k/o2/modelo/carregar', corpo: { modelo: id } } };
}
