import os from 'node:os';
import path from 'node:path';
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { carregarTs } from './_carregar_ts.mjs';

const appRequire = createRequire(new URL('../package.json', import.meta.url));
const odRequire = createRequire(
  (process.env.KOEMA_OD_SRC || path.join(os.homedir(), 'src/open-design')) + '/apps/web/tests/runtime/comment-bridge.test.ts',
);
const { JSDOM } = appRequire('jsdom'); // jsdom é dependência de teste do app (antes vinha do Open Design)
const { injectCommentBridge, buildFileVersionPreviewSrcDoc } = await carregarTs(
  new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
);

const inspectMessages = [
  'od:inspect-set', 'od:inspect-reset', 'od:inspect-extract',
  'od:inspect-replay', 'od:inspect-overrides',
];
const commentMessages = [
  'od:comment-mode', 'od:comment-target', 'od:comment-targets',
  'od:comment-active-target-update', 'od:preview-scroll', 'od:pod-stroke',
];

function scriptFrom(html) {
  const script = html.match(
    /<script data-od-comment-bridge>([\s\S]*?)<\/script>/,
  )?.[1];
  assert.ok(script, 'script da ponte de comentários não encontrado');
  return script;
}

describe('OD132 · injectCommentBridge', () => {
  test('OD132 regressão · comentário no srcdoc composto não deixa o editor sobrescrever o alvo', () => {
    const dom = new JSDOM(buildFileVersionPreviewSrcDoc(
      '<!doctype html><html><body><h1 id="hero" data-od-id="hero">Hero</h1></body></html>',
    ), { runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const messages = [];
    Object.defineProperty(win, 'parent', {
      configurable: true,
      value: { postMessage: (message) => messages.push(message) },
    });
    for (const element of win.document.querySelectorAll('*')) {
      Object.defineProperty(element, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ x: 35, y: 48, width: 120, height: 30 }),
      });
    }
    for (const script of win.document.querySelectorAll('script')) {
      new win.Function(script.textContent).call(win);
    }
    win.dispatchEvent(new win.MessageEvent('message', {
      data: { type: 'od:comment-mode', enabled: true, mode: 'picker' },
    }));
    messages.length = 0;
    win.document.querySelector('#hero').dispatchEvent(
      new win.MouseEvent('click', { bubbles: true, cancelable: true }),
    );
    const payload = messages.find((message) => message?.type === 'od:comment-target');
    assert.equal(payload?.selector, '[data-od-id="hero"]');
    assert.equal(payload?.elementId, 'hero');
    assert.equal(payload?.label, 'h1');
    assert.equal(payload?.position.x, 35);
    assert.equal(payload?.position.y, 48);
    assert.equal(payload?.position.width, 120);
    assert.equal(payload?.position.height, 30);
    assert.equal(messages.some((message) => message?.type === 'od-edit-select'), false);
    win.dispatchEvent(new win.MessageEvent('message', {
      data: { type: 'od:comment-mode', enabled: false, mode: 'picker' },
    }));
    messages.length = 0;
    win.document.querySelector('#hero').dispatchEvent(
      new win.MouseEvent('click', { bubbles: true, cancelable: true }),
    );
    assert.equal(messages.some((message) => message?.type === 'od-edit-select'), true);
    dom.window.close();
  });

  test('comment-bridge.test.ts:14 — contém protocolo congelado sem as cinco capacidades inspect', () => {
    const bridge = injectCommentBridge('<main data-od-id="hero">Hero</main>', true);
    for (const type of commentMessages) assert.match(bridge, new RegExp(type));
    for (const type of inspectMessages) assert.doesNotMatch(bridge, new RegExp(type));
  });

  test('comment-bridge.test.ts:20 — prévia de arquivo mantém composição completa de edição e comentário', () => {
    const preview = buildFileVersionPreviewSrcDoc(
      '<main data-od-id="hero">Hero</main>',
    );
    assert.match(preview, /data-od-comment-bridge/);
    assert.match(preview, /data-od-edit-bridge/);
    assert.match(preview, /od-edit-select/);
  });

  test('comment-bridge.test.ts:26 — identidades anotadas fazem round-trip pelo seletor e alvos vazios são rejeitados', () => {
    const cases = [
      { attrs: 'data-od-id="hero" data-screen-label="Home"',
        elementId: 'hero', selector: '[data-od-id="hero"]' },
      { attrs: 'data-screen-label="Home"',
        elementId: 'Home', selector: '[data-screen-label="Home"]' },
      { attrs: 'data-od-id="" data-screen-label="Home"',
        elementId: 'Home', selector: '[data-screen-label="Home"]' },
      { attrs: 'data-od-id="say &quot;hi&quot;"',
        elementId: 'say "hi"', selector: '[data-od-id="say \\"hi\\""]' },
    ];

    for (const item of cases) {
      const dom = new JSDOM(
        `<!doctype html><div id="target" ${item.attrs}>Target</div>`,
        { runScripts: 'outside-only' },
      );
      const win = dom.window;
      const messages = [];
      Object.defineProperty(win, 'parent', {
        configurable: true,
        value: { postMessage: (message) => messages.push(message) },
      });
      const target = win.document.getElementById('target');
      Object.defineProperty(target, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ x: 0, y: 0, width: 10, height: 10 }),
      });
      new win.Function(scriptFrom(injectCommentBridge('<body></body>', true)))
        .call(win);
      messages.length = 0;
      target.dispatchEvent(new win.MouseEvent('click', {
        bubbles: true,
        cancelable: true,
      }));
      const payload = messages.find((message) => message?.type === 'od:comment-target');
      assert.equal(payload?.elementId, item.elementId);
      assert.equal(payload?.selector, item.selector);
      assert.equal(win.document.querySelector(payload.selector), target);
      dom.window.close();
    }

    const dom = new JSDOM(
      '<!doctype html><div id="target" data-od-id="" data-screen-label="">Target</div>',
      { runScripts: 'outside-only' },
    );
    const messages = [];
    Object.defineProperty(dom.window, 'parent', {
      configurable: true,
      value: { postMessage: (message) => messages.push(message) },
    });
    const target = dom.window.document.getElementById('target');
    Object.defineProperty(target, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ x: 0, y: 0, width: 10, height: 10 }),
    });
    new dom.window.Function(
      scriptFrom(injectCommentBridge('<body></body>', true)),
    ).call(dom.window);
    messages.length = 0;
    target.dispatchEvent(new dom.window.MouseEvent('click', {
      bubbles: true,
      cancelable: true,
    }));
    assert.deepEqual(
      messages.filter((message) => message?.type === 'od:comment-target'),
      [],
    );
    dom.window.close();
  });
});

// Ports of comment-identity.test.ts:7-97. Each source case runs with both the
// comment-only bridge and the complete file-version preview composition.
const identityUuid = '12345678-1234-4234-8234-123456789abc';
const identitySelector = `[data-od-comment-id="${identityUuid}"]`;

function identitySetup(html, complete = false) {
  const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const win = dom.window;
  const messages = [];
  win.requestAnimationFrame = (callback) => {
    callback(0);
    return 1;
  };
  Object.defineProperty(win, 'parent', {
    configurable: true,
    value: { postMessage: (message) => messages.push(message) },
  });
  for (const element of win.document.querySelectorAll('*')) {
    Object.defineProperty(element, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ x: 20, y: 40, width: 200, height: 40 }),
    });
    Object.defineProperty(element, 'scrollIntoView', {
      configurable: true,
      value: () => { element.__scrollCalls = (element.__scrollCalls || 0) + 1; },
    });
  }
  const injected = complete
    ? buildFileVersionPreviewSrcDoc('<body></body>')
    : injectCommentBridge('<body></body>', true);
  new win.Function(scriptFrom(injected)).call(win);
  win.dispatchEvent(new win.MessageEvent('message', {
    data: { type: 'od:comment-mode', enabled: true, mode: 'picker' },
  }));
  messages.length = 0;
  return { dom, win, messages };
}

for (const complete of [false, true]) {
  const composition = complete ? 'complete srcdoc' : 'comment-only srcdoc';

  test(`OD132 · comment-identity.test.ts:7-21 · ${composition} · identidade persistida prevalece ao ID da ferramenta`, () => {
    const { dom, win, messages } = identitySetup(
      `<body><h2 data-od-id="tool" data-od-comment-id="${identityUuid}">Target</h2></body>`,
      complete,
    );
    try {
      win.document.querySelector('h2').dispatchEvent(
        new win.MouseEvent('click', { bubbles: true, cancelable: true }),
      );
      const payload = messages.find((message) =>
        message?.type === 'od:comment-target');
      assert.equal(payload?.elementId, `cmt:${identityUuid}`);
      assert.equal(payload?.selector, identitySelector);
    } finally {
      dom.window.close();
    }
  });

  for (const kind of ['missing', 'duplicate-hidden', 'malformed', 'mismatch']) {
    test(`OD132 · comment-identity.test.ts:22-35 · ${composition} · localização estrita rejeita ${kind}`, () => {
      const attrs = kind === 'missing'
        ? ''
        : `data-od-comment-id="${identityUuid}"`;
      const duplicate = kind === 'duplicate-hidden'
        ? `<h2 hidden data-od-comment-id="${identityUuid}">Duplicate</h2>`
        : '';
      const { dom, win, messages } = identitySetup(
        `<body><h2 data-od-id="tool" ${attrs}>Target</h2>${duplicate}</body>`,
        complete,
      );
      try {
        const target = win.document.querySelector('h2');
        messages.length = 0;
        win.dispatchEvent(new win.MessageEvent('message', {
          data: {
            type: 'od:comment-active-target',
            elementId: kind === 'malformed' ? 'cmt:bad' : `cmt:${identityUuid}`,
            selector: kind === 'mismatch' ? '[data-od-id="tool"]' : identitySelector,
            locate: true,
            requestId: 'request-1',
          },
        }));
        assert.equal(target.__scrollCalls || 0, 0);
        assert.ok(messages.some((message) =>
          message?.type === 'od:comment-location-missing'
          && message.requestId === 'request-1'));
      } finally {
        dom.window.close();
      }
    });
  }

  test(`OD132 · comment-identity.test.ts:36-51 · ${composition} · identidade retida localiza até perda real`, () => {
    const { dom, win, messages } = identitySetup(
      `<body><h2 data-od-comment-id="${identityUuid}">Target</h2><p>Neighbor</p></body>`,
      complete,
    );
    try {
      const target = win.document.querySelector('h2');
      const requests = ['first', 'second'];
      for (const requestId of requests) {
        win.dispatchEvent(new win.MessageEvent('message', {
          data: {
            type: 'od:comment-active-target',
            elementId: `cmt:${identityUuid}`,
            selector: identitySelector,
            locate: true,
            requestId,
          },
        }));
        assert.ok(messages.some((message) =>
          message?.type === 'od:comment-active-target-update'
          && message.requestId === requestId
          && message.text === 'Target'
          && message.position.x === 20));
      }
      target.removeAttribute('data-od-comment-id');
      win.dispatchEvent(new win.MessageEvent('message', {
        data: {
          type: 'od:comment-active-target',
          elementId: `cmt:${identityUuid}`,
          selector: identitySelector,
          locate: true,
          requestId: 'lost',
        },
      }));
      assert.ok(messages.some((message) =>
        message?.type === 'od:comment-location-missing'
        && message.requestId === 'lost'));
    } finally {
      dom.window.close();
    }
  });

  for (const attribute of ['data-od-id', 'data-screen-label']) {
    test(`OD132 · comment-identity.test.ts:52-61 · ${composition} · valor legado citado em ${attribute}`, () => {
      const { dom, win, messages } = identitySetup(
        `<body><h2 ${attribute}="data-od-comment-id">Target</h2></body>`,
        complete,
      );
      try {
        win.dispatchEvent(new win.MessageEvent('message', {
          data: {
            type: 'od:comment-active-target',
            elementId: 'data-od-comment-id',
            selector: `[${attribute}="data-od-comment-id"]`,
            locate: true,
            requestId: 'legacy-word',
          },
        }));
        assert.ok(messages.some((message) =>
          message?.type === 'od:comment-active-target-update'
          && message.elementId === 'data-od-comment-id'));
      } finally {
        dom.window.close();
      }
    });
  }

  test(`OD132 · comment-identity.test.ts:62-72 · ${composition} · prefix UUID incorreto é rejeitado`, () => {
    const { dom, win, messages } = identitySetup(
      `<body><h2 data-od-comment-id="${identityUuid}">Target</h2></body>`,
      complete,
    );
    try {
      win.dispatchEvent(new win.MessageEvent('message', {
        data: {
          type: 'od:comment-active-target',
          elementId: `cmt:${identityUuid}`,
          selector: identitySelector,
          locate: true,
          requestId: 'healthy',
        },
      }));
      assert.equal(win.document.querySelector('h2').__scrollCalls, 1);
      win.dispatchEvent(new win.MessageEvent('message', {
        data: {
          type: 'od:comment-active-target', elementId: `bad:${identityUuid}`,
          selector: identitySelector, locate: true, requestId: 'wrong-prefix',
        },
      }));
      assert.ok(messages.some((message) =>
        message?.type === 'od:comment-location-missing'
        && message.requestId === 'wrong-prefix'));
    } finally {
      dom.window.close();
    }
  });

  test(`OD132 · comment-identity.test.ts:73-81 · ${composition} · descendente dinâmico não herda identidade`, () => {
    const { dom, win, messages } = identitySetup(
      `<body><h2 data-od-id="tool" data-od-comment-id="${identityUuid}"><span>Child</span></h2></body>`,
      complete,
    );
    try {
      win.document.querySelector('span').dispatchEvent(
        new win.MouseEvent('click', { bubbles: true, cancelable: true }),
      );
      const payload = messages.find((message) =>
        message?.type === 'od:comment-target');
      assert.ok(payload);
      assert.equal(payload.elementId.startsWith('cmt:'), false);
    } finally {
      dom.window.close();
    }
  });

  test(`OD132 · comment-identity.test.ts:82-91 · ${composition} · duplicata oculta é rejeitada antes do índice`, () => {
    const { dom, win, messages } = identitySetup(
      `<body><h2 data-od-id="tool" data-od-comment-id="${identityUuid}">Target</h2><h2 hidden data-od-comment-id="${identityUuid}">Duplicate</h2></body>`,
      complete,
    );
    try {
      win.document.querySelector('h2').dispatchEvent(
        new win.MouseEvent('click', { bubbles: true, cancelable: true }),
      );
      assert.equal(messages.filter((message) =>
        message?.type === 'od:comment-target'
        && message.elementId === `cmt:${identityUuid}`).length, 0);
    } finally {
      dom.window.close();
    }
  });
}

test('OD132 · clique como o OD: stopPropagation e payload plano (comment-bridge.ts:24)', () => {
  const bridge = injectCommentBridge('<body></body>', true);
  const script = scriptFrom(bridge);
  assert.doesNotMatch(script, /stopImmediatePropagation\(\)/);
  assert.doesNotMatch(script, /target\.target\s*=/);

  const { dom, win, messages } = identitySetup(
    '<body><h2 data-od-id="hero">Target</h2><p id="fora">x</p></body>',
  );
  try {
    let bodyListenerRan = false;
    let sameNodeListenerRan = false;
    win.document.body.addEventListener('click', () => {
      bodyListenerRan = true;
    });
    // comportamento do OD: stopPropagation não cala outro listener do mesmo document
    win.document.addEventListener('click', () => {
      sameNodeListenerRan = true;
    }, true);
    const target = win.document.querySelector('h2');
    target.dispatchEvent(new win.MouseEvent('click', {
      bubbles: true,
      cancelable: true,
    }));
    const payload = messages.find((message) =>
      message?.type === 'od:comment-target');
    assert.equal(bodyListenerRan, false);
    assert.equal(sameNodeListenerRan, true);
    assert.equal(payload?.elementId, 'hero');
    assert.equal(payload?.selector, '[data-od-id="hero"]');
    assert.equal(payload?.target, undefined);
  } finally {
    dom.window.close();
  }
});

test('OD132 · só a ponte OD posta alvo de comentário: o runtime antigo não tem clique de comentário', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url), 'utf8'));
  const i = src.indexOf('const legacyRuntime');
  const legacy = src.slice(i, src.indexOf('</script>', i));
  assert.ok(i > 0);
  assert.doesNotMatch(legacy, /od-comment-target/);
});
