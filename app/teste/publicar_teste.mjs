// Onda servidor 3 · o script de publicação leva TUDO o que a ponte importa. Só o modo `--lista` é rodado (deriva, monta o palco numa pasta
// temporária e sai): nada de produção é lido nem tocado. Rodar: node --test teste/publicar_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(RAIZ, 'troca', 'publicar_rodada10.sh'), VOLTAR = path.join(RAIZ, 'troca', 'voltar_rodada10.sh');
// Os scripts de publicar/voltar (troca/) são do dono, fora do repositório público: sem eles, estes testes ficam pulados.
const SEM_SCRIPTS = !(fs.existsSync(SCRIPT) && fs.existsSync(VOLTAR)) && 'faltam troca/publicar_rodada10.sh e troca/voltar_rodada10.sh (scripts locais do dono, não publicados)';
const lista = (script) => spawnSync('bash', [script, '--lista'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: os.tmpdir() } });
const RE_IMPORT = /(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g;
const relativos = (arq) => [...fs.readFileSync(arq, 'utf8').matchAll(RE_IMPORT)].map((m) => m[1]);

test('a lista do script cobre todos os imports da ponte, e o fecho das importações fica dentro dela', { skip: SEM_SCRIPTS }, () => {
  const r = lista(SCRIPT);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const doScript = new Set(r.stdout.trim().split('\n'));
  const servidor = path.join(RAIZ, 'servidor'), ponte = path.join(servidor, 'koema-ui.mjs');
  // conta própria do teste: caminha por todas as importações relativas a partir da ponte
  const vistos = new Set(), fila = [ponte];
  while (fila.length) { const a = fila.pop(); if (vistos.has(a)) continue; vistos.add(a);
    for (const rel of relativos(a)) { const alvo = path.resolve(path.dirname(a), rel); assert.ok(fs.existsSync(alvo), `${path.relative(RAIZ, a)} importa ${rel}, que não existe`); fila.push(alvo); } }
  const topo = new Set([...vistos].filter((a) => a !== ponte).map((a) => path.relative(servidor, a).split(path.sep)[0]));
  assert.ok(![...topo].includes('..'), 'nada importado fica fora de servidor/');
  for (const t of topo) assert.ok(doScript.has(t), `a ponte alcança servidor/${t} e o script não leva`);
  for (const t of ['forja', 'modulos', 'melhorias', 'fontes', 'personalizar', 'sala', 'harness']) assert.ok(doScript.has(t), `falta ${t}`);
  assert.ok(vistos.size > 60, `fecho pequeno demais para ser verdade (${vistos.size})`);
});

test('importação que falta faz o script parar', { skip: SEM_SCRIPTS }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'publicar-'));
  for (const d of ['troca', 'servidor/a']) fs.mkdirSync(path.join(tmp, d), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(tmp, 'troca', 'publicar_rodada10.sh')); fs.writeFileSync(path.join(tmp, 'package.json'), '{}');
  const ponte = path.join(tmp, 'servidor', 'koema-ui.mjs'), copia = path.join(tmp, 'troca', 'publicar_rodada10.sh');
  fs.writeFileSync(path.join(tmp, 'servidor/a/x.mjs'), "export const x = 1;\n");
  fs.writeFileSync(ponte, "import { x } from './a/x.mjs';\n");
  assert.deepEqual([lista(copia).status, lista(copia).stdout.trim()], [0, 'a']);
  fs.writeFileSync(ponte, "import { x } from './a/x.mjs';\nimport { y } from './sumiu/y.mjs';\n");
  assert.match(lista(copia).stdout, /importa servidor\/sumiu, que não existe/); assert.equal(lista(copia).status, 1);
  // falta de segundo nível: o que a ponte importa importa algo que não vai
  fs.writeFileSync(ponte, "import { x } from './a/x.mjs';\n"); fs.writeFileSync(path.join(tmp, 'servidor/a/x.mjs'), "import { z } from '../b/z.mjs';\nexport const x = z;\n");
  fs.mkdirSync(path.join(tmp, 'servidor/b')); fs.writeFileSync(path.join(tmp, 'servidor/b/z.mjs'), 'export const z = 1;\n');
  const r = lista(copia); assert.equal(r.status, 1); assert.match(r.stdout, /não se basta/);
  fs.writeFileSync(ponte, "const m = await import('./a/x.mjs');\n");
  assert.match(lista(copia).stdout, /import dinâmico/);
});

test('publicar e voltar são arquivos separados, e um não cita o outro', { skip: SEM_SCRIPTS }, () => {
  const p = fs.readFileSync(SCRIPT, 'utf8'), v = fs.readFileSync(VOLTAR, 'utf8');
  assert.ok(!/voltar/i.test(p), 'o script de publicar não cita o de voltar'); assert.ok(!/publicar_rodada10/.test(v), 'o de voltar não cita o de publicar');
  assert.match(p, /restart koema-ui\.service[\s\S]{0,80}restart koema-canvas\.service/, 'a janela reinicia junto com a ponte');
  assert.match(v, /restart koema-ui\.service[\s\S]{0,80}restart koema-canvas\.service/);
  // argumento desconhecido não publica
  const r = spawnSync('bash', [SCRIPT, '--voltar'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: os.tmpdir() } }); assert.equal(r.status, 2);
  // só --executar liga os efeitos; toda linha que altera a instalação passa por `roda`
  for (const l of p.split('\n')) if (/\$DESTINO/.test(l) && /\b(rsync|cp|rm|mv)\b/.test(l) && !/^\s*#/.test(l)) assert.match(l, /\broda (rsync|cp|mkdir)\b/, l);
  for (const l of p.split('\n')) if (/systemctl --user (restart|stop|start)/.test(l) && !/^\s*#/.test(l)) assert.match(l, /^\s*roda systemctl/, l);
});
