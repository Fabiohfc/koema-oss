import os from 'node:os';
import path from 'node:path';
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { carregarTs } from './_carregar_ts.mjs';

const appRequire = createRequire(new URL('../package.json', import.meta.url));
const odRequire = createRequire(
  (process.env.KOEMA_OD_SRC || path.join(os.homedir(), 'src/open-design')) + '/apps/web/tests/components/manual-edit-kind.test.ts',
);
const { JSDOM } = appRequire('jsdom'); // jsdom é dependência de teste do app (antes vinha do Open Design)
const { manualEditKindForElement } = await carregarTs(
  new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
);
const { manualEditKindForElement: manualEditKindDoModelo } = await carregarTs(
  new URL('../src/v2/criar/modelo.ts', import.meta.url),
);

function makeEl(html) {
  const dom = new JSDOM('<div id="wrapper"></div>');
  const wrapper = dom.window.document.querySelector('#wrapper');
  wrapper.innerHTML = html.trim();
  return wrapper.firstElementChild;
}

describe('OD130 · manualEditKindForElement', () => {
  test('treats a bare div holding only text as editable text (not a container)', () => {
    assert.equal(
      manualEditKindForElement(makeEl('<div>Sprint board</div>')),
      'text',
    );
  });

  test('treats a div with block-level children as a container', () => {
    assert.equal(
      manualEditKindForElement(makeEl('<div><p>one</p><p>two</p></div>')),
      'container',
    );
  });

  test('treats an element with inline child markup as a container, not text', () => {
    assert.equal(
      manualEditKindForElement(
        makeEl('<div>Hello <strong>world</strong></div>'),
      ),
      'container',
    );
    assert.equal(
      manualEditKindForElement(
        makeEl('<p>See <a href="#">link</a> now</p>'),
      ),
      'container',
    );
  });

  test('treats list items (text-only) as editable text', () => {
    assert.equal(manualEditKindForElement(makeEl('<li>Backlog item</li>')), 'text');
  });

  test('treats table cells (text-only) as editable text', () => {
    const dom = new JSDOM('<table><tbody><tr><td>3 pts</td></tr></tbody></table>');
    const cell = dom.window.document.querySelector('td');
    assert.equal(manualEditKindForElement(cell), 'text');
  });

  test('treats h4/h5/h6 headings as editable text', () => {
    assert.equal(manualEditKindForElement(makeEl('<h4>Sub heading</h4>')), 'text');
    assert.equal(manualEditKindForElement(makeEl('<h5>Section title</h5>')), 'text');
    assert.equal(manualEditKindForElement(makeEl('<h6>Fine print</h6>')), 'text');
  });

  test('keeps anchors as links and images as images', () => {
    assert.equal(manualEditKindForElement(makeEl('<a href="#">Go</a>')), 'link');
    assert.equal(
      manualEditKindForElement(makeEl('<img src="x.png" alt="x" />')),
      'image',
    );
  });

  test('treats an empty container as a container, not text', () => {
    assert.equal(manualEditKindForElement(makeEl('<div></div>')), 'container');
  });

  test('respects an explicit data-od-edit override', () => {
    assert.equal(
      manualEditKindForElement(
        makeEl('<div data-od-edit="container">Text</div>'),
      ),
      'container',
    );
  });

  test('applies explicit types before tag and text-leaf inference', () => {
    for (const [html, kind] of [
      ['<a data-od-edit="text">Link</a>', 'text'],
      ['<img data-od-edit="container" src="x.svg">', 'container'],
      ['<div data-od-edit="image">Text</div>', 'image'],
    ]) {
      const el = makeEl(html);
      assert.equal(manualEditKindForElement(el), kind);
      assert.equal(manualEditKindDoModelo(el), kind);
    }
  });

  test('classifies button text, empty spans, and spans with inline children', () => {
    assert.equal(manualEditKindForElement(makeEl('<button>Send</button>')), 'text');
    assert.equal(manualEditKindForElement(makeEl('<span></span>')), 'container');
    assert.equal(manualEditKindForElement(makeEl('<span>Hi <b>there</b></span>')), 'container');
  });

  test('the exported model equivalent follows the same text-leaf rule', () => {
    for (const [html, kind] of [
      ['<div>Title</div>', 'text'],
      ['<p><strong>Nested</strong> copy</p>', 'container'],
      ['<div></div>', 'container'],
    ]) {
      assert.equal(manualEditKindDoModelo(makeEl(html)), kind);
    }
  });
});
