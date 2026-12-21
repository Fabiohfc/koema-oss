import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    buildCreateArtifactRequestBody,
    createProjectArtifactFile,
    postCreateArtifactRequest,
    runArtifactsCli,
} from '../servidor/estudio/artefatos/criar.mjs';
import {
    buildDeckRenderInput,
    buildScreenshotPdf,
    buildScreenshotPptx,
    buildVectorPdf,
    decodeSlideDataUrls,
    exportArtifact,
    exportRoutePath,
} from '../servidor/estudio/exportar/exportar.mjs';
import { bundleStandaloneHtml } from '../servidor/estudio/artefatos/standalone.mjs';
import {
    commentsToAttachments,
    commentAttachmentsContext,
    messageContentWithCommentAttachments,
} from '../src/v2/criar/comentarios.ts';
import { carregarTs } from './_carregar_ts.mjs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AfwD/2Q==';
const HTML = '<!doctype html><html><head></head><body><h1>Artifact</h1></body></html>';
const manifest = { kind: 'html', renderer: 'html', exports: ['html', 'pdf'], title: 'Artifact' };
const temp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

// OD080 · comments.test.ts: ordered attachments, image-only notes, compact context.
test('OD080 · commentToAttachment mantém ordem e comentário', () => {
    const attachments = commentsToAttachments([
        { id: 'c1', filePath: 'deck.html', elementId: 'hero', note: '  Shorten title  ', text: 'Title', position: { x: 10.4, y: 20.5, width: 30, height: 9 }, selector: '[data-od-id="hero"]' },
        { id: 'c2', filePath: 'deck.html', elementId: 'chart', note: 'Fix chart' },
    ]);
    assert.deepEqual(attachments.map(({ id, order, comment }) => ({ id, order, comment })), [
        { id: 'c1', order: 1, comment: 'Shorten title' },
        { id: 'c2', order: 2, comment: 'Fix chart' },
    ]);
    assert.deepEqual(attachments[0].pagePosition, { x: 10, y: 21, width: 30, height: 9 });
});

test('OD080 · comentários com imagens preservam anexos e geram texto substituto', () => {
    const [attachment] = commentsToAttachments([{
        id: 'c1', filePath: 'deck.html', note: '',
        attachments: [
            { path: 'uploads/reference.png', name: 'reference.png' },
            { path: 'uploads/reference.png', name: 'duplicate.png' },
        ],
    }]);
    assert.equal(attachment.comment, 'Use the attached image as the comment reference.');
    assert.deepEqual(attachment.imageAttachments, [
        { path: 'uploads/reference.png', name: 'reference.png' },
    ]);
    assert.match(commentAttachmentsContext([attachment]), /imagem anexada: reference\.png \(uploads\/reference\.png\)/);
});

test('OD080 · comentário pod normaliza membros, estilo, slide e fallback plural', () => {
    const [attachment] = commentsToAttachments([{
        id: 'c-pod',
        filePath: 'deck.html',
        note: ' ',
        selectionKind: 'pod',
        memberCount: 9,
        podMembers: [
            { elementId: 'a', selector: '[data-od-id="a"]' },
            { elementId: '', selector: '.invalid' },
        ],
        slideIndex: 2,
        style: { color: ' red  ', ignored: 42 },
        attachments: [
            { path: 'a.png' },
            { path: 'b.png', name: 'B' },
        ],
    }]);
    assert.equal(attachment.comment, 'Use the 2 attached images as the comment reference.');
    assert.equal(attachment.selectionKind, 'pod');
    assert.equal(attachment.memberCount, 1);
    assert.equal(attachment.slideIndex, 2);
    assert.deepEqual(attachment.style, { color: 'red' });
    assert.deepEqual(attachment.podMembers, [
        { elementId: 'a', selector: '[data-od-id="a"]' },
    ]);
});

test('OD080 · comentário sem nota nem imagem fica sem instrução visual', () => {
    const [attachment] = commentsToAttachments([{
        id: 'c-empty',
        filePath: 'index.html',
        note: ' ',
        selectionKind: 'pod',
        memberCount: 2.6,
        position: { x: Number.NaN, y: 2.6 },
    }]);
    assert.equal(attachment.comment, '');
    assert.equal(attachment.memberCount, 3);
    assert.deepEqual(attachment.pagePosition, { x: 0, y: 3, width: 0, height: 0 });
    assert.equal(attachment.podMembers, undefined);
    assert.equal(attachment.imageAttachments, undefined);
    assert.equal(attachment.style, undefined);
});

test('OD080 · próximo pedido recebe alvo estruturado sem exceder limites de contexto', () => {
    const [attachment] = commentsToAttachments([{
        id: 'c3', filePath: 'index.html', elementId: 'hero', note: 'Make it factual',
        selector: '[data-od-id="hero"]', text: 'Title '.repeat(50), htmlHint: '<h1>'.repeat(100),
    }]);
    const context = commentAttachmentsContext([attachment]);
    assert.match(context, /seletor: \[data-od-id="hero"\]/);
    assert.match(context, /comentário: Make it factual/);
    assert.ok(attachment.currentText.length <= 160);
    assert.ok(attachment.htmlHint.length <= 180);
    assert.match(
        messageContentWithCommentAttachments('  Change this  ', [attachment]),
        /Change this[\s\S]*<attached-preview-comments>[\s\S]*Escopo estrito/,
    );
    assert.match(messageContentWithCommentAttachments('', [attachment]), /\(Sem instrução textual adicional\.\)/);
    assert.equal(messageContentWithCommentAttachments('Keep unchanged', []), 'Keep unchanged');
});

// OD081 · apps/web/tests/edit-mode/bridge.test.ts: target discovery and source mapping.
test('OD081 · bridge enumera somente elementos mapeáveis da fonte', async () => {
    const { buildManualEditBridge } = await carregarTs(
        new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
    );
    const document = buildManualEditBridge('<main data-od-id="hero">Hero</main>');
    assert.match(document, /function isSourceMappable\(el\)/);
    assert.match(document, /function allTargets\(\)/);
    assert.match(document, /od-edit-targets/);
    assert.match(document, /data-od-source-path/);
});

test('OD081 · bridge confirma alterações de estilo e preserva a versão recebida', async () => {
    const { buildManualEditBridge } = await carregarTs(
        new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
    );
    const document = buildManualEditBridge('<main data-od-id="hero">Hero</main>');
    assert.match(document, /function applyPreviewStyles\(id, styles, version\)/);
    assert.match(document, /od-edit-preview-style-applied/);
    assert.match(document, /version: Number\(version\) \|\| 0/);
    assert.match(document, /message\.type === 'od-edit-preview-style'/);
});

// OD082 · deck-export.test.ts and import-export route contracts.
test('OD082 · decodifica PNG/JPEG e recusa data URLs inválidas', () => {
    const [png] = decodeSlideDataUrls([PNG]);
    const [jpeg] = decodeSlideDataUrls([JPEG]);
    assert.equal(png.mimeType, 'image/png');
    assert.equal(png.bytes.subarray(0, 4).toString('hex'), '89504e47');
    assert.equal(jpeg.mimeType, 'image/jpeg');
    assert.equal(jpeg.bytes.subarray(0, 2).toString('hex'), 'ffd8');
    assert.throws(() => decodeSlideDataUrls(['data:text/plain;base64,aGk=']), /não é PNG\/JPEG/);
    assert.throws(() => decodeSlideDataUrls('bad'), /lista/);
});

test('OD082 · render input injeta base relativo e valida HTML/dimensões', () => {
    const rendered = buildDeckRenderInput({ html: '<html><head></head><body>Slide</body></html>', baseHref: 'file:///tmp/p/' });
    assert.match(rendered.html, /<base href="file:\/\/\/tmp\/p\/">/);
    assert.equal(rendered.width, 1280);
    assert.throws(() => buildDeckRenderInput({ html: ' ', width: 100 }), /HTML de deck obrigatório/);
    assert.throws(() => buildDeckRenderInput({ html: '<p>x</p>', width: 10 }), /dimensões do deck inválidas/);
});

test('OD082 · exporta screenshots por factories injetadas e preserva parâmetros', async () => {
    const slides = [{ bytes: Buffer.from('png') }];
    const pdf = await buildScreenshotPdf(slides, { pdfFactory: async (value) => value, width: 960, height: 540 });
    const pptx = await buildScreenshotPptx(slides, { pptxFactory: async (value) => value, width: 1280, height: 720 });
    assert.deepEqual(pdf.page, { width: 960, height: 540 });
    assert.equal(pdf.mode, 'screenshot');
    assert.deepEqual(pptx.layout, { width: 1280, height: 720 });
    assert.equal(pptx.mode, 'screenshot');
    await assert.rejects(buildScreenshotPdf(slides));
});

test('OD082 · exportArtifact usa o renderizador de janela para PDF, PPTX e imagem', async () => {
    const root = temp('estudio-od082-');
    const calls = [];
    try {
        for (const format of ['pdf', 'pptx', 'png']) {
            const result = await exportArtifact({
                html: HTML,
                projectDir: root,
                format,
                renderer: {
                    renderSlides: async (input) => {
                        calls.push(input);
                        return [{ bytes: Buffer.from('page') }];
                    },
                    pdfFactory: async () => Buffer.from('%PDF-test'),
                    pptxFactory: async () => Buffer.from('PK-test'),
                },
            });
            assert.equal(result.format, format);
            assert.ok(Buffer.isBuffer(result.bytes));
        }
        assert.equal(calls.length, 3);
        assert.match(calls[0].html, /<base href=/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// OD083 · import-export-routes.test.ts PDF vector route.
test('OD083 · PDF vetorial entrega HTML e opções ao exportador de janela', async () => {
    let received;
    const result = await buildVectorPdf({
        html: HTML,
        fileName: 'deck.pdf',
        windowExporter: async (input) => { received = input; return { ok: true, path: 'deck.pdf' }; },
    });
    assert.deepEqual(received, {
        html: HTML, fileName: 'deck.pdf', printBackground: true,
        preferCSSPageSize: true, rasterize: false,
    });
    assert.deepEqual(result, { ok: true, path: 'deck.pdf' });
});

test('OD083 · propaga falha do exportador vetorial', async () => {
    await assert.rejects(buildVectorPdf({
        html: HTML,
        windowExporter: async () => { throw Object.assign(new Error('window failed'), { code: 'EIO' }); },
    }), { code: 'EIO' });
});

// OD084 · export-cli-routing.test.ts + standalone-html.test.ts.
test('OD084 · CLI direciona cada formato ao exportador correto', () => {
    assert.equal(exportRoutePath('html'), 'export/html');
    assert.equal(exportRoutePath('pptx'), 'export/pptx');
    assert.equal(exportRoutePath('image'), 'export/image');
    assert.equal(exportRoutePath('pdf'), 'export/pdf-image');
    assert.equal(exportRoutePath('unknown'), 'export/pdf-image');
});

test('OD084 · HTML standalone inlina CSS/imagem locais e registra dependências externas', async () => {
    const root = temp('estudio-od084-');
    try {
        fs.writeFileSync(path.join(root, 'site.css'), 'h1 { color: red; }');
        fs.writeFileSync(path.join(root, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
        const result = await bundleStandaloneHtml({
            projectDir: root,
            entry: 'index.html',
            html: '<head><link rel="stylesheet" href="site.css"><script src="https://cdn.test/app.js"></script></head><img src="icon.svg">',
        });
        assert.match(result.html, /<style/);
        assert.match(result.html, /data:image\/svg\+xml;base64/);
        assert.deepEqual(result.dependencies, [
            { type: 'script', url: 'https://cdn.test/app.js' },
            { type: 'src', url: 'https://cdn.test/app.js' },
        ]);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// OD089 · artifacts/create.test.ts.
test('OD089 · cria arquivo e manifesto inferido com digest e gravação exclusiva', () => {
    const root = temp('estudio-od089-');
    try {
        const result = createProjectArtifactFile({ projectDir: root, fileName: 'deck.html', content: HTML });
        assert.equal(result.sha256.length, 64);
        assert.equal(fs.readFileSync(path.join(root, 'deck.html'), 'utf8'), HTML);
        assert.equal(result.manifest.kind, 'deck');
        assert.equal(result.manifest.entry, 'deck.html');
        assert.throws(() => createProjectArtifactFile({ projectDir: root, fileName: 'deck.html', content: 'x' }), /EEXIST/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD089 · mantém manifesto explícito em entrada aninhada', () => {
    const root = temp('estudio-od089-nested-');
    try {
        const result = createProjectArtifactFile({
            projectDir: root, fileName: 'draft/report.html', content: HTML,
            manifest: { ...manifest, title: 'Nested' },
        });
        assert.equal(result.manifest.entry, 'draft/report.html');
        assert.equal(result.manifest.title, 'Nested');
        assert.equal(fs.existsSync(path.join(root, 'draft/report.html.manifest.json')), true);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD089 · recusa conteúdo vazio, manifesto ausente e arquivo preexistente sem sobrescrever', () => {
    const root = temp('estudio-od089-errors-');
    try {
        assert.throws(() => createProjectArtifactFile({ projectDir: root, fileName: 'x.jsx', content: 'x' }), { code: 'ARTIFACT_MANIFEST_REQUIRED' });
        assert.throws(() => createProjectArtifactFile({ projectDir: root, fileName: 'x.html', content: '', manifest }), /conteúdo vazio/);
        fs.writeFileSync(path.join(root, 'same.html'), 'original');
        assert.throws(() => createProjectArtifactFile({ projectDir: root, fileName: 'same.html', content: HTML, manifest }), { code: 'EEXIST' });
        assert.equal(fs.readFileSync(path.join(root, 'same.html'), 'utf8'), 'original');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// OD090 · artifacts/create.test.ts request body and HTTP response handling.
test('OD090 · request body usa UTF-8, marca artefato e proíbe sobrescrita', () => {
    assert.deepEqual(buildCreateArtifactRequestBody({ projectId: 'p1', name: 'index.html', content: HTML }), {
        projeto: 'p1', nome: 'index.html', conteudo: HTML, encoding: 'utf8', manifesto: undefined, artifact: true, overwrite: false,
    });
});

test('OD090 · POST envia corpo e headers e analisa resposta JSON', async () => {
    let request;
    const response = await postCreateArtifactRequest({
        baseUrl: 'http://127.0.0.1:3030/', projectId: 'p/1',
        input: { name: 'index.html', content: HTML, manifest },
        headers: { 'x-koema-token': 'test' },
        fetchImpl: async (url, options) => {
            request = { url, options };
            return new Response('{"saved":true}', { status: 200 });
        },
    });
    assert.equal(request.url, 'http://127.0.0.1:3030/api/k/estudio/artifacts');
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.headers['x-koema-token'], 'test');
    assert.equal(JSON.parse(request.options.body).overwrite, false);
    assert.deepEqual(response, { saved: true });
});

test('OD090 · POST preserva respostas texto e HTTP errors com status/detalhes', async () => {
    const text = await postCreateArtifactRequest({
        baseUrl: 'http://localhost', projectId: 'p1', input: { name: 'a.html', content: HTML, manifest },
        fetchImpl: async () => new Response('plain error', { status: 200 }),
    });
    assert.deepEqual(text, { message: 'plain error' });
    await assert.rejects(postCreateArtifactRequest({
        baseUrl: 'http://localhost', projectId: 'p1', input: { name: 'a.html', content: HTML },
        fetchImpl: async () => new Response('{"reason":"denied"}', { status: 409 }),
    }), { status: 409, details: { reason: 'denied' } });
});

// OD091 · artifacts-cli.test.ts explicit project, input and manifest paths adapted to local workspace.
test('OD091 · CLI cria artefato local e aplica manifesto explícito', () => {
    const root = temp('estudio-od091-');
    try {
        fs.writeFileSync(path.join(root, 'in.html'), HTML);
        fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest));
        const result = runArtifactsCli(['create', 'in.html', 'saved.html', '--manifest', 'manifest.json'], {
            projectDir: path.join(root, 'project'), cwd: root,
        });
        assert.equal(result.fileName, 'saved.html');
        assert.equal(result.bytes, Buffer.byteLength(HTML));
        assert.equal(result.manifest.entry, 'saved.html');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD091 · CLI exige comando e caminhos e propaga erros de input/JSON', () => {
    assert.throws(() => runArtifactsCli([]), /uso:/);
    assert.throws(() => runArtifactsCli(['create', 'in.html']), /uso:/);
    const root = temp('estudio-od091-errors-');
    try {
        fs.writeFileSync(path.join(root, 'in.html'), HTML);
        fs.writeFileSync(path.join(root, 'broken.json'), '{');
        assert.throws(() => runArtifactsCli(['create', 'in.html', 'x.html', '--manifest', 'broken.json'], {
            projectDir: path.join(root, 'project'), cwd: root,
        }), /JSON|position/i);
        assert.throws(() => runArtifactsCli(['create', 'missing.html', 'x.html'], {
            projectDir: path.join(root, 'project'), cwd: root,
        }), { code: 'ENOENT' });
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
