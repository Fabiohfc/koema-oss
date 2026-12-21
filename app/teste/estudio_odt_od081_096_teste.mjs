import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    createArtifactFocusMarkerStripper,
    resolveArtifactFocusProjectPath,
    runArtifactsCli,
    runArtifactsHttpCli,
} from '../servidor/estudio/artefatos/criar.mjs';
import {
    createChatArtifactBlobStore,
    createChatArtifactStore,
} from '../servidor/estudio/artefatos/chat-blobs.mjs';
import {
    buildDeckRenderInput, buildScreenshotPdf, buildScreenshotPptx,
    buildVectorPdf, decodeSlideDataUrls, readSlideFiles,
} from '../servidor/estudio/exportar/exportar.mjs';
import { bundleStandaloneHtml } from '../servidor/estudio/artefatos/standalone.mjs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const temp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const FOCUS_KEY = 'c07a83a9bc73cbd6';

function makeFocusHarness(root, key = FOCUS_KEY) {
    const emitted = [];
    const probed = [];
    const stripper = createArtifactFocusMarkerStripper({
        key,
        projectRoot: root,
        emit: (item) => emitted.push(item),
        probeFile: async (absolutePath) => {
            probed.push(absolutePath);
            try {
                const resolved = fs.realpathSync(absolutePath);
                const base = root && fs.realpathSync(root);
                if (!base) return null;
                const relative = path.relative(base, resolved);
                if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
                    return null;
                }
                const stat = fs.statSync(resolved);
                return stat.isFile() ? { size: stat.size } : null;
            } catch {
                return null;
            }
        },
    });
    return { ...stripper, emitted, probed };
}

function focusProject(prefix = 'koema-focus-port-') {
    return temp(prefix);
}

function focusTag(attributes) {
    return `<od-focus key="${FOCUS_KEY}" ${attributes}/>`;
}

test('OD081 · bridge instala descoberta de alvos e confirma patches versionados', async () => {
    const { buildManualEditBridge } = await import('../src/v2/criar/ponteEstudio.ts');
    const html = buildManualEditBridge('<main data-od-id="hero">Title</main>');
    assert.match(html, /od-edit-targets/);
    assert.match(html, /od-edit-preview-style-applied/);
    assert.match(html, /od-edit-mode/);
    assert.match(html, /data-od-id/);
});

test('OD082 · render input preserva HTML, base e dimensões', () => {
    const result = buildDeckRenderInput({
        html: '<html><head></head><body>slide</body></html>',
        baseHref: 'file:///project/', width: 1024, height: 768,
    });
    assert.match(result.html, /<base href="file:\/\/\/project\/">/);
    assert.equal(result.width, 1024);
    assert.equal(result.height, 768);
    assert.throws(() => buildDeckRenderInput({ html: '', width: 1280, height: 720 }), /HTML/);
    assert.throws(() => buildDeckRenderInput({ html: 'x', width: 100, height: 720 }), /dimensões/);
});

test('OD082 · screenshot export encaminha imagens e dimensões ao renderer injetado', async () => {
    const [slide] = decodeSlideDataUrls([PNG]);
    let pptxArgs;
    const pptx = await buildScreenshotPptx([slide], {
        width: 1024, height: 768,
        pptxFactory: (args) => { pptxArgs = args; return Buffer.from('pptx'); },
    });
    assert.equal(pptx.toString(), 'pptx');
    assert.deepEqual(pptxArgs.layout, { width: 1024, height: 768 });
    assert.equal(pptxArgs.slides.length, 1);
    let pdfArgs;
    const pdf = await buildScreenshotPdf([slide], {
        width: 800, height: 600,
        pdfFactory: (args) => { pdfArgs = args; return Buffer.from('%PDF-'); },
    });
    assert.equal(pdf.toString(), '%PDF-');
    assert.deepEqual(pdfArgs.page, { width: 800, height: 600 });
    const validPng = decodeSlideDataUrls([
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
    ]);
    assert.equal((await buildScreenshotPdf(validPng)).subarray(0, 5).toString(), '%PDF-');
    await assert.rejects(buildScreenshotPptx([]), /no slides/);
    await assert.rejects(buildScreenshotPdf([]), /no slides/);
});

test('OD082 · decode, file paths e formatos inválidos', () => {
    assert.equal(decodeSlideDataUrls([PNG])[0].bytes.subarray(0, 4).toString('hex'), '89504e47');
    assert.throws(() => decodeSlideDataUrls(['data:text/plain;base64,aGk=']), /PNG\/JPEG/);
    assert.throws(() => decodeSlideDataUrls('not a list'), /lista/);
    const dir = temp('koema-slides-');
    try {
        fs.writeFileSync(path.join(dir, 'slide.png'), Buffer.from(PNG.split(',')[1], 'base64'));
        assert.equal(readSlideFiles(dir, ['slide.png'])[0].bytes.length > 0, true);
        assert.throws(() => readSlideFiles(dir, ['../escape.png']), /inválido|fora/);
        assert.throws(() => readSlideFiles(dir, ['missing.png']), /ENOENT/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('OD083 · PDF vetorial delega para exporter de janela com preferências de impressão', async () => {
    let request;
    const result = await buildVectorPdf({
        html: '<h1>Vector</h1>', fileName: 'vector.pdf',
        windowExporter: (value) => { request = value; return { ok: true }; },
    });
    assert.deepEqual(result, { ok: true });
    assert.deepEqual(request, {
        html: '<h1>Vector</h1>', fileName: 'vector.pdf',
        printBackground: true, preferCSSPageSize: true, rasterize: false,
    });
});

test('OD091 · CLI grava artefato explícito, manifesto e recusa erros de entrada', () => {
    const cwd = temp('koema-artifacts-cli-');
    const projectDir = path.join(cwd, 'project');
    fs.mkdirSync(projectDir);
    fs.writeFileSync(path.join(cwd, 'source.html'), '<h1>Deck</h1>');
    fs.writeFileSync(path.join(cwd, 'manifest.json'), JSON.stringify({
        kind: 'deck', renderer: 'deck-html', exports: ['html'], title: 'Deck',
    }));
    try {
        const result = runArtifactsCli(
            ['create', 'source.html', 'nested/deck.html', '--manifest', 'manifest.json'],
            { projectDir, cwd },
        );
        assert.equal(fs.readFileSync(path.join(projectDir, 'nested/deck.html'), 'utf8'), '<h1>Deck</h1>');
        assert.equal(result.fileName, 'nested/deck.html');
        assert.throws(() => runArtifactsCli(['create', 'source.html'], { projectDir, cwd }), /uso/);
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
});

test('OD092 · standalone resolve CSS, scripts, images e dependências remotas', () => {
    const projectDir = temp('koema-standalone-');
    fs.mkdirSync(path.join(projectDir, 'css'));
    fs.mkdirSync(path.join(projectDir, 'img'));
    fs.mkdirSync(path.join(projectDir, 'js'));
    fs.writeFileSync(path.join(projectDir, 'css/main.css'), 'body { background: url("../img/bg.svg") }');
    fs.writeFileSync(path.join(projectDir, 'js/app.js'), 'window.ready = true;');
    fs.writeFileSync(path.join(projectDir, 'img/bg.svg'), '<svg/>');
    try {
        const result = bundleStandaloneHtml({
            html: '<html><head><link rel="stylesheet" href="css/main.css">'
                + '<link rel="stylesheet" href="https://cdn.test/a.css"></head>'
                + '<body><img src="img/bg.svg" srcset="img/bg.svg 1x">'
                + '<script src="js/app.js"></script></body></html>',
            projectDir,
        });
        assert.match(result.html, /data-koema-bundled/);
        assert.match(result.html, /data:image\/svg\+xml;base64/);
        assert.match(result.html, /srcset="data:image\/svg\+xml;base64/);
        assert.deepEqual(result.dependencies, [{ type: 'stylesheet', url: 'https://cdn.test/a.css' }]);
    } finally { fs.rmSync(projectDir, { recursive: true, force: true }); }
});

test('OD093 · standalone resolve CSS import aninhado e referências relativas com fragmento', () => {
    const projectDir = temp('koema-standalone-css-');
    fs.mkdirSync(path.join(projectDir, 'css/nested'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'css/main.css'), '@import "nested/colors.css"; body { background: url("../shape.svg#mark") }');
    fs.writeFileSync(path.join(projectDir, 'css/nested/colors.css'), '.card { color: red }');
    fs.writeFileSync(path.join(projectDir, 'shape.svg'), '<svg id="mark"/>');
    try {
        const result = bundleStandaloneHtml({
            html: '<html><head><link rel="stylesheet" href="css/main.css"></head></html>', projectDir,
        });
        assert.match(result.html, /data:image\/svg\+xml;base64/);
        assert.match(result.html, /#mark/);
        assert.match(result.html, /\.card \{ color: red \}/);
    } finally { fs.rmSync(projectDir, { recursive: true, force: true }); }
});

test('OD095 · marker streaming remove split tags, não remove lookalikes e valida caminho', async () => {
    const root = temp('koema-focus-');
    fs.writeFileSync(path.join(root, 'index.html'), 'body');
    const emitted = [];
    const stripper = createArtifactFocusMarkerStripper({
        key: 'abc', projectRoot: root, emit: (item) => emitted.push(item),
    });
    assert.equal(stripper.strip('Start <od-focus'), 'Start ');
    assert.equal(stripper.strip(' key="abc" open="index.html"/> End <od-focused>'), ' End <od-focused>');
    await stripper.settle();
    assert.deepEqual(emitted, [{ open: 'index.html' }]);
    assert.equal(stripper.flush(), '');
    assert.equal(resolveArtifactFocusProjectPath('../secret', root), null);
    assert.equal(resolveArtifactFocusProjectPath(path.join(root, 'index.html'), root), 'index.html');
    fs.rmSync(root, { recursive: true, force: true });
});

test('OD095 · arquivo vazio aguarda settle e marker truncado é descartado', async () => {
    const root = temp('koema-focus-empty-');
    const file = path.join(root, 'index.html');
    fs.writeFileSync(file, '');
    const emitted = [];
    const stripper = createArtifactFocusMarkerStripper({
        key: 'k', projectRoot: root, emit: (item) => emitted.push(item),
    });
    stripper.strip('<od-focus key="k" open="index.html"/>');
    await stripper.settle();
    assert.deepEqual(emitted, []);
    fs.writeFileSync(file, 'ready');
    // A sonda do próprio marcador (void) e o settle() correm juntas por construção (OD artifact-focus-marker.ts:238):
    // quem chega primeiro emite e a outra vê a trava. O contrato é "emite uma vez", não "settle() devolve true".
    const settled = await stripper.settle();
    assert.deepEqual(emitted, [{ open: 'index.html' }]);
    assert.equal(settled || emitted.length === 1, true);
    const truncated = createArtifactFocusMarkerStripper({ key: 'k', projectRoot: root });
    truncated.strip('text <od-focus key="k"');
    assert.equal(truncated.flush(), '');
    fs.rmSync(root, { recursive: true, force: true });
});

test('OD095 · marcador inteiro é removido do texto e emite open/show', async () => {
    const root = focusProject();
    fs.writeFileSync(path.join(root, 'index.html'), 'ready');
    const harness = makeFocusHarness(root);
    try {
        const output = harness.strip(`Done.${focusTag('open="index.html" show="index.html"')}\nSaved.`);
        assert.equal(output, 'Done.\nSaved.');
        assert.equal(harness.flush(), '');
        await harness.settle();
        assert.deepEqual(harness.emitted, [
            { show: ['index.html'] },
            { open: 'index.html' },
        ]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · marcador dividido em quadros nunca aparece no texto', async () => {
    const root = focusProject();
    fs.writeFileSync(path.join(root, 'index.html'), 'x');
    const harness = makeFocusHarness(root);
    try {
        assert.equal(harness.strip(`Before.<od-focus`), 'Before.');
        assert.equal(harness.strip(` key="${FOCUS_KEY}`), '');
        assert.equal(harness.strip('" open="index.html"/>After.'), 'After.');
        assert.equal(harness.flush(), '');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · todas as posições de corte preservam apenas texto comum', () => {
    const root = focusProject();
    fs.writeFileSync(path.join(root, 'index.html'), 'x');
    const text = `Before.${focusTag('open="index.html"')}After.`;
    try {
        for (let cut = 1; cut < text.length; cut += 1) {
            const harness = makeFocusHarness(root);
            const shown = harness.strip(text.slice(0, cut))
                + harness.strip(text.slice(cut)) + harness.flush();
            assert.equal(shown, 'Before.After.', `cut ${cut}`);
        }
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · tags com chave inválida, sem chave ou sem fechamento são só removidas', () => {
    const root = focusProject();
    const harness = makeFocusHarness(root);
    try {
        for (const marker of [
            '<od-focus key="wrong" open="index.html"/>',
            '<od-focus open="index.html"/>',
            '<od-focus>',
            '</od-focus>',
        ]) {
            const current = makeFocusHarness(root);
            assert.equal(current.strip(`A${marker}B`), 'AB');
            assert.deepEqual(current.emitted, []);
        }
        assert.equal(harness.flush(), '');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · flush descarta tag truncada e devolve fragmento que virou texto', () => {
    const root = focusProject();
    const marker = makeFocusHarness(root);
    const text = makeFocusHarness(root);
    try {
        assert.equal(marker.strip(`Text.<od-focus key="${FOCUS_KEY}" open="ind`), 'Text.');
        assert.equal(marker.flush(), '');
        assert.equal(text.strip('A lone <'), 'A lone ');
        assert.equal(text.flush(), '<');
        const short = makeFocusHarness(root);
        assert.equal(short.strip('Prefix <od'), 'Prefix ');
        assert.equal(short.flush(), '<od');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · tags parecidas e HTML comum ficam intactos', () => {
    const root = focusProject();
    const harness = makeFocusHarness(root);
    const text = [
        'HTML: <div class="x">hi</div> <span>y</span>.',
        '<od-focused> <od-focuses> <od-done key="x"/>',
        'od-focus a<b 5 < 7',
    ].join('\n');
    try {
        assert.equal(harness.strip(text), text);
        assert.equal(harness.flush(), '');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · caractere menor que isolado é liberado quando chega texto', () => {
    const root = focusProject();
    const harness = makeFocusHarness(root);
    try {
        assert.equal(harness.strip('5 <'), '5 ');
        assert.equal(harness.strip(' 7'), '< 7');
        assert.equal(harness.flush(), '');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · caminhos absolutos internos viram relativos e externos são recusados', () => {
    const root = focusProject();
    try {
        assert.equal(
            resolveArtifactFocusProjectPath(path.join(root, 'site/index.html'), root),
            'site/index.html',
        );
        for (const value of [
            '/etc/passwd', `${root}/../outside`, `${root}X/index.html`,
            '//evil/share/x', 'C:/Windows/System32/config/SAM',
        ]) {
            assert.equal(resolveArtifactFocusProjectPath(value, root), null, value);
        }
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · traversal relativo e absoluto sem raiz são recusados', () => {
    const root = focusProject();
    try {
        assert.equal(resolveArtifactFocusProjectPath('../secret', root), null);
        assert.equal(resolveArtifactFocusProjectPath('a/../../b', root), null);
        assert.equal(resolveArtifactFocusProjectPath('/project/a.html', null), null);
        assert.equal(resolveArtifactFocusProjectPath('index.html', null), 'index.html');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · marcador não consulta caminhos que já falham na validação', async () => {
    const root = focusProject();
    const harness = makeFocusHarness(root);
    try {
        harness.strip(focusTag('open="../../../etc/passwd"'));
        await harness.settle();
        assert.deepEqual(harness.probed, []);
        assert.deepEqual(harness.emitted, []);
        harness.strip(focusTag('open="/etc/passwd"'));
        await harness.settle();
        assert.deepEqual(harness.probed, []);
        assert.deepEqual(harness.emitted, []);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · symlink para fora é recusado após probe e arquivo interno passa', async () => {
    const root = focusProject();
    const outside = focusProject('koema-focus-outside-');
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'leak.html'));
    fs.writeFileSync(path.join(root, 'real.html'), 'ok');
    const blocked = makeFocusHarness(root);
    const allowed = makeFocusHarness(root);
    try {
        blocked.strip(focusTag('open="leak.html"'));
        await blocked.settle();
        assert.ok(blocked.probed.length > 0);
        assert.deepEqual(blocked.emitted, []);
        allowed.strip(focusTag('open="real.html"'));
        await allowed.settle();
        assert.deepEqual(allowed.emitted, [{ open: 'real.html' }]);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(outside, { recursive: true, force: true });
    }
});

test('OD095 · show remove entradas fora do projeto e mantém as válidas', () => {
    const root = focusProject();
    const harness = makeFocusHarness(root);
    try {
        harness.strip(focusTag('show="index.html, ../../etc/passwd, report.md"'));
        assert.deepEqual(harness.emitted, [{ show: ['index.html', 'report.md'] }]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · settle espera arquivo ausente e abre após conteúdo chegar', async () => {
    const root = focusProject();
    const harness = makeFocusHarness(root);
    try {
        harness.strip(focusTag('open="index.html"'));
        assert.equal(await harness.settle(), false);
        assert.deepEqual(harness.emitted, []);
        fs.writeFileSync(path.join(root, 'index.html'), 'ready');
        assert.equal(await harness.settle(), true);
        assert.deepEqual(harness.emitted, [{ open: 'index.html' }]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · arquivo vazio espera bytes e diretório não abre como artefato', async () => {
    const root = focusProject();
    fs.writeFileSync(path.join(root, 'index.html'), '');
    fs.mkdirSync(path.join(root, 'assets'));
    const empty = makeFocusHarness(root);
    const directory = makeFocusHarness(root);
    try {
        empty.strip(focusTag('open="index.html"'));
        assert.equal(await empty.settle(), false);
        fs.writeFileSync(path.join(root, 'index.html'), 'content');
        assert.equal(await empty.settle(), true);
        directory.strip(focusTag('open="assets"'));
        assert.equal(await directory.settle(), false);
        assert.deepEqual(directory.emitted, []);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · arquivo existente abre na chegada do marcador sem settle', async () => {
    const root = focusProject();
    fs.writeFileSync(path.join(root, 'index.html'), 'ready');
    const harness = makeFocusHarness(root);
    try {
        harness.strip(focusTag('open="index.html"'));
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(harness.emitted, [{ open: 'index.html' }]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · settle é idempotente e show não espera existência do arquivo', async () => {
    const root = focusProject();
    fs.writeFileSync(path.join(root, 'index.html'), 'x');
    const open = makeFocusHarness(root);
    const show = makeFocusHarness(root);
    try {
        open.strip(focusTag('open="index.html"'));
        await open.settle();
        assert.equal(await open.settle(), false);
        assert.equal(await open.settle(), false);
        assert.deepEqual(open.emitted, [{ open: 'index.html' }]);
        show.strip(focusTag('show="missing.html"'));
        assert.deepEqual(show.emitted, [{ show: ['missing.html'] }]);
        assert.deepEqual(show.probed, []);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · key incorreta ou ausente só remove o marcador', async () => {
    const root = focusProject();
    fs.writeFileSync(path.join(root, 'index.html'), 'x');
    const mismatch = makeFocusHarness(root);
    const absent = makeFocusHarness(root, null);
    try {
        assert.equal(mismatch.strip('<od-focus key="wrong" open="index.html"/>Done'), 'Done');
        await mismatch.settle();
        assert.deepEqual(mismatch.emitted, []);
        assert.equal(absent.strip(focusTag('open="index.html"') + 'Done'), 'Done');
        await absent.settle();
        assert.deepEqual(absent.emitted, []);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD095 · múltiplos marcadores reportam show e último open sem colapsar eventos', async () => {
    const root = focusProject();
    fs.writeFileSync(path.join(root, 'a.html'), 'a');
    fs.writeFileSync(path.join(root, 'b.html'), 'b');
    const harness = makeFocusHarness(root);
    try {
        harness.strip(focusTag('open="a.html"'));
        await harness.settle();
        harness.strip(focusTag('open="b.html" show="b.html"'));
        await harness.settle();
        assert.deepEqual(harness.emitted, [
            { open: 'a.html' },
            { show: ['b.html'] },
            { open: 'b.html' },
        ]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD096 · blob store deduplica por hash, lê bytes, valida hash e aplica cotas', async () => {
    const root = temp('koema-blobs-');
    const store = createChatArtifactStore(root, {
        quota: { maxBlobBytes: 10, maxTotalBytes: 12, maxRefs: 2 },
    });
    try {
        const first = store.put(Buffer.from('one'));
        assert.deepEqual(store.get(first.sha256), Buffer.from('one'));
        assert.deepEqual(store.put(Buffer.from('one')), first);
        assert.throws(() => store.get('../bad'), /hash inválido/);
        assert.throws(() => store.put(Buffer.from('01234567890')), /individual/);
        store.put(Buffer.from('two'));
        assert.throws(() => store.put(Buffer.from('three')), /cota total|referências/);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD096 · blob store recusa raiz relativa', () => {
    assert.throws(() => createChatArtifactBlobStore({ dataDir: '' }), /data root/i);
    assert.throws(() => createChatArtifactBlobStore({ dataDir: 'relative/path' }), /absolute/i);
});

test('OD096 · blob store mantém a raiz sob data root', () => {
    const root = temp('koema-blob-root-');
    try {
        const store = createChatArtifactBlobStore({ dataDir: root });
        assert.equal(store.root, path.join(path.resolve(root), 'chat-artifact-blobs'));
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD096 · blob store instala endereço de conteúdo e deduplica temporários', async () => {
    const root = temp('koema-blob-install-');
    const store = createChatArtifactBlobStore({ dataDir: root });
    const payload = Buffer.from('hello-artifact');
    const digest = `sha256:${(await import('node:crypto')).createHash('sha256')
        .update(payload).digest('hex')}`;
    try {
        const firstTemp = store.newTempKey();
        const first = await store.writeTempFromBytes(firstTemp, payload);
        assert.deepEqual(first, { digest, byteSize: payload.length });
        const firstKey = await store.installTemp(firstTemp, first.digest);
        const secondTemp = store.newTempKey();
        const second = await store.writeTempFromBytes(secondTemp, payload);
        const secondKey = await store.installTemp(secondTemp, second.digest);
        assert.equal(secondKey, firstKey);
        assert.deepEqual(await store.listTempEntries(), []);
        assert.deepEqual(await store.readBlob(firstKey), payload);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD096 · blob store não expõe caminho absoluto como storage key', async () => {
    const root = temp('koema-blob-key-');
    const store = createChatArtifactBlobStore({ dataDir: root });
    try {
        const tempKey = store.newTempKey();
        const written = await store.writeTempFromBytes(tempKey, Buffer.from('x'));
        const key = await store.installTemp(tempKey, written.digest);
        assert.equal(path.isAbsolute(key), false);
        assert.equal(key.includes(root), false);
        assert.match(key, /^objects\//);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD096 · blob store recusa storage key que escapa a raiz', () => {
    const root = temp('koema-blob-path-');
    const store = createChatArtifactBlobStore({ dataDir: root });
    try {
        assert.throws(() => store.resolveStorageKey('../../etc/passwd'), /storage key/i);
        assert.throws(
            () => store.resolveStorageKey('objects/aa/bb/../../../../secret'),
            /storage key/i,
        );
        assert.throws(() => store.resolveStorageKey('/etc/passwd'), /storage key/i);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD096 · blob store calcula stream e recusa digest divergente', async () => {
    const root = temp('koema-blob-stream-');
    const store = createChatArtifactBlobStore({ dataDir: root });
    const source = path.join(root, 'source.bin');
    fs.writeFileSync(source, Buffer.from('streamed-bytes'));
    try {
        const tempKey = store.newTempKey();
        const written = await store.writeTempFromPath(tempKey, source);
        assert.equal(written.byteSize, Buffer.byteLength('streamed-bytes'));
        await assert.rejects(
            store.installTemp(tempKey, `sha256:${'0'.repeat(64)}`),
            /digest/i,
        );
        assert.deepEqual(await store.listTempEntries(), []);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD096 · blob store verifica tamanho e lista objetos instalados', async () => {
    const root = temp('koema-blob-verify-');
    const store = createChatArtifactBlobStore({ dataDir: root });
    const payload = Buffer.from('verify-me');
    try {
        const tempKey = store.newTempKey();
        const written = await store.writeTempFromBytes(tempKey, payload);
        const key = await store.installTemp(tempKey, written.digest);
        assert.equal(await store.verifyBlob(key, payload.byteLength), true);
        assert.equal(await store.verifyBlob(key, payload.byteLength + 1), false);
        assert.equal((await store.listObjectKeys()).includes(key), true);
        const stream = store.createBlobReadStream(key);
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        assert.deepEqual(Buffer.concat(chunks), payload);
        fs.writeFileSync(store.resolveStorageKey(key), Buffer.from('corrupted-longer'));
        assert.equal(await store.verifyBlob(key, payload.byteLength), false);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

