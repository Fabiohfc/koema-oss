// Confere, sem gravar nada, que o app.asar é legível e aponta para a ponte certa. Uso: node confere_asar.cjs <app.asar>
// Um asar desalinhado devolve lixo no lugar do package.json e o Electron sai com código 1 sem mensagem.
const path = require('node:path');
const asar = require(path.join(__dirname, '..', 'node_modules', '@electron', 'asar'));
const arq = path.resolve(process.argv[2] || '');
try {
  const pkg = JSON.parse(asar.extractFile(arq, 'package.json').toString('utf8'));
  const main = asar.extractFile(arq, pkg.main).toString('utf8');
  if (pkg.main !== 'dist-electron/main.js') throw new Error(`entrada inesperada: ${pkg.main}`);
  if (!main.includes('http://127.0.0.1:3030')) throw new Error('o processo principal não aponta para 127.0.0.1:3030');
  // onda 18d (P3-18): só o app entra no pacote. Backup, rodada antiga, log e registro de escritas = falha (2,9 GB com 35 mil arquivos antes)
  const lista = asar.listPackage(arq), proibido = /(^|\/)antes_|onda1|\.log$|escritas\.jsonl|harness\.antes/;
  const ruins = lista.filter((f) => proibido.test(f));
  if (ruins.length) throw new Error(`${ruins.length} arquivos que não são do app dentro do pacote, ex.: ${ruins.slice(0, 5).join(', ')}`);
  // node_modules = dependências de produção que o electron-builder põe sozinho (package.json "dependencies")
  const fora = lista.filter((f) => !/^\/(dist-electron|dist-renderer|node_modules)(\/|$)|^\/package\.json$/.test(f));
  if (fora.length) throw new Error(`arquivo fora da lista do app: ${fora.slice(0, 5).join(', ')}`);
  console.log(`ok: ${path.basename(arq)} legível, entrada ${pkg.main}, janela carrega 127.0.0.1:3030, ${lista.length} entradas, nenhuma fora do app`);
} catch (e) {
  console.error(`app.asar com problema (${e.message}). Refaça o pacote com ./empacotar.sh antes de trocar.`);
  process.exit(1);
}
