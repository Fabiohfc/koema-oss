import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bundleStandaloneHtml } from '../servidor/estudio/artefatos/standalone.mjs';

function reader(files) {
    return (name) => {
        const file = files[name];
        if (!file) return null;
        const buffer = Buffer.isBuffer(file.body) ? file.body : Buffer.from(file.body);
        return { buffer, size: buffer.length, mime: file.mime };
    };
}

describe('OD093 · StandaloneBundler.bundleDocument', () => {
    it('recursa em documentos iframe e resolve seus assets pelo caminho próprio', () => {
        const result = bundleStandaloneHtml({
            entryPath: 'pages/index.html',
            html: '<iframe src="nested/page.html#part"></iframe>',
            readAsset: reader({
                'pages/nested/page.html': {
                    body: '<img src="../images/card.png">', mime: 'text/html',
                },
                'pages/images/card.png': { body: 'card', mime: 'image/png' },
            }),
        });
        assert.match(result.html, /data:text\/html;base64,/u);
        const documentData = /src="data:text\/html;base64,([^#"]+)/u.exec(result.html)?.[1];
        assert.ok(documentData);
        assert.match(Buffer.from(documentData, 'base64').toString('utf8'), /data:image\/png;base64,Y2FyZA==/u);
        assert.match(result.html, /#part/u);
    });

    it('falha com cadeia completa quando documentos iframe formam ciclo', () => {
        assert.throws(() => bundleStandaloneHtml({
            entryPath: 'index.html',
            html: '<iframe src="nested.html"></iframe>',
            readAsset: reader({
                'nested.html': { body: '<iframe src="index.html"></iframe>', mime: 'text/html' },
                'index.html': { body: '<iframe src="nested.html"></iframe>', mime: 'text/html' },
            }),
        }), (error) => error.kind === 'dependency-cycle'
            && error.dependency === 'index.html'
            && error.chain.join(',') === 'index.html,nested.html,index.html');
    });

    it('embute iframe não HTML preservando tipo MIME e fragmento', () => {
        const image = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
        const result = bundleStandaloneHtml({
            entryPath: 'index.html',
            html: '<iframe src="preview.png#crop"></iframe>',
            readAsset: reader({ 'preview.png': { body: image, mime: 'image/png' } }),
        });
        assert.match(result.html, /src="data:image\/png;base64,iVBORw==#crop"/u);
    });

    it('aplica o limite de saída ao documento recursivo', () => {
        assert.throws(() => bundleStandaloneHtml({
            entryPath: 'index.html',
            html: '<iframe src="nested.html"></iframe>',
            limits: { outputBytes: 50 },
            readAsset: reader({
                'nested.html': { body: '<p>conteúdo que excede o limite</p>', mime: 'text/html' },
            }),
        }), (error) => error.kind === 'limit-exceeded' && error.limit === 'outputBytes');
    });

    it('emite import map para o grafo cíclico de módulos ES', () => {
        const result = bundleStandaloneHtml({
            entryPath: 'index.html',
            html: '<script type="module" src="src/main.js"></script>',
            readAsset: reader({
                'src/main.js': {
                    body: "import { value } from './shared.js'; export const main = value;",
                    mime: 'text/javascript',
                },
                'src/shared.js': {
                    body: "import { main } from './main.js'; export const value = main || 'ready';",
                    mime: 'text/javascript',
                },
            }),
        });

        assert.match(result.html, /<script type="importmap">/u);
        const mapa = JSON.parse(/<script type="importmap">([^<]+)<\/script>/u.exec(result.html)[1]);
        assert.deepEqual(Object.keys(mapa.imports), [
            'od-project:/src/main.js',
            'od-project:/src/shared.js',
        ]);
        const codigoCompartilhado = Buffer.from(
            mapa.imports['od-project:/src/shared.js'].split(',')[1], 'base64',
        ).toString('utf8');
        assert.ok(codigoCompartilhado.includes('from "od-project:/src/main.js"'));
        assert.ok(!codigoCompartilhado.includes('from "./main.js"'));
    });

    it('recursa em dependências de worker e reporta ciclo do grafo', () => {
        assert.throws(() => bundleStandaloneHtml({
            entryPath: 'index.html',
            html: '<script type="module" src="src/main.js"></script>',
            readAsset: reader({
                'src/main.js': {
                    body: "new Worker(new URL('./worker-a.js', import.meta.url), { type: 'module' });",
                    mime: 'text/javascript',
                },
                'src/worker-a.js': {
                    body: "import './worker-b.js';",
                    mime: 'text/javascript',
                },
                'src/worker-b.js': {
                    body: "import './worker-a.js';",
                    mime: 'text/javascript',
                },
            }),
        }), (error) => error.kind === 'dependency-cycle'
            && error.dependency === 'src/worker-a.js'
            && error.chain.join(',') === 'index.html,src/main.js,src/worker-a.js,src/worker-b.js,src/worker-a.js,src/worker-a.js');
    });
});
