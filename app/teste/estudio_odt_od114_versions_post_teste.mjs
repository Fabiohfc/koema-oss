import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
    criarEstudioOnda3,
    registrarEstudioOnda3,
} from '../servidor/estudio/artefatos/rotas.mjs';

const fixture = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od114-'));
    const projects = path.join(root, 'projects');
    const projectId = randomUUID();
    const projectDir = path.join(projects, projectId);
    fs.mkdirSync(projectDir, { recursive: true });
    const api = criarEstudioOnda3({ raizProjetos: projects, raizDados: path.join(root, 'data') });
    const routes = { leitura: new Map(), escrita: new Map() };
    registrarEstudioOnda3({
        leitura: (route, handler) => routes.leitura.set(route, handler),
        escrita: (route, handler) => routes.escrita.set(route, handler),
    }, api);
    return {
        api,
        projectId,
        projectDir,
        postVersion: (name, options = {}) => routes.escrita.get(
            '/api/k/estudio/files/versions',
        )({ projeto: projectId, nome: name, ...options }),
        getVersions: (name) => routes.leitura.get('/api/k/estudio/files/versions')(
            new URLSearchParams({ projeto: projectId, nome: name }),
        ),
        async close() {
            await api.chatMaintenance.stop();
            fs.rmSync(root, { recursive: true, force: true });
        },
    };
};

test('OD114 · POST /files/:name/versions', async (t) => {
    await t.test('cria checkpoint recuperável para HTML existente', async () => {
        const f = fixture();
        try {
            const html = '<html><body>recover me</body></html>';
            fs.writeFileSync(path.join(f.projectDir, 'brand.html'), html);
            const result = await f.postVersion('brand.html', {
                label: 'Known good checkpoint',
                source: 'manual',
            });
            assert.equal(result.version.source, 'manual');
            assert.equal(result.version.label, 'Known good checkpoint');
            assert.equal(result.version.version, 1);
            assert.equal(fs.readFileSync(path.join(f.projectDir, 'brand.html'), 'utf8'), html);

            fs.rmSync(path.join(f.projectDir, 'brand.html'));
            await f.api.marcarArquivoRemovido(f.projectId, 'brand.html');
            const listed = f.getVersions('brand.html');
            const checkpoint = listed.versions.find((version) => version.id === result.version.id);
            assert.equal(checkpoint.current, true);
            assert.equal(listed.versions.filter((version) => version.current).length, 1);
            await f.api.restaurar(f.projectId, 'brand.html', result.version.id);
            assert.equal(fs.readFileSync(path.join(f.projectDir, 'brand.html'), 'utf8'), html);
        }
        finally {
            await f.close();
        }
    });

    await t.test('não mistura histórico excluído com arquivo recriado no mesmo caminho', async () => {
        const f = fixture();
        try {
            const file = path.join(f.projectDir, 'brand.html');
            fs.writeFileSync(file, '<html><body>old file</body></html>');
            await f.postVersion('brand.html', {
                label: 'Deleted file checkpoint',
                source: 'manual',
            });
            fs.rmSync(file);
            await f.api.marcarArquivoRemovido(f.projectId, 'brand.html');

            fs.writeFileSync(file, '<html><body>new file</body></html>');
            await f.postVersion('brand.html', {
                label: 'Recreated file checkpoint',
                source: 'manual',
            });
            const listed = f.getVersions('brand.html');
            assert.equal(
                listed.versions.some((version) => version.label === 'Deleted file checkpoint'),
                false,
            );
            assert.equal(
                listed.versions.some((version) => version.label === 'Recreated file checkpoint'),
                true,
            );
            assert.equal(listed.versions.filter((version) => version.current).length, 1);
        }
        finally {
            await f.close();
        }
    });

    await t.test('recusa origem inválida antes de alterar versões ou arquivo', async () => {
        const f = fixture();
        try {
            const file = path.join(f.projectDir, 'brand.html');
            const original = '<html><body>valid</body></html>';
            fs.writeFileSync(file, original);
            await assert.rejects(
                f.postVersion('brand.html', { source: 'typo' }),
                (error) => error.status === 400 && /invalid source/.test(error.message),
            );
            assert.equal(fs.readFileSync(file, 'utf8'), original);
            assert.equal(fs.existsSync(path.join(f.projectDir, '.versions')), false);
        }
        finally {
            await f.close();
        }
    });

    await t.test('herda origem apenas do checkpoint pai ainda correspondente ao arquivo', async () => {
        const f = fixture();
        try {
            const html = '<html><body>generated</body></html>';
            const parent = await f.api.salvar(f.projectId, 'origin.html', html, {
                source: 'ai',
                origin: {
                    entrySurface: 'external_mcp',
                    externalPluginId: 'open-design',
                    pluginWorkflowId: 'workflow-origin',
                    runId: 'run-origin',
                },
            });
            const childResult = await f.postVersion('origin.html', {
                source: 'manual',
                parentVersionId: parent.id,
            });
            const child = childResult.version;
            assert.equal(child.parentVersionId, parent.id);
            assert.deepEqual(child.origin, parent.origin);
        }
        finally {
            await f.close();
        }
    });

    await t.test('salva conteúdo manual e devolve o envelope version', async () => {
        const f = fixture();
        try {
            const content = '<html><body>edição manual</body></html>';
            const result = await f.postVersion('manual.html', { conteudo: content });
            assert.deepEqual(Object.keys(result), ['version']);
            assert.equal(result.version.source, 'manual');
            assert.equal(result.version.promptSource, 'manual');
            assert.equal(fs.readFileSync(path.join(f.projectDir, 'manual.html'), 'utf8'), content);
        }
        finally {
            await f.close();
        }
    });

    await t.test('rejeita arquivo ausente e formato não HTML com os status OD', async () => {
        const f = fixture();
        try {
            await assert.rejects(
                f.postVersion('missing.html'),
                (error) => error.status === 404 && /file not found/.test(error.message),
            );
            fs.writeFileSync(path.join(f.projectDir, 'notes.txt'), 'texto');
            await assert.rejects(
                f.postVersion('notes.txt'),
                (error) => error.status === 400
                    && /versions are only available for HTML files/.test(error.message),
            );
        }
        finally {
            await f.close();
        }
    });
});
