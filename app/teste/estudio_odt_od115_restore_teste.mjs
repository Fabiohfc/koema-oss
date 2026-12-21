import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { test } from 'node:test';
import {
    criarEstudioOnda3,
    registrarEstudioOnda3,
} from '../servidor/estudio/artefatos/rotas.mjs';

function fixture() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od115-'));
    const projects = path.join(root, 'projects');
    const data = path.join(root, 'data');
    const projectId = randomUUID();
    const projectDir = path.join(projects, projectId);
    fs.mkdirSync(projectDir, { recursive: true });
    const api = criarEstudioOnda3({ raizProjetos: projects, raizDados: data });
    const routes = new Map();
    registrarEstudioOnda3({
        leitura() {},
        escrita: (route, handler) => routes.set(route, handler),
    }, api);
    return {
        api,
        projectId,
        projectDir,
        restore: (name, id, prompt) => routes.get(
            '/api/k/estudio/files/restore',
        )({ projeto: projectId, nome: name, id, prompt }),
        close: async () => {
            await api.chatMaintenance.stop();
            fs.rmSync(root, { recursive: true, force: true });
        },
    };
}

test('OD115 · POST /files/:name/versions/:id/restore', async (t) => {
    await t.test('restaura arquivo excluído e registra nova versão de restore', async () => {
        const f = fixture();
        try {
            const html = '<html><body>recover me</body></html>';
            const checkpoint = await f.api.salvar(f.projectId, 'brand.html', html, {
                source: 'manual',
                prompt: 'original prompt',
            });
            fs.rmSync(path.join(f.projectDir, 'brand.html'));
            const response = await f.restore('brand.html', checkpoint.id);
            assert.equal(response.file.name, 'brand.html');
            assert.equal(response.version.source, 'restore');
            assert.equal(response.version.restoreFromVersionId, checkpoint.id);
            assert.equal(fs.readFileSync(path.join(f.projectDir, 'brand.html'), 'utf8'), html);
            assert.equal(response.version.prompt, 'original prompt');
        }
        finally {
            await f.close();
        }
    });

    await t.test('retorna aviso se grava o arquivo mas falha ao registrar a versão', async () => {
        const f = fixture();
        const versionRoot = path.join(
            f.projectDir,
            '.versions',
            createHash('sha256').update('brand.html').digest('hex'),
        );
        try {
            const html = '<html><body>old</body></html>';
            const checkpoint = await f.api.salvar(f.projectId, 'brand.html', html);
            await f.api.salvar(f.projectId, 'brand.html', '<html><body>new</body></html>');
            fs.chmodSync(versionRoot, 0o500);
            const response = await f.restore('brand.html', checkpoint.id);
            assert.equal(response.file.name, 'brand.html');
            assert.equal(response.version, null);
            assert.equal(response.versionWarning.code, 'PROJECT_FILE_VERSION_CAPTURE_FAILED');
            assert.equal(fs.readFileSync(path.join(f.projectDir, 'brand.html'), 'utf8'), html);
        }
        finally {
            if (fs.existsSync(versionRoot)) fs.chmodSync(versionRoot, 0o700);
            await f.close();
        }
    });
});
