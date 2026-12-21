import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { criarCatalogoDesignSystems } from '../servidor/estudio/sistemas/catalogo.mjs';

function criarRaiz() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'od078-catalogo-'));
}

function escreverSistema(root, id, design) {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'DESIGN.md'), design);
}

test('OD078 · lista sistemas bundled como publicados e não editáveis', () => {
  const root = criarRaiz();
  try {
    escreverSistema(root, 'acme', '# Acme\n\n> Category: Custom\n> Surface: web\n\nAcme brand.\n');
    const catalogo = criarCatalogoDesignSystems({ fabrica: root, raiz: path.join(root, 'user') });
    assert.deepEqual(catalogo.listar(), [{
      id: 'acme',
      nome: 'Acme',
      categoria: 'Custom',
      resumo: 'Acme brand.',
      swatches: [],
      origem: 'fabrica',
    }]);
    assert.equal(catalogo.pegar('acme').disponivel, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD078 · lista DESIGN.md com marcadores patológicos sem backtracking catastrófico', () => {
  const root = criarRaiz();
  try {
    escreverSistema(root, 'acme', `# Acme\n\n${'*'.repeat(24000)}\n`);
    const catalogo = criarCatalogoDesignSystems({ fabrica: root, raiz: path.join(root, 'user') });
    const start = performance.now();
    const systems = catalogo.listar();
    const elapsedMs = performance.now() - start;
    assert.ok(systems.some((system) => system.id === 'acme'));
    assert.ok(elapsedMs < 1000, `listagem levou ${elapsedMs}ms`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
