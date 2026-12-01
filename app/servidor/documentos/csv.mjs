// Contrato CSV v1 de Documentos. Apenas dados, não acessa arquivos ou executa campos.
export const TETO_CSV = 16 * 1024;
const enc = new TextEncoder(), bytes = s => enc.encode(s).byteLength;
const TITULO = 'Título';
function falha(codigo, linha = 1, coluna = 1) {
  const status = codigo === 'csv_limite' ? 413 : codigo === 'csv_formula' ? 422 : 400;
  throw Object.assign(new Error(codigo), { codigo, status, linha, coluna });
}
function literal(s, teto, l, c, vazio = true) {
  if (typeof s !== 'string' || (!vazio && !s.trim()) || bytes(s) > teto || /[\p{Cc}\u2028\u2029]/u.test(s)) falha('csv_formato', l, c);
  if (/^[\s\p{Cf}]*[=+@-]/u.test(s.normalize('NFKC'))) falha('csv_formula', l, c);
  return s;
}
function rotulo(s) {
  if (literal(s, 64, 1, 2, false).normalize('NFC').trim().toLowerCase() === 'título') falha('csv_formato', 1, 2);
  return s;
}
function dia(s, l) {
  if (s === '' || s === null) return null;
  if (typeof s !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(s)) falha('csv_formato', l, 2);
  const d = new Date(s + 'T00:00:00.000Z');
  if (!Number.isFinite(d.valueOf()) || d.toISOString().slice(0, 10) !== s) falha('csv_formato', l, 2);
  return s;
}
function registrosDe(s) {
  const registros = [];
  let i = 0, campos = [];
  for (;;) {
    const l = registros.length + 1, c = campos.length + 1;
    if (l > 65) falha('csv_limite', l, c);
    if (c > 2) falha('csv_formato', l, c);
    let v = '';
    if (s[i] === '"') {
      i++;
      let fechou = false;
      while (i < s.length) {
        const ch = s[i++];
        if (ch === '"') {
          if (s[i] === '"') { v += '"'; i++; continue; }
          fechou = true;
          break;
        }
        if (ch === '\r' || ch === '\n') falha('csv_formato', l, c);
        v += ch;
      }
      if (!fechou) falha('csv_formato', l, c);
    } else {
      while (i < s.length && s[i] !== ',' && s[i] !== '\r' && s[i] !== '\n') {
        if (s[i] === '"') falha('csv_formato', l, c);
        v += s[i++];
      }
    }
    campos.push(v);
    if (i === s.length) { registros.push(campos); return registros; }
    if (s[i] === ',') { i++; continue; }
    if (s[i] === '\r' && s[i + 1] === '\n') i += 2;
    else if (s[i] === '\n') i++;
    else falha('csv_formato', l, c);
    registros.push(campos);
    if (i === s.length) return registros;
    campos = [];
  }
}
export function tabelaDeCsv(dados) {
  if (!(dados instanceof Uint8Array)) falha('csv_formato');
  if (dados.byteLength > TETO_CSV) falha('csv_limite');
  let s;
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(dados); } catch { falha('csv_formato'); }
  if (!s) falha('csv_formato');
  const [cab, ...registros] = registrosDe(s);
  if (cab[0] !== TITULO) falha('csv_formato');
  const data = cab.length === 2 ? rotulo(cab[1]) : null;
  return { data, linhas: registros.map((r, i) => {
    const l = i + 2;
    if (r.length !== cab.length) falha('csv_formato', l);
    return { titulo: literal(r[0], 160, l, 1), data: data === null ? null : dia(r[1], l) };
  }) };
}
const campoCsv = s => s === '' || /[",]/.test(s) || s !== s.trim() ? '"' + s.replaceAll('"', '""') + '"' : s;
export function csvDaTabela(t) {
  if (t?.versao !== 1 || t.quadro !== undefined || !Array.isArray(t.linhas)) falha('csv_formato');
  if (t.linhas.length > 64) falha('csv_limite');
  const temData = t.data !== null;
  const linhas = [[TITULO, ...(temData ? [rotulo(t.data?.rotulo)] : [])]];
  for (const [i, r] of t.linhas.entries()) {
    const l = i + 2;
    if (!r || Object.hasOwn(r, 'estado') || (!temData && r.data !== null)) falha('csv_formato', l);
    linhas.push([literal(r.titulo, 160, l, 1), ...(temData ? [dia(r.data, l) ?? ''] : [])]);
  }
  const s = linhas.map(r => r.map(campoCsv).join(',')).join('\r\n') + '\r\n';
  if (bytes(s) > TETO_CSV) falha('csv_limite');
  return s;
}
