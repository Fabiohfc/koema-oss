#!/usr/bin/env node
// Teste de fumaça multiplataforma (usado pela CI em Linux, macOS e Windows): `npm start` tem de servir a página da Koema
// com o token de sessão em até 120 s. Roda com uma casa (HOME/APPDATA) temporária, nunca com a sua.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-fumaca-')), porta = 3099, url = `http://127.0.0.1:${porta}/`;
const env = { ...process.env, HOME: casa, USERPROFILE: casa, APPDATA: path.join(casa, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(casa, 'AppData', 'Local'),
  XDG_DATA_HOME: '', XDG_CONFIG_HOME: '', KOEMA_SEM_NAVEGADOR: '1', KOEMA_UI_PORT: String(porta) };
const filho = spawn(process.execPath, [path.join(RAIZ, 'scripts', 'iniciar.mjs')], { cwd: RAIZ, env, stdio: ['ignore', 'pipe', 'pipe'] });
let saida = ''; for (const s of [filho.stdout, filho.stderr]) s.on('data', (d) => { saida += d; });
const fim = (codigo, msg) => { console[codigo ? 'error' : 'log'](msg); if (codigo) console.error(saida.slice(-4000)); filho.kill(); setTimeout(() => process.exit(codigo), 500); };
const inicio = Date.now();
(async function tenta() {
  try { const html = await (await fetch(url)).text(); if (/name="koema-token"/.test(html)) return fim(0, `fumaça ok em ${process.platform}: ${url} respondeu em ${Math.round((Date.now() - inicio) / 1000)} s`); } catch { /* subindo */ }
  if (filho.exitCode !== null) return fim(1, `o servidor saiu com código ${filho.exitCode}`);
  if (Date.now() - inicio > 120000) return fim(1, 'o servidor não respondeu em 120 s');
  setTimeout(tenta, 1000);
})();
