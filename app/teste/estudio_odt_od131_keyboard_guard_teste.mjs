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
const { buildManualEditBridge, buildManualEditKeyboardGuard } = await carregarTs(
  new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
);

function makeDom() {
  const guardHtml = buildManualEditKeyboardGuard();
  return new JSDOM(
    `<!DOCTYPE html><html><body>${guardHtml}</body></html>`,
    { runScripts: 'dangerously', url: 'http://localhost' },
  );
}

describe('OD131 · buildManualEditKeyboardGuard', () => {
  test('injects the guard in head before authored scripts in the preview document', () => {
    const srcdoc = buildManualEditBridge(
      '<!doctype html><html><head><script>window.pageKeys = 0; '
      + 'document.addEventListener("keydown", () => window.pageKeys++);</script>'
      + '</head><body><p>Texto</p></body></html>',
    );
    assert.ok(srcdoc.indexOf('data-od-edit-keyboard-guard')
      < srcdoc.indexOf('window.pageKeys = 0'));
    assert.ok(srcdoc.indexOf('data-od-edit-keyboard-guard')
      < srcdoc.indexOf('data-od-edit-bridge'));
    const dom = new JSDOM(srcdoc, {
      runScripts: 'dangerously',
      url: 'http://localhost',
    });
    const editable = dom.window.document.querySelector('p');
    dom.window.__odEditGuard.editingEl = editable;
    editable.dispatchEvent(new dom.window.KeyboardEvent('keydown', {
      key: 'a', bubbles: true,
    }));
    assert.equal(dom.window.pageKeys, 0);
    dom.window.__odEditGuard.editingEl = null;
    editable.dispatchEvent(new dom.window.KeyboardEvent('keydown', {
      key: 'b', bubbles: true,
    }));
    assert.equal(dom.window.pageKeys, 1);
    dom.window.close();
  });

  test('passes the completing Enter to the page after the editable clears the guard', () => {
    const dom = makeDom();
    const editable = dom.window.document.createElement('p');
    dom.window.document.body.appendChild(editable);
    dom.window.__odEditGuard.editingEl = editable;
    let pageKeys = 0;
    dom.window.document.addEventListener('keydown', () => { pageKeys += 1; });
    editable.addEventListener('keydown', () => {
      dom.window.__odEditGuard.editingEl = null;
    });
    editable.dispatchEvent(new dom.window.KeyboardEvent('keydown', {
      key: 'Enter', bubbles: true,
    }));
    assert.equal(pageKeys, 1);
    dom.window.close();
  });

  test('removes a window keydown listener registered with its original callback', () => {
    const dom = makeDom();
    let calls = 0;
    const listener = () => { calls += 1; };

    dom.window.addEventListener('keydown', listener);
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'a' }));
    assert.equal(calls, 1);
    dom.window.removeEventListener('keydown', listener);
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'a' }));
    assert.equal(calls, 1);
    dom.window.close();
  });

  test('removes a document keydown listener registered with its original callback', () => {
    const dom = makeDom();
    let calls = 0;
    const listener = () => { calls += 1; };

    dom.window.document.addEventListener('keydown', listener);
    dom.window.document.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'a' }),
    );
    assert.equal(calls, 1);
    dom.window.document.removeEventListener('keydown', listener);
    dom.window.document.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'a' }),
    );
    assert.equal(calls, 1);
    dom.window.close();
  });

  test('treats duplicate callback and capture registrations as a no-op', () => {
    const dom = makeDom();
    let calls = 0;
    const listener = () => { calls += 1; };

    dom.window.addEventListener('keydown', listener, true);
    dom.window.addEventListener('keydown', listener, true);
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'a' }));
    assert.equal(calls, 1);
    dom.window.removeEventListener('keydown', listener, true);
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'a' }));
    assert.equal(calls, 1);
    dom.window.close();
  });

  test('matches the capture flag when removing a wrapped keydown listener', () => {
    const dom = makeDom();
    let bubbleCalls = 0;
    let captureCalls = 0;
    const bubbleListener = () => { bubbleCalls += 1; };
    const captureListener = () => { captureCalls += 1; };

    dom.window.addEventListener('keydown', bubbleListener, false);
    dom.window.addEventListener('keydown', captureListener, true);
    dom.window.removeEventListener('keydown', bubbleListener, false);
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'a' }));
    assert.equal(bubbleCalls, 0);
    assert.equal(captureCalls, 1);
    dom.window.close();
  });

  test('cleans up once listeners after firing so they can be registered again', () => {
    const dom = makeDom();
    let calls = 0;
    const listener = () => { calls += 1; };

    dom.window.addEventListener('keydown', listener, { once: true, capture: true });
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'a' }));
    assert.equal(calls, 1);
    dom.window.addEventListener('keydown', listener, { once: true, capture: true });
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'b' }));
    assert.equal(calls, 2);
    dom.window.close();
  });

  test('cleans up wrapped entries when an AbortSignal aborts', () => {
    const dom = makeDom();
    let calls = 0;
    const listener = () => { calls += 1; };
    const controller = new dom.window.AbortController();

    dom.window.addEventListener(
      'keydown', listener, { signal: controller.signal, capture: true },
    );
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'a' }));
    assert.equal(calls, 1);
    controller.abort();
    const controller2 = new dom.window.AbortController();
    dom.window.addEventListener(
      'keydown', listener, { signal: controller2.signal, capture: true },
    );
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'b' }));
    assert.equal(calls, 2);
    dom.window.close();
  });

  test('allows re-adding a once listener after the edit guard suppresses it', () => {
    const dom = makeDom();
    let calls = 0;
    const listener = () => { calls += 1; };
    const editable = dom.window.document.createElement('div');
    editable.setAttribute('data-od-editing', 'true');
    dom.window.document.body.appendChild(editable);
    dom.window.__odEditGuard.editingEl = editable;

    dom.window.addEventListener('keydown', listener, { once: true, capture: true });
    editable.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'a', bubbles: true }),
    );
    assert.equal(calls, 0);
    dom.window.__odEditGuard.editingEl = null;
    dom.window.addEventListener('keydown', listener, { once: true, capture: true });
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'b' }));
    assert.equal(calls, 1);
    dom.window.close();
  });

  test('does not keep a stale entry for an already-aborted signal', () => {
    const dom = makeDom();
    let calls = 0;
    const listener = () => { calls += 1; };
    const controller = new dom.window.AbortController();
    controller.abort();

    dom.window.addEventListener(
      'keydown', listener, { signal: controller.signal, capture: true },
    );
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'a' }));
    assert.equal(calls, 0);
    dom.window.addEventListener('keydown', listener, { capture: true });
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'b' }));
    assert.equal(calls, 1);
    dom.window.close();
  });
});
