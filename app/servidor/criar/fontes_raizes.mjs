// Onda 31k (entrega 2) · "o último X": a pessoa pede sem anexar; procuramos NAS PASTAS JÁ LIBERADAS (as mesmas raízes
// navegáveis do app — servidor/onda1/arquivos.mjs, as mesmas de /api/k/arquivos) por nome, MOSTRAMOS o que achamos e só
// lemos depois de confirmação em um clique. Nunca escolhe sozinha. Nada fora dessas raízes é tocado (mesma jaula do
// navegador de arquivos: sem seguir link, sem segredo, sem travessia).
import fs from 'node:fs';
import path from 'node:path';
import { buscar, resolver } from '../onda1/arquivos.mjs';
import { roda } from '../onda1/comum.mjs';
import { recusa as recusaPadrao } from '../onda2/comum.mjs';
import { resumoPlanilha } from './gerar_deck.mjs';
import { textoOoxml } from './ooxml_texto.mjs';

export const MAX_ARQUIVO = 8 * 1024 * 1024;
const LEGIVEIS = new Set(['txt', 'md', 'csv', 'tsv', 'json', 'log', 'pdf', 'xlsx', 'docx', 'pptx']);

/** Procura por nome dentro de uma raiz liberada; devolve candidatos por data de modificação (mais recente primeiro),
 *  só dos tipos que esta função sabe ler depois. Quem decide "o último" é a pessoa, olhando a lista — nunca o código. */
export function buscarUltimo(raizes, raizNome, termo, { recusa = recusaPadrao } = {}) {
  let achado;
  try { achado = buscar(raizes, raizNome, { q: termo, limite: 60 }); } catch (e) { return recusa(e.status || 400, e.message, e.extra); }
  const candidatos = achado.resultados
    .filter((x) => x.tipo === 'arquivo' && LEGIVEIS.has(path.extname(x.caminho).slice(1).toLowerCase()))
    .map((x) => { try { const { real } = resolver(raizes, raizNome, x.caminho); const st = fs.statSync(real); return { caminho: x.caminho, modificado: st.mtimeMs, bytes: st.size }; } catch { return null; } })
    .filter(Boolean)
    .sort((a, b) => b.modificado - a.modificado)
    .slice(0, 10);
  return { raiz: raizNome, termo: achado.q, candidatos, parou: achado.parou };
}

function lerSeguro(real, max) {
  const fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new Error('não é um arquivo comum');
    if (st.size > max) throw new Error(`arquivo acima de ${Math.round(max / 1048576)} MiB`);
    const buf = Buffer.alloc(st.size); let n = 0;
    while (n < st.size) { const k = fs.readSync(fd, buf, n, st.size - n, n); if (!k) break; n += k; }
    return buf.subarray(0, n);
  } finally { fs.closeSync(fd); }
}

/** Lê UM arquivo já confirmado pela pessoa (um dos `candidatos` de buscarUltimo), dentro da mesma jaula.
 *  Devolve { ok, nome, texto } ou { ok:false, nome, motivo } — nunca inventa texto que não conseguiu extrair. */
export async function lerFonteDaRaiz(raizes, raizNome, caminho, { exec, recusa = recusaPadrao } = {}) {
  let real, nome;
  try { ({ real } = resolver(raizes, raizNome, caminho)); nome = path.basename(real); } catch (e) { return recusa(e.status || 400, e.message, e.extra); }
  const ext = path.extname(real).slice(1).toLowerCase();
  if (!LEGIVEIS.has(ext)) return { ok: false, nome, motivo: `não leio .${ext} como fonte de deck` };
  let buf;
  try { buf = lerSeguro(real, MAX_ARQUIVO); } catch (e) { return { ok: false, nome, motivo: e.message }; }
  try {
    if (['txt', 'md', 'csv', 'tsv', 'json', 'log'].includes(ext)) return { ok: true, nome, texto: buf.toString('utf8').slice(0, 200000) };
    if (ext === 'pdf') {
      const t = await roda('pdftotext', ['-l', '50', '-enc', 'UTF-8', real, '-'], { exec, timeout: 20000, max: 16 << 20 });
      return t && t.trim() ? { ok: true, nome, texto: t } : { ok: false, nome, motivo: 'PDF sem texto extraível (digitalizado ou pdftotext ausente)' };
    }
    if (ext === 'xlsx') return { ok: true, nome, texto: resumoPlanilha(buf, 'xlsx') };
    if (ext === 'docx' || ext === 'pptx') return { ok: true, nome, texto: textoOoxml(buf, ext) };
  } catch (e) { return { ok: false, nome, motivo: `não consegui ler: ${String(e?.message || e).slice(0, 160)}` }; }
  return { ok: false, nome, motivo: 'sem leitor' };
}
