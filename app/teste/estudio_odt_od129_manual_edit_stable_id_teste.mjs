import os from 'node:os';
import path from 'node:path';
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { carregarTs } from './_carregar_ts.mjs';

const appRequire = createRequire(new URL('../package.json', import.meta.url));
const odRequire = createRequire(
  (process.env.KOEMA_OD_SRC || path.join(os.homedir(), 'src/open-design')) + '/apps/web/tests/edit-mode/bridge.test.ts',
);
const { JSDOM } = appRequire('jsdom'); // jsdom é dependência de teste do app (antes vinha do Open Design)
const { manualEditDomPathForElement, manualEditStableIdForElement } =
  await carregarTs(new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url));

describe('OD129 · manualEditStableIdForElement', () => {
  test('prefers explicit data-od-id over generated ids', () => {
    const dom = new JSDOM('<main><h1 data-od-id="hero">Title</h1></main>');
    const target = dom.window.document.querySelector('h1');

    assert.equal(manualEditStableIdForElement(target), 'hero');
    assert.equal(target.getAttribute('data-od-runtime-id'), null);
  });

  test('generates stable DOM path ids for unannotated elements', () => {
    const dom = new JSDOM(
      '<main><section><p>First</p><p>Second</p></section></main>',
    );
    const target = dom.window.document.querySelectorAll('p')[1];

    assert.equal(manualEditDomPathForElement(target), 'path-0-0-1');
    assert.equal(manualEditStableIdForElement(target), 'path-0-0-1');
    assert.equal(manualEditStableIdForElement(target), 'path-0-0-1');
    assert.equal(target.getAttribute('data-od-runtime-id'), 'path-0-0-1');
  });
});
