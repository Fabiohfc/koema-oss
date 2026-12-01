import { recusa, limpa } from '../onda2/comum.mjs';
import { LIMITES_PACOTE as L } from './pacotes.mjs';

// ZIP guardado com CRC32. Entrada positiva, sem percorrer disco ou incluir metadados da máquina.
const crc32 = (b) => { let c = 0xffffffff; for (const v of b) { c ^= v; for (let n = 0; n < 8; n++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0); } return (c ^ 0xffffffff) >>> 0; };
export function criarZipTexto(entradas) {
  if (entradas.length > L.entradas) recusa(413, 'O pacote tem itens demais.');
  const locais = [], centrais = []; let pos = 0, total = 0;
  for (const e of entradas) {
    if (!/^(?:\.claude-plugin\/plugin\.json|skills\/[a-z][a-z0-9-]{1,31}\/SKILL\.md|(?:commands|agents)\/[a-z][a-z0-9-]{1,31}\.md|mods\/[a-z][a-z0-9-]{1,31}\/mod\.json|mod\.json)$/.test(e.nome)) recusa(422, 'Arquivo fora da lista permitida para exportação.');
    if (typeof e.texto !== 'string' || limpa(e.texto) !== e.texto || /(?:^|[\s"'=:(])(?:\/(?:[^/\s"']+\/)+[^\s"']*|[A-Za-z]:[\\/]|~[\\/]|\\\\)/m.test(e.texto)) recusa(422, `O item ${e.nome} contém possível segredo ou caminho da máquina. Remova antes de exportar.`);
    const nome = Buffer.from(e.nome), b = Buffer.from(e.texto), crc = crc32(b);
    if (b.length > L.arquivo || (total += b.length) > L.total) recusa(413, 'O pacote excede o limite de tamanho.');
    const l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50); l.writeUInt16LE(20, 4); l.writeUInt32LE(crc, 14); l.writeUInt32LE(b.length, 18); l.writeUInt32LE(b.length, 22); l.writeUInt16LE(nome.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(0x0314, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(b.length, 20); c.writeUInt32LE(b.length, 24); c.writeUInt16LE(nome.length, 28); c.writeUInt32LE((0o100600 << 16) >>> 0, 38); c.writeUInt32LE(pos, 42);
    locais.push(l, nome, b); centrais.push(c, nome); pos += l.length + nome.length + b.length;
  }
  const central = Buffer.concat(centrais), fim = Buffer.alloc(22); fim.writeUInt32LE(0x06054b50); fim.writeUInt16LE(entradas.length, 8); fim.writeUInt16LE(entradas.length, 10); fim.writeUInt32LE(central.length, 12); fim.writeUInt32LE(pos, 16);
  const b = Buffer.concat([...locais, central, fim]); if (b.length > L.zip) recusa(413, 'O ZIP excede 2 MiB.'); return b;
}
