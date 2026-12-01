// Onda 1 · arquivos em LEITURA (F32 navegar e ler, F33 buscar por nome e conteúdo).
// Jaula: só dentro de uma raiz nomeada e explícita; o caminho real (links resolvidos) tem de ficar dentro dela.
// Nenhuma função aqui escreve, move ou apaga.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { emDocumentosPrivados, eSegmentoDocumentosPrivado, guardaFisicaDocumentos } from '../documentos/privacidade.mjs';
import { limpa as limpaPadrao, inteiro, tenta, Recusa } from './comum.mjs';

export { emDocumentosPrivados, guardaFisicaDocumentos };

export const MAX_LER = 512 * 1024;
export const MAX_ENTRADAS = 1000;
// Segmento de caminho que nunca é lido nem listado por dentro: segredo, credencial, perfil de navegador, miolo do git.
const SEGREDO_NOME = [/^\.env($|\.)/i, /\.env$/i, /\.(pem|key|p12|pfx|pass|kdbx|keystore|jks|asc|gpg)$/i, /^id_(rsa|ed25519|ecdsa|dsa)/i, /^trust\.json$/i,
  /^\.(ssh|gnupg|aws|azure|kube|docker|git|netrc|npmrc|pypirc|pgpass|git-credentials|claude\.json|codex)$/i, /^secrets?$/i, /^(auth|credentials?|cookies)(\.|$)/i,
  /token|secret|senha|password|passwd|credential|_pat\./i, /^browser_profile$/i, /^(Login Data|Cookies|Local State)$/];
export const eSegredo = (nome) => eSegmentoDocumentosPrivado(nome) || SEGREDO_NOME.some((r) => r.test(nome));
const temSegredo = (p) => p.split(path.sep).filter(Boolean).some(eSegredo);
const PULA = new Set(['node_modules', '__pycache__', '.venv', 'dist', 'dist-electron']);

// Resolve {raiz nomeada, caminho relativo} em caminho real dentro da jaula, ou recusa.
export function resolver(raizes, raiz, caminho = '', privado = guardaFisicaDocumentos()) {
  const base = Object.hasOwn(raizes, raiz) ? raizes[raiz] : null;
  if (!base) throw new Recusa(400, 'raiz não permitida');
  if (typeof caminho !== 'string' || caminho.length > 1024 || caminho.includes('\0')) throw new Recusa(400, 'caminho inválido');
  const raizReal = tenta(() => fs.realpathSync(base), null);
  if (!raizReal) throw new Recusa(404, 'raiz não existe');
  if (privado(raizReal)) throw new Recusa(403, 'arquivo de segredo: não é lido pelo app');
  const pedido = path.resolve(raizReal, caminho.replace(/^\/+/, '')); // caminho absoluto do pedido é tratado como relativo à raiz
  const dentro = (p) => p === raizReal || p.startsWith(raizReal + path.sep);
  if (!dentro(pedido)) throw new Recusa(403, 'fora da raiz permitida');
  if (temSegredo(path.relative(raizReal, pedido))) throw new Recusa(403, 'arquivo de segredo: não é lido pelo app');
  const real = tenta(() => fs.realpathSync(pedido), null);
  if (!real) throw new Recusa(404, 'não encontrado');
  if (!dentro(real)) throw new Recusa(403, 'link aponta para fora da raiz permitida');
  if (privado(real) || temSegredo(path.relative(raizReal, real))) throw new Recusa(403, 'arquivo de segredo: não é lido pelo app');
  return { real, raizReal, relativo: path.relative(raizReal, real) };
}

export function listar(raizes, raiz, caminho = '') {
  const privado = guardaFisicaDocumentos();
  const { real, relativo } = resolver(raizes, raiz, caminho, privado);
  if (!fs.statSync(real).isDirectory()) throw new Recusa(400, 'não é pasta');
  const todas = fs.readdirSync(real, { withFileTypes: true }).filter((e) => e.name !== '.koema-lixeira'); // a lixeira do app não é item da lista (restaurar é pelo "Desfazer")
  const entradas = todas.slice(0, MAX_ENTRADAS).map((e) => {
    const st = tenta(() => fs.lstatSync(path.join(real, e.name)), null);
    return { nome: e.name, tipo: e.isSymbolicLink() ? 'link' : e.isDirectory() ? 'pasta' : e.isFile() ? 'arquivo' : 'outro',
      tamanho: st && e.isFile() ? st.size : null, modificado: st ? st.mtimeMs : null, bloqueado: eSegredo(e.name) || privado(path.join(real, e.name)) || undefined };
  }).sort((a, b) => (a.tipo === 'pasta' ? 0 : 1) - (b.tipo === 'pasta' ? 0 : 1) || a.nome.localeCompare(b.nome));
  return { raiz, caminho: relativo, absoluto: real, entradas, total: todas.length, cortado: todas.length > MAX_ENTRADAS };
}

// Onda 19b · prévia de imagem e PDF: os bytes, em base64, só para estes tipos (pela extensão) e até 8 MB. Mesma jaula e mesma recusa de segredo
// do `ler`. SVG fica de fora: é texto com script possível; abre como texto.
const TIPOS_BRUTOS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' };
export const MAX_BRUTO = 8 * 1024 * 1024;
export function lerBruto(raizes, raiz, caminho) {
  const { real, relativo } = resolver(raizes, raiz, caminho), tipo = TIPOS_BRUTOS[path.extname(real).slice(1).toLowerCase()];
  if (!tipo) throw new Recusa(415, 'prévia só de imagem (png, jpg, gif, webp) e PDF');
  const st = fs.statSync(real);
  if (!st.isFile()) throw new Recusa(400, 'não é arquivo');
  if (st.size > MAX_BRUTO) throw new Recusa(413, 'arquivo grande demais para a prévia (passa de 8 MB)');
  const fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try { return { raiz, caminho: relativo, tipo, tamanho: st.size, base64: fs.readFileSync(fd).toString('base64') }; } finally { fs.closeSync(fd); }
}

const binario = (buf) => buf.subarray(0, 8192).includes(0);
export function ler(raizes, raiz, caminho, { limite, limpa = limpaPadrao } = {}) {
  const { real, relativo } = resolver(raizes, raiz, caminho);
  const st = fs.statSync(real);
  if (!st.isFile()) throw new Recusa(400, 'não é arquivo');
  const n = Math.min(inteiro(limite, MAX_LER, 1, MAX_LER), st.size), buf = Buffer.alloc(n), fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try { fs.readSync(fd, buf, 0, n, 0); } finally { fs.closeSync(fd); }
  const base = { raiz, caminho: relativo, absoluto: real, tamanho: st.size, modificado: st.mtimeMs };
  if (binario(buf)) return { ...base, binario: true, texto: null }; // binário não é renderizado
  // Para a edição (F34, onda 2): sha256 do que está no disco (só com o arquivo inteiro lido) e se a máscara de segredo mexeu no texto.
  // Texto mascarado ou cortado não pode ser salvo de volta: gravaria a máscara, ou só o começo, por cima do arquivo.
  const cru = buf.toString('utf8'), texto = limpa(cru), cortado = st.size > n;
  return { ...base, binario: false, texto, cortado, mascarado: texto !== cru, sha256: cortado ? null : crypto.createHash('sha256').update(buf).digest('hex') };
}

// Busca por nome (e, se pedido, por conteúdo) com teto de visitas, de tempo e de resultados. Não segue link.
export function buscar(raizes, raiz, { q, conteudo = false, caminho = '', limite, limpa = limpaPadrao, maxVisitas = 20000, maxMs = 3000, guarda = () => false, maxBytes = 1024 * 1024 } = {}) {
  if (typeof q !== 'string' || q.trim().length < 2 || q.length > 100) throw new Recusa(400, 'busca precisa de 2 a 100 caracteres');
  const privado = guardaFisicaDocumentos();
  const { real: inicio, raizReal } = resolver(raizes, raiz, caminho, privado);
  const termo = q.trim().toLowerCase(), max = inteiro(limite, 50, 1, 200), t0 = Date.now(), achados = [];
  let visitas = 0, parou = null;
  const fila = [[inicio, 0]];
  while (fila.length && !parou) {
    const [dir, nivel] = fila.shift();
    for (const e of tenta(() => fs.readdirSync(dir, { withFileTypes: true }), [])) {
      if (++visitas > maxVisitas) { parou = 'teto de arquivos visitados'; break; }
      if (Date.now() - t0 > maxMs) { parou = 'teto de tempo'; break; }
      if (e.isSymbolicLink() || eSegredo(e.name) || PULA.has(e.name)) continue;
      const p = path.join(dir, e.name), rel = path.relative(raizReal, p);
      if (privado(p) || guarda(p)) continue;
      if (e.isDirectory()) { if (nivel < 12) fila.push([p, nivel + 1]); if (e.name.toLowerCase().includes(termo)) achados.push({ caminho: rel, tipo: 'pasta', por: 'nome' }); }
      else if (e.isFile()) {
        if (e.name.toLowerCase().includes(termo)) achados.push({ caminho: rel, tipo: 'arquivo', por: 'nome' });
        else if (conteudo) {
          const st = tenta(() => fs.statSync(p), null);
          if (!st || st.size > maxBytes || st.size === 0) continue;
          const buf = tenta(() => fs.readFileSync(p), null);
          if (!buf || binario(buf)) continue;
          const linhas = buf.toString('utf8').split('\n'), i = linhas.findIndex((l) => l.toLowerCase().includes(termo));
          if (i >= 0) achados.push({ caminho: rel, tipo: 'arquivo', por: 'conteúdo', linha: i + 1, trecho: limpa(linhas[i].trim().slice(0, 200)) });
        }
      }
      if (achados.length >= max) { parou = 'teto de resultados'; break; }
    }
  }
  return { raiz, q: termo, conteudo: Boolean(conteudo), resultados: achados.slice(0, max), visitados: visitas, parou };
}

export const raizes = (mapa) => Object.keys(mapa).map((nome) => ({ nome, existe: tenta(() => fs.statSync(mapa[nome]).isDirectory(), false) }));
