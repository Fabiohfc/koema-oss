import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';

const appRequire = createRequire(new URL('../package.json', import.meta.url));
const Module = appRequire('node:module');
const odRequire = createRequire(
  (process.env.KOEMA_OD_SRC || path.join(os.homedir(), 'src/open-design')) + '/apps/web/tests/components/FileViewer.manual-edit.test.tsx',
);
const { JSDOM } = appRequire('jsdom'); // jsdom é dependência de teste do app (antes vinha do Open Design)
const sourceFile = new URL('../src/v2/criar/EstudioArtefato.tsx', import.meta.url);

function installTypeScriptRequire() {
  const compile = (module, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const output = ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
      fileName: filename,
    }).outputText;
    module._compile(output, filename);
  };
  Module._extensions['.ts'] = compile;
  Module._extensions['.tsx'] = compile;
}

test('OD128 · EstudioArtefato salva o commit de arraste como patch de estilo na fonte', async () => {
  installTypeScriptRequire();
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/',
    pretendToBeVisual: true,
  });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    fetch: globalThis.fetch,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: dom.window.navigator,
  });

  const React = appRequire('react');
  const { createRoot } = appRequire('react-dom/client');
  const { act } = React;
  const { default: EstudioArtefato } = appRequire(fileURLToPath(sourceFile));
  const original = '<!doctype html><html><body><main data-od-id="hero" style="color: red">Hero</main>' +
    '<aside data-od-id="side" style="opacity: 1">Side</aside>' +
    '<script id="app">window.original = true;</script></body></html>';
  let savedSource;
  globalThis.fetch = async () => new Response(original, {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  });
  const root = createRoot(document.getElementById('root'));
  try {
    await act(async () => {
      root.render(React.createElement(EstudioArtefato, {
        url: '/arquivo.html',
        arquivo: 'arquivo.html',
        onPreparePreview: async () => 'http://localhost/preview',
        onSave: async (html) => { savedSource = html; },
      }));
    });
    const frame = document.querySelector('iframe[title="Prévia arquivo.html"]');
    assert.ok(frame?.contentWindow);
    const previewDocument = frame.contentWindow.document;
    previewDocument.open();
    previewDocument.write(original.replace(
      '<main data-od-id="hero" style="color: red">',
      '<main data-od-id="hero" data-od-source-path="path-0-0" ' +
        'style="color: red; transform: translate(12px, 8px)">',
    ));
    previewDocument.close();

    await act(async () => {
      document.querySelector('button')?.dispatchEvent(new dom.window.MouseEvent('click', {
        bubbles: true,
      }));
    });
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.MessageEvent('message', {
        source: frame.contentWindow,
        data: {
          type: 'od-edit-drag-commit',
          id: 'hero',
          transform: 'translate(12px, 8px)',
        },
      }));
    });
    const saveButton = [...document.querySelectorAll('button')]
      .find((button) => button.textContent === 'Salvar versão');
    assert.equal(saveButton?.disabled, false, 'o commit deixa a fonte alterada e habilita salvar');
    await act(async () => {
      saveButton?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    });

    assert.equal(typeof savedSource, 'string');
    const before = new JSDOM(original).window.document;
    const after = new JSDOM(savedSource).window.document;
    assert.equal(after.querySelector('main')?.style.transform, 'translate(12px, 8px)');
    assert.equal(after.querySelector('main')?.style.color, 'red');
    assert.equal(after.querySelector('main')?.textContent, before.querySelector('main')?.textContent);
    assert.equal(after.querySelector('aside')?.outerHTML, before.querySelector('aside')?.outerHTML);
    assert.equal(after.querySelector('#app')?.outerHTML, before.querySelector('#app')?.outerHTML);
    assert.doesNotMatch(savedSource, /data-od-source-path|data-od-runtime-id/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.fetch = previous.fetch;
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous.IS_REACT_ACT_ENVIRONMENT;
    delete Module._extensions['.ts'];
    delete Module._extensions['.tsx'];
    if (previous.navigator) {
      Object.defineProperty(globalThis, 'navigator', previous.navigator);
    } else {
      delete globalThis.navigator;
    }
  }
});
