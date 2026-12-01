// D905 · gerador do grafo de co-dependência de skills em Node: porte de `skills_codep_graph.py` + `skills_graph_refresh.py` com PARIDADE byte a byte
// (a saída tem de ser idêntica à do Python sobre a mesma cópia do hub: ver teste/d905_grafo_paridade_teste.mjs e teste/d905_paridade_hub.mjs).
// Fidelidade ao Python é de propósito, não por acaso: ordem do readdir (glob do Python não ordena), `str.strip/isspace/splitlines`, regex com ^ $ . só em "\n",
// \b Unicode, comprimento e fatias por PONTO DE CÓDIGO, leitura com newline universal, JSON com ", " e ": ". As tabelas curadas vêm de
// `grafo_skills_tabelas.mjs` (GERADO do .py por gera_tabelas.py); as trilhas, as entidades e as raízes vêm dos JSON do registro, em tempo de execução.
// Este módulo NÃO escreve nada: `gerarGrafo` devolve os arquivos; `escreverGrafo` grava (e só quem confirmou o cartão chama). Trava de escritor: só o maquina-a.
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { FAMILIAS, RAMOS, UTILITARIAS, MCP_AURA, STOP, DATA, TOP_K, MIN_SCORE, PREFIX_BONUS, MAX_POSTING } from './grafo_skills_tabelas.mjs';

export const ID_ESCRITOR = '64209b5ea8d4cd0a'; // maquina-a Fedora (D472): prefixo do sha256 do /etc/machine-id (só o prefixo fica aqui, nunca o id)

// ── primitivas que imitam o Python ───────────────────────────────────────────────────────────────────────────────────────────────
const WS = '\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'; // str.isspace() do Python
const RE_ESP1 = new RegExp(`^[${WS}]$`), RE_ESP = new RegExp(`^[${WS}]+|[${WS}]+$`, 'g');
const ehEspaco = (c) => RE_ESP1.test(c);
export const pyStrip = (s) => s.replace(RE_ESP, '');
export const cpLen = (s) => { let n = 0; for (const _ of s) n++; return n; };
export const cpSlice = (s, n) => { let i = 0, k = 0; for (const c of s) { if (k >= n) break; i += c.length; k++; } return s.slice(0, i); };
const SURR = /[\ud800-\udfff]/;
export const cmp = (a, b) => { if (a === b) return 0; if (!SURR.test(a) && !SURR.test(b)) return a < b ? -1 : 1; const A = Array.from(a), B = Array.from(b); for (let i = 0; i < Math.min(A.length, B.length); i++) { const x = A[i].codePointAt(0), y = B[i].codePointAt(0); if (x !== y) return x < y ? -1 : 1; } return A.length < B.length ? -1 : A.length > B.length ? 1 : 0; };
const ordenado = (it) => Array.from(it).sort(cmp);
export function pySplitlines(s) {
  const out = []; let ini = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\r') { out.push(s.slice(ini, i)); if (s[i + 1] === '\n') i++; ini = i + 1; }
    else if ('\n\v\f\x1c\x1d\x1e\x85\u2028\u2029'.includes(c)) { out.push(s.slice(ini, i)); ini = i + 1; }
  }
  if (ini < s.length) out.push(s.slice(ini));
  return out;
}
// JSON do Python (`json.dump(..., ensure_ascii=False)`, separadores padrão ", " e ": ", ordem de inserção)
export function pyJson(v) {
  if (v === null) return 'null'; if (v === true) return 'true'; if (v === false) return 'false';
  if (typeof v === 'number') { if (!Number.isInteger(v)) throw new Error('float inesperado no JSON do grafo'); return String(v); }
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(pyJson).join(', ')}]`;
  if (v instanceof Map) return `{${[...v].map(([k, x]) => `${JSON.stringify(k)}: ${pyJson(x)}`).join(', ')}}`;
  return `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${pyJson(x)}`).join(', ')}}`;
}
const junta = (a, ...r) => r.reduce((x, y) => (y.startsWith('/') ? y : x.endsWith('/') ? x + y : `${x}/${y}`), a); // os.path.join (não normaliza)
const base = (p) => p.slice(p.lastIndexOf('/') + 1), dirDe = (p) => { const i = p.lastIndexOf('/'); return i < 0 ? '' : i === 0 ? '/' : p.slice(0, i); };
const safe = (nome) => nome.replace(/[^A-Za-z0-9._-]/gu, '_');
// o "glob.glob(raiz/**/SKILL.md, recursive=True)" do Python: pré-ordem, filhos na ordem do readdir (não ordenada), nome oculto (.x) nem entra nem desce, symlink de pasta é seguido
function listar(dir) { let d; try { d = fs.opendirSync(dir); } catch { return []; } const out = []; try { for (let e; (e = d.readSync()) !== null;) out.push(e); } catch { /* lê o que deu */ } finally { try { d.closeSync(); } catch { /* ok */ } } return out; }
const ehPasta = (dir, e) => { try { if (e.isDirectory()) return true; if (e.isSymbolicLink()) return fs.statSync(junta(dir, e.name)).isDirectory(); } catch { /* quebrado */ } return false; };
export function* globSkillMd(raiz) {
  const rec = function* (dir) { for (const e of listar(dir)) { if (!ehPasta(dir, e) || e.name.startsWith('.')) continue; const p = junta(dir, e.name); yield p; yield* rec(p); } };
  const pastas = function* () { yield raiz; yield* rec(raiz); };
  for (const d of pastas()) { const f = junta(d, 'SKILL.md'); try { fs.lstatSync(f); yield f; } catch { /* não existe */ } }
}
// open(..., encoding="utf-8", errors="ignore") em modo texto: newline universal; BOM fica
function lerTexto(arq) {
  const buf = fs.readFileSync(arq); let t;
  try { t = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf); } catch { t = new TextDecoder('utf-8', { ignoreBOM: true }).decode(buf).replace(/�/g, ''); } // errors="ignore": bytes inválidos somem
  return t.replace(/\r\n?/g, '\n');
}
// regex do Python reescritas: ^ e $ só em "\n" (re.M), "." sem "\n", \s Unicode
const FM_FIELD = new RegExp(`(?<![^\\n])(description|category)[${WS}]*:[${WS}]*["']?([^\\n]+?)["']?[${WS}]*(?![^\\n])`, 'g');
const BLOCK_FIELD = new RegExp(`^(description|category)[${WS}]*:[${WS}]*[|>][-+]?[${WS}]*$`);
const HYPH = /(?<![\p{L}\p{N}_])[a-z0-9]+(?:-[a-z0-9]+)+(?![\p{L}\p{N}_])/gu;
const SKILLS_PATH = /skills\/([a-z0-9_-]+)/g;
const TOKEN = /[a-z0-9]+/g;

export function readFm(txt) {
  const out = new Map(); if (!txt.startsWith('---')) return out;
  const fim = txt.indexOf('\n---', 3); if (fim <= 0) return out;
  const head = txt.slice(0, fim);
  for (const m of head.matchAll(FM_FIELD)) { const val = pyStrip(m[2]); if (!['|', '>', '|-', '>-', '|+', '>+'].includes(val)) out.set(m[1], val); }
  const linhas = pySplitlines(head);
  for (let i = 0; i < linhas.length; i++) {
    const mb = BLOCK_FIELD.exec(linhas[i]); if (!mb) continue;
    const buf = [];
    for (const nxt of linhas.slice(i + 1)) { if (pyStrip(nxt) && !(nxt.length && ehEspaco(nxt[0]))) break; if (pyStrip(nxt)) buf.push(pyStrip(nxt)); }
    if (buf.length) out.set(mb[1], buf.join(' '));
  }
  return out;
}

// ── configuração (registro canônico) ─────────────────────────────────────────────────────────────────────────────────────────────
export function carregarConfig({ casa, indice = junta(casa, '.claude', 'koema-index') } = {}) {
  const cfg = JSON.parse(fs.readFileSync(junta(indice, 'koema_roots.json'), 'utf8')), rc = JSON.parse(fs.readFileSync(junta(indice, 'koema_routing.json'), 'utf8'));
  return { roots: cfg.roots.map((r) => [junta(casa, ...r.path.split('\\')), r.src]), exclude: cfg.exclude_substrings.map((s) => s.toLowerCase()), trails: Object.entries(rc.trails), entities: rc.entities ?? {}, keystone: rc.keystone, tsv: junta(indice, 'KOEMA_INDEX.tsv') };
}

// ── carregar as skills do disco ──────────────────────────────────────────────────────────────────────────────────────────────────
export function carregar(conf, avisos = []) {
  const skills = new Map();
  const pegar = (caminho, src) => {
    const nome = base(dirDe(caminho)); let txt; try { txt = lerTexto(caminho); } catch { return; }
    const fm = readFm(txt), cur = skills.get(nome);
    if (cur === undefined || cpLen(txt) > cpLen(cur.body)) {
      const pai = base(dirDe(dirDe(caminho))), cat = fm.get('category') || (pai !== 'skills' ? pai : '');
      skills.set(nome, { desc: cpSlice(fm.get('description') ?? '', 300), category: cat.toLowerCase(), body: txt, src });
    }
  };
  for (const [raiz, src] of conf.roots) {
    let ok = false; try { ok = fs.statSync(raiz).isDirectory(); } catch { /* */ }
    if (!ok) { avisos.push(`raiz do registro nao existe -> ${raiz}`); continue; }
    for (const caminho of globSkillMd(raiz)) { const low = caminho.toLowerCase(); if (conf.exclude.some((x) => low.includes(x))) continue; pegar(caminho, src); }
  }
  for (const linha of lerTexto(conf.tsv).split('\n')) {
    const p = linha.split('\t');
    if (p.length >= 6 && p[0] === 'skill') { const nome = pyStrip(p[1]), desc = pyStrip(p[4]); if (nome && !skills.has(nome)) skills.set(nome, { desc, category: '', body: '', src: 'index' }); }
  }
  const porBaixa = new Map();
  for (const n of [...skills.keys()].sort((a, b) => cpLen(skills.get(b).body) - cpLen(skills.get(a).body))) { const k = n.toLowerCase(); if (!porBaixa.has(k)) porBaixa.set(k, n); }
  return new Map([...porBaixa.values()].map((k) => [k, skills.get(k)]));
}

// ── arestas ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const conj = (m, k) => { let s = m.get(k); if (!s) { s = new Set(); m.set(k, s); } return s; };
const STOPS = new Set(STOP), UTIL = new Set(UTILITARIAS);
export function construir(skills, familias = FAMILIAS) {
  const nomes = ordenado(skills.keys()), conhecidas = new Set(nomes), declared = new Map(), curated = new Map(), thematic = new Map(), fallback = new Map();
  for (const n of nomes) {
    const corpo = skills.get(n).body.toLowerCase(); if (!corpo) continue;
    const hits = new Set([...(corpo.match(HYPH) ?? [])].filter((h) => conhecidas.has(h)));
    for (const m of corpo.matchAll(SKILLS_PATH)) if (conhecidas.has(m[1])) hits.add(m[1]);
    hits.delete(n);
    for (const h of hits) { conj(declared, n).add(h); conj(declared, h).add(n); }
  }
  for (const [, membros] of familias) {
    const ms = membros.filter((m) => conhecidas.has(m));
    for (const a of ms) for (const b of ms) { if (a === b) continue; if (UTIL.has(a) && !UTIL.has(b)) continue; conj(curated, a).add(b); }
  }
  const famDe = new Map(familias);
  for (const [mcp, fams] of MCP_AURA) for (const fam of fams) for (const m of famDe.get(fam) ?? []) if (conhecidas.has(m)) conj(curated, m).add(`mcp:${mcp}`);
  const toks = new Map();
  for (const n of nomes) {
    const s = skills.get(n); let baseTxt = `${n} ${s.desc} ${s.category}`;
    if (cpLen(s.desc) < 120 && s.body) { let corpo = s.body; if (corpo.startsWith('---')) { const e = corpo.indexOf('\n---', 3); corpo = e > 0 ? corpo.slice(e + 4) : corpo; } baseTxt += ` ${cpSlice(corpo, 600)}`; }
    toks.set(n, new Set((baseTxt.toLowerCase().match(TOKEN) ?? []).filter((x) => x.length > 2 && !STOPS.has(x))));
  }
  const posting = new Map();
  for (const n of nomes) for (const t of toks.get(n)) { if (!posting.has(t)) posting.set(t, []); posting.get(t).push(n); }
  const inter = new Map(); const inc = (a, b) => { let m = inter.get(a); if (!m) { m = new Map(); inter.set(a, m); } m.set(b, (m.get(b) ?? 0) + 1); };
  for (const [, ns] of posting) { if (ns.length > MAX_POSTING) continue; for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) { inc(ns[i], ns[j]); inc(ns[j], ns[i]); } }
  const pref = new Map(nomes.map((n) => [n, n.split('-')[0]]));
  for (const a of nomes) {
    const cand = [];
    for (const [b, c] of inter.get(a) ?? []) { const jac = c / (toks.get(a).size + toks.get(b).size - c), s = jac + (pref.get(a) === pref.get(b) ? PREFIX_BONUS : 0.0); if (s >= MIN_SCORE) cand.push([s, b]); }
    cand.sort((x, y) => (y[0] - x[0]) || cmp(y[1], x[1]));
    for (const [, b] of cand.slice(0, TOP_K)) { conj(thematic, a).add(b); conj(thematic, b).add(a); }
  }
  for (const n of nomes) { const t = conj(thematic, n), d = declared.get(n) ?? new Set(), c = curated.get(n) ?? new Set(); for (const x of [...t]) if (d.has(x) || c.has(x)) t.delete(x); }
  const degenerado = [];
  for (const a of nomes) {
    if ((declared.get(a)?.size) || (curated.get(a)?.size) || (thematic.get(a)?.size)) continue;
    if (!toks.get(a).size) { degenerado.push(a); continue; }
    const melhor = melhorVizinho(inter.get(a) ?? new Map(), toks.get(a).size, (b) => toks.get(b).size);
    if (melhor[1]) { conj(fallback, a).add(melhor[1]); conj(fallback, melhor[1]).add(a); } else degenerado.push(a);
  }
  return { declared, curated, thematic, fallback, degenerado };
}
// melhor vizinho do nó isolado (fallback). DESEMPATE DETERMINÍSTICO: o .py itera um dict cuja ordem depende de PYTHONHASHSEED (empate de jaccard dava vizinho diferente a cada execução); aqui vence o menor nome.
export function melhorVizinho(vizinhos, tamA, tamDe) {
  let melhor = [0.0, null];
  for (const [b, c] of [...vizinhos].sort((x, y) => cmp(x[0], y[0]))) { const jac = c / (tamA + tamDe(b) - c); if (jac > melhor[0]) melhor = [jac, b]; }
  return melhor;
}
const vazio = new Set(); const de = (m, k) => m.get(k) ?? vazio;

export function espalhar(nomes, g, ramos, familias) {
  const ramoDe = (n) => { const fams = new Set(familias.filter(([, ms]) => ms.includes(n)).map(([f]) => f)); return ordenado(ramos.filter(([, fs2]) => fs2.some((f) => fams.has(f))).map(([b]) => b)); };
  const label = new Map(), hops = new Map(), fila = [];
  for (const n of nomes) { const b = ramoDe(n); if (b.length) { label.set(n, new Set(b)); hops.set(n, 0); fila.push(n); } }
  for (let i = 0; i < fila.length; i++) {
    const n = fila[i];
    for (const m of new Set([...de(g.declared, n), ...de(g.curated, n), ...de(g.thematic, n), ...de(g.fallback, n)])) {
      if (!label.has(m)) { label.set(m, new Set(label.get(n))); hops.set(m, hops.get(n) + 1); fila.push(m); }
      else if (hops.get(m) === hops.get(n) + 1) for (const x of label.get(n)) label.get(m).add(x);
    }
  }
  return { label, hops };
}

// ── os arquivos ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export function montarArquivos(skills, g, conf, hops, label, familias, ramos) {
  const arquivos = new Map(); // caminho relativo ao hub → texto
  const entidade = (b) => (conf.entities[b] ?? {}).nome ?? '';
  const nomes = ordenado(skills.keys()), { declared, curated, thematic, fallback } = g;
  const sp = (it) => ordenado(it).map((d) => `[[skill_${safe(d)}]]`).join(' ');
  const adj = new Map(), notas = [];
  for (const n of nomes) {
    const s = skills.get(n), brs = ordenado(label.get(n) ?? []);
    adj.set(n, { category: s.category, declared: ordenado(de(declared, n)), curated: ordenado(de(curated, n)), thematic: ordenado(de(thematic, n)), fallback: ordenado(de(fallback, n)), branch: brs, utility: UTIL.has(n),
      branch_src: hops.get(n) === 0 ? 'semente' : label.has(n) ? 'herdado' : 'fora', hops: hops.get(n) ?? -1,
      trail: conf.trails.flatMap(([b, ms]) => (ms.includes(n) ? [[b, ms.indexOf(n) + 1]] : [])) });
    const fams = familias.filter(([, ms]) => ms.includes(n)).map(([f]) => f);
    const tg = ['skill', ...brs.map((b) => `branch/${b}`), ...brs.filter((b) => entidade(b)).map((b) => `entidade/${entidade(b)}`)];
    tg.push(hops.has(n) ? `hop/${hops.get(n)}` : 'fora-da-arvore'); if (UTIL.has(n)) tg.push('aura');
    const fmx = [`---\ndate: ${DATA}\ntags: [${tg.join(', ')}]`];
    if (s.category) fmx.push(`category: ${s.category}`);
    if (fams.length) fmx.push(`family: [${fams.join(', ')}]`);
    if (brs.length) { fmx.push(`branch: [${brs.join(', ')}]`); const ents = brs.filter((b) => entidade(b)).map((b) => entidade(b)); if (ents.length) fmx.push(`entidade: [${ents.join(', ')}]`); }
    fmx.push(`hops: ${hops.get(n) ?? -1}`); fmx.push(`src: ${s.src}\n---\n`);
    const parts = [fmx.join('\n'), `# skill: ${n}\n\n${s.desc}\n`];
    if (de(declared, n).size) parts.push(`**Declara no corpo (encadeia)**: ${sp(de(declared, n))}\n`);
    if (de(curated, n).size) parts.push(`**Família curada**: ${sp(de(curated, n))}\n`);
    if (de(fallback, n).size) parts.push(`**Vizinho fraco (fallback, abaixo do corte)**: ${sp(de(fallback, n))}\n`);
    if (de(thematic, n).size) parts.push(`**Tema próximo**: ${sp(de(thematic, n))}\n`);
    notas.push([`skills/skill_${safe(n)}.md`, parts.join('\n')]);
  }
  for (const [k, v] of notas) arquivos.set(k, v);
  arquivos.set('skills_codep.json', pyJson(adj));
  const famMap = new Map(familias);
  for (const [b, famsB] of ramos) {
    const seeds = ordenado(new Set(famsB.flatMap((f) => famMap.get(f) ?? []).filter((m) => skills.has(m)))), massa = ordenado(nomes.filter((n) => (label.get(n) ?? new Set()).has(b))), perto = massa.filter((n) => (hops.get(n) ?? 99) <= 2);
    const e = conf.entities[b] ?? {}, nome = e.nome ?? b, ks = conf.keystone[b] ?? '';
    const linhas = [`---\ndate: 2026-07-25\ntags: [ramo, branch/${b}, entidade/${nome}]`, `entidade: ${nome}`, `glosa: ${e.glosa ?? ''}`, `keystone: ${ks}`, `nos: ${massa.length}`, `semente: ${seeds.length}\n---\n`, `# ${nome} · ramo ${b}\n`,
      e.glosa ? `**${e.glosa}**\n` : '', e.funcao ? `${e.funcao}\n` : '', e.recusa ? `> **Recusa:** ${e.recusa}\n` : '', `Keystone (condição de saída): **${ks}**. ${massa.length} nós no ramo, ${seeds.length} de semente curada.\n`,
      `## Famílias\n${famsB.map((f) => `[[_familia_${safe(f)}]]`).join(' ')}\n`, `## Semente (curada à mão)\n${seeds.map((m) => `[[skill_${safe(m)}]]`).join(' ')}\n`, `## Vizinhança até 2 hops (${perto.length})\n${perto.map((m) => `[[skill_${safe(m)}]]`).join(' ')}\n`];
    arquivos.set(`_ramo_${safe(b)}.md`, linhas.join('\n'));
  }
  for (const [fam, membros] of familias) {
    const ms = membros.filter((m) => skills.has(m)), brs = ramos.filter(([, fs2]) => fs2.includes(fam)).map(([b]) => b);
    const linhas = [`---\ndate: 2026-07-25\ntags: [familia, ${brs.map((b) => `branch/${b}`).join(' ,') || 'sem-ramo'}]`, `ramos: [${brs.join(', ')}]\nmembros: ${ms.length}\n---\n`, `# Família ${fam}\n`, `Ramos: ${brs.map((b) => `[[_ramo_${safe(b)}]]`).join(' ') || 'nenhum'}\n`, `## Membros\n${ms.map((m) => `[[skill_${safe(m)}]]`).join(' ')}\n`];
    arquivos.set(`_familia_${safe(fam)}.md`, linhas.join('\n'));
  }
  const tl = ['---\ndate: 2026-07-25\ntags: [index, trilha]\n---\n', '# As 5 trilhas — disciplina de carregamento\n', 'De uma demanda entendida eu escolho **UMA** trilha e carrego **só o passo 1**. Passo 2 entra se o 1 não resolveu. Nunca o arsenal inteiro, nunca nenhuma.\n'];
  const faltaTrilha = {};
  for (const [b, passos] of conf.trails) {
    const faltando = passos.filter((x) => !skills.has(x)), e = conf.entities[b] ?? {};
    tl.push(`\n## ${e.nome ?? b} · ${b}\n`); if (e.glosa) tl.push(`*${e.glosa}*\n`); if (e.recusa) tl.push(`> **Recusa:** ${e.recusa}\n`);
    tl.push(`Keystone: **${conf.keystone[b] ?? ''}** · ramo completo: [[_ramo_${safe(b)}]]\n`);
    passos.forEach((x, i) => tl.push(`${i + 1}. [[skill_${safe(x)}]]${skills.has(x) ? '' : '  ⚠️ NÃO EXISTE no arsenal'}`));
    if (faltando.length) { tl.push(`\n> ⚠️ passos sem skill em disco: ${faltando.join(', ')}`); faltaTrilha[b] = faltando; }
  }
  arquivos.set('_TRILHAS.md', tl.join('\n'));
  const fora = nomes.filter((n) => !label.has(n)), indeg = new Map();
  for (const n of nomes) for (const m of new Set([...de(declared, n), ...de(curated, n), ...de(thematic, n)])) indeg.set(m, (indeg.get(m) ?? 0) + 1);
  const solto = fora.filter((n) => !(indeg.get(n) > 0)), ilha = fora.filter((n) => indeg.get(n) > 0);
  const lf = ['---\ndate: 2026-07-25\ntags: [fora-da-arvore, index]', `total: ${fora.length}\nsem_entrada: ${solto.length}\nem_ilha: ${ilha.length}\n---\n`, '# Fora da árvore\n',
    `${fora.length} nós sem rótulo de ramo. A propagação partiu das famílias curadas e não chegou neles.\n`,
    `## Sem grau de entrada (${solto.length})\nNinguém aponta pra eles. Proposta de ligação por nó no artifact das órfãs.\n${solto.map((m) => `[[skill_${safe(m)}]]`).join(' ')}\n`,
    `## Em ilha desconectada (${ilha.length})\nTêm aresta entre si, nenhum caminho até a espinha. Invisíveis à navegação do mesmo jeito que um nó solto.\n${ilha.map((m) => `[[skill_${safe(m)}]]`).join(' ')}\n`];
  arquivos.set('_fora_da_arvore.md', lf.join('\n'));
  return { arquivos, nfam: familias.length, nramos: ramos.length, solto: solto.length, ilha: ilha.length, faltaTrilha };
}

// ── API: gerar (puro, só lê) ────────────────────────────────────────────────────────────────────────────────────────────────────
export function gerarGrafo({ casa = os.homedir(), indice } = {}) {
  const avisos = [], conf = carregarConfig({ casa, indice });
  const skills = carregar(conf, avisos), familias = [...FAMILIAS, ...conf.trails.map(([b, p]) => [`trilha-${b}`, [...p]])], g = construir(skills, familias);
  const ramos = RAMOS.map(([b, fs2]) => [b, conf.trails.some(([t]) => t === b) && !fs2.includes(`trilha-${b}`) ? [...fs2, `trilha-${b}`] : [...fs2]]);
  const { label, hops } = espalhar(ordenado(skills.keys()), g, ramos, familias);
  const m = montarArquivos(skills, g, conf, hops, label, familias, ramos);
  const soma = (mp) => [...mp.values()].reduce((a, s) => a + s.size, 0);
  return { arquivos: m.arquivos, avisos, degenerados: g.degenerado, faltaTrilha: m.faltaTrilha,
    resumo: { skills: skills.size, com_corpo: [...skills.values()].filter((s) => s.body).length, declared: Math.floor(soma(g.declared) / 2), curated: Math.floor(soma(g.curated) / 2), thematic: Math.floor(soma(g.thematic) / 2), familias: m.nfam, ramos: m.nramos, soltos: m.solto, em_ilha: m.ilha,
      semente: [...hops.values()].filter((h) => h === 0).length, herdado: [...hops.values()].filter((h) => h > 0).length, fora: skills.size - label.size } };
}
// ── escrita: confinada ao hub, tudo-ou-nada e com trava. (O .py apaga as notas velhas ANTES de gravar e segue link; aqui não.)
const recusa = (msg, motivo) => Object.assign(new Error(msg), { status: 409, motivo });
export function verificarDestino({ hub, arquivos = null, fsx = fs, extras = [] } = {}) {
  const lst = (p) => { try { return fsx.lstatSync(p); } catch { return null; } };
  let raiz; try { raiz = fsx.realpathSync(hub); } catch { raiz = hub; }   // o hub em si pode ser um link escolhido pela pessoa; o que fica DENTRO dele não
  if (lst(junta(raiz, 'skills'))?.isSymbolicLink()) throw recusa('hub/skills é um link: não grava nem apaga através dele', 'destino_inseguro');
  for (const rel of arquivos ?? ['skills_codep.json']) if (lst(junta(raiz, rel))?.isSymbolicLink()) throw recusa(`${rel} no hub é um link: não grava através dele`, 'destino_inseguro');
  for (const x of extras) if (lst(x)?.isSymbolicLink()) throw recusa(`${x} é um link: não grava através dele`, 'destino_inseguro');
  return raiz;
}
// grava UM arquivo pequeno com temporário aleatório + rename (nunca segue link no destino)
function gravarAtomico(alvo, texto, fsx = fs) { const tmp = `${alvo}.${crypto.randomBytes(4).toString('hex')}.tmp`; try { fsx.writeFileSync(tmp, texto, { encoding: 'utf8', flag: 'wx' }); fsx.renameSync(tmp, alvo); } catch (e) { try { fsx.unlinkSync(tmp); } catch { /* ok */ } throw e; } }
export function escreverGrafo({ hub, arquivos, fsx = fs, agora = Date.now }) {
  const raiz = verificarDestino({ hub, arquivos: [...arquivos.keys()], fsx });
  const trava = junta(raiz, '.grafo.lock'), meu = crypto.randomBytes(8).toString('hex'), corpoTrava = () => JSON.stringify({ token: meu, pid: process.pid, t: agora() });
  const pegar = () => { fsx.writeFileSync(trava, corpoTrava(), { flag: 'wx' }); };
  try { pegar(); }
  catch (e) {
    if (e?.code !== 'EEXIST') throw e;
    let t = 0; try { t = JSON.parse(fsx.readFileSync(trava, 'utf8')).t; } catch { /* trava ilegível: velha */ }
    if (agora() - t < 600000) throw recusa('outra regeneração do grafo está em andamento (trava .grafo.lock)', 'em_andamento');
    // retomada EXCLUSIVA: o rename é atômico, só um processo consegue tirar a trava vencida; quem perde recusa
    try { fsx.renameSync(trava, `${trava}.vencida-${meu}`); } catch { throw recusa('outra regeneração do grafo está em andamento (a trava vencida foi retomada por outro)', 'em_andamento'); }
    try { fsx.unlinkSync(`${trava}.vencida-${meu}`); } catch { /* ok */ }
    try { pegar(); } catch { throw recusa('outra regeneração do grafo está em andamento', 'em_andamento'); }
  }
  const tmps = [], feitos = [];   // feitos: { rel, bak } já trocados (para desfazer)
  try {
    fsx.mkdirSync(junta(raiz, 'skills'), { recursive: true });
    const antigas = fsx.readdirSync(junta(raiz, 'skills')).filter((f) => /^skill_.*\.md$/.test(f));
    for (const [rel, texto] of arquivos) { const alvo = junta(raiz, rel), tmp = `${alvo}.${crypto.randomBytes(4).toString('hex')}.tmp`; fsx.mkdirSync(dirDe(alvo), { recursive: true }); tmps.push(tmp); fsx.writeFileSync(tmp, texto, { encoding: 'utf8', flag: 'wx' }); }
    verificarDestino({ hub, arquivos: [...arquivos.keys()], fsx });   // nada virou link enquanto escrevia
    let i = 0;
    for (const [rel] of arquivos) {
      const alvo = junta(raiz, rel), bak = `${alvo}.${crypto.randomBytes(4).toString('hex')}.bak`; let tinha = false;
      try { fsx.lstatSync(alvo); tinha = true; } catch { /* arquivo novo */ }
      if (tinha) fsx.renameSync(alvo, bak);
      feitos.push({ alvo, bak: tinha ? bak : null });
      fsx.renameSync(tmps[i], alvo); tmps[i++] = null;
    }
    for (const f of antigas) if (!arquivos.has(`skills/${f}`)) fsx.rmSync(junta(raiz, 'skills', f), { force: true });   // só depois de TUDO novo no lugar
    for (const { bak } of feitos) if (bak) { try { fsx.unlinkSync(bak); } catch { /* backup que sobrou não muda o grafo */ } }
    return arquivos.size;
  } catch (e) {
    for (const t of tmps) if (t) { try { fsx.unlinkSync(t); } catch { /* já foi */ } }
    for (const { alvo, bak } of feitos.reverse()) { try { fsx.unlinkSync(alvo); } catch { /* não chegou a existir */ } if (bak) { try { fsx.renameSync(bak, alvo); } catch { /* o backup fica ao lado: .bak */ } } }   // devolve o que já tinha sido trocado
    throw e;
  } finally { try { if (JSON.parse(fsx.readFileSync(trava, 'utf8')).token === meu) fsx.unlinkSync(trava); } catch { /* ausente ou de outro: não é minha */ } }
}

// ── porte do `skills_graph_refresh.py`: trava de escritor e assinatura ────────────────────────────────────────────────────────────
export function ehEscritor({ env = process.env, lerMachineId = () => fs.readFileSync('/etc/machine-id') } = {}) {
  if (env.KOEMA_HUB_WRITER === '0' || env.KOEMA_HUB_WRITER === '1') return env.KOEMA_HUB_WRITER === '1';
  try { return crypto.createHash('sha256').update(Buffer.from(lerMachineId()).toString('latin1').replace(/^[\t\n\v\f\r ]+|[\t\n\v\f\r ]+$/g, ''), 'latin1').digest('hex').slice(0, 16) === ID_ESCRITOR; } catch { return false; }
}
export const fmt0 = (x) => { const r = Math.floor(x), d = x - r; return String(d > 0.5 ? r + 1 : d < 0.5 ? r : (r % 2 === 0 ? r : r + 1)); }; // f"{x:.0f}" do Python: meio vai para o par
export function assinatura({ casa = os.homedir() } = {}) {
  let n = 0, maior = 0.0;
  for (const raiz of [junta(casa, 'Documents', 'Antigravity', 'KOEMA', '.agent', 'skills'), junta(casa, '.claude', 'skills')]) {
    for (const p of globSkillMd(raiz)) { let m; try { const st = fs.statSync(p, { bigint: true }); m = Number(st.mtimeNs / 1000000000n) + Number(st.mtimeNs % 1000000000n) * 1e-9; } catch { continue; } n++; if (m > maior) maior = m; }
  }
  return `${n}:${fmt0(maior)}`;
}
// Orquestra o refresh: trava de escritor → assinatura → gerar. Devolve o plano; NUNCA grava por conta própria (quem confirmou chama aplicarRefresh).
export function planejarRefresh({ casa = os.homedir(), hub = junta(casa, '.claude', 'koema-memory'), indice = junta(casa, '.claude', 'koema-index'), forcar = false, env = process.env, lerMachineId } = {}) {
  if (!ehEscritor({ env, lerMachineId })) return { feito: false, motivo: 'nao_escritor', frase: 'skills graph: regenera so no maquina-a (D55)' };
  const arqSig = junta(indice, '.skills_sig');
  try { verificarDestino({ hub, extras: [arqSig] }); } catch (e) { return { feito: false, motivo: e.motivo ?? 'destino_inseguro', frase: e.message }; }
  const sig = assinatura({ casa }); let velha = ''; try { velha = pyStrip(fs.readFileSync(arqSig, 'utf8')); } catch { /* sem assinatura */ }
  if (!forcar && sig === velha && fs.existsSync(junta(hub, 'skills_codep.json'))) return { feito: false, motivo: 'fresco', frase: `skills graph fresh (${sig})`, sig };
  const r = gerarGrafo({ casa, indice }); return { feito: true, sig, arqSig, hub, ...r };
}
export function aplicarRefresh({ plano, fsx = fs }) {
  const n = escreverGrafo({ hub: plano.hub, arquivos: plano.arquivos, fsx });
  try { verificarDestino({ hub: plano.hub, arquivos: [], fsx, extras: [plano.arqSig] }); gravarAtomico(plano.arqSig, plano.sig, fsx); }
  catch (e) { return { arquivos: n, frase: `skills graph regenerated (${plano.sig}), mas a assinatura não foi gravada (${String(e?.message ?? e).slice(0, 120)}): o próximo refresh vai regerar`, aviso: 'assinatura_nao_gravada' }; }
  return { arquivos: n, frase: `skills graph regenerated (${plano.sig})` };
}
