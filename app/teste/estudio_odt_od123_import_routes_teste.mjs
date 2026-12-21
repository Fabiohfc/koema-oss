import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importProjectFolder } from '../servidor/estudio/exportar/exportar.mjs';
import {
    criarEstudioOnda3,
    registrarEstudioOnda3,
    resolverRaizesImportacao,
} from '../servidor/estudio/artefatos/rotas.mjs';
import { criarEstudio } from '../servidor/estudio/estudio.mjs';

function fixture() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-od123-'));
    const source = path.join(root, 'source');
    const destination = path.join(root, 'project');
    fs.mkdirSync(source);
    fs.mkdirSync(destination);
    return { root, source, destination };
}

function zipSingleHtml(name, body) {
    const filename = Buffer.from(name);
    const payload = Buffer.from(body);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(payload.length, 22);
    local.writeUInt16LE(filename.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(payload.length, 24);
    central.writeUInt16LE(filename.length, 28);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(central.length + filename.length, 12);
    eocd.writeUInt32LE(local.length + filename.length + payload.length, 16);
    return Buffer.concat([local, filename, payload, central, filename, eocd]);
}

function novoProjetoFixture(f, projectId) {
    const routes = new Map();
    const metadata = [];
    const router = {
        leitura: (route, handler) => routes.set(`GET ${route}`, handler),
        escrita: (route, handler) => routes.set(`POST ${route}`, handler),
    };
    const estudio = {
        criarProjeto(input) {
            fs.mkdirSync(path.join(f.destination, projectId), { recursive: true });
            return { id: projectId, nome: input.nome, sessao: 'sessao-sintetica' };
        },
        marcarProjetoImportado(id, value) { metadata.push({ id, ...value }); },
        consumirPromptPendente() { return metadata[0]?.pendingPrompt || null; },
        descartarProjetoImportacao(id) {
            fs.rmSync(path.join(f.destination, id), { recursive: true, force: true });
        },
    };
    const api = criarEstudioOnda3({
        raizProjetos: f.destination,
        raizDados: path.join(f.root, 'data'),
        raizDadosRuntime: path.join(f.root, 'data'),
        homeDirectory: path.join(f.root, 'synthetic-home'),
        importRoots: [f.root],
        estudio,
    });
    registrarEstudioOnda3(router, api);
    return { api, metadata, routes };
}

test('OD123 · authorized import roots accept only configured absolute paths', () => {
    const authorizedRoot = path.resolve('Downloads');
    assert.deepEqual(
        resolverRaizesImportacao(JSON.stringify([authorizedRoot, 'relative'])),
        [authorizedRoot],
    );
    assert.deepEqual(resolverRaizesImportacao('not json'), []);
    assert.deepEqual(resolverRaizesImportacao('{"root":"/tmp"}'), []);
});

test.skip(
    'OD123 · working-root replacement after local metadata rejection — motivo: '
        + 'Koema replaces direct working-directory binding with managed folder copy, '
        + 'covered by the passing importProjectFolder tests below',
);

test.skip(
    'OD123 · working-root replacement after remote metadata rejection — motivo: '
        + 'Koema replaces direct working-directory binding with managed folder copy, '
        + 'covered by the passing importProjectFolder tests below',
);

test('OD123 · importProjectFolder copies nested regular files and omits hidden files', () => {
    const f = fixture();
    try {
        fs.mkdirSync(path.join(f.source, 'nested'));
        fs.writeFileSync(path.join(f.source, 'index.html'), '<h1>ok</h1>');
        fs.writeFileSync(path.join(f.source, 'nested', 'app.js'), 'run()');
        fs.writeFileSync(path.join(f.source, '.secret'), 'skip');
        const result = importProjectFolder({
            sourceDir: f.source,
            projectDir: f.destination,
            allowedRoots: [f.root],
        });
        assert.deepEqual(result.imported.sort(), ['index.html', 'nested/app.js']);
        assert.equal(fs.readFileSync(path.join(f.destination, 'nested/app.js'), 'utf8'), 'run()');
        assert.equal(fs.existsSync(path.join(f.destination, '.secret')), false);
    } finally {
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · importProjectFolder rejects a source outside authorized roots', () => {
    const f = fixture();
    try {
        assert.throws(() => importProjectFolder({
            sourceDir: f.source,
            projectDir: f.destination,
            allowedRoots: [path.join(f.root, 'elsewhere')],
        }), /origem de importação não está em raiz autorizada/);
    } finally {
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · importProjectFolder rejects a source that is not a directory', () => {
    const f = fixture();
    try {
        const file = path.join(f.root, 'file.txt');
        fs.writeFileSync(file, 'text');
        assert.throws(() => importProjectFolder({
            sourceDir: file,
            projectDir: f.destination,
            allowedRoots: [f.root],
        }), /origem de importação precisa ser pasta local regular/);
    } finally {
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · importProjectFolder rejects a symlink source root', () => {
    const f = fixture();
    try {
        const link = path.join(f.root, 'source-link');
        fs.symlinkSync(f.source, link, 'dir');
        assert.throws(() => importProjectFolder({
            sourceDir: link,
            projectDir: f.destination,
            allowedRoots: [f.root],
        }), /origem de importação precisa ser pasta local regular/);
    } finally {
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · importProjectFolder skips symlink entries and copies regular entries', () => {
    const f = fixture();
    try {
        fs.writeFileSync(path.join(f.source, 'safe.txt'), 'safe');
        fs.symlinkSync(path.join(f.source, 'safe.txt'), path.join(f.source, 'linked.txt'));
        const result = importProjectFolder({
            sourceDir: f.source,
            projectDir: f.destination,
            allowedRoots: [f.root],
        });
        assert.deepEqual(result.imported, ['safe.txt']);
        assert.equal(fs.existsSync(path.join(f.destination, 'linked.txt')), false);
    } finally {
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · importProjectFolder enforces the configured file count limit', () => {
    const f = fixture();
    try {
        fs.writeFileSync(path.join(f.source, 'a.txt'), 'a');
        fs.writeFileSync(path.join(f.source, 'b.txt'), 'b');
        assert.throws(() => importProjectFolder({
            sourceDir: f.source,
            projectDir: f.destination,
            allowedRoots: [f.root],
            maxFiles: 1,
        }), /importação excede 1 arquivos/);
    } finally {
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · importProjectFolder enforces the configured byte limit', () => {
    const f = fixture();
    try {
        fs.writeFileSync(path.join(f.source, 'a.txt'), '1234');
        assert.throws(() => importProjectFolder({
            sourceDir: f.source,
            projectDir: f.destination,
            allowedRoots: [f.root],
            maxBytes: 3,
        }), /importação excede 3 bytes/);
    } finally {
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · importProjectFolder does not overwrite an existing project file', () => {
    const f = fixture();
    try {
        fs.writeFileSync(path.join(f.source, 'index.html'), 'source');
        fs.writeFileSync(path.join(f.destination, 'index.html'), 'existing');
        assert.throws(() => importProjectFolder({
            sourceDir: f.source,
            projectDir: f.destination,
            allowedRoots: [f.root],
        }), { code: 'EEXIST' });
        assert.equal(fs.readFileSync(path.join(f.destination, 'index.html'), 'utf8'), 'existing');
    } finally {
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · POST /api/k/estudio/import copies into the managed project', async () => {
    const f = fixture();
    let api;
    try {
        fs.writeFileSync(path.join(f.source, 'index.html'), 'source');
        const routes = new Map();
        const router = {
            leitura: (route, handler) => routes.set(`GET ${route}`, handler),
            escrita: (route, handler) => routes.set(`POST ${route}`, handler),
        };
        api = criarEstudioOnda3({
            raizProjetos: f.destination,
            raizDados: path.join(f.root, 'data'),
            importRoots: [f.root],
        });
        registrarEstudioOnda3(router, api);
        const handler = routes.get('POST /api/k/estudio/import');
        assert.equal(typeof handler, 'function');
        const projectId = '123e4567-e89b-12d3-a456-426614174000';
        const result = await handler({ projeto: projectId, origem: f.source });
        const target = path.join(f.destination, projectId, 'index.html');
        assert.deepEqual(result.imported, ['index.html']);
        assert.equal(fs.readFileSync(target, 'utf8'), 'source');
    } finally {
        await api?.chatMaintenance.stop();
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · POST /api/k/estudio/import rejects a source without configured authorization', async () => {
    const f = fixture();
    let api;
    try {
        fs.writeFileSync(path.join(f.source, 'index.html'), 'source');
        const routes = new Map();
        const router = {
            leitura: (route, handler) => routes.set(`GET ${route}`, handler),
            escrita: (route, handler) => routes.set(`POST ${route}`, handler),
        };
        api = criarEstudioOnda3({
            raizProjetos: f.destination,
            raizDados: path.join(f.root, 'data'),
        });
        registrarEstudioOnda3(router, api);
        const handler = routes.get('POST /api/k/estudio/import');
        assert.equal(typeof handler, 'function');
        await assert.rejects(
            handler({
                projeto: '123e4567-e89b-12d3-a456-426614174000',
                origem: f.source,
            }),
            /origem de importação não está em raiz autorizada/,
        );
    } finally {
        await api?.chatMaintenance.stop();
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · browser folder selection creates a project from synthetic relative files', async () => {
    const f = fixture();
    const projectId = '123e4567-e89b-12d3-a456-426614174040';
    const ctx = novoProjetoFixture(f, projectId);
    try {
        const handler = ctx.routes.get('POST /api/k/estudio/importar-pasta-nova');
        const result = await handler({ origem: {
            directoryName: 'pasta-sintetica',
            files: [
                { name: 'index.html', content: Buffer.from('<h1>Sintético</h1>').toString('base64') },
                { name: 'sub/nota.txt', content: Buffer.from('Conteúdo sintético').toString('base64') },
                { name: '.privado', content: Buffer.from('ignorar').toString('base64') },
            ],
        } });
        assert.equal(result.entryFile, 'index.html');
        assert.deepEqual(result.imported, ['index.html', 'sub/nota.txt']);
        assert.equal(ctx.metadata[0].importedFrom, 'folder');
        assert.equal(fs.readFileSync(path.join(f.destination, projectId, 'index.html'), 'utf8'), '<h1>Sintético</h1>');
        assert.equal(fs.existsSync(path.join(f.destination, projectId, '.privado')), false);
        assert.equal(ctx.metadata[0].baseDir, undefined);
        fs.writeFileSync(path.join(f.source, 'index.html'), 'origem alterada');
        assert.equal(fs.readFileSync(path.join(f.destination, projectId, 'index.html'), 'utf8'), '<h1>Sintético</h1>');
    } finally {
        await ctx.api.chatMaintenance.stop();
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · browser folder selection rejects traversal and rolls back the project', async () => {
    const f = fixture();
    const projectId = '123e4567-e89b-12d3-a456-426614174041';
    const ctx = novoProjetoFixture(f, projectId);
    try {
        const handler = ctx.routes.get('POST /api/k/estudio/importar-pasta-nova');
        await assert.rejects(handler({ origem: {
            directoryName: 'pasta-sintetica',
            files: [{ name: '../fora.txt', content: Buffer.from('sintético').toString('base64') }],
        } }), /caminho de arquivo inválido/);
        assert.equal(fs.existsSync(path.join(f.destination, projectId)), false);
    } finally {
        await ctx.api.chatMaintenance.stop();
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · ZIP cria projeto, guarda rascunho e o consome pela rota explícita', async () => {
    const f = fixture();
    const projectId = '123e4567-e89b-12d3-a456-426614174042';
    const ctx = novoProjetoFixture(f, projectId);
    try {
        const importar = ctx.routes.get('POST /api/k/estudio/importar-zip-novo');
        const result = await importar({
            arquivo: zipSingleHtml('index.html', '<h1>ZIP sintético</h1>').toString('base64'),
            sourceFileName: 'projeto-sintetico.zip',
        });
        assert.equal(result.entryFile, 'index.html');
        assert.equal(ctx.metadata[0].importedFrom, 'claude-design');
        assert.match(result.pendingPrompt, /Continue editing index\.html/);
        assert.equal(fs.readFileSync(path.join(f.destination, projectId, 'index.html'), 'utf8'), '<h1>ZIP sintético</h1>');
        const consumir = ctx.routes.get('POST /api/k/estudio/prompt-pendente/consumir');
        assert.equal(await consumir({ projeto: projectId }), result.pendingPrompt);
    } finally {
        await ctx.api.chatMaintenance.stop();
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});

test('OD123 · metadados de importação e rascunho persistem sem executar turno', () => {
    const f = fixture();
    let seq = 0;
    const harness = () => ({
        novaSessao: () => ({ sessao: `sessao-sintetica-${++seq}` }),
        assinar: () => {},
        desde: () => ({ eventos: [] }),
    });
    const estudio = criarEstudio({ raiz: path.join(f.root, 'estudio'), harness });
    try {
        const projeto = estudio.criarProjeto({ nome: 'Projeto Sintético', kind: 'prototype' });
        const prompt = 'Continue editing index.html.';
        estudio.marcarProjetoImportado(projeto.id, {
            importedFrom: 'claude-design', entryFile: 'index.html',
            sourceFileName: 'projeto-sintetico.zip', pendingPrompt: prompt,
        });
        assert.equal(estudio.obter(projeto.id).projeto.importedFrom, 'claude-design');
        assert.equal(estudio.obter(projeto.id).projeto.entryFile, 'index.html');
        assert.equal(estudio.consumirPromptPendente(projeto.id), prompt);
        assert.equal(estudio.obter(projeto.id).projeto.pendingPrompt, null);
        assert.equal(estudio.descartarProjetoImportacao(projeto.id), true);
        assert.equal(fs.existsSync(path.join(f.root, 'estudio', 'projetos', projeto.id)), false);
    } finally {
        fs.rmSync(f.root, { recursive: true, force: true });
    }
});
