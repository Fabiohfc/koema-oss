import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildStandaloneHtmlExportResponse } from '../servidor/estudio/exportar/exportar.mjs';

function fixture() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od124-'));
    for (const dir of ['pages', 'styles', 'scripts', 'assets']) {
        fs.mkdirSync(path.join(root, dir), { recursive: true });
    }
    fs.mkdirSync(path.join(root, 'pages', 'dist', 'index.html'), { recursive: true });
    fs.writeFileSync(
        path.join(root, 'pages', 'index.html'),
        '<!doctype html><html><head>'
        + '<link rel="stylesheet" href="../styles/site.css">'
        + '</head><body><img src="../assets/hero.png?rev=1" '
        + 'srcset="/assets/hero.png 1x, ../assets/hero@2x.png#crop 2x">'
        + '<script type="module" src="../scripts/main.js"></script></body></html>',
    );
    fs.writeFileSync(path.join(root, 'styles/site.css'),
        '@import "./theme.css"; .hero{background:url("../assets/bg.svg#shape")}');
    fs.writeFileSync(path.join(root, 'styles/theme.css'),
        '@font-face{font-family:x;src:url("../assets/font.woff2")}');
    fs.writeFileSync(path.join(root, 'scripts/main.js'),
        'import { start } from "./motion.js"; const icon = new URL("../assets/icon.svg", import.meta.url); start(icon);');
    fs.writeFileSync(path.join(root, 'scripts/motion.js'),
        'export const start = (icon) => document.body.dataset.motion = icon.href;');
    fs.writeFileSync(path.join(root, 'scripts/invalid.tsx'),
        'const label: string = "offline"; document.body.append(<div>{label}</div>);');
    fs.writeFileSync(path.join(root, 'assets/hero.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    fs.writeFileSync(path.join(root, 'assets/hero@2x.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x32]));
    fs.writeFileSync(path.join(root, 'assets/bg.svg'), '<svg id="shape"/>');
    fs.writeFileSync(path.join(root, 'assets/icon.svg'), '<svg/>');
    fs.writeFileSync(path.join(root, 'assets/font.woff2'), Buffer.from([1, 2, 3, 4]));
    fs.writeFileSync(path.join(root, 'pages/missing.html'),
        '<!doctype html><img src="../assets/does-not-exist.png">');
    fs.writeFileSync(path.join(root, 'pages/invalid-source.html'),
        '<!doctype html><script type="module" src="../scripts/invalid.tsx"></script>');
    fs.writeFileSync(path.join(root, 'pages/vite-dist-read-error.html'),
        '<!doctype html><script type="module" src="/src/main.tsx"></script>');
    return root;
}

function withFixture(run) {
    const root = fixture();
    try {
        run(root);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
}

// Casos portados de apps/daemon/tests/export-inline-route.test.ts.
test('OD124 · POST /export/html embute dependências locais no HTML autônomo', () => {
    withFixture((projectDir) => {
        const response = buildStandaloneHtmlExportResponse({
            projectDir,
            fileName: 'pages/index.html',
            title: 'Offline Demo',
        });
        assert.equal(response.status, 200);
        assert.match(response.headers['Content-Type'], /text\/html/);
        assert.match(response.headers['Content-Disposition'], /Offline-Demo\.html/);
        assert.equal(response.headers['Content-Security-Policy'], 'sandbox allow-scripts');
        assert.match(response.body, /data:image\/png;base64,/);
        assert.match(response.body, /data:image\/svg\+xml;base64,/);
        assert.match(response.body, /data:font\/woff2;base64,/);
        assert.ok(response.body.includes(Buffer.from(
            'export const start = (icon) => document.body.dataset.motion = icon.href;',
        ).toString('base64')));
        assert.match(response.body, /type="importmap"/);
        assert.doesNotMatch(response.body, /\.\.\/assets\/hero\.png/);
        assert.doesNotMatch(response.body, /\.\.\/assets\/bg\.svg/);
        assert.doesNotMatch(response.body, /\.\.\/assets\/font\.woff2/);
        assert.doesNotMatch(response.body, /\.\.\/scripts\/main\.js/);
    });
});

test('OD124 · POST /export/html retorna cadeia estruturada para dependência ausente', () => {
    withFixture((projectDir) => {
        const response = buildStandaloneHtmlExportResponse({
            projectDir,
            fileName: 'pages/missing.html',
        });
        assert.equal(response.status, 422);
        assert.equal(response.body.error.code, 'VALIDATION_FAILED');
        assert.deepEqual(response.body.error.details, {
            kind: 'missing-local-dependency',
            dependency: 'assets/does-not-exist.png',
            chain: ['pages/missing.html', 'assets/does-not-exist.png'],
        });
    });
});

test('OD124 · POST /export/html rejeita TSX que não executa no navegador', () => {
    withFixture((projectDir) => {
        const response = buildStandaloneHtmlExportResponse({
            projectDir,
            fileName: 'pages/invalid-source.html',
        });
        assert.equal(response.status, 422);
        assert.equal(response.body.error.code, 'VALIDATION_FAILED');
        assert.deepEqual(response.body.error.details, {
            kind: 'invalid-source',
            dependency: 'scripts/invalid.tsx',
            chain: ['pages/invalid-source.html', 'scripts/invalid.tsx'],
        });
    });
});

test('OD124 · POST /export/html propaga falha ao ler o HTML compilado do Vite', () => {
    withFixture((projectDir) => {
        const response = buildStandaloneHtmlExportResponse({
            projectDir,
            fileName: 'pages/vite-dist-read-error.html',
        });
        assert.equal(response.status, 400);
        assert.equal(response.body.error.code, 'BAD_REQUEST');
        assert.match(response.body.error.message, /EISDIR/);
    });
});

test('OD124 · POST /export/html recusa entry histórico sem snapshot de dependências', () => {
    withFixture((projectDir) => {
        const response = buildStandaloneHtmlExportResponse({
            projectDir,
            fileName: 'pages/index.html',
            versionId: 'v1',
        });
        assert.equal(response.status, 409);
        assert.equal(response.body.error.code, 'CONFLICT');
        assert.equal(response.body.error.details.kind, 'historical-dependency-snapshot-unavailable');
    });
});
