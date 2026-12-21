import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { carregarTs } from './_carregar_ts.mjs';

const appRequire = createRequire(new URL('../package.json', import.meta.url));
const odRequire = createRequire((process.env.KOEMA_OD_SRC || path.join(os.homedir(), 'src/open-design')) + '/apps/web/tests/runtime/srcdoc.test.ts');
const { JSDOM } = appRequire('jsdom'); // jsdom é dependência de teste do app (antes vinha do Open Design)
const { buildManualEditBridge, cleanManualEditDocument } = await carregarTs(
  new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
);

test('OD128 · buildManualEditBridge anota alvos antes dos scripts de runtime', () => {
  const dom = new JSDOM('');
  globalThis.DOMParser = dom.window.DOMParser;
  try {
    const srcdoc = buildManualEditBridge(
      '<main><h1>Title</h1><script>document.body.prepend(document.createElement("h1"))</script></main>',
    );
    assert.match(srcdoc, /<main data-od-id="path-0" data-od-source-path="path-0">/);
    assert.match(srcdoc, /<h1 data-od-id="path-0-0" data-od-source-path="path-0-0">Title/);
    assert.ok(srcdoc.indexOf('data-od-source-path="path-0-0"') < srcdoc.indexOf('document.body.prepend'));
    assert.doesNotMatch(srcdoc, /<script[^>]*data-od-source-path=/);
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    dom.window.close();
  }
});

test('OD128 · caminho de fonte preexistente é preservado e removido ao salvar', () => {
  const dom = new JSDOM('');
  globalThis.DOMParser = dom.window.DOMParser;
  try {
    const srcdoc = buildManualEditBridge(
      '<main data-od-id="declared"><p data-od-source-path="path-7">Text</p></main>',
    );
    assert.match(srcdoc, /data-od-id="declared"/);
    assert.equal((srcdoc.match(/data-od-source-path="path-7"/g) || []).length, 1);
    const saved = cleanManualEditDocument(srcdoc);
    assert.doesNotMatch(saved, /data-od-source-path/);
    assert.doesNotMatch(saved, /data-od-id="path-[^"]*"/);
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    dom.window.close();
  }
});

test('OD128 · patch de estilo resolve o elemento pelo data-od-source-path', () => {
  const dom = new JSDOM('');
  globalThis.DOMParser = dom.window.DOMParser;
  try {
    const srcdoc = buildManualEditBridge(
      '<main><h1 data-od-source-path="source-key">Title</h1></main>',
    );
    const preview = new JSDOM(srcdoc, {
      runScripts: 'dangerously',
      url: 'http://localhost',
    });
    preview.window.dispatchEvent(new preview.window.MessageEvent('message', {
      data: {
        type: 'od-edit-preview-style',
        id: 'source-key',
        styles: { color: 'rgb(255, 0, 0)' },
        version: 1,
      },
    }));
    assert.equal(
      preview.window.document.querySelector('[data-od-source-path="source-key"]').style.color,
      'rgb(255, 0, 0)',
    );
    preview.window.close();
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    dom.window.close();
  }
});
