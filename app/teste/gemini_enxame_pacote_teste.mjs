import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { accessSync, constants, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

// proteger.mjs leva ~16 s isolado depois da onda 3 (OD080–OD136 + @babel/parser no pacote); 15 s estourava sob a suíte.
test('Gemini: servidor protegido reescreve o sibling e preserva wrapper executável ao lado', { timeout: 95000 }, (t) => {
  const app = path.join(import.meta.dirname, '..');
  const pasta = mkdtempSync(path.join(tmpdir(), 'enx-gem-pacote-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const destino = path.join(pasta, 'servidor');
  execFileSync(process.execPath, [path.join(app,'scripts/proteger.mjs'), destino, '--sem-camada2'], { cwd:app, timeout:90000, stdio:'pipe' });
  const rel = path.join('assinaturas','koema-gemini');
  const bin = path.join(destino, rel);
  accessSync(bin, constants.X_OK);
  assert.deepEqual(readFileSync(bin), readFileSync(path.join(app,'servidor',rel)));
  assert.ok(readFileSync(path.join(destino,'koema-ui.mjs'),'utf8').includes('assinaturas/enxame_lancadores.mjs'));
});
