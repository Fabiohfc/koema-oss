#!/usr/bin/env node
// `npm start` em qualquer sistema (Linux, macOS, Windows): confere o Node, gera a interface web se ainda não existe,
// sobe o servidor local em 127.0.0.1 e abre o navegador. Sem dependência nova: só node:*.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN = process.platform === 'win32';
const maior = Number(process.versions.node.split('.')[0]);
if (maior < 22) { console.error(`A Koema precisa do Node.js 22 ou mais novo (este é ${process.versions.node}). Baixe em https://nodejs.org`); process.exit(1); }
if (!fs.existsSync(path.join(RAIZ, 'node_modules'))) { console.error('Falta instalar as dependências: rode "npm ci" nesta pasta antes.'); process.exit(1); }

const web = path.join(RAIZ, 'dist-web', 'index.html');
if (!fs.existsSync(web) || process.argv.includes('--rebuild')) {
  console.log('Gerando a interface (só na primeira vez)...');
  // shell no Windows: npm é npm.cmd, que o spawn não roda sem shell
  const r = spawnSync('npm', ['run', 'build:web'], { cwd: RAIZ, stdio: 'inherit', shell: WIN });
  if (r.status !== 0) { console.error('A interface não foi gerada (veja o erro acima).'); process.exit(r.status || 1); }
}

function abrir(endereco) {
  if (process.env.KOEMA_SEM_NAVEGADOR) return;
  const [cmd, args] = WIN ? ['cmd', ['/c', 'start', '', endereco]] : process.platform === 'darwin' ? ['open', [endereco]] : ['xdg-open', [endereco]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
const porta = Number(process.env.KOEMA_UI_PORT || 3030), url = `http://127.0.0.1:${porta}`;
// Já no ar (atalho clicado de novo): só abre o navegador, sem subir um segundo servidor na mesma porta.
const jaNoAr = await fetch(url).then((r) => r.ok, () => false);
if (jaNoAr) { abrir(url); process.exit(0); }
// KOEMA_UI_PORTATIL=1: `npm start` é o lançador explícito que a guarda de partida pede (servidor/plataforma/partida.mjs);
// os dados vão para a pasta de app do sistema (~/.local/share, ~/Library/Application Support ou %APPDATA%), nunca para o repositório.
const servidor = spawn(process.execPath, [path.join(RAIZ, 'servidor', 'koema-ui.mjs')], { cwd: RAIZ, stdio: 'inherit', env: { KOEMA_UI_PORTATIL: '1', ...process.env, KOEMA_UI_PORT: String(porta) } });
const abre = () => abrir(url);
// espera o servidor responder antes de abrir o navegador (até 30 s)
const inicio = Date.now();
const tenta = async () => {
  try { const r = await fetch(url); if (r.ok) { console.log(`\nKoema no ar: ${url}\n(Ctrl+C encerra)`); return abre(); } } catch { /* ainda subindo */ }
  if (Date.now() - inicio < 30000 && servidor.exitCode === null) setTimeout(tenta, 500);
};
setTimeout(tenta, 800);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { servidor.kill(); process.exit(0); });
servidor.on('exit', (c) => process.exit(c ?? 0));
