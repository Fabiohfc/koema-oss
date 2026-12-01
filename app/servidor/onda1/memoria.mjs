// Onda 1 · Memória: recentes (F64), projetos e outros tipos (F19), recall local (F62), skills no grafo (S16) e saúde do hub (S20).
// Lê a raiz do hub E a pasta skills/ (a ponte lê só a raiz, por isso os nós de skill ficavam fora). Nada é gravado:
// o recall do kernel (koema_mind.py) grava um arquivo no hub a cada consulta, então aqui a busca é um BM25 próprio, só de leitura.
import fs from 'node:fs';
import path from 'node:path';
import { git as gitTravado } from '../git/git.mjs';
import { limpa as limpaPadrao, inteiro, tenta, cauda, comCache, Recusa } from './comum.mjs';

const termosDe = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}_]{2,}/gu) || [];
const PARADAS = new Set('a o e de da do das dos em no na nos nas um uma para por com que se ao aos os as the of and to in'.split(' '));

function lePasta(dir, origem) {
  return tenta(() => fs.readdirSync(dir), []).filter((f) => f.endsWith('.md')).map((f) => {
    const p = path.join(dir, f), texto = tenta(() => fs.readFileSync(p, 'utf8'), '');
    const fm = /^---\n([\s\S]*?)\n---/.exec(texto)?.[1] || '', corpo = texto.replace(/^---\n[\s\S]*?\n---\n*/, '');
    const tf = new Map(); let tam = 0;
    for (const t of termosDe(`${f.slice(0, -3)} ${corpo}`)) { tf.set(t, (tf.get(t) || 0) + 1); tam++; }
    return { id: f.slice(0, -3), origem, texto, corpo, tf, tam, tag: /^tags:\s*\[?\s*([\w-]+)/m.exec(fm)?.[1] || 'nota',
      data: /^date:\s*(\d{4}-\d{2}-\d{2})/m.exec(fm)?.[1] || null, desc: (/^description:\s*"?(.*?)"?\s*$/m.exec(fm)?.[1] || '').slice(0, 300),
      mtime: tenta(() => fs.statSync(p).mtimeMs, 0), links: [...new Set([...texto.matchAll(/\[\[([^\]|#]+)/g)].map((m) => m[1].trim()))] };
  });
}
export const carregar = (hub) => comCache(`hub:${hub}`, 60e3, () => [...lePasta(hub, 'raiz'), ...lePasta(path.join(hub, 'skills'), 'skills')]);

const resumo = (n, limpa) => ({ id: n.id, origem: n.origem, tag: n.tag, data: n.data, desc: limpa(n.desc || n.corpo.replace(/\s+/g, ' ').slice(0, 200)) });

// F64 e F19: notas da raiz por data (frontmatter `date:`, depois data do arquivo). `tipo` filtra pela 1ª tag (ex.: project).
export function recentes(hub, { limite, tipo, limpa = limpaPadrao } = {}) {
  if (tipo != null && !/^[\w-]{1,40}$/.test(tipo)) throw new Recusa(400, 'tipo inválido');
  const raiz = carregar(hub).filter((n) => n.origem === 'raiz' && (!tipo || n.tag === tipo));
  const porTipo = {};
  for (const n of carregar(hub)) if (n.origem === 'raiz') porTipo[n.tag] = (porTipo[n.tag] || 0) + 1;
  const ordenadas = raiz.sort((a, b) => (b.data || '').localeCompare(a.data || '') || b.mtime - a.mtime).slice(0, inteiro(limite, 50, 1, 200));
  return { notas: ordenadas.map((n) => ({ ...resumo(n, limpa), modificado: n.mtime })), total: raiz.length, por_tipo: porTipo, fonte: hub };
}

// F62 · segundo modo de busca: BM25 sobre raiz + skills. Não é o recall do kernel (sem grafo, sem RRF): vai rotulado como tal.
export function recall(hub, q, { limite, skills = true, limpa = limpaPadrao } = {}) {
  if (typeof q !== 'string' || q.length > 200) throw new Recusa(400, 'consulta acima de 200 caracteres');
  const termos = [...new Set(termosDe(q).filter((t) => !PARADAS.has(t)))].slice(0, 12);
  const docs = carregar(hub).filter((n) => skills || n.origem === 'raiz');
  if (!termos.length || !docs.length) return { resultados: [], modo: 'bm25-local', verificado: false, total_notas: docs.length, fonte: hub };
  const media = docs.reduce((t, d) => t + d.tam, 0) / docs.length, k1 = 1.2, b = 0.75;
  const idf = new Map(termos.map((t) => { const df = docs.filter((d) => d.tf.has(t)).length; return [t, Math.log(1 + (docs.length - df + 0.5) / (df + 0.5))]; }));
  const pontuados = docs.map((d) => {
    let p = 0;
    for (const t of termos) { const f = d.tf.get(t) || 0; if (f) p += idf.get(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.tam / media)); }
    const noNome = termosDe(d.id); p += termos.filter((t) => noNome.includes(t)).length * 2; // nome da nota pesa
    return p > 0 ? { d, p } : null;
  }).filter(Boolean).sort((x, y) => y.p - x.p || x.d.id.localeCompare(y.d.id)).slice(0, inteiro(limite, 12, 1, 50));
  return { modo: 'bm25-local', verificado: false, total_notas: docs.length, fonte: hub, resultados: pontuados.map(({ d, p }) => {
    const plano = d.corpo.replace(/\s+/g, ' '), baixo = plano.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''); // posição aproximada: sem acento o texto encurta um pouco
    const onde = termos.map((t) => baixo.indexOf(t)).filter((x) => x >= 0), i = onde.length ? Math.max(0, Math.min(...onde) - 80) : 0;
    return { ...resumo(d, limpa), pontos: Math.round(p * 100) / 100, trecho: limpa(plano.slice(i, i + 320)) };
  }) };
}

// Nota inteira, inclusive de skills/ (a rota /api/k/nota da ponte só acha as da raiz).
export function nota(hub, id, origem = 'raiz', { limpa = limpaPadrao } = {}) {
  if (typeof id !== 'string' || !/^[\w.\- ]{1,200}$/.test(id) || !['raiz', 'skills'].includes(origem)) throw new Recusa(400, 'pedido inválido');
  const todas = carregar(hub), n = todas.find((x) => x.id === id && x.origem === origem);
  if (!n) throw new Recusa(404, 'nota não encontrada');
  const ids = new Set(todas.map((x) => x.id));
  return { id: n.id, origem, tag: n.tag, data: n.data, texto: limpa(n.texto.slice(0, 40000)), links: n.links.filter((l) => ids.has(l)) };
}

// S16 · grafo com as skills: mesmo formato de /api/k/grafo, com `origem` em cada nó. Só os mais ligados.
export function grafoSkills(hub, { limite } = {}) {
  const todas = carregar(hub), ids = new Map(todas.map((n) => [n.id, n])), grau = new Map();
  const arestas = todas.flatMap((n) => n.links.filter((l) => ids.has(l) && l !== n.id && (n.origem === 'skills' || ids.get(l).origem === 'skills')).map((l) => [n.id, l]));
  for (const [a, b] of arestas) { grau.set(a, (grau.get(a) || 0) + 1); grau.set(b, (grau.get(b) || 0) + 1); }
  const topo = todas.filter((n) => grau.get(n.id)).sort((a, b) => grau.get(b.id) - grau.get(a.id)).slice(0, inteiro(limite, 320, 10, 1000));
  const dentro = new Set(topo.map((n) => n.id));
  return { total_skills: todas.filter((n) => n.origem === 'skills').length, total_raiz: todas.filter((n) => n.origem === 'raiz').length, total_ligacoes: arestas.length,
    nos: topo.map((n) => ({ id: n.id, origem: n.origem, tag: n.tag, grau: grau.get(n.id) })), arestas: arestas.filter(([a, b]) => dentro.has(a) && dentro.has(b)), fonte: path.join(hub, 'skills') };
}

// S20 · saúde do hub: volume, conflitos de sincronização, último commit e última linha do backup.
export async function saude(hub, { logBackup, exec, limpa = limpaPadrao } = {}) {
  const todas = carregar(hub), conflito = (dir) => tenta(() => fs.readdirSync(dir), []).filter((f) => f.includes('.sync-conflict-')).length;
  const git = (...a) => gitTravado(hub, a, { timeout: 5000, exec }).then((r) => (r.code === 0 ? r.out : null), () => null); // onda 18i: porta única do git
  const [ultimo, sujo] = await Promise.all([git('log', '-1', '--format=%cI'), git('status', '--porcelain')]);
  const log = logBackup && tenta(() => cauda(logBackup, 2048).trim().split('\n').pop(), null);
  return { notas_raiz: todas.filter((n) => n.origem === 'raiz').length, notas_skills: todas.filter((n) => n.origem === 'skills').length,
    conflitos: conflito(hub) + conflito(path.join(hub, '_estado')), nota_mais_recente: Math.max(0, ...todas.map((n) => n.mtime)) || null,
    git: ultimo === null ? null : { ultimo_commit: Date.parse(ultimo.trim()) || null, arquivos_sem_commit: sujo === null ? null : sujo.split('\n').filter(Boolean).length },
    backup: logBackup ? { ultima_linha: log ? limpa(log.slice(0, 300)) : null, em: tenta(() => fs.statSync(logBackup).mtimeMs, null) } : null, fonte: hub };
}
