// Onda 1 · anexos da Conversa (F04): recebe um arquivo, guarda em pasta própria e extrai o texto quando sabe ler.
// É a única ESCRITA da onda 1: passa pelas mesmas travas da ponte (Origin, token, modo só leitura recusa).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { roda, limpa as limpaPadrao, tenta, Recusa } from './comum.mjs';

export const MAX_BYTES = 8 * 1024 * 1024;
export const COTA_PASTA = 500 * 1024 * 1024;
const TEXTO = new Set(['txt', 'md', 'csv', 'tsv', 'json', 'log']);
// extensão -> assinatura que o conteúdo precisa ter (tipo conferido pelo conteúdo, não só pelo nome)
const BINARIO = { pdf: [0x25, 0x50, 0x44, 0x46], png: [0x89, 0x50, 0x4e, 0x47], jpg: [0xff, 0xd8, 0xff], jpeg: [0xff, 0xd8, 0xff], webp: [0x52, 0x49, 0x46, 0x46], docx: [0x50, 0x4b], xlsx: [0x50, 0x4b], pptx: [0x50, 0x4b] };
export const TIPOS = [...TEXTO, ...Object.keys(BINARIO)];
const NOME = /^[\p{L}\p{N}][\p{L}\p{N} _.()+-]{0,119}$/u; // sem barra, sem controle, não começa com ponto

export async function receber(pasta, { nome, base64 } = {}, { maxBytes = MAX_BYTES, cota = COTA_PASTA, exec, limpa = limpaPadrao } = {}) {
  if (typeof nome !== 'string' || typeof base64 !== 'string') throw new Recusa(400, 'pedido inválido');
  const limpo = path.basename(nome.normalize('NFC'));
  if (limpo !== nome.normalize('NFC') || !NOME.test(limpo) || limpo.includes('..')) throw new Recusa(400, 'nome de arquivo inválido');
  const ext = limpo.includes('.') ? limpo.split('.').pop().toLowerCase() : '';
  if (!TIPOS.includes(ext)) throw new Recusa(415, `tipo não aceito; aceitos: ${TIPOS.join(', ')}`);
  if (base64.length > Math.ceil(maxBytes / 3) * 4 + 4) throw new Recusa(413, `arquivo acima de ${Math.round(maxBytes / 1048576)} MiB`);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64) || base64.length % 4) throw new Recusa(400, 'conteúdo não é base64');
  const buf = Buffer.from(base64, 'base64');
  if (!buf.length) throw new Recusa(400, 'arquivo vazio');
  if (buf.length > maxBytes) throw new Recusa(413, `arquivo acima de ${Math.round(maxBytes / 1048576)} MiB`);
  if (TEXTO.has(ext) ? buf.includes(0) : !BINARIO[ext].every((b, i) => buf[i] === b)) throw new Recusa(415, 'o conteúdo não corresponde à extensão');
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const usado = tenta(() => fs.readdirSync(pasta), []).reduce((t, f) => t + tenta(() => fs.statSync(path.join(pasta, f)).size, 0), 0);
  if (usado + buf.length > cota) throw new Recusa(507, 'pasta de anexos cheia');
  const id = `${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}-${limpo}`, destino = path.join(pasta, id);
  try { fs.writeFileSync(destino, buf, { mode: 0o600, flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; } // mesmo conteúdo e nome: já está guardado
  let texto = null, aviso = null;
  if (TEXTO.has(ext)) texto = buf.toString('utf8');
  else if (ext === 'pdf') {
    texto = await roda('pdftotext', ['-l', '50', '-enc', 'UTF-8', destino, '-'], { exec, timeout: 20000, max: 16 << 20 }); // caminho absoluto nosso: não vira opção
    if (texto === null || !texto.trim()) { texto = null; aviso = 'PDF guardado, mas não consegui extrair texto (digitalizado ou pdftotext ausente)'; }
  } else aviso = ext === 'xlsx' ? 'planilha guardada: peça a leitura por aba e intervalo (ex.: Plan1!A1:D20)' // onda modelos (item 8): quem lê é a ferramenta `planilha_ler`, sob pedido
    : `arquivo guardado; ainda não leio .${ext} (o modelo não vai ver o conteúdo)`;
  const cortado = texto !== null && texto.length > 200000;
  return { ok: true, id, nome: limpo, tipo: ext, bytes: buf.length, texto: texto === null ? null : limpa(texto.slice(0, 200000)), cortado, aviso };
}

export function listar(pasta) {
  const itens = tenta(() => fs.readdirSync(pasta), []).filter((f) => /^[0-9a-f]{16}-/.test(f)).map((f) => {
    const st = tenta(() => fs.statSync(path.join(pasta, f)), null);
    return st && { id: f, nome: f.slice(17), bytes: st.size, guardado: st.mtimeMs };
  }).filter(Boolean).sort((a, b) => b.guardado - a.guardado);
  return { anexos: itens, total_bytes: itens.reduce((t, a) => t + a.bytes, 0), limite_bytes: MAX_BYTES, tipos: TIPOS, pasta };
}
