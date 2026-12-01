import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import * as asar from '@electron/asar';
import { getCurrentFuseWire } from '@electron/fuses';

const base = path.resolve(process.argv[2] || '');
if (!process.argv[2]) throw new Error('Informe a pasta de saída do instalador.');
const resources = path.join(base, 'win-unpacked/resources');
const archive = path.join(resources, 'app.asar');
const metadata = JSON.parse(asar.extractFile(archive, 'package.json'));
assert.equal(metadata.version, '1.1.0');
const manifest = JSON.parse(asar.extractFile(archive, 'dist-electron/integridade.json'));
const sha = async arquivo => {
  const hash = crypto.createHash('sha256');
  for await (const trecho of fs.createReadStream(arquivo)) hash.update(trecho);
  return hash.digest('hex');
};
for (const [arquivo, digest] of Object.entries(manifest.arquivos)) assert.equal(await sha(path.join(resources, 'servidor', arquivo)), digest, arquivo);
const entradas = asar.listPackage(archive);
assert.ok(entradas.every(entrada => /^[/\\](?:package\.json|dist-electron(?:[/\\](?:main\.js|preload\.js|integridade\.json))?)$/.test(entrada)));
const arquivosServidor = fs.readdirSync(path.join(resources, 'servidor'), { recursive: true }).map(String);
assert.ok(!arquivosServidor.some(arquivo => /(?:^|[\\/])(?:auth\.json|\.credentials\.json|\.env)|\.jsonl$|importacoes_memoria\.json$/.test(arquivo)));
const vendor = path.join(resources, 'opendesign-win');
assert.equal(await sha(path.join(vendor, 'Open Design.exe')), await sha(path.join(vendor, 'koema-agent.exe')));
assert.ok(fs.existsSync(path.join(vendor, 'resources/app/prebundled/apps/web/out/index.html')));
assert.ok(!fs.existsSync(path.join(vendor, 'resources/open-design-web-standalone')));
const fuses = await getCurrentFuseWire(path.join(base, 'win-unpacked/koema-canvas.exe'));
for (const indice of [0, 2, 3]) assert.equal(fuses[indice], 48);
assert.equal(fuses[5], 49);
const exe = path.join(base, 'Koema-1.1.0-x64.exe');
const header = Buffer.alloc(4096), fd = fs.openSync(exe, 'r');
fs.readSync(fd, header); fs.closeSync(fd);
const pe = header.readUInt32LE(0x3c), optional = pe + 24, magic = header.readUInt16LE(optional);
const certificate = optional + (magic === 0x20b ? 112 : 96) + 4 * 8;
const resultado = {
  versao: metadata.version, arquivo: exe, bytes: fs.statSync(exe).size, sha256: await sha(exe),
  codigoProtegido: Object.keys(manifest.arquivos).length, fuses,
  assinaturaEmbutida: header.readUInt32LE(certificate + 4) > 0,
  opendesign: '0.27.2', agenteExecutavelIdenticoAoOriginal: true,
  arquivosServidor: arquivosServidor.length, entradasAsar: entradas.length,
};
fs.writeFileSync(path.join(base, '..', 'auditoria-pacote-final.json'), JSON.stringify(resultado, null, 2));
console.log(JSON.stringify(resultado));
