// Onda 18i (P1-1a) · todo git do servidor passa por UMA função (servidor/git/git.mjs, ambiente travado). Este teste varre o código e
// falha se aparecer git rodado por fora: spawn/exec/execFile/roda com 'git', exec('git …') em texto de shell, ou simple-git.
// Rodar: node --test teste/git_porta_unica_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORTA = path.join('servidor', 'git', 'git.mjs');
const PROIBIDO = [
  /\b\w+\s*\(\s*['"`](?:[\w/.-]*\/)?git['"`]\s*,/, // qualquer chamada com 'git' (ou /usr/bin/git) como programa
  /\b(?:exec|execSync|spawn|spawnSync)\s*\(\s*['"`]\s*(?:[\w/.-]*\/)?git\s/, // texto de shell começando por git
  /simple-git/,
];
const pega = (linha) => PROIBIDO.some((re) => re.test(linha));

function arquivos(dir) {
  const fora = new Set(['node_modules', 'dist', 'dist-electron', 'dist-renderer', 'dist-web']);
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return fora.has(e.name) ? [] : arquivos(p);
    return /\.(mjs|cjs|js|ts)$/.test(e.name) ? [p] : [];
  });
}

test('o detector pega as formas proibidas (autoteste)', () => {
  for (const ruim of ["execFile('git', ['status'])", 'spawn("git", a)', "roda('git', ['log'])", "execSync('git status')", "import s from 'simple-git'", "x('/usr/bin/git', [])"]) assert.ok(pega(ruim), ruim);
  for (const ok of ["palavras.indexOf('git')", "{ nome: 'git', alvo: 'git' }", "gitTravado(caminho, ['status'])"]) assert.ok(!pega(ok), ok);
});

test('nenhum git fora de servidor/git/git.mjs', () => {
  const achados = [];
  for (const base of ['servidor', 'electron']) {
    for (const f of arquivos(path.join(RAIZ, base))) {
      const rel = path.relative(RAIZ, f);
      if (rel === PORTA) continue;
      fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (!/^\s*(\/\/|\*)/.test(l) && pega(l)) achados.push(`${rel}:${i + 1}: ${l.trim().slice(0, 120)}`); });
    }
  }
  assert.deepEqual(achados, [], `git rodado fora da porta única:\n${achados.join('\n')}`);
});
