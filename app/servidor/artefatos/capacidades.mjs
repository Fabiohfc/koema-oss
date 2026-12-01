// C4 · capacidades declaradas do artefato. A página só pode usar o que o artefato DECLAROU e o dono APROVOU no cartão; a aprovação é presa à declaração exata (sha): mudou, pede de novo.
//   arquivos  — guardar arquivos DENTRO do artefato (<pasta>/arquivos), até 20 × 2 MB, 10 MB no total
//   dados     — ler coleções declaradas de OUTRO artefato (o menor privilégio: cada fonte "artefato:<id>/<coleção>" é listada na declaração e aparece no cartão)
//   perguntar — mandar um texto ao modelo do app e receber a resposta (provedor injetado; 20 por minuto)
// Nenhuma capacidade abre rede: a CSP do HTML não muda (connect-src 'none'); tudo passa pelo visualizador (postMessage) e por rotas com token.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RecusaBanco } from './banco.mjs';

const nao = (status, erro, extra) => { throw new RecusaBanco(status, erro, extra); };
export const LIMITES_CAP = Object.freeze({ arquivos: 20, arquivo_bytes: 2 * 1024 * 1024, total_bytes: 10 * 1024 * 1024, fontes: 10, prompt: 4000, resposta: 20000, perguntas_por_minuto: 20 });
export const DESCRICOES = Object.freeze({
  arquivos: 'Guardar arquivos: a página poderá gravar, ler e apagar até 20 arquivos (2 MB cada) dentro deste artefato.',
  dados: 'Ler dados: a página poderá ler, só para leitura, as coleções listadas abaixo de outros artefatos.',
  perguntar: 'Perguntar à Koema: a página poderá enviar textos ao modelo do app e mostrar a resposta (até 20 por minuto). O texto sai do artefato para o modelo escolhido.',
});
const NOME_ARQ = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, FONTE = /^artefato:([a-z0-9][a-z0-9-]{2,63})\/([a-z0-9][a-z0-9_-]{0,31})$/;
const sha = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');
const tenta = (fn, alt) => { try { return fn(); } catch { return alt; } };
const gravaAtomico = (arq, buf) => { const tmp = `${arq}.${process.pid}.${Date.now()}.tmp`; fs.writeFileSync(tmp, buf, { mode: 0o600 }); fs.renameSync(tmp, arq); };

/** Normaliza e valida a declaração {arquivos:{}, perguntar:{}, dados:{fontes:[…]}}; qualquer outra coisa = 400 (nada é gravado). */
export function validarDeclaracao(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) nao(400, 'capacidades deve ser um objeto');
  const out = {};
  for (const [cap, spec] of Object.entries(d)) {
    if (!Object.prototype.hasOwnProperty.call(DESCRICOES, cap)) nao(400, `capacidade desconhecida: ${cap.slice(0, 30)}`);
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) nao(400, `${cap}: esperava um objeto`);
    if (Object.keys(spec).some((k) => !(cap === 'dados' && k === 'fontes'))) nao(400, `${cap}: campo desconhecido na declaração`);
    if (cap === 'dados') {
      if (!Array.isArray(spec.fontes) || !spec.fontes.length) nao(400, 'dados: informe as fontes (artefato:<id>/<coleção>)');
      if (spec.fontes.length > LIMITES_CAP.fontes) nao(400, `dados: no máximo ${LIMITES_CAP.fontes} fontes`);
      for (const f of spec.fontes) if (typeof f !== 'string' || !FONTE.test(f)) nao(400, `fonte inválida: ${String(f).slice(0, 60)}`);
      out.dados = { fontes: [...new Set(spec.fontes)].sort() };
    } else out[cap] = {};
  }
  return out;
}
export const specSha = (spec) => sha(spec);
export const fonteDe = (f) => { const m = typeof f === 'string' ? FONTE.exec(f) : null; return m ? { artefato: m[1], colecao: m[2] } : null; };

/** Estado de cada capacidade declarada: aprovada/negada SÓ se a decisão foi dada para esta declaração exata. */
export function estadoDe(meta) {
  const decl = meta.capacidades || {}, ap = meta.aprovacoes || {};
  return Object.entries(decl).map(([capacidade, spec]) => ({ capacidade, spec, estado: ap[capacidade]?.spec === specSha(spec) ? ap[capacidade].estado : 'pendente', descricao: DESCRICOES[capacidade] }));
}
/** Aprovações que sobrevivem a uma nova declaração: só as de capacidades cuja especificação NÃO mudou. */
export function aprovacoesMantidas(meta, nova) {
  const velhas = meta.aprovacoes || {}, out = {};
  for (const [cap, spec] of Object.entries(nova)) if (velhas[cap] && velhas[cap].spec === specSha(spec) && (meta.capacidades || {})[cap]) out[cap] = velhas[cap];
  return out;
}

export function criarArquivos({ agora = Date.now } = {}) {
  const dir = (pasta) => path.join(pasta, 'arquivos');
  const nome = (n) => (typeof n === 'string' && NOME_ARQ.test(n) ? n : nao(400, 'nome de arquivo inválido: letras, números, . _ - (até 100, sem começar por ponto)'));
  const lista = (pasta) => tenta(() => fs.readdirSync(dir(pasta)).filter((f) => NOME_ARQ.test(f)).sort(), []).map((f) => { const st = fs.statSync(path.join(dir(pasta), f)); return { nome: f, bytes: st.size, em: new Date(st.mtimeMs).toISOString() }; });
  return {
    listar: (pasta) => ({ arquivos: lista(pasta) }),
    gravar(pasta, { nome: n, texto, base64 } = {}) {
      nome(n); const temT = texto !== undefined && texto !== null, temB = base64 !== undefined && base64 !== null;
      if (temT === temB) nao(400, 'informe texto OU base64');
      let buf;
      if (temT) { if (typeof texto !== 'string') nao(400, 'texto deve ser texto'); if (Buffer.byteLength(texto, 'utf8') > LIMITES_CAP.arquivo_bytes) nao(413, 'arquivo passa de 2 MB'); buf = Buffer.from(texto, 'utf8'); }
      else { if (typeof base64 !== 'string' || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) nao(400, 'base64 inválido'); if (base64.length > Math.ceil(LIMITES_CAP.arquivo_bytes / 3) * 4) nao(413, 'arquivo passa de 2 MB'); buf = Buffer.from(base64, 'base64'); if (buf.length > LIMITES_CAP.arquivo_bytes) nao(413, 'arquivo passa de 2 MB'); if (buf.toString('base64') !== base64) nao(400, 'base64 não canônico'); }
      const atuais = lista(pasta), existente = atuais.find((x) => x.nome === n);
      if (!existente && atuais.length >= LIMITES_CAP.arquivos) nao(413, `no máximo ${LIMITES_CAP.arquivos} arquivos por artefato`);
      if (atuais.reduce((s, x) => s + (x.nome === n ? 0 : x.bytes), 0) + buf.length > LIMITES_CAP.total_bytes) nao(413, 'os arquivos deste artefato passaram de 10 MB');
      fs.mkdirSync(dir(pasta), { recursive: true, mode: 0o700 }); const alvo = path.join(dir(pasta), n); if (path.dirname(path.resolve(alvo)) !== path.resolve(dir(pasta))) nao(400, 'nome de arquivo inválido');
      gravaAtomico(alvo, buf); return { ok: true, arquivo: { nome: n, bytes: buf.length, em: new Date(agora()).toISOString() } };
    },
    ler(pasta, { nome: n } = {}) { nome(n); const alvo = path.join(dir(pasta), n); if (!fs.existsSync(alvo)) nao(404, 'arquivo não existe'); const b = fs.readFileSync(alvo); return { arquivo: { nome: n, bytes: b.length, base64: b.toString('base64') } }; },
    apagar(pasta, { nome: n } = {}) { nome(n); const alvo = path.join(dir(pasta), n); if (!fs.existsSync(alvo)) nao(404, 'arquivo não existe'); fs.unlinkSync(alvo); return { ok: true }; },
  };
}

/** Janela deslizante por chave (id do artefato): `permite` devolve false depois de `max` usos dentro de `janelaMs`. */
export function criarLimitador({ agora = Date.now, max = LIMITES_CAP.perguntas_por_minuto, janelaMs = 60000 } = {}) {
  const usos = new Map();
  return { permite(chave) { const t = agora(), l = (usos.get(chave) || []).filter((x) => t - x < janelaMs); if (l.length >= max) { usos.set(chave, l); return false; } l.push(t); usos.set(chave, l); return true; } };
}
