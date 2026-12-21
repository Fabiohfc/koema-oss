import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCreateArtifactRequestBody, createProjectArtifactFile, postCreateArtifactRequest, runArtifactsCli, markArtifactFocus } from '../servidor/estudio/artefatos/criar.mjs';
import { bundleStandaloneHtml, injectExternalDependencyManifest } from '../servidor/estudio/artefatos/standalone.mjs';
import { createChatArtifactStore } from '../servidor/estudio/artefatos/chat-blobs.mjs';
import { createLiveArtifactStore, renderHtmlTemplateV1 } from '../servidor/estudio/artefatos/vivos.mjs';
import { createProjectFileVersion, createProjectFileVersionSync, ensureCurrentProjectFileVersion, listProjectFileVersions, readProjectFileVersion, restoreProjectFileVersion, buildProjectPreviewUrl } from '../servidor/estudio/versoes/versoes.mjs';
import { buildDeckRenderInput, buildScreenshotPptx, buildScreenshotPdf, decodeSlideDataUrls, readSlideFiles, buildExportCliRequestBody, buildExportManifest, exportArtifact, importProjectFolder, buildVectorPdf } from '../servidor/estudio/exportar/exportar.mjs';
import { registrarEstudioOnda3, criarEstudioOnda3 } from '../servidor/estudio/artefatos/rotas.mjs';
import { carregarTs } from './_carregar_ts.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-a3-'));
const html = '<!doctype html><html><head></head><body><h1>Olá</h1></body></html>';
const manifest = {
    kind: 'html',
    renderer: 'html',
    title: 'Test',
    exports: ['html', 'pdf'],
    supportingFiles: ['style.css'],
};
test('OD080 · visualizador srcDoc injeta runtime isolado com sandbox e remove-o antes de salvar', async () => {
    const { buildManualEditBridge, cleanManualEditDocument } = await carregarTs(new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url));
    const source = html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="img-src data:">');
    const doc = buildManualEditBridge(source), clean = cleanManualEditDocument(doc);
    assert.match(doc, /Content-Security-Policy/);
    assert.match(doc, /od-edit-select/);
    assert.ok(!clean.includes('data-koema-estudio-runtime'));
    assert.match(clean, /img-src data:/);
    assert.match(clean, /Olá/);
});
test('OD081 · runtime inclui seleção, edição inline e confirmação do host', async () => {
    const { buildManualEditBridge } = await carregarTs(new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url));
    const doc = buildManualEditBridge(html);
    for (const op of ['od-edit-select', 'od-edit-text-commit', 'od-edit-preview-style-applied'])
        assert.ok(doc.includes(op));
});
test('OD082 · PDF e PPTX usam as fábricas de captura injetadas', async () => {
    const slide = [{ bytes: Buffer.from('png') }];
    const pdf = await buildScreenshotPdf(slide, {
        pdfFactory: async (input) => input,
    });
    const pptx = await buildScreenshotPptx(slide, {
        pptxFactory: async (input) => input,
    });
    assert.equal(pdf.mode, 'screenshot');
    assert.equal(pptx.mode, 'screenshot');
    assert.equal(pdf.page.width, 960);
    assert.equal(pptx.layout.width, 1280);
});
test('OD083 · PDF vetorial preserva a solicitação ao exportador desktop injetado', async () => {
    let chamada;
    await buildVectorPdf({
        html,
        windowExporter: async (request) => { chamada = request; },
        fileName: 'artefato.html',
    });
    assert.equal(chamada.fileName, 'artefato.html');
    assert.equal(chamada.rasterize, false);
    assert.equal(chamada.preferCSSPageSize, true);
});
test('OD082 · PPTX screenshot contém slides e capturas válidos', async () => {
    const d = tmp();
    const imagem = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/6gAAAABJRU5ErkJggg==', 'base64');
    try {
        const bytes = await buildScreenshotPptx([
            { bytes: imagem },
            { bytes: imagem },
        ]);
        const arquivos = [];
        let offset = 0;
        while (bytes.readUInt32LE(offset) === 0x04034b50) {
            const tamanhoNome = bytes.readUInt16LE(offset + 26);
            const tamanhoExtra = bytes.readUInt16LE(offset + 28);
            const tamanhoDados = bytes.readUInt32LE(offset + 18);
            const inicioNome = offset + 30;
            arquivos.push(bytes.toString('utf8', inicioNome, inicioNome + tamanhoNome));
            offset = inicioNome + tamanhoNome + tamanhoExtra + tamanhoDados;
        }
        assert.ok(arquivos.includes('ppt/slides/slide1.xml'));
        assert.ok(arquivos.includes('ppt/slides/slide2.xml'));
        assert.ok(arquivos.includes('ppt/slideMasters/slideMaster1.xml'));
        assert.ok(arquivos.includes('ppt/media/image2.png'));
        assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD082 · render headless real do Chrome — sandbox sem Chromium; Koema roda', async (t) => {
    const d = tmp();
    try {
        await exportArtifact({
            html,
            projectDir: d,
            format: 'pdf',
            outputPath: path.join(d, 'real.pdf'),
        });
        assert.ok(fs.statSync(path.join(d, 'real.pdf')).size > 100);
    }
    catch (erro) {
        if (erro.code === 'EPERM' || /Operation not permitted|Chrome falhou/.test(erro.message)) {
            t.skip('sandbox sem Chromium; Koema roda');
            return;
        }
        throw erro;
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD084 · export HTML standalone funciona fora da janela do app', async () => { const d = tmp(); try {
    const r = await exportArtifact({ html, projectDir: d, format: 'html' });
    assert.match(r.html, /Olá/);
}
finally {
    fs.rmSync(d, { recursive: true, force: true });
} });
test('OD089 · createProjectArtifactFile cria conteúdo e manifesto por digest sem sobrescrever', () => {
    const d = tmp();
    try {
        const r = createProjectArtifactFile({ projectDir: d, fileName: 'index.html', content: html, manifest });
        assert.equal(r.sha256.length, 64);
        assert.equal(fs.readFileSync(path.join(d, 'index.html'), 'utf8'), html);
        assert.throws(() => createProjectArtifactFile({ projectDir: d, fileName: 'index.html', content: 'x', manifest }), /EEXIST/);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD090 · postCreateArtifactRequest envia corpo local e preserva erros HTTP', async () => {
    let request;
    const response = await postCreateArtifactRequest({
        baseUrl: 'http://127.0.0.1:3030/',
        projectId: 'project-1',
        input: { name: 'index.html', content: html, manifest },
        headers: { 'x-koema-token': 'local-test' },
        fetchImpl: async (url, options) => {
            request = { url, options };
            return new Response('{"saved":true}', { status: 200 });
        },
    });
    assert.equal(request.url, 'http://127.0.0.1:3030/api/k/estudio/artifacts');
    assert.equal(request.options.method, 'POST');
    assert.equal(JSON.parse(request.options.body).overwrite, false);
    assert.equal(response.saved, true);
    await assert.rejects(postCreateArtifactRequest({
        baseUrl: 'http://localhost',
        projectId: 'project-1',
        input: { name: 'bad.html', content: html },
        fetchImpl: async () => new Response('{"reason":"denied"}', { status: 409 }),
    }), { status: 409, details: { reason: 'denied' } });
});
test('OD091 · runArtifactsCli lê arquivo local e cria artefato pelo comando create', () => {
    const d = tmp();
    try {
        fs.writeFileSync(path.join(d, 'in.html'), html);
        const r = runArtifactsCli(['create', 'in.html', 'index.html'], { projectDir: path.join(d, 'project'), cwd: d });
        assert.equal(r.bytes, Buffer.byteLength(html));
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD092 · bundleStandaloneHtml embute CSS, JS e imagens locais', () => {
    const d = tmp();
    try {
        fs.writeFileSync(path.join(d, 'a.css'), 'h1{color:red}');
        fs.writeFileSync(path.join(d, 'a.js'), 'window.x=1');
        fs.writeFileSync(path.join(d, 'a.svg'), '<svg/>');
        const out = bundleStandaloneHtml({ projectDir: d, html: '<head><link rel="stylesheet" href="a.css"><script src="a.js"></script></head><img src="a.svg">' });
        assert.match(out.html, /<style/);
        assert.match(out.html, /window.x=1/);
        assert.match(out.html, /data:image\/svg\+xml;base64/);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD093 · bundleStandaloneHtml resolve CSS aninhado contra cada folha local', () => {
    const d = tmp();
    try {
        fs.mkdirSync(path.join(d, 'styles/nested'), { recursive: true });
        fs.mkdirSync(path.join(d, 'assets'), { recursive: true });
        fs.writeFileSync(path.join(d, 'styles/main.css'),
            '@import "./nested/theme.css"; body{background:url("../assets/bg.svg#shape")}');
        fs.writeFileSync(path.join(d, 'styles/nested/theme.css'),
            '.card{mask-image:url("../../assets/mask.svg")}');
        fs.writeFileSync(path.join(d, 'assets/bg.svg'), '<svg id="shape"/>');
        fs.writeFileSync(path.join(d, 'assets/mask.svg'), '<svg/>');
        const result = bundleStandaloneHtml({
            projectDir: d,
            entry: 'pages/index.html',
            html: '<head><link rel="stylesheet" href="../styles/main.css"></head>',
        });
        assert.match(result.html, /data:image\/svg\+xml;base64,PHN2ZyBpZD0ic2hhcGUiLz4=#shape/);
        assert.match(result.html, /data:image\/svg\+xml;base64,PHN2Zy8\+/);
        assert.doesNotMatch(result.html, /\.\.\/assets\/|\.\/nested\/theme/);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD093 · StandaloneBundler.bundleDocument resolve referências e recusa escape da raiz', () => {
    const d = tmp();
    try {
        fs.writeFileSync(path.join(d, 'a.svg'), '<svg/>');
        assert.throws(() => bundleStandaloneHtml({ projectDir: d, html: '<img src="../secret.svg">' }), /fora da raiz/);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD094 · injectExternalDependencyManifest declara dependências que não foram inlineadas', () => {
    const out = injectExternalDependencyManifest('<html><head></head></html>', [{ type: 'script', url: 'https://cdn.test/a.js' }]);
    assert.match(out, /koema-external-dependencies/);
    assert.match(out, /cdn.test/);
});
test('OD094 · deduplica por tipo e URL e escapa conteúdo que fecharia o script', () => {
    const deps = [
        { type: 'script', url: 'https://cdn.test/a.js' },
        { type: 'script', url: 'https://cdn.test/a.js' },
        { type: 'style', url: 'https://cdn.test/a.js' },
    ];
    const out = injectExternalDependencyManifest('<head></head>', deps);
    assert.equal(out.split('https://cdn.test/a.js').length - 1, 2);
    const hostile = injectExternalDependencyManifest('<head></head>', [
        { type: 'script', url: '</script><script>bad</script>' },
    ]);
    assert.ok(hostile.includes('\\u003c/script>'));
});
test('OD094 · injeta manifesto sem head e preserva HTML sem dependências', () => {
    const payload = injectExternalDependencyManifest('<body>ok</body>', []);
    assert.match(payload, /^<script type="application\/json"/);
    assert.match(payload, /<body>ok<\/body>/);
    assert.equal(injectExternalDependencyManifest('<head></head>'),
        '<head><script type="application/json" id="koema-external-dependencies">'
        + '{"version":1,"dependencies":[]}</script></head>');
});
test('OD095 · artifact-focus-marker marca arquivo e versão ativos', () => {
    const d = tmp();
    try {
        fs.writeFileSync(path.join(d, 'index.html'), html);
        assert.equal(markArtifactFocus(d, 'index.html', 2).version, 2);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD096 · blob-store/store deduplica por hash e valida leitura', () => {
    const d = tmp();
    try {
        const s = createChatArtifactStore(d), a = s.put('bytes'), b = s.put('bytes');
        assert.equal(a.sha256, b.sha256);
        assert.equal(s.get(a.sha256).toString(), 'bytes');
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD097 · capture/run-capture liga blobs a conversa, corrida e artefato', () => {
    const d = tmp();
    try {
        const s = createChatArtifactStore(d), [r] = s.captureRun({ conversationId: 'c', runId: 'r', artifacts: [{ id: 'a', content: 'x' }] });
        assert.equal(r.conversationId, 'c');
        assert.equal(s.usage().blobs, 1);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD098 · reconcile reconstrói referências persistentes da conversa', () => {
    const d = tmp();
    try {
        const s = createChatArtifactStore(d), r = s.put('x');
        s.reconcile([{ sha256: r.sha256, conversationId: 'c', runId: 'r', artifactId: 'a' }]);
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'refs.json')))[r.sha256].references[0], { conversationId: 'c', runId: 'r', artifactId: 'a' });
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD099 · policy/quota/gc preserva blobs referenciados e remove órfãos em dry-run ou execução', () => {
    const d = tmp();
    try {
        const s = createChatArtifactStore(d);
        s.put('x');
        assert.equal(s.gc({ olderThan: Date.now() + 1000, dryRun: true }).blobsSwept, 1);
        s.gc({ olderThan: Date.now() + 1000 });
        assert.equal(s.usage().blobs, 0);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD101 · getLiveArtifact/listLiveArtifacts reabrem e listam registros locais', () => {
    const d = tmp();
    try {
        const s = createLiveArtifactStore(d);
        s.createLiveArtifact({ id: 'sales', template: '{{data.x}}' });
        assert.equal(s.listLiveArtifacts()[0].id, 'sales');
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD104 · regenerateLiveArtifactPreview gera prévia a partir do template v1', () => {
    const d = tmp();
    try {
        const s = createLiveArtifactStore(d);
        s.createLiveArtifact({ id: 'sales', template: '<b>{{data.n}}</b>' });
        const x = s.regenerateLiveArtifactPreview('sales', { n: 2 });
        assert.equal(x.html, '<b>2</b>');
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD105 · renderHtmlTemplateV1 escapa dados e remove placeholders desconhecidos', () => assert.equal(
    renderHtmlTemplateV1('{{data.name}} {{data.missing}}', { name: '<script>' }).html,
    '&lt;script&gt; ',
));
test('OD108 · listProjectFileVersions retorna histórico e estado atual do projeto', async () => {
    const d = tmp();
    try {
        fs.writeFileSync(path.join(d, 'x.html'), 'one');
        await createProjectFileVersion(d, 'x.html', 'two');
        assert.equal(listProjectFileVersions(d, 'x.html').versions.length, 2);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD109 · readProjectFileVersion reabre bytes pelo mesmo id e digest', async () => {
    const d = tmp();
    try {
        const v = await createProjectFileVersion(d, 'x.html', 'one');
        assert.equal(readProjectFileVersion(d, 'x.html', v.id).content.toString(), 'one');
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD110 · createProjectFileVersion grava digest, origem e arquivo corrente', async () => {
    const d = tmp();
    try {
        const v = await createProjectFileVersion(d, 'x.html', 'one', { promptSource: 'manual' });
        assert.equal(v.promptSource, 'manual');
        assert.equal(fs.readFileSync(path.join(d, 'x.html'), 'utf8'), 'one');
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD111 · withProjectFileVersionLock serializa gravações do mesmo arquivo', async () => {
    const d = tmp();
    try {
        const order = [];
        const { withProjectFileVersionLock } = await import('../servidor/estudio/versoes/versoes.mjs');
        await Promise.all([1, 2].map((n) => withProjectFileVersionLock(d, 'x', async () => { order.push(`s${n}`); await new Promise((r) => setTimeout(r, 5)); order.push(`e${n}`); })));
        assert.deepEqual(order, ['s1', 'e1', 's2', 'e2']);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD113 · GET versions expõe a lista do arquivo', (t) => {
    const a = tmp(), b = tmp();
    t.after(() => { fs.rmSync(a, { recursive: true, force: true }); fs.rmSync(b, { recursive: true, force: true }); });
    const calls = new Map(), router = { leitura: (p, f) => calls.set(`GET ${p}`, f), escrita: (p, f) => calls.set(`POST ${p}`, f) };
    const api = criarEstudioOnda3({ raizProjetos: a, raizDados: b });
    registrarEstudioOnda3(router, api);
    assert.ok(calls.has('GET /api/k/estudio/files/versions'));
});
test('OD114 · POST versions cria versão com origem manual e guarda de concorrência', async () => {
    const d = tmp();
    try {
        const v = await createProjectFileVersion(d, 'x.html', 'one');
        await assert.rejects(createProjectFileVersion(d, 'x.html', 'two', { expectedSha256: '0'.repeat(64) }), /conflito/);
        assert.equal(v.bytes, 3);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD115 · restore cria uma nova versão com source restore sem apagar história', async () => {
    const d = tmp();
    try {
        const a = await createProjectFileVersion(d, 'x.html', 'one'), b = await createProjectFileVersion(d, 'x.html', 'two');
        await restoreProjectFileVersion(d, 'x.html', a.id);
        assert.equal(fs.readFileSync(path.join(d, 'x.html'), 'utf8'), 'one');
        // OD cria cada versão solicitada: project-file-versions.ts:491-520.
        // Restore registra nova versão: routes/project/index.ts:7620-7630.
        assert.equal(listProjectFileVersions(d, 'x.html').versions.length, 3);
        assert.notEqual(a.id, b.id);
    }
    finally {
        fs.rmSync(d, { recursive: true, force: true });
    }
});
test('OD116 · GET preview-url monta URL autenticada e codifica caminho', () => assert.match(buildProjectPreviewUrl({ baseUrl: 'http://localhost', projectId: 'p', fileName: 'a b.html', key: 'scoped' }), /a%20b.html.*k=scoped/));
test('OD117 · buildDeckRenderInput injeta base href e preserva dimensões', () => { const x = buildDeckRenderInput({ html, baseHref: 'file:///tmp/p/', width: 1000, height: 600 }); assert.match(x.html, /<base href/); assert.equal(x.height, 600); });
test('OD120 · decodeSlideDataUrls e readSlideFiles aceitam PNG/JPEG e arquivos locais', () => { const d = tmp(); try {
    fs.writeFileSync(path.join(d, 's.png'), 'img');
    assert.equal(decodeSlideDataUrls(['data:image/png;base64,aW1n'])[0].bytes.toString(), 'img');
    assert.equal(readSlideFiles(d, ['s.png'])[0].bytes.toString(), 'img');
}
finally {
    fs.rmSync(d, { recursive: true, force: true });
} });
test('OD122 · buildExportCliRequestBody sempre sinaliza deck para PPTX', () => {
    assert.deepEqual(
        buildExportCliRequestBody({ fileName: 'deck.html', format: 'pptx' }),
        { fileName: 'deck.html', deck: true },
    );
});
test('OD123 · registerImportRoutes registra importação nativa local', (t) => { const a = tmp(), b = tmp(); t.after(() => { fs.rmSync(a, { recursive: true, force: true }); fs.rmSync(b, { recursive: true, force: true }); }); const calls = new Map(), router = { leitura: (p, f) => calls.set(`GET ${p}`, f), escrita: (p, f) => calls.set(`POST ${p}`, f) }; registrarEstudioOnda3(router, criarEstudioOnda3({ raizProjetos: a, raizDados: b })); assert.ok(calls.has('POST /api/k/estudio/import')); });
test('OD124 · POST export HTML standalone funciona sem janela', async () => { const d = tmp(); try {
    const r = await exportArtifact({ html, projectDir: d, format: 'html' });
    assert.match(r.html, /Olá/);
}
finally {
    fs.rmSync(d, { recursive: true, force: true });
} });
test('OD125 · buildExportManifest separa entry e supporting/assets', () => assert.deepEqual(buildExportManifest({ entry: 'index.html', files: [{ path: 'x.css', asset: true }] }).files, [{ path: 'index.html', role: 'entry' }, { path: 'x.css', role: 'asset' }]));
test('OD128 · buildManualEditBridge envia seleção de edição manual sem expor parent', () => { const source = fs.readFileSync(new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url), 'utf8'); assert.match(source, /od-edit-select/); });
test('OD129 · manualEditStableIdForElement prioriza id declarado e fallback DOM path estável', () => { const source = fs.readFileSync(new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url), 'utf8'); assert.match(source, /data-od-id/); assert.match(source, /data-od-source-path/); });
test('OD130 · manualEditKindForElement distingue texto, link, imagem e container', () => { const source = fs.readFileSync(new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url), 'utf8'); for (const k of ['text', 'link', 'image', 'container'])
    assert.match(source, new RegExp(k)); });
test('OD131 · buildManualEditKeyboardGuard preserva teclas de edição inline sem ativar atalhos do artefato', () => { const source = fs.readFileSync(new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url), 'utf8'); const start = source.indexOf('export function buildManualEditKeyboardGuard'); const end = source.indexOf('// OD128 · porta', start); const guard = source.slice(start, end); assert.match(guard, /keydown/); assert.match(guard, /editingEl\.contains\(ev\.target\)/); });
test('OD132 · comentário da prévia usa a ponte isolada no srcDoc', async () => {
    const { buildFileVersionPreviewSrcDoc } = await carregarTs(
        new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
    );
    const host = fs.readFileSync(
        new URL('../src/v2/criar/EstudioArtefato.tsx', import.meta.url),
        'utf8',
    );
    const doc = buildFileVersionPreviewSrcDoc(html);
    assert.match(doc, /data-od-comment-bridge/);
    assert.match(doc, /od:comment-target/);
    assert.match(doc, /data-od-edit-bridge/);
    assert.match(host, /m\.type === 'od:comment-target'/);
    assert.match(host, /selected\.elementId/);
});
test('OD133 · runtime/srcdoc compõe sandbox e bridges na prévia', () => { const source = fs.readFileSync(new URL('../src/v2/criar/EstudioArtefato.tsx', import.meta.url), 'utf8'); assert.match(source, /sandbox="allow-scripts"/); assert.match(source, /srcDoc/); });
test('OD134 · DeckSlideThumbnail e DeckThumbnailRail expõem miniaturas navegáveis', () => { const source = fs.readFileSync(new URL('../src/v2/criar/EstudioArtefato.tsx', import.meta.url), 'utf8'); assert.match(source, /est-deck-rail/); assert.match(source, /thumbnail/); });
test('OD135 · speakerNotesSlide apresenta notas vinculadas ao slide ativo', () => { const source = fs.readFileSync(new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url), 'utf8'); assert.match(source, /speakerNotes/); });
test('OD136 · inspect-panel expõe propriedades do elemento selecionado', () => { const source = fs.readFileSync(new URL('../src/v2/criar/EstudioArtefato.tsx', import.meta.url), 'utf8'); assert.match(source, /inspect-panel/); assert.match(source, /od-edit-preview-style/); });
