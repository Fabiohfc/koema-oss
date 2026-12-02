// P3b: leitura explícita e local. Nenhuma descoberta de pastas nem fallback.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { bm25 } from '../../identidade/memoria_local.mjs';
import { recusa, semLinkDoSistema } from '../../onda2/comum.mjs';
const campos = ['dono', 'workspace', 'sessao', 'destino'];
const igual = (a, b) => campos.every(k => a?.[k] === b?.[k]);
const id = s => typeof s === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s);
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const local = a => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(a);
// Tetos do servidor: a injeção interna só pode reduzi-los (fixtures).
const TETOS = Object.freeze({ aclBytes: 256 * 1024, aclLinhas: 4096, notas: 128,
  notaBytes: 64 * 1024, corpusBytes: 2 * 1024 * 1024, links: 64, relacoes: 4096 });
const assinatura = st => [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(':');
function referencia(dir, nome) {
  if (fs.realpathSync(dir) !== semLinkDoSistema(dir)) throw Error('leitura recusada');
  const st = fs.lstatSync(path.join(dir, nome), { bigint: true });
  if (!st.isFile()) throw Error('leitura recusada');
  return assinatura(st);
}
// O_NONBLOCK evita bloquear em FIFO; no máximo teto + 1 byte sentinela.
function ler(dir, nome, teto) {
  const antes = referencia(dir, nome);
  const fd = fs.openSync(path.join(dir, nome), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const st = fs.fstatSync(fd, { bigint: true });
    if (!st.isFile() || st.size > BigInt(teto) || assinatura(st) !== antes) throw Error('leitura recusada');
    const buf = Buffer.alloc(teto + 1); let bytes = 0;
    while (bytes < buf.length) {
      const n = fs.readSync(fd, buf, bytes, buf.length - bytes, null);
      if (!n) break;
      bytes += n;
    }
    if (bytes > teto || assinatura(fs.fstatSync(fd, { bigint: true })) !== antes || referencia(dir, nome) !== antes) throw Error('leitura recusada');
    return { bruto: buf.subarray(0, bytes).toString('utf8'), bytes, referencia: antes };
  } finally { fs.closeSync(fd); }
}
// Adaptador de política usado pela bridge e pela fixture: não altera esquema de sessão.
export function politicaRecallNativo({ perfil, ativa, existe, sessoes, ignorar, externa, marcas, dono, workspace, dir }) {
  return () => {
    const p = perfil(), sessao = ativa();
    if (p?.recallCombinado !== true || p?.lembrarDoHub !== true || !id(sessao) ||
        !existe(sessao) || !sessoes().some(s => s.sessao === sessao) || ignorar(sessao) || externa(sessao) !== false || marcas(sessao).length) return null;
    const d = dono(), w = workspace();
    if (typeof d !== 'string' || !d || typeof w !== 'string' || !w) return null;
    return { ligado: true, dir, escopo: { dono: hash(d), workspace: hash(w), sessao, destino: 'local' } };
  };
}
export function criarRecallNativo({ resolver, pode, limites = {} }) {
  const tetos = Object.freeze(Object.fromEntries(Object.entries(TETOS).map(([k, v]) => {
    const n = limites[k] ?? v;
    if (!Number.isSafeInteger(n) || n < 1 || n > v) throw Error('limite inválido');
    return [k, n];
  })));
  function atual() {
    try {
      const p = resolver();
      if (p?.ligado !== true || typeof p.dir !== 'string' || !campos.every(k => id(p.escopo?.[k])) || p.escopo.destino !== 'local') return null;
      return { ...p, escopo: { ...p.escopo } };
    } catch { return null; }
  }
  function politica(escopo, dir) {
    const p = atual();
    if (!p || !igual(p.escopo, escopo) || (dir !== undefined && p.dir !== dir)) throw Error('leitura recusada');
    return p;
  }
  function cobertura(escopo) {
    const p = politica(escopo);
    const l = ler(p.dir, '_recall_p3b.json', tetos.aclBytes);
    // Limita tanto linhas físicas quanto registros, inclusive fora do escopo.
    if (l.bruto.split('\n').length > tetos.aclLinhas) throw Error('leitura recusada');
    const acl = JSON.parse(l.bruto);
    if (!Array.isArray(acl) || acl.length > tetos.aclLinhas) throw Error('leitura recusada');
    for (const n of acl) {
      if (!n || !id(n.id) || !campos.every(k => id(n.escopo?.[k])) ||
          ['confidencial', 'reservado'].some(k => n[k] !== undefined && typeof n[k] !== 'boolean') ||
          (n.marcas !== undefined && (!Array.isArray(n.marcas) || n.marcas.some(m => typeof m !== 'string')))) throw Error('leitura recusada');
    }
    const registros = acl.filter(n => igual(n?.escopo, escopo));
    if (registros.length > tetos.notas) throw Error('leitura recusada');
    const vistos = new Set();
    for (const n of registros) {
      if (!id(n.id) || vistos.has(n.id)) throw Error('leitura recusada');
      vistos.add(n.id);
    }
    return { dir: p.dir, registros, ref: l.referencia, revisao: hash(p.dir + ':' + l.referencia + ':' + l.bruto) };
  }
  function conferir(c, escopo) {
    politica(escopo, c.dir);
    if (referencia(c.dir, '_recall_p3b.json') !== c.ref) throw Error('leitura recusada');
  }
  function nota(c, n, escopo, teto) {
    const l = ler(c.dir, `${n.id}.md`, teto), bruto = l.bruto;
    const texto = bruto.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
    const unicos = new Set();
    for (const m of texto.matchAll(/\[\[([^\]|#]+)(?:[^\]]*)\]\]/g)) {
      const alvo = m[1].trim(); if (id(alvo)) unicos.add(alvo);
      if (unicos.size > tetos.links) throw Error('leitura recusada');
    }
    const links = [...unicos].sort();
    return { bytes: l.bytes, item: { tipo: 'nota', id: n.id, texto, titulo: /^#\s+(.+)$/m.exec(texto)?.[1] || n.id,
      escopo: { ...escopo }, confidencial: n.confidencial === true, reservado: n.reservado === true, marcas: n.marcas,
      // Interno: o RRF copia para revalidação, mas não serializa no envelope.
      _revisao: c.revisao, _referencia: l.referencia,
      origem: { corpus: 'memoria-autorizada', arquivo: `${n.id}.md`, sha256: hash(bruto), links } } };
  }
  function corpus(escopo) {
    const c = cobertura(escopo), docs = []; let bytes = 0;
    for (const n of c.registros) {
      const l = nota(c, n, escopo, Math.min(tetos.notaBytes, tetos.corpusBytes - bytes));
      bytes += l.bytes; docs.push(l.item);
    }
    conferir(c, escopo);
    return docs;
  }
  const permitido = n => !n.confidencial && !n.reservado && !n.marcas?.length && typeof pode === 'function' && pode(n) === true;
  async function buscar(tipo, { texto, escopo }) {
    const docs = corpus(escopo).filter(permitido), porId = new Map(docs.map(n => [n.id, n]));
    const textoRank = bm25(docs, texto, { limite: 50 });
    let ids = textoRank.map(n => n.id);
    const relacoes = new Map();
    if (tipo === 'grafo') {
      // Um salto de links explícitos, apenas a partir de hits textuais autorizados.
      const pontos = new Map(); let visitadas = 0;
      for (const [rank, hit] of textoRank.entries()) for (const alvo of porId.get(hit.id).origem.links) {
        if (++visitadas > tetos.relacoes) throw Error('leitura recusada');
        if (alvo !== hit.id && porId.has(alvo)) {
          pontos.set(alvo, (pontos.get(alvo) || 0) + 1 / (rank + 1));
          const evidencias = relacoes.get(alvo) || [];
          evidencias.push({ de: hit.id, para: alvo, rankSemente: rank + 1, sha256: porId.get(hit.id).origem.sha256 });
          relacoes.set(alvo, evidencias);
        }
      }
      ids = [...pontos].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 50).map(([i]) => i);
    }
    return { cobertura: { ...escopo }, itens: ids.map(i => { const n = porId.get(i); return tipo === 'grafo' ? { ...n, origem: { ...n.origem, relacoes: relacoes.get(i) } } : n; }) };
  }
  const contrato = {
    autorizar: s => { const p = atual(); return !!p && igual(p.escopo, s); },
    pode: (n, s) => {
      // Erro/inconsistência aborta o RRF inteiro; não descarta só um item.
      const c = cobertura(s);
      if (c.revisao !== n._revisao) throw Error('leitura recusada');
      const registro = c.registros.find(x => x.id === n.id);
      if (!registro) throw Error('leitura recusada');
      const fresco = nota(c, registro, s, tetos.notaBytes).item;
      if (fresco.texto !== n.texto || fresco.origem.sha256 !== n.origem?.sha256 || fresco._referencia !== n._referencia) throw Error('leitura recusada');
      const ok = permitido(fresco);
      conferir(c, s);
      if (referencia(c.dir, `${n.id}.md`) !== fresco._referencia) throw Error('leitura recusada');
      return ok;
    },
    fontes: ['texto', 'grafo'].map(tipo => ({ id: `nativo-${tipo}`, tipo, buscar: args => buscar(tipo, args) })),
  };
  return { atual, contrato };
}
export function registrarRecallNativo(roteador, harness, servico) {
  roteador.leitura('/api/k/h/memoria/recall-combinado', async (q, { req }) => {
    // Exige Origin explícito e token em cabeçalho além das guardas nativas.
    if (!local(req.socket?.remoteAddress) || !req.headers.origin || !req.headers['x-koema-token']) recusa(403, 'recall local não autorizado');
    if ([...q.keys()].some(k => k !== 'q') || q.getAll('q').length !== 1 || !q.get('q')?.trim() || q.get('q').length > 200) recusa(400, 'consulta inválida');
    const p = servico.atual(); if (!p) recusa(403, 'recall local não autorizado');
    const envelope = await harness.memoriaPara({ texto: q.get('q'), sessao: p.escopo.sessao, destino: 'local', escopo: p.escopo });
    return { envelope: servico.contrato.autorizar(p.escopo) ? envelope : null };
  });
}
