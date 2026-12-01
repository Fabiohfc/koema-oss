// Onda 1 · catálogo de skills e afins (S16, parte de leitura; F25 contagem de skills). Fonte: KOEMA_INDEX.tsv
// (#TYPE NAME SCOPE CATEGORY DESC PATH) e skills_codep.json (co-dependências). Auditar e instalar NÃO estão aqui (onda 3).
import fs from 'node:fs';
import { limpa as limpaPadrao, inteiro, tenta, Recusa } from './comum.mjs';

const porArquivo = new Map(); // relê só quando o arquivo muda
function comMtime(p, fn) {
  const m = tenta(() => fs.statSync(p).mtimeMs, null), g = porArquivo.get(p);
  if (m === null) return null;
  if (g?.m === m) return g.v;
  const v = tenta(() => fn(fs.readFileSync(p, 'utf8')), null);
  porArquivo.set(p, { m, v });
  return v;
}

export const linhasDe = (tsv) => comMtime(tsv, (txt) => txt.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => {
  const [tipo, nome, escopo = '', categoria = '', desc = '', caminho = ''] = l.split('\t');
  return { tipo, nome, escopo, categoria, desc, caminho, baixo: `${nome} ${categoria} ${desc}`.toLowerCase() };
}).filter((r) => r.tipo && r.nome));

export function catalogo(tsv, { q = '', tipo, limite, desde, casa = '', limpa = limpaPadrao } = {}) {
  const todas = linhasDe(tsv);
  // avaliação da prévia (A): sem índice a resposta tem a MESMA forma, vazia, e diz por quê (a tela não pode cair por campo ausente)
  if (!todas) return { total: 0, por_tipo: {}, achados: 0, desde: 0, fonte: null, indice_de: null, itens: [], sem_indice: 'o índice de habilidades desta instância não existe ou não deu para ler' };
  if (typeof q !== 'string' || q.length > 100) throw new Recusa(400, 'busca acima de 100 caracteres');
  if (tipo != null && !/^[\w-]{1,30}$/.test(tipo)) throw new Recusa(400, 'tipo inválido');
  const termos = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8), porTipo = {};
  for (const r of todas) porTipo[r.tipo] = (porTipo[r.tipo] || 0) + 1;
  const filtradas = todas.filter((r) => (!tipo || r.tipo === tipo) && termos.every((t) => r.baixo.includes(t)));
  const ini = inteiro(desde, 0, 0, 1e6), n = inteiro(limite, 50, 1, 200);
  return { total: todas.length, por_tipo: porTipo, achados: filtradas.length, desde: ini, fonte: tsv, indice_de: tenta(() => fs.statSync(tsv).mtimeMs, null),
    itens: filtradas.slice(ini, ini + n).map((r) => ({ tipo: r.tipo, nome: r.nome, escopo: r.escopo || null, categoria: r.categoria || null, desc: limpa(r.desc.slice(0, 300)), caminho: casa && r.caminho.startsWith(casa) ? '~' + r.caminho.slice(casa.length) : r.caminho })) };
}

// Co-dependências de uma skill: declared (encadeamento real), curated (família conferida), thematic (tema próximo, não verificado).
export function codeps(arquivo, nome) {
  if (typeof nome !== 'string' || !/^[\w.@:+-]{1,120}$/.test(nome)) throw new Recusa(400, 'nome inválido');
  const mapa = comMtime(arquivo, (txt) => JSON.parse(txt));
  if (!mapa) return { skill: nome, encontrada: false, fonte: null };
  const s = Object.hasOwn(mapa, nome) ? mapa[nome] : null, lista = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 60) : []);
  if (!s) return { skill: nome, encontrada: false, fonte: arquivo };
  return { skill: nome, encontrada: true, categoria: s.category || null, declaradas: lista(s.declared), curadas: lista(s.curated), tematicas: lista(s.thematic), ramos: lista(s.branch), fonte: arquivo };
}
