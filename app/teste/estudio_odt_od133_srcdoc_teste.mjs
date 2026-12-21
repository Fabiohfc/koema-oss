import os from 'node:os';
import path from 'node:path';
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { carregarTs } from './_carregar_ts.mjs';

const appRequire = createRequire(new URL('../package.json', import.meta.url));
const odRequire = createRequire(
    (process.env.KOEMA_OD_SRC || path.join(os.homedir(), 'src/open-design')) + '/apps/web/tests/runtime/srcdoc.test.ts',
);
const { JSDOM } = appRequire('jsdom'); // jsdom é dependência de teste do app (antes vinha do Open Design)

const ponte = await carregarTs(
    new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
);

describe('OD133 · runtime/srcdoc compõe sandbox e bridges na prévia', () => {
    test('normaliza fragmento em documento antes de instalar as bridges', () => {
        const srcDoc = ponte.buildFileVersionPreviewSrcDoc('<main>Preview</main>');

        assert.match(srcDoc, /^<!doctype html><html><head>/i);
        assert.match(srcDoc, /<body><main>Preview<\/main>/i);
        assert.match(srcDoc, /data-od-comment-bridge/);
        assert.match(srcDoc, /data-od-edit-bridge/);
        assert.match(srcDoc, /data-koema-preview-focus-guard/);
    });

    test('mantém documento completo e não cria uma segunda estrutura HTML', () => {
        const html = '<!doctype html><html><head><title>Preview</title></head>'
            + '<body><main>Conteúdo</main></body></html>';
        const srcDoc = ponte.buildFileVersionPreviewSrcDoc(html);

        assert.equal((srcDoc.match(/<html\b/gi) || []).length, 1);
        assert.equal((srcDoc.match(/<body\b/gi) || []).length, 1);
        assert.match(srcDoc, /<title>Preview<\/title>/);
        assert.match(srcDoc, /<main>Conteúdo<\/main>/);
    });

    test('preserva base authored sem sobrescrever a navegação do artefato', () => {
        const authored = '<base href="https://cdn.example/assets/">';
        const html = `<!doctype html><html><head>${authored}</head><body></body></html>`;
        const srcDoc = ponte.buildFileVersionPreviewSrcDoc(html, {
            baseHref: '/api/projects/project-1/preview/scope-1/',
        });

        assert.match(srcDoc, /<base href="https:\/\/cdn\.example\/assets\/">/);
        assert.doesNotMatch(srcDoc, /scope-1/);
        assert.equal((srcDoc.match(/<base\b/gi) || []).length, 1);
    });

    test('preserves an artifact-authored base instead of overriding its navigation semantics', () => {
        const authored = '<base href="https://cdn.example/assets/">';
        const doc = ponte.buildFileVersionPreviewSrcDoc(
            `<!doctype html><html><head>${authored}</head><body></body></html>`,
            { baseHref: '/api/projects/project-1/preview/scope-1/' },
        );
        const dom = new JSDOM(doc, {
            url: 'http://open-design.local/',
            runScripts: 'dangerously',
        });
        dom.window.dispatchEvent(new dom.window.MessageEvent('message', {
            source: dom.window.parent,
            data: {
                type: 'od:preview-base-update',
                href: '/api/projects/project-1/preview/scope-2/',
            },
        }));

        assert.ok(doc.includes(authored));
        assert.equal(dom.window.document.querySelectorAll('base').length, 1);
        assert.equal(
            dom.window.document.querySelector('base')?.getAttribute('href'),
            'https://cdn.example/assets/',
        );
        dom.window.close();
    });

    test('updates an injected preview base in place without navigating the document', () => {
        const doc = ponte.buildFileVersionPreviewSrcDoc(
            '<!doctype html><html><head></head><body><main>Preview</main></body></html>',
            { baseHref: 'http://127.0.0.1:3030/preview/scope-1/' },
        );
        const dom = new JSDOM(doc, {
            url: 'http://open-design.local/',
            runScripts: 'dangerously',
        });
        const before = dom.window.document.documentElement;

        dom.window.dispatchEvent(new dom.window.MessageEvent('message', {
            source: dom.window.parent,
            data: {
                type: 'od:preview-base-update',
                href: 'http://127.0.0.1:3030/preview/scope-2/',
            },
        }));

        assert.equal(dom.window.document.documentElement, before);
        assert.equal(
            dom.window.document.querySelector('base')?.getAttribute('href'),
            'http://127.0.0.1:3030/preview/scope-2/',
        );
        dom.window.close();
    });

    test('keeps relative assets resolvable when srcDoc is transported through a Blob URL', () => {
        const doc = ponte.buildFileVersionPreviewSrcDoc(
            '<!doctype html><html><head></head><body><img src="./asset.png"></body></html>',
            { baseHref: 'http://127.0.0.1:3030/api/projects/p1/raw/pages/' },
        );
        const dom = new JSDOM(doc, { url: 'blob:http://open-design.local/preview' });

        assert.equal(
            dom.window.document.baseURI,
            'http://127.0.0.1:3030/api/projects/p1/raw/pages/',
        );
        assert.equal(
            new URL('./asset.png', dom.window.document.baseURI).href,
            'http://127.0.0.1:3030/api/projects/p1/raw/pages/asset.png',
        );
        dom.window.close();
    });

    test('aplica CSP isolada e permite recursos somente da origem local validada', () => {
        const srcDoc = ponte.buildFileVersionPreviewSrcDoc('<main>Preview</main>', {
            resourceOrigin: 'http://localhost:3030/path/ignored',
        });
        const component = fs.readFileSync(
            new URL('../src/v2/criar/EstudioArtefato.tsx', import.meta.url),
            'utf8',
        );

        assert.match(component, /sandbox="allow-scripts"/);
        assert.match(srcDoc, /default-src 'none'/);
        assert.match(srcDoc, /connect-src 'none'/);
        assert.match(srcDoc, /img-src http:\/\/localhost:3030 data: blob:/);
        assert.doesNotMatch(srcDoc, /path\/ignored/);
    });

    test('não produz documento quando o artefato ainda está vazio', () => {
        assert.equal(ponte.buildFileVersionPreviewSrcDoc(''), '');
        assert.equal(ponte.buildFileVersionPreviewSrcDoc(null), '');
    });
});
