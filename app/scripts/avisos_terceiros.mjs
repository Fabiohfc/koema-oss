// Gera dist-renderer/AVISOS_TERCEIROS.txt: licença da Koema + nome, versão, licença e texto de cada dependência de produção.
// MIT/ISC/OFL exigem que o aviso viaje junto do código; o pacote não leva node_modules (o Vite embute tudo), então vai este arquivo.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESTINO = process.argv[2] ?? path.join(APP, 'dist-renderer', 'AVISOS_TERCEIROS.txt');

export function coletar(app = APP) {
  let saida;
  try { saida = execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable'], { cwd: app, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64e6 }); }
  catch (e) { saida = e.stdout ?? ''; } // npm ls sai != 0 com peer opcional ausente, mas a lista vem
  const vistos = new Map();
  for (const dir of saida.split(/\r?\n/).filter((d) => d && path.resolve(d) !== path.resolve(app))) {
    let pkg; try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { continue; }
    const chave = `${pkg.name}@${pkg.version}`;
    if (vistos.has(chave)) continue;
    const arq = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(f));
    const licenca = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? 'SEM CAMPO license';
    vistos.set(chave, { chave, licenca, texto: arq ? fs.readFileSync(path.join(dir, arq), 'utf8').trim() : null });
  }
  return [...vistos.values()].sort((a, b) => a.chave.localeCompare(b.chave));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const itens = coletar();
  const semTexto = itens.filter((i) => !i.texto);
  const blocos = [
    'Koema — avisos de terceiros',
    '',
    '== Koema ==',
    fs.readFileSync(path.join(APP, '..', 'LICENSE'), 'utf8').trim(),
    '',
    'Regras de design adaptadas de Open Design (Apache-2.0) e Refero (MIT): ver servidor/design/regras/NOTICE.md e os LICENSE-*.txt ao lado.',
    'Electron e Chromium: ver LICENSE.electron.txt e LICENSES.chromium.html na pasta do aplicativo.',
    ...itens.map((i) => `\n== ${i.chave} (${i.licenca}) ==\n${i.texto ?? `Sem arquivo de licença no pacote; licença declarada: ${i.licenca}.`}`),
  ];
  fs.mkdirSync(path.dirname(DESTINO), { recursive: true });
  fs.writeFileSync(DESTINO, blocos.join('\n') + '\n');
  console.log(`avisos: ${itens.length} pacotes, ${semTexto.length} sem arquivo de licença -> ${path.relative(APP, DESTINO)}`);
}
