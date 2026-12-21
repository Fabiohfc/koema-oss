import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {
    buildCreateArtifactRequestBody,
    createProjectArtifactFile,
    postCreateArtifactRequest,
    runArtifactsCli,
    runArtifactsHttpCli,
} from '../servidor/estudio/artefatos/criar.mjs';
import { bundleStandaloneHtml } from '../servidor/estudio/artefatos/standalone.mjs';
import { exportRoutePath } from '../servidor/estudio/exportar/exportar.mjs';
import { carregarTs } from './_carregar_ts.mjs';

const temp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const manifest = {
    kind: 'html',
    renderer: 'html',
    exports: ['html', 'pdf'],
    title: 'Landing',
};

// Portado de apps/web/tests/edit-mode/bridge.test.ts: target discovery contract.
test('OD081 · bridge filtra alvos sem mapeamento de origem', async () => {
    const { buildManualEditBridge } = await carregarTs(
        new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
    );
    const bridge = buildManualEditBridge('<main data-od-id="hero">Hero</main>');
    assert.match(bridge, /function isSourceMappable\(el\)/);
    assert.match(bridge, /function targetFrom\(el, includeOuterHtml\)/);
    assert.match(bridge, /if \(!isSourceMappable\(nodes\[i\]\)\) continue;/);
    assert.match(bridge, /od-edit-targets/);
    assert.match(bridge, /data-od-source-path/);
});

test('OD081 · bridge aplica estilos por id e responde com versão do patch', async () => {
    const { buildManualEditBridge } = await carregarTs(
        new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
    );
    const bridge = buildManualEditBridge(
        '<head><style data-od-inspect-overrides>[data-od-id="hero"] { color: red; }</style></head>',
    );
    assert.match(bridge, /function applyPreviewStyles\(id, styles, version\)/);
    assert.match(bridge, /type: 'od-edit-preview-style-applied'/);
    assert.match(bridge, /version: Number\(version\) \|\| 0, ok: true/);
    assert.match(bridge, /message\.type === 'od-edit-preview-style'/);
    assert.match(bridge, /type: 'od-edit-source-patch'/);
    assert.match(bridge, /kind: 'set-style', id: id, styles: styles \|\| \{\}/);
});

// Portado de apps/daemon/tests/export-cli-routing.test.ts.
test('OD084 · CLI direciona PDF ao exportador raster dedicado', () => {
    assert.equal(exportRoutePath('pdf'), 'export/pdf-image');
    assert.notEqual(exportRoutePath('pdf'), 'export');
});

test('OD084 · CLI direciona PPTX e imagem às rotas de captura', () => {
    assert.equal(exportRoutePath('pptx'), 'export/pptx');
    assert.equal(exportRoutePath('image'), 'export/image');
});

test('OD084 · CLI direciona HTML ao bundler standalone', () => {
    assert.equal(exportRoutePath('html'), 'export/html');
});

test('OD084 · cada formato de exportação tem rota dedicada', () => {
    for (const format of ['html', 'pdf', 'pptx', 'image']) {
        const route = exportRoutePath(format);
        assert.ok(route.startsWith('export/'));
        assert.notEqual(route, 'export');
    }
});

// Portado de apps/daemon/tests/artifacts/create.test.ts.
test('OD089 · corpo HTTP declara artefato sem permitir sobrescrita', () => {
    assert.deepEqual(buildCreateArtifactRequestBody({
        projectId: 'p1',
        name: 'index.html',
        content: '<!doctype html>',
    }), {
        projeto: 'p1',
        nome: 'index.html',
        conteudo: '<!doctype html>',
        encoding: 'utf8',
        manifesto: undefined,
        artifact: true,
        overwrite: false,
    });
});

test('OD089 · grava manifesto inferido e preserva erro de arquivo existente', () => {
    const root = temp('od089-create-');
    try {
        const result = createProjectArtifactFile({
            projectDir: root,
            fileName: 'deck.html',
            content: '<!doctype html><h1>Deck</h1>',
        });
        assert.equal(result.manifest.kind, 'deck');
        assert.equal(result.sha256, crypto.createHash('sha256')
            .update('<!doctype html><h1>Deck</h1>').digest('hex'));
        assert.equal(fs.readFileSync(path.join(root, 'deck.html'), 'utf8'), '<!doctype html><h1>Deck</h1>');
        assert.throws(() => createProjectArtifactFile({
            projectDir: root,
            fileName: 'deck.html',
            content: 'replacement',
        }), { code: 'EEXIST' });
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD089 · recusa manifesto ausente, nulo ou inválido antes de escrever', () => {
    const root = temp('od089-invalid-');
    try {
        for (const supplied of [undefined, null, { kind: 'react', exports: ['jsx'] }]) {
            assert.throws(() => createProjectArtifactFile({
                projectDir: root,
                fileName: 'Component.jsx',
                content: 'export default 1',
                manifest: supplied,
            }));
        }
        assert.deepEqual(fs.readdirSync(root), []);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD089 · persiste apoio PNG declarado no manifesto', () => {
    const root = temp('od089-assets-');
    try {
        fs.mkdirSync(path.join(root, 'assets'));
        fs.writeFileSync(path.join(root, 'assets/hero.png'), Buffer.from('png'));
        const result = createProjectArtifactFile({
            projectDir: root,
            fileName: 'landing.html',
            content: '<img src="assets/hero.png">',
            manifest: { ...manifest, supportingFiles: ['assets/hero.png'] },
        });
        assert.deepEqual(result.manifest.supportingFiles, ['assets/hero.png']);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD089 · cria entrada aninhada com manifesto normalizado', () => {
    const root = temp('od089-nested-');
    try {
        const result = createProjectArtifactFile({
            projectDir: root,
            fileName: 'reports/deck.html',
            content: '<h1>Nested</h1>',
            manifest: { ...manifest, title: 'Nested Deck' },
        });
        assert.equal(result.manifest.entry, 'reports/deck.html');
        assert.equal(result.manifest.title, 'Nested Deck');
        assert.equal(fs.readFileSync(path.join(root, 'reports/deck.html'), 'utf8'), '<h1>Nested</h1>');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// Portado de apps/daemon/tests/artifacts/create.test.ts (request helper).
test('OD090 · POST envia corpo do artefato e devolve resposta JSON', async () => {
    let request;
    const result = await postCreateArtifactRequest({
        baseUrl: 'http://localhost/',
        projectId: 'p 1',
        input: { name: 'index.html', content: '<h1>x</h1>', manifest },
        headers: { authorization: 'local-test' },
        fetchImpl: async (url, options) => {
            request = { url, options };
            return new Response('{"file":{"name":"index.html"}}', { status: 200 });
        },
    });
    assert.equal(request.url, 'http://localhost/api/k/estudio/artifacts');
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.headers.authorization, 'local-test');
    assert.deepEqual(JSON.parse(request.options.body), {
        projeto: 'p 1', nome: 'index.html', conteudo: '<h1>x</h1>',
        encoding: 'utf8', manifesto: manifest, artifact: true, overwrite: false,
    });
    assert.deepEqual(result, { file: { name: 'index.html' } });
});

// OD apps/daemon/src/artifacts/create.ts:114-118 — erro HTTP do helper.
test('OD090 · POST preserva corpo de erro e aceita resposta textual', async () => {
    await assert.rejects(postCreateArtifactRequest({
        baseUrl: 'http://localhost',
        projectId: 'p1',
        input: { name: 'bad.html', content: 'x' },
        fetchImpl: async () => new Response('{"reason":"denied"}', { status: 409 }),
    }), (error) => {
        assert.equal(error.message, 'daemon artifact endpoint failed with 409');
        assert.equal(error.status, 409);
        assert.deepEqual(error.details, { reason: 'denied' });
        return true;
    });
    const result = await postCreateArtifactRequest({
        baseUrl: 'http://localhost',
        projectId: 'p1',
        input: { name: 'ok.html', content: 'x' },
        fetchImpl: async () => new Response('created', { status: 200 }),
    });
    assert.deepEqual(result, { message: 'created' });
    assert.equal(await postCreateArtifactRequest({
        baseUrl: 'http://localhost',
        projectId: 'p1',
        input: { name: 'empty.html', content: 'x' },
        fetchImpl: async () => new Response('', { status: 200 }),
    }), '');
    await assert.rejects(postCreateArtifactRequest({
        baseUrl: 'http://localhost',
        projectId: 'p1',
        input: { name: 'bad.html', content: 'x' },
        fetchImpl: async () => new Response('not-json', { status: 500 }),
    }), { status: 500, details: { message: 'not-json' } });
});

// OD apps/daemon/src/mcp.ts:3008-3021 — MCP mantém o gate de aprovação do host.
test('OD090 · gatilho MCP preserva o payload no gate antes da aprovação', async () => {
    const { criarMcpEstudio } = await import('../servidor/estudio/mcp/index.mjs');
    const projeto = { id: 'p1', nome: 'Projeto Sintético OD090' };
    let pedido;
    const mcp = criarMcpEstudio({
        estudio: {
            listarProjetos: () => ({ projetos: [projeto] }),
            obter: (id) => ({ projeto: { ...projeto, id }, arquivos: [], fase: 'producao', sessao: 's1' }),
        },
        raizProjetos: () => process.cwd(),
        gate: async (acao) => { pedido = acao; return { approval: 'card' }; },
        idleMs: 0,
    });
    const artifactManifest = { ...manifest, entry: 'index.html' };
    try {
        const resultado = await mcp.chamar('create_artifact', {
            project: 'Projeto Sintético OD090', name: 'index.html',
            content: 'PCFkb2N0eXBlIGh0bWw+', encoding: 'base64', artifactManifest,
        });
        assert.equal(pedido.ferramenta, 'criar_artefato');
        assert.deepEqual(pedido.argumentos, {
            project: 'p1', name: 'index.html', content: 'PCFkb2N0eXBlIGh0bWw+',
            encoding: 'base64', artifactManifest,
        });
        assert.deepEqual(resultado, { approval: 'card' });
    } finally {
        mcp.fechar();
    }
});

// OD apps/daemon/src/mcp.ts:3220-3223 — eco do projeto resolvido por slug/substring.
test('OD090 · CLI devolve resolvedProject ao resolver projeto por substring', async () => {
    const root = temp('od090-resolved-');
    try {
        fs.writeFileSync(path.join(root, 'source.html'), '<h1>Ensaio sintético</h1>');
        const saidas = [];
        const result = await runArtifactsHttpCli([
            'create', '--name', 'index.html', '--input', 'source.html', '--project', 'Ensaio OD090',
        ], {
            cwd: root,
            env: { KOEMA_ESTUDIO_URL: 'http://127.0.0.1:45678', KOEMA_TOKEN: 'token-sintetico' },
            writeOut: (value) => saidas.push(value),
            fetchImpl: async (url) => url.endsWith('/api/k/estudio/projetos')
                ? new Response(JSON.stringify({ projetos: [{ id: 'p-e090', nome: 'Projeto Sintético Ensaio OD090' }] }))
                : new Response('{"ok":true}'),
        });
        assert.equal(result.exitCode, 0);
        assert.deepEqual(saidas[0].resolvedProject, { id: 'p-e090', name: 'Projeto Sintético Ensaio OD090' });
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// Portado de apps/daemon/tests/artifacts-cli.test.ts; usa contexto local Koema.
test('OD091 · CLI cria artefato local com opção de manifesto JSON', () => {
    const root = temp('od091-cli-');
    try {
        fs.writeFileSync(path.join(root, 'source.html'), '<h1>offline</h1>');
        fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest));
        const result = runArtifactsCli(
            ['create', 'source.html', 'destino.html', '--manifest', 'manifest.json'],
            { projectDir: path.join(root, 'project'), cwd: root },
        );
        assert.equal(result.fileName, 'destino.html');
        assert.equal(fs.readFileSync(path.join(root, 'project/destino.html'), 'utf8'), '<h1>offline</h1>');
        assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'project/destino.html.manifest.json'))).kind, 'html');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD091 · CLI recusa argumentos incompletos e não converte JSON inválido', () => {
    assert.throws(() => runArtifactsCli(['create', 'only-source.html'], { projectDir: '/tmp/p' }), /uso:/);
    const root = temp('od091-bad-');
    try {
        fs.writeFileSync(path.join(root, 'source.html'), '<p>x</p>');
        fs.writeFileSync(path.join(root, 'manifest.json'), '{');
        assert.throws(() => runArtifactsCli(
            ['create', 'source.html', 'out.html', '--manifest', 'manifest.json'],
            { projectDir: path.join(root, 'project'), cwd: root },
        ));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// Portado de apps/daemon/tests/artifacts/standalone-html.test.ts.
test('OD092 · bundle standalone embute CSS aninhado e imagens preservando fragmento', () => {
    const root = temp('od092-bundle-');
    try {
        fs.mkdirSync(path.join(root, 'styles'));
        fs.mkdirSync(path.join(root, 'assets'));
        fs.writeFileSync(path.join(root, 'styles/main.css'), '@import "./nested.css"; .hero{background:url(../assets/bg.svg#shape)}');
        fs.writeFileSync(path.join(root, 'styles/nested.css'), '.nested{color:red}');
        fs.writeFileSync(path.join(root, 'assets/bg.svg'), '<svg/>');
        fs.writeFileSync(path.join(root, 'assets/hero.png'), Buffer.from([1, 2, 3]));
        const result = bundleStandaloneHtml({
            projectDir: root,
            entry: 'pages/index.html',
            html: '<head><link rel="stylesheet" href="../styles/main.css"></head><img src="../assets/hero.png?rev=7">',
        });
        assert.match(result.html, /\.nested\{color:red\}/);
        assert.match(result.html, /data:image\/svg\+xml;base64/);
        assert.match(result.html, /data:image\/png;base64,AQID(?:\"|>)/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD092 · registra externos sem baixá-los e injeta manifesto no documento', () => {
    const root = temp('od092-external-');
    try {
        const result = bundleStandaloneHtml({
            projectDir: root,
            html: '<head><link rel="stylesheet" href="https://cdn.test/site.css"></head><img src="https://cdn.test/a.png">',
        });
        assert.deepEqual(result.dependencies, [
            { type: 'stylesheet', url: 'https://cdn.test/site.css' },
            { type: 'src', url: 'https://cdn.test/a.png' },
        ]);
        assert.match(result.html, /koema-external-dependencies/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD092 · recusa caminho local que escapa da raiz do projeto', () => {
    const root = temp('od092-escape-');
    try {
        assert.throws(() => bundleStandaloneHtml({
            projectDir: root,
            html: '<img src="../outside.png">',
        }), /fora da raiz/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
