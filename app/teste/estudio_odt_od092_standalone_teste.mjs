import test from 'node:test';
import assert from 'node:assert/strict';
import {
    bundleStandaloneHtml,
    MAX_STANDALONE_ENTRY_BYTES,
    MAX_STANDALONE_FIRST_LEVEL_CANDIDATES,
    MAX_STANDALONE_RAW_BYTES,
    MAX_STANDALONE_OUTPUT_BYTES,
} from '../servidor/estudio/artefatos/standalone.mjs';

// Portado de apps/daemon/tests/artifacts/standalone-html.test.ts.
function assets(files) {
    return (name) => {
        const file = files[name];
        if (!file) return null;
        const buffer = Buffer.isBuffer(file.body) ? file.body : Buffer.from(file.body);
        return { buffer, size: buffer.length, mime: file.mime };
    };
}

test('OD092 · embute HTML, CSS, imagens, fontes, módulos e workers aninhados', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'pages/index.html',
        html: `<!doctype html><html><head><link rel="stylesheet" href="../styles/main.css">
          <style>.inline { background: url('../assets/inline.svg') }</style></head><body>
          <img id="hero" src="../assets/hero.png?rev=7" srcset="../assets/hero.png 1x, /assets/hero@2x.png#crop 2x">
          <script type="module" src="../scripts/main.js"></script></body></html>`,
        readAsset: assets({
            'styles/main.css': {
                body: '@import "./nested/theme.css"; @font-face { font-family: Demo; '
                    + 'src: url("../fonts/demo.woff2?v=1") } body { '
                    + 'background: url("../assets/bg.svg#shape") }',
                mime: 'text/css',
            },
            'styles/nested/theme.css': { body: '.card { mask-image: url("../../assets/mask.svg") }', mime: 'text/css' },
            'scripts/main.js': {
                body: "import { reveal } from './motion.js'; import('./lazy.js').then(({ lazy }) => lazy()); "
                    + "const icon = new URL('../assets/icon.svg', import.meta.url); "
                    + "const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); "
                    + "const shared = new SharedWorker('./shared-worker.js'); "
                    + "reveal(document.querySelector('#hero'), icon, worker, shared);",
                mime: 'text/javascript',
            },
            'scripts/motion.js': { body: "export function reveal(node) { node.dataset.revealed = 'yes'; }", mime: 'text/javascript' },
            'scripts/lazy.js': { body: "export const lazy = () => document.body.dataset.lazy = 'yes';", mime: 'text/javascript' },
            'scripts/worker.js': {
                body: "import { answer } from './worker-helper.js'; "
                    + "importScripts('./legacy-worker.js'); postMessage(answer);",
                mime: 'text/javascript',
            },
            'scripts/shared-worker.js': { body: 'self.onconnect = () => {};', mime: 'text/javascript' },
            'scripts/legacy-worker.js': { body: 'self.legacyReady = true;', mime: 'text/javascript' },
            'scripts/worker-helper.js': { body: 'export const answer = 42;', mime: 'text/javascript' },
            'assets/hero.png': { body: Buffer.from([1, 2, 3]), mime: 'image/png' },
            'assets/hero@2x.png': { body: Buffer.from([4, 5, 6]), mime: 'image/png' },
            'assets/inline.svg': { body: '<svg/>', mime: 'image/svg+xml' },
            'assets/bg.svg': { body: '<svg id="shape"/>', mime: 'image/svg+xml' },
            'assets/mask.svg': { body: '<svg/>', mime: 'image/svg+xml' },
            'assets/icon.svg': { body: '<svg/>', mime: 'image/svg+xml' },
            'fonts/demo.woff2': { body: Buffer.from([7, 8, 9]), mime: 'font/woff2' },
        }),
    });
    assert.match(result.html, /data:image\/png;base64,AQID/u);
    assert.match(result.html, /data:image\/png;base64,BAUG#crop/u);
    assert.match(result.html, /data:font\/woff2;base64,BwgJ/u);
    assert.match(result.html, /data:image\/svg\+xml;base64,PHN2Zy8\+/u);
    assert.match(result.html, /data:image\/svg\+xml;base64,PHN2ZyBpZD0ic2hhcGUiLz4=#shape/u);
    assert.match(result.html, /type="importmap"/u);
    assert.match(result.html, /od-project:\/scripts\/motion.js/u);
    assert.match(result.html, /data:text\/javascript;base64,/u);
    assert.doesNotMatch(result.html, /(?:src|href)=["'](?:\.\.\/|\/assets\/)/u);
    assert.doesNotMatch(result.html, /\.\/shared-worker\.js|\.\/legacy-worker\.js/u);
    assert.deepEqual(result.externalDependencies, []);
});

test('OD092 · reescreve candidatos srcset locais e preserva data URL', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'index.html',
        html: '<img srcset="data:image/png;base64,AAAA 1x, assets/hero.png 2x">',
        readAsset: assets({ 'assets/hero.png': { body: 'hero', mime: 'image/png' } }),
    });
    assert.match(result.html, /data:image\/png;base64,AAAA 1x/u);
    assert.match(result.html, /data:image\/png;base64,aGVybw== 2x/u);
    assert.doesNotMatch(result.html, /assets\/hero\.png/u);
});

test('OD092 · usa o primeiro base local e remove hrefs base', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'pages/index.html',
        html: '<html><head><base href="../assets/"><base href="../wrong/">'
            + '<style>.hero{background:url(background.svg)}</style></head>'
            + '<body><img src="logo.png"></body></html>',
        readAsset: assets({
            'assets/logo.png': { body: 'right-logo', mime: 'image/png' },
            'assets/background.svg': { body: '<svg id="right"/>', mime: 'image/svg+xml' },
            'pages/logo.png': { body: 'wrong-logo', mime: 'image/png' },
        }),
    });
    assert.match(result.html, /data:image\/png;base64,cmlnaHQtbG9nbw==/u);
    assert.match(result.html, /data:image\/svg\+xml;base64,PHN2ZyBpZD0icmlnaHQiLz4=/u);
    assert.doesNotMatch(result.html, /<base\b[^>]*\bhref\s*=/iu);
});

test('OD092 · recusa fontes TypeScript e JSX', () => {
    assert.throws(() => bundleStandaloneHtml({
        entryPath: 'index.html',
        html: '<script type="module" src="scripts/main.tsx"></script>',
        readAsset: assets({
            'scripts/main.tsx': {
                body: 'const label: string = "offline"; document.body.append(<div>{label}</div>);',
                mime: 'text/javascript',
            },
        }),
    }), (error) => error.kind === 'invalid-source'
        && error.dependency === 'scripts/main.tsx'
        && error.chain.join(',') === 'index.html,scripts/main.tsx');
});

test('OD092 · preserva defer mantendo script clássico como data URL', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'index.html', html: '<script defer src="scripts/app.js"></script>',
        readAsset: assets({ 'scripts/app.js': { body: 'window.ready = true;', mime: 'text/javascript' } }),
    });
    assert.match(result.html, /<script defer src="data:text\/javascript;base64,/u);
    assert.doesNotMatch(result.html, /src="scripts\/app\.js"/u);
});

test('OD092 · embute JSON-LD externo sem analisá-lo como JavaScript', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'index.html', html: '<script type="application/ld+json" src="schema.json"></script>',
        readAsset: assets({ 'schema.json': { body: '{"@context":"https://schema.org","name":"Offline"}', mime: 'application/ld+json' } }),
    });
    assert.match(result.html, /<script type="application\/ld\+json">/u);
    assert.match(result.html, /"name":"Offline"/u);
    assert.doesNotMatch(result.html, /src="schema\.json"/u);
});

test('OD092 · reescreve tokens URL CSS reais e ignora strings/comentários', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'index.html',
        html: `<div style="content:'url(missing-string.png)'; `
            + `--commented: /* url(missing-comment.png) */ none; `
            + `--asset: url('assets/real.png'); background-image: var(--asset)"></div>`,
        readAsset: assets({ 'assets/real.png': { body: 'real-image', mime: 'image/png' } }),
    });
    assert.match(result.html, /url\(missing-string\.png\)/u);
    assert.match(result.html, /url\(missing-comment\.png\)/u);
    assert.match(result.html, /--asset: url\(&quot;data:image\/png;base64,cmVhbC1pbWFnZQ==&quot;\)/u);
    assert.doesNotMatch(result.html, /url\('assets\/real\.png'\)/u);
});

test('OD092 · reescreve style junto com substituições integrais de script e stylesheet', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'index.html',
        html: '<script style="background:url(assets/script.png)" src="scripts/app.js"></script>'
            + '<link style="background:url(assets/link.png)" rel="stylesheet" href="styles/app.css">',
        readAsset: assets({
            'scripts/app.js': { body: 'window.ready = true;', mime: 'text/javascript' },
            'styles/app.css': { body: 'body { color: red; }', mime: 'text/css' },
            'assets/script.png': { body: 'script-image', mime: 'image/png' },
            'assets/link.png': { body: 'link-image', mime: 'image/png' },
        }),
    });
    assert.match(result.html, /data:image\/png;base64,c2NyaXB0LWltYWdl/u);
    assert.match(result.html, /data:image\/png;base64,bGluay1pbWFnZQ==/u);
    assert.doesNotMatch(result.html, /(?:src|href)="(?:scripts|styles|assets)\//u);
    assert.doesNotMatch(result.html, /assets\/(?:script|link)\.png/u);
});

test('OD092 · preserva layer, supports e media de CSS importado', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'index.html', html: '<link rel="stylesheet" href="styles/main.css">',
        readAsset: assets({
            'styles/main.css': { body: '@import "./theme.css" layer(theme) supports(display: grid) screen and (min-width: 1px);', mime: 'text/css' },
            'styles/theme.css': { body: '.grid{display:grid}', mime: 'text/css' },
        }),
    });
    assert.match(result.html, /@layer theme/u);
    assert.match(result.html, /@supports \(display: grid\)/u);
    assert.match(result.html, /@media screen and \(min-width: 1px\)/u);
});

test('OD092 · preserva estado disabled e alternate em folhas embutidas', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'index.html',
        html: '<link rel="stylesheet" disabled href="styles/disabled.css">'
            + '<link rel="alternate stylesheet" title="Dark" href="styles/dark.css">',
        readAsset: assets({
            'styles/disabled.css': { body: 'body{color:red}', mime: 'text/css' },
            'styles/dark.css': { body: 'body{color:white}', mime: 'text/css' },
        }),
    });
    assert.match(result.html, /<link rel="stylesheet" disabled href="data:text\/css;base64,/u);
    assert.match(result.html, /<link rel="alternate stylesheet" title="Dark" href="data:text\/css;base64,/u);
    assert.doesNotMatch(result.html, /data-od-inline-asset|styles\/(?:disabled|dark)\.css/u);
});

test('OD092 · recusa ciclo de documentos iframe com cadeia', () => {
    assert.throws(() => bundleStandaloneHtml({
        entryPath: 'index.html', html: '<iframe src="nested.html"></iframe>',
        readAsset: assets({
            'nested.html': { body: '<iframe src="index.html"></iframe>', mime: 'text/html' },
            'index.html': { body: '<iframe src="nested.html"></iframe>', mime: 'text/html' },
        }),
    }), (error) => error.kind === 'dependency-cycle'
        && error.dependency === 'index.html'
        && error.chain.join(',') === 'index.html,nested.html,index.html');
});

test('OD092 · embute iframe não HTML com o tipo de mídia original', () => {
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const pdf = Buffer.from('%PDF-1.7');
    const result = bundleStandaloneHtml({
        entryPath: 'index.html', html: '<iframe src="preview.png#crop"></iframe><iframe src="report.pdf#page=2"></iframe>',
        readAsset: assets({ 'preview.png': { body: image, mime: 'image/png' }, 'report.pdf': { body: pdf, mime: 'application/pdf' } }),
    });
    assert.ok(result.html.includes(`src="data:image/png;base64,${image.toString('base64')}#crop"`));
    assert.ok(result.html.includes(`src="data:application/pdf;base64,${pdf.toString('base64')}#page=2"`));
    assert.doesNotMatch(result.html, /data:text\/html/u);
});

test('OD092 · reescreve links de recursos sem tratar navegação como arquivo', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'index.html',
        html: '<link rel="canonical" href="/products/demo">'
            + '<link rel="alternate" href="next.html"><link rel="icon" href="assets/icon.png">'
            + '<link rel="manifest" href="app.webmanifest">'
            + '<link rel="modulepreload" href="scripts/chunk.js">',
        readAsset: assets({
            'assets/icon.png': { body: 'icon', mime: 'image/png' },
            'app.webmanifest': { body: '{}', mime: 'application/manifest+json' },
            'scripts/chunk.js': { body: 'export {};', mime: 'text/javascript' },
        }),
    });
    assert.match(result.html, /rel="canonical" href="\/products\/demo"/u);
    assert.match(result.html, /rel="alternate" href="next\.html"/u);
    assert.match(result.html, /rel="icon" href="data:image\/png;base64,/u);
    assert.match(result.html, /rel="manifest" href="data:application\/manifest\+json;base64,/u);
    assert.match(result.html, /rel="modulepreload" href="data:text\/javascript;base64,/u);
});

test('OD092 · mantém remotos e lista-os no documento', () => {
    const result = bundleStandaloneHtml({
        entryPath: 'index.html',
        html: '<html><head><link rel="stylesheet" '
            + 'href="https://cdn.example.com/site.css"></head><body>'
            + '<img src="https://cdn.example.com/hero.png"></body></html>',
        readAsset: assets({}),
    });
    assert.deepEqual(result.externalDependencies, [
        'https://cdn.example.com/hero.png', 'https://cdn.example.com/site.css',
    ]);
    assert.match(result.html, /data-od-external-dependencies/u);
    assert.match(result.html, /https:\/\/cdn\.example\.com\/hero\.png/u);
});

test('OD092 · erro local informa cadeia em vez de deixar URL quebrada', () => {
    assert.throws(() => bundleStandaloneHtml({
        entryPath: 'pages/index.html', html: '<link rel="stylesheet" href="../styles/main.css">',
        readAsset: assets({ 'styles/main.css': { body: '.hero { background: url(../assets/missing.png) }', mime: 'text/css' } }),
    }), (error) => error.name === 'StandaloneHtmlExportError'
        && error.kind === 'missing-local-dependency'
        && error.dependency === 'assets/missing.png'
        && error.chain.join(',') === 'pages/index.html,styles/main.css,assets/missing.png');
});

test('OD092 · recusa escape da raiz antes de ler dependência', () => {
    const reads = [];
    assert.throws(() => bundleStandaloneHtml({
        entryPath: 'index.html', html: '<img src="../outside.png">',
        readAsset: (name) => { reads.push(name); return null; },
    }), (error) => error.kind === 'path-outside-project');
    assert.deepEqual(reads, []);
});

test('OD092 · mantém pisos dos limites legados', () => {
    assert.ok(MAX_STANDALONE_ENTRY_BYTES >= 2 * 1024 * 1024);
    assert.ok(MAX_STANDALONE_FIRST_LEVEL_CANDIDATES >= 500);
    assert.ok(MAX_STANDALONE_RAW_BYTES >= 52 * 1024 * 1024);
    assert.ok(MAX_STANDALONE_OUTPUT_BYTES > 50 * 1024 * 1024);
});

test('OD092 · conta src sem aspas antes da leitura de dependências', () => {
    let reads = 0;
    assert.throws(() => bundleStandaloneHtml({
        entryPath: 'index.html',
        html: '<script src=app.js></script>'.repeat(MAX_STANDALONE_FIRST_LEVEL_CANDIDATES + 1),
        readAsset: () => { reads += 1; return { buffer: Buffer.alloc(0), mime: 'text/javascript', size: 0 }; },
    }), (error) => error.kind === 'limit-exceeded' && error.limit === 'firstLevelCandidates');
    assert.equal(reads, 0);
});

test('OD092 · rejeita saída composta acima do limite e lê ativo só uma vez', () => {
    let reads = 0;
    const body = Buffer.alloc(90, 1);
    assert.throws(() => bundleStandaloneHtml({
        entryPath: 'index.html', html: '<img srcset="same.bin 1x"><img srcset="same.bin 2x">',
        limits: { outputBytes: 230 },
        readAsset: () => { reads += 1; return { buffer: body, mime: 'application/octet-stream', size: body.length }; },
    }), (error) => error.kind === 'limit-exceeded' && error.limit === 'outputBytes');
    assert.equal(reads, 1);
});
