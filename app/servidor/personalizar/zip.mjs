// Onda servidor (item F) · leitor mínimo de .zip, só `node:`. Lê o diretório central e entrega cada entrada com nome, tamanho declarado,
// se é link simbólico e uma função `ler(teto)`. NADA é extraído para o disco aqui: quem chama confere nome e tamanho antes de ler.
// Fica de fora, com recusa: zip64, entrada cifrada e método que não seja "guardado" (0) ou "deflate" (8).
// shortcut: o CRC não é conferido (o que vale como identidade é o sha256 do conteúdo lido); conferir se o zip vier de canal sem integridade.
import zlib from 'node:zlib';

const FIM = 0x06054b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;
export class ZipInvalido extends Error {}
const ruim = (m) => { throw new ZipInvalido(m); };

export function lerZip(buf, { maxEntradas = 5000 } = {}) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) ruim('não é um arquivo zip');
  let i = buf.length - 22; const min = Math.max(0, buf.length - 22 - 65535);
  while (i >= min && buf.readUInt32LE(i) !== FIM) i--;
  if (i < min) ruim('não é um arquivo zip (fim do diretório não encontrado)');
  const total = buf.readUInt16LE(i + 10), pos = buf.readUInt32LE(i + 16);
  if (total === 0xffff || pos === 0xffffffff) ruim('zip64 não é aceito');
  if (total > maxEntradas) ruim(`zip com entradas demais (${total}; teto ${maxEntradas})`);
  const entradas = []; let p = pos;
  for (let n = 0; n < total; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CENTRAL) ruim('diretório do zip corrompido');
    const opcoes = buf.readUInt16LE(p + 8), metodo = buf.readUInt16LE(p + 10), comprimido = buf.readUInt32LE(p + 20), tamanho = buf.readUInt32LE(p + 24);
    const nNome = buf.readUInt16LE(p + 28), nExtra = buf.readUInt16LE(p + 30), nNota = buf.readUInt16LE(p + 32), modo = buf.readUInt32LE(p + 38) >>> 16, local = buf.readUInt32LE(p + 42);
    const nome = buf.toString('utf8', p + 46, p + 46 + nNome);
    entradas.push({ nome, tamanho, comprimido, tipoUnix: modo & 0o170000, pasta: nome.endsWith('/'), link: (modo & 0o170000) === 0o120000, cifrado: Boolean(opcoes & 1), metodo,
      // Lê o conteúdo com teto de bytes: o tamanho declarado pode mentir, então o teto vale na descompressão.
      ler(teto) {
        if (opcoes & 1) ruim('entrada cifrada não é aceita');
        if (tamanho > teto) ruim(`arquivo grande demais dentro do zip (${tamanho} bytes; teto ${teto})`);
        if (local + 30 > buf.length || buf.readUInt32LE(local) !== LOCAL) ruim('cabeçalho de arquivo do zip corrompido');
        const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28), dados = buf.subarray(ini, ini + comprimido);
        if (dados.length !== comprimido) ruim('zip truncado');
        if (metodo === 0) return Buffer.from(dados);
        if (metodo !== 8) ruim(`método de compressão ${metodo} não é aceito`);
        try { return zlib.inflateRawSync(dados, { maxOutputLength: teto }); } catch { return ruim('não consegui descomprimir (arquivo corrompido ou maior que o teto)'); }
      } });
    p += 46 + nNome + nExtra + nNota;
  }
  return entradas;
}
