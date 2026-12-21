// 1.1.112 (19/12): a ponte empacotada caiu na partida com ERR_MODULE_NOT_FOUND '@babel/parser' — resources/servidor
// não leva node_modules. Todo import de pacote do servidor tem de ser nativo do Node ou ir pelo extraResources.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { builtinModules } from 'node:module';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const empacotados = new Set(JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8')).build.extraResources
  .map(e => e.to).filter(t => t?.startsWith('servidor/node_modules/')).map(t => t.slice('servidor/node_modules/'.length)));
const nativos = new Set(builtinModules);

function* fontes(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') yield* fontes(p); } else if (/\.(mjs|cjs|js)$/.test(e.name)) yield p;
  }
}

test('todo pacote importado pelo servidor é nativo do Node ou vai empacotado em resources/servidor/node_modules', () => {
  const faltam = [];
  for (const f of fontes(path.join(raiz, 'servidor'))) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm)) {
      const id = m[1] || m[2];
      if (id.startsWith('.') || id.startsWith('/') || id.startsWith('node:')) continue;
      const pkg = id.startsWith('@') ? id.split('/').slice(0, 2).join('/') : id.split('/')[0];
      if (!nativos.has(pkg) && pkg !== 'electron' && !empacotados.has(pkg)) faltam.push(`${path.relative(raiz, f)}: ${pkg}`);
    }
  }
  assert.deepEqual(faltam, []);
});
