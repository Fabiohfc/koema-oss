// C3 · banco por artefato + comentários. Tudo vive DENTRO da pasta do artefato (apagar o artefato leva o banco e os comentários para a lixeira junto).
//   <pasta>/db/<colecao>.json = { versao: 1, docs: { <doc>: { rev, dados, atualizado_em } } }      <pasta>/comentarios.json = { versao: 1, itens: [...] }
// Limites fixos; nomes validados (nada de caminho); escrita atômica; `rev` por registro dá controle otimista. Single-process e síncrono: não há corrida dentro do servidor.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export class RecusaBanco extends Error { constructor(status, erro, extra) { super(erro); this.status = status; this.extra = extra; } }
const nao = (status, erro, extra) => { throw new RecusaBanco(status, erro, extra); };

export const LIMITES = Object.freeze({ colecoes: 10, registros: 500, registro_bytes: 16 * 1024, total_bytes: 1024 * 1024, comentarios: 500, comentario_texto: 2000 });
const COLECAO = /^[a-z0-9][a-z0-9_-]{0,31}$/, DOC = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const tenta = (fn, alt) => { try { return fn(); } catch { return alt; } };
const gravaAtomico = (arq, texto) => { const tmp = `${arq}.${process.pid}.${Date.now()}.tmp`; fs.writeFileSync(tmp, texto, { mode: 0o600 }); fs.renameSync(tmp, arq); };
const nomeColecao = (c) => (typeof c === 'string' && COLECAO.test(c) ? c : nao(400, 'coleção inválida: use minúsculas, números, _ e - (até 32)'));
const nomeDoc = (d) => (typeof d === 'string' && DOC.test(d) ? d : nao(400, 'id de registro inválido: letras, números, _ e - (até 64)'));
const objeto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : nao(400, 'dados deve ser um objeto'));

export function criarBanco({ agora = Date.now } = {}) {
  const dirDb = (pasta) => path.join(pasta, 'db');
  const arq = (pasta, col) => path.join(dirDb(pasta), `${col}.json`);
  // `docs` SEMPRE sem protótipo: nomes como constructor/toString não podem aparecer como registro herdado do Object.
  const ler = (pasta, col) => { const j = tenta(() => JSON.parse(fs.readFileSync(arq(pasta, col), 'utf8')), null); return { versao: 1, docs: Object.assign(Object.create(null), j && j.versao === 1 && j.docs && typeof j.docs === 'object' && !Array.isArray(j.docs) ? j.docs : {}) }; };
  const nomes = (pasta) => tenta(() => fs.readdirSync(dirDb(pasta)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((c) => COLECAO.test(c)).sort(), []);
  const bytesTotal = (pasta) => nomes(pasta).reduce((s, c) => s + tenta(() => fs.statSync(arq(pasta, c)).size, 0), 0);
  const registro = (id, r) => ({ id, rev: r.rev, dados: r.dados, atualizado_em: r.atualizado_em });
  // JSON.parse de "__proto__" cria propriedade PRÓPRIA; Object.create(null) a mantém como dado, sem tocar o protótipo.
  const docs = (j) => Object.assign(Object.create(null), j.docs);

  return {
    colecoes: (pasta) => nomes(pasta).map((colecao) => ({ colecao, docs: Object.keys(ler(pasta, colecao).docs).length })),
    listar: (pasta, col) => { nomeColecao(col); const j = ler(pasta, col); return Object.entries(j.docs).map(([id, r]) => registro(id, r)).sort((a, b) => String(a.atualizado_em).localeCompare(String(b.atualizado_em)) || a.id.localeCompare(b.id)); },
    ler: (pasta, col, doc) => { nomeColecao(col); nomeDoc(doc); const r = ler(pasta, col).docs[doc]; return r ? registro(doc, r) : nao(404, 'registro não existe'); },
    /** acao: set (cria/substitui; `rev` opcional = controle otimista, 0 = "não pode existir"), update (mescla campos; 404 se não existe), delete (404 se não existe). */
    escrever(pasta, { acao, colecao, doc, dados, rev } = {}) {
      if (!['set', 'update', 'delete'].includes(acao)) nao(400, 'ação inválida: set, update ou delete');
      nomeColecao(colecao); if (doc != null) nomeDoc(doc); if (acao !== 'set' && doc == null) nao(400, 'id do registro obrigatório');
      if (acao !== 'delete') { objeto(dados); if (Buffer.byteLength(JSON.stringify(dados), 'utf8') >= LIMITES.registro_bytes) nao(413, `registro passa de ${LIMITES.registro_bytes / 1024} KB`); }
      if (rev != null && !(Number.isInteger(rev) && rev >= 0)) nao(400, 'rev inválida');
      const existentes = nomes(pasta), j = ler(pasta, colecao), d = docs(j), id = doc ?? crypto.randomBytes(6).toString('hex'), atual = d[id];
      if (acao === 'delete') { if (!atual) nao(404, 'registro não existe'); delete d[id]; }
      else {
        if (acao === 'update' && !atual) nao(404, 'registro não existe');
        if (rev != null && rev !== (atual?.rev ?? 0)) nao(409, 'conflito: o registro mudou', { rev_atual: atual?.rev ?? 0 });
        if (!atual && Object.keys(d).length >= LIMITES.registros) nao(413, `no máximo ${LIMITES.registros} registros por coleção`);
        if (!existentes.includes(colecao) && existentes.length >= LIMITES.colecoes) nao(413, `no máximo ${LIMITES.colecoes} coleções por artefato`);
        d[id] = { rev: (atual?.rev ?? 0) + 1, dados: acao === 'update' ? { ...atual.dados, ...dados } : { ...dados }, atualizado_em: new Date(agora()).toISOString() };
        if (Buffer.byteLength(JSON.stringify(d[id].dados), 'utf8') >= LIMITES.registro_bytes) nao(413, `registro passa de ${LIMITES.registro_bytes / 1024} KB`);
      }
      const novoTexto = JSON.stringify({ versao: 1, docs: d });
      if (acao !== 'delete' && bytesTotal(pasta) - (existentes.includes(colecao) ? tenta(() => fs.statSync(arq(pasta, colecao)).size, 0) : 0) + Buffer.byteLength(novoTexto, 'utf8') > LIMITES.total_bytes) nao(413, 'o banco deste artefato passou de 1 MB');
      fs.mkdirSync(dirDb(pasta), { recursive: true, mode: 0o700 }); gravaAtomico(arq(pasta, colecao), novoTexto);
      return acao === 'delete' ? { ok: true, doc: id } : { ok: true, doc: id, rev: d[id].rev };
    },

    // ── comentários ──
    comentarios: (pasta) => { const j = tenta(() => JSON.parse(fs.readFileSync(path.join(pasta, 'comentarios.json'), 'utf8')), null); return j && j.versao === 1 && Array.isArray(j.itens) ? j.itens : []; },
    comentar(pasta, { texto, versao } = {}, { versoes }) {
      if (typeof texto !== 'string' || !texto.trim()) nao(400, 'comentário vazio'); if (texto.length > LIMITES.comentario_texto) nao(400, `comentário passa de ${LIMITES.comentario_texto} caracteres`);
      if (versao != null && !(Number.isInteger(versao) && versao >= 1 && versao <= versoes)) nao(400, 'versão inválida');
      const itens = this.comentarios(pasta); if (itens.length >= LIMITES.comentarios) nao(413, `no máximo ${LIMITES.comentarios} comentários por artefato`);
      const c = { id: crypto.randomBytes(6).toString('hex'), em: new Date(agora()).toISOString(), versao: versao ?? null, autor: 'voce', texto: texto.trim(), estado: 'aberto' };
      gravaAtomico(path.join(pasta, 'comentarios.json'), JSON.stringify({ versao: 1, itens: [...itens, c] })); return c;
    },
    comentarioAcao(pasta, { comentario, acao } = {}) {
      if (!['resolver', 'reabrir', 'apagar'].includes(acao)) nao(400, 'ação inválida: resolver, reabrir ou apagar');
      const itens = this.comentarios(pasta), i = itens.findIndex((c) => c.id === comentario); if (i < 0) nao(404, 'comentário não existe');
      const c = itens[i]; if (acao === 'apagar') itens.splice(i, 1); else c.estado = acao === 'resolver' ? 'resolvido' : 'aberto';
      gravaAtomico(path.join(pasta, 'comentarios.json'), JSON.stringify({ versao: 1, itens })); return acao === 'apagar' ? { ok: true, id: c.id } : c;
    },
  };
}
