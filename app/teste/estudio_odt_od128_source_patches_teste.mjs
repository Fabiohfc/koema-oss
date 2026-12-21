import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { carregarTs } from './_carregar_ts.mjs';

const appRequire = createRequire(new URL('../package.json', import.meta.url));
const odRequire = createRequire((process.env.KOEMA_OD_SRC || path.join(os.homedir(), 'src/open-design')) + '/apps/web/tests/edit-mode/source-patches.test.ts');
const { JSDOM } = appRequire('jsdom'); // jsdom é dependência de teste do app (antes vinha do Open Design)
const { applyManualEditPatch } = await carregarTs(
  new URL('../src/v2/criar/sourcePatches.ts', import.meta.url),
);

test('OD128 · texto altera somente o alvo identificado na fonte', () => {
  const dom = new JSDOM('');
  globalThis.DOMParser = dom.window.DOMParser;
  try {
    const source = '<!doctype html><html><body><h1>Original</h1><p>Intacto</p></body></html>';
    const result = applyManualEditPatch(source, {
      kind: 'set-text', id: 'path-0', value: 'Alterado',
    });
    assert.equal(result.ok, true);
    const saved = new JSDOM(result.source).window.document;
    assert.equal(saved.querySelector('h1')?.textContent, 'Alterado');
    assert.equal(saved.querySelector('p')?.textContent, 'Intacto');
    assert.doesNotMatch(result.source, /<script|data-od-/);
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    dom.window.close();
  }
});

test('OD128 · patches de estilo e atributos aplicam-se ao alvo estável', () => {
  const dom = new JSDOM('');
  globalThis.DOMParser = dom.window.DOMParser;
  try {
    const source = '<!doctype html><html><body><p data-od-id="t">Texto</p></body></html>';
    const styled = applyManualEditPatch(source, {
      kind: 'set-style', id: 't', styles: { color: 'red' },
    });
    const attributed = applyManualEditPatch(styled.source, {
      kind: 'set-attributes', id: 't', attributes: { 'aria-label': 'Rótulo' },
    });
    assert.equal(styled.ok, true);
    assert.equal(attributed.ok, true);
    assert.match(attributed.source, /color: red/);
    assert.match(attributed.source, /aria-label="Rótulo"/);
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    dom.window.close();
  }
});
