import test from 'node:test';
import assert from 'node:assert/strict';
import { carregarTs } from './_carregar_ts.mjs';
import { chavePrevia, criarRotaArquivo } from '../servidor/estudio/estudio.mjs';

const bridge = await carregarTs(
    new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
);

test('OD127 · FileViewer reconhece decks estruturados e ignora protótipos', () => {
    const runtimeDeck = '<deck-stage><section data-screen-label="01 Cover">A</section>'
        + '<section data-screen-label="02 Next">B</section></deck-stage>';
    const legacyDeck = '<section class="slide" data-title="01 Cover">A</section>'
        + '<section class="slide" data-title="02 Next">B</section>';
    const prototype = '<main><h1 data-screen-label="Hero title">Prototype</h1></main>';

    assert.equal(bridge.fileVersionPreviewOptions('slides.html', runtimeDeck, '').deck, true);
    assert.equal(bridge.fileVersionPreviewOptions('slides.html', legacyDeck, '').deck, true);
    assert.equal(bridge.fileVersionPreviewOptions(
        'prototype.html', prototype, '',
    ).deck, false);
    assert.equal(bridge.fileVersionPreviewOptions(
        'page.html', '<!-- <deck-stage> --><p>Report</p>', '',
    ).deck, false);
});

test('OD127 · recursos relativos usam rota crua local do projeto e diretório', () => {
    const base = bridge.buildProjectAssetBaseHref(
        '/api/k/estudio/arquivo?projeto=proj%201&caminho=slides/index.html&k=abc%2F123',
        'slides/index.html',
    );
    assert.equal(
        base,
        '/api/k/estudio/arquivo/proj%201/slides/?k=abc%2F123',
    );
    assert.equal(
        bridge.buildProjectAssetBaseHref('/api/k/estudio/arquivo?caminho=x', 'x'),
        '',
    );
});

test('OD093 · export remove base temporário da prévia e preserva base do documento', () => {
    const html = '<html><head><base href="/api/k/estudio/arquivo/ensaio/" '
        + 'data-koema-preview-base><base href="assets/"></head><body>Feira sintética</body></html>';
    const exportavel = bridge.cleanManualEditDocument(html);

    assert.ok(!exportavel.includes('data-koema-preview-base'));
    assert.ok(exportavel.includes('<base href="assets/">'));
    assert.ok(exportavel.includes('Feira sintética'));
});

test('OD127 · srcDoc mantém base e isolamento; arquivo vazio não cria documento', () => {
    assert.equal(bridge.buildFileVersionPreviewSrcDoc(''), '');
    const srcDoc = bridge.buildFileVersionPreviewSrcDoc(
        '<!doctype html><html><head></head><body>ok</body></html>',
        {
            baseHref: '/api/k/estudio/arquivo/proj/slides/?k=secret',
            resourceOrigin: 'http://localhost:3030/path/ignored',
        },
    );
    assert.match(srcDoc, /data-koema-preview-base/);
    assert.match(srcDoc, /href="\/api\/k\/estudio\/arquivo\/proj\/slides\/\?k=secret"/);
    assert.match(srcDoc, /img-src http:\/\/localhost:3030 data: blob:/);
    assert.match(srcDoc, /font-src http:\/\/localhost:3030 data:/);
    assert.match(srcDoc, /base-uri http:\/\/localhost:3030/);
    assert.match(srcDoc, /data-koema-preview-focus-guard/);
});

test('OD127 · atalhos de deck ignoram modificadores e preservam comandos de navegação', () => {
    const shortcut = bridge.deckKeyboardShortcutForEvent;
    const resolve = bridge.resolveDeckKeyboardAction;
    assert.equal(shortcut({ key: 'ArrowRight' }), 'next');
    assert.equal(shortcut({ key: 'PageUp' }), 'prev');
    assert.equal(shortcut({ key: 'Home' }), 'first');
    assert.equal(shortcut({ key: 'End' }), 'last');
    assert.equal(shortcut({ key: 'r' }), 'reset');
    assert.equal(shortcut({ key: 'ArrowRight', ctrlKey: true }), null);
    assert.equal(shortcut({ key: 'x' }), null);
    assert.equal(resolve({ key: 'ArrowRight' }, {
        frameFocused: true,
        targetEditable: false,
        activeElementEditable: false,
    }), null);
    assert.equal(resolve({ key: 'ArrowRight' }, {
        frameFocused: false,
        targetEditable: true,
        activeElementEditable: false,
    }), null);
    assert.equal(resolve({ key: 'ArrowRight' }, {
        frameFocused: false,
        targetEditable: false,
        activeElementEditable: false,
    }), 'next');
});

test('OD127 · fallback de load só dispara após seis segundos e é cancelável', () => {
    let delay;
    let callback;
    let cancelId;
    let fired = 0;
    const timers = {
        setTimeout(fn, milliseconds) {
            callback = fn;
            delay = milliseconds;
            return 41;
        },
        clearTimeout(id) {
            cancelId = id;
        },
    };

    const cancel = bridge.schedulePreviewLoadFallback(() => { fired += 1; }, timers);
    assert.equal(delay, 6000);
    callback();
    assert.equal(fired, 1);
    cancel();
    assert.equal(cancelId, 41);
});

test('OD127 · rota base resolve assets no diretório do mesmo projeto', async () => {
    const token = 'sessao-segura';
    const project = 'projeto 1';
    let chamada;
    const atender = criarRotaArquivo({
        arquivo(id, caminho) {
            chamada = { id, caminho };
            return { mime: 'image/png', texto: 'bytes' };
        },
    }, { hosts: new Set(['localhost:3030']), token });
    const req = {
        url: `/api/k/estudio/arquivo/${encodeURIComponent(project)}/slides/assets/cover.png`
            + `?k=${encodeURIComponent(chavePrevia(token, project))}`,
        method: 'GET',
        headers: { host: 'localhost:3030', 'sec-fetch-site': 'same-origin' },
    };
    const res = {
        writeHead(status, headers) { this.status = status; this.headers = headers; },
        end(body) { this.body = body; },
    };

    assert.equal(await atender(req, res), true);
    assert.deepEqual(chamada, { id: project, caminho: 'slides/assets/cover.png' });
    assert.equal(res.status, 200);
    assert.equal(res.body, 'bytes');
});
