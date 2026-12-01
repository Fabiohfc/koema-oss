// Onda 31k (entrega 2) · texto bruto de .docx e .pptx, para servirem de fonte ao Deck. Mesma técnica de servidor/onda1/planilha.mjs
// para .xlsx: o arquivo é um .zip de XML (OOXML); lê com o leitor de zip da casa e tira o texto dos nós de texto com expressão
// regular (sem analisador de XML). shortcut: não lê .doc/.ppt binário antigo, tabela complexa do Word nem SmartArt do PowerPoint;
// corre bem para parágrafo e caixa de texto, que é o grosso do que entra como fonte de deck. Trocar por analisador de verdade se
// aparecer arquivo que este não lê direito.
import path from 'node:path';
import { lerZip, ZipInvalido } from '../personalizar/zip.mjs';

export const LIMITE_ARQUIVO = 8 * 1024 * 1024;
export const LIMITE_XML = 24 * 1024 * 1024;
export const LIMITE_TEXTO = 60000; // caracteres por arquivo extraído, antes do corte aplicado por quem chama

const xml = (t) => String(t ?? '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
class Ruim extends Error {}
const ruim = (m) => { throw new Ruim(m); };

function abrir(buf, maxEntrada) {
  if (!Buffer.isBuffer(buf) || buf.length > LIMITE_ARQUIVO) ruim(`arquivo acima de ${LIMITE_ARQUIVO / 1048576} MiB`);
  let entradas;
  try { entradas = lerZip(buf); } catch (e) { ruim(e instanceof ZipInvalido ? `não consegui abrir: ${e.message}` : 'não consegui abrir o arquivo'); }
  const le = (nome) => { const e = entradas.find((x) => x.nome === nome); if (!e) return null; try { return e.ler(maxEntrada).toString('utf8'); } catch { return null; } };
  return { entradas, le };
}

/** Parágrafos do corpo do .docx: cada `<w:p>` vira uma linha; os `<w:t>` de dentro são concatenados. */
export function textoDocx(buf) {
  const { le } = abrir(buf, LIMITE_XML);
  const corpo = le('word/document.xml') ?? ruim('não é um .docx (sem word/document.xml)');
  const paragrafos = [...corpo.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((m) => [...m[1].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((t) => xml(t[1])).join(''));
  return paragrafos.filter((p) => p.trim()).join('\n').slice(0, LIMITE_TEXTO);
}

/** Texto de cada slide do .pptx, na ordem dos arquivos ppt/slides/slideN.xml; uma seção por slide. */
export function textoPptx(buf) {
  const { entradas, le } = abrir(buf, LIMITE_XML);
  const nomesSlide = entradas.map((e) => e.nome).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  if (!nomesSlide.length) ruim('não é um .pptx (sem ppt/slides/slideN.xml)');
  const partes = nomesSlide.map((nome, i) => {
    const corpo = le(nome) ?? '';
    const textos = [...corpo.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => xml(t[1])).join(' ').replace(/\s+/g, ' ').trim();
    return textos ? `Slide ${i + 1}: ${textos}` : '';
  }).filter(Boolean);
  return partes.join('\n').slice(0, LIMITE_TEXTO);
}

/** Dispatch por extensão. Lança Ruim (mensagem já pronta para a pessoa) para tipo sem leitor ou arquivo inválido. */
export function textoOoxml(buf, nomeOuExt) {
  const ext = (nomeOuExt.includes('.') ? path.extname(nomeOuExt).slice(1) : nomeOuExt).toLowerCase();
  if (ext === 'docx') return textoDocx(buf);
  if (ext === 'pptx') return textoPptx(buf);
  ruim(`não leio .${ext} como texto`);
}
export { Ruim as RuimOoxml };
