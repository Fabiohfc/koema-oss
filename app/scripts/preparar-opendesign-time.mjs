import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const valor = nome => { const indice = args.indexOf(nome); return indice >= 0 ? path.resolve(args[indice + 1]) : null; };
const instalador = valor('--installer'), web = valor('--web'), licenca = valor('--license');
const saida = path.resolve('build/opendesign-win');
if (!instalador || !web || !licenca) throw new Error('Informe --installer, --web e --license do OpenDesign 0.27.2.');
const esperado = 'b2e742ac802cee9a04f4577cb4756e22e7c06fe5c6959ed2373167edaaa5176b';
const digest = crypto.createHash('sha256');
for await (const parte of fs.createReadStream(instalador)) digest.update(parte);
if (digest.digest('hex') !== esperado) throw new Error('O instalador OpenDesign não corresponde ao artefato oficial fixado.');
if (!fs.existsSync(path.join(web, 'index.html'))) throw new Error('Falta a exportação estática da interface original.');
const extracao = fs.mkdtempSync(path.resolve('build/od-payload-'));
function extrair(arquivo, destino, filtros = []) {
    const resultado = spawnSync(process.env.SEVEN_ZIP || '/usr/bin/7z', ['x', '-y', arquivo, `-o${destino}`, ...filtros], { stdio: 'pipe' });
    if (resultado.status !== 0) throw new Error(`Não foi possível extrair o pacote oficial: ${String(resultado.stderr).slice(-1000)}`);
}
try {
    extrair(instalador, extracao, ['$PLUGINSDIR/payload-base.7z', '$PLUGINSDIR/payload-overlay.7z']);
    fs.mkdirSync(saida, { recursive: true });
    extrair(path.join(extracao, '$PLUGINSDIR/payload-base.7z'), saida);
    extrair(path.join(extracao, '$PLUGINSDIR/payload-overlay.7z'), saida);
    fs.copyFileSync(path.join(saida, 'Open Design.exe'), path.join(saida, 'koema-agent.exe'));
    fs.rmSync(path.join(saida, 'resources/open-design-web-standalone'), { recursive: true, force: true });
    fs.mkdirSync(path.join(saida, 'resources/app/prebundled/apps/web'), { recursive: true });
    fs.cpSync(web, path.join(saida, 'resources/app/prebundled/apps/web/out'), { recursive: true });
    fs.copyFileSync(licenca, path.join(saida, 'LICENSE-OpenDesign.txt'));
    fs.writeFileSync(path.join(saida, 'KOEMA-INTEGRACAO.json'), JSON.stringify({
        origem: 'nexu-io/open-design', versao: '0.27.2', instaladorSha256: esperado,
        funcionamento: 'Daemon CLI oficial, sem modificar seus arquivos; interface original em exportação estática.',
    }, null, 2));
    console.log(JSON.stringify({ saida, versao: '0.27.2', instaladorSha256: esperado }));
} finally { fs.rmSync(extracao, { recursive: true, force: true }); }
