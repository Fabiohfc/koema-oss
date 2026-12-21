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
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od113-'));
    const projects = path.join(root, 'projects');
    const data = path.join(root, 'data');
    const projectId = randomUUID();
    const projectDir = path.join(projects, projectId);
    fs.mkdirSync(projectDir, { recursive: true });
    const api = criarEstudioOnda3({ raizProjetos: projects, raizDados: data });
    const routes = { leitura: new Map(), escrita: new Map() };
    registrarEstudioOnda3({
        leitura: (route, handler) => routes.leitura.set(route, handler),
        escrita: (route, handler) => routes.escrita.set(route, handler),
    }, api);
    return {
        api,
        projectId,
        projectDir,
        getVersions: (name) => routes.leitura.get('/api/k/estudio/files/versions')(
            new URLSearchParams({ projeto: projectId, nome: name }),
        ),
        saveVersion: ({ nome, conteudo, ...options }) => api.salvar(
            projectId,
            nome,
            conteudo,
            options,
        ),
        saveEdited: (body) => routes.escrita.get(
            '/api/k/estudio/files/versions',
        )(body),
        createArtifact: (body) => routes.escrita.get(
            '/api/k/estudio/artifacts',
        )(body),
        restoreVersion: (name, id) => routes.escrita.get('/api/k/estudio/files/restore')({
            projeto: projectId,
            nome: name,
            id,
        }),
        async close() {
            await api.chatMaintenance.stop();
            fs.rmSync(root, { recursive: true, force: true });
        },
    };
};

test('OD113 · GET /files/:name/versions', async (t) => {
    await t.test('lista e restaura histórico HTML depois da exclusão do arquivo de trabalho', async () => {
        const f = fixture();
        try {
            const html = '<html><body>recover me</body></html>';
            const created = await f.saveVersion({
                nome: 'brand.html',
                conteudo: html,
                label: 'Known good checkpoint',
                source: 'manual',
            });
            fs.rmSync(path.join(f.projectDir, 'brand.html'));
            await f.api.marcarArquivoRemovido(f.projectId, 'brand.html');

            const listed = f.getVersions('brand.html');
            assert.deepEqual(listed.file, {
                name: 'brand.html',
                path: 'brand.html',
                type: 'file',
                size: created.bytes,
                mtime: listed.file.mtime,
                kind: 'html',
                mime: 'text/html; charset=utf-8',
            });
            const checkpoint = listed.versions.find((version) => version.id === created.id);
            assert.deepEqual(
                {
                    id: checkpoint.id,
                    current: checkpoint.current,
                    label: checkpoint.label,
                },
                {
                    id: created.id,
                    current: true,
                    label: 'Known good checkpoint',
                },
            );

            await f.restoreVersion('brand.html', created.id);
            assert.equal(fs.readFileSync(path.join(f.projectDir, 'brand.html'), 'utf8'), html);
        }
        finally {
            await f.close();
        }
    });

    await t.test('não mistura histórico excluído com arquivo recriado no mesmo caminho', async () => {
        const f = fixture();
        try {
            await f.saveVersion({
                nome: 'brand.html',
                conteudo: '<html><body>old file</body></html>',
                label: 'Deleted file checkpoint',
                source: 'manual',
            });
            fs.rmSync(path.join(f.projectDir, 'brand.html'));
            await f.api.marcarArquivoRemovido(f.projectId, 'brand.html');

            fs.writeFileSync(
                path.join(f.projectDir, 'brand.html'),
                '<html><body>new file</body></html>',
            );
            await f.saveVersion({
                nome: 'brand.html',
                conteudo: '<html><body>new file</body></html>',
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

    await t.test('cria versão inicial ao listar HTML existente sem histórico', async () => {
        const f = fixture();
        try {
            fs.writeFileSync(
                path.join(f.projectDir, 'legacy.html'),
                '<html><body>initial legacy file</body></html>',
            );
            const initial = f.getVersions('legacy.html');
            assert.equal(initial.versions.length, 1);
            assert.equal(initial.versions[0].version, 1);
            assert.equal(initial.versions[0].source, 'manual');
            assert.equal(initial.versions[0].current, true);

            await f.saveVersion({
                nome: 'legacy.html',
                conteudo: '<html><body>edited legacy file</body></html>',
                source: 'manual',
            });
            const edited = f.getVersions('legacy.html');
            assert.equal(edited.versions.length, 2);
            assert.equal(edited.versions.filter((version) => version.current).length, 1);
        }
        finally {
            await f.close();
        }
    });

    await t.test('preserva histórico HTML gerado por AI depois de edição manual', async () => {
        const f = fixture();
        try {
            await f.saveVersion({
                nome: 'proposal.html',
                conteudo: '<html><body>generated proposal</body></html>',
                source: 'ai',
                promptSource: 'message',
            });
            await f.saveVersion({
                nome: 'proposal.html',
                conteudo: '<html><body>second generated proposal</body></html>',
                source: 'ai',
                promptSource: 'message',
            });
            await f.saveVersion({
                nome: 'proposal.html',
                conteudo: '<html><body>manually edited proposal</body></html>',
                source: 'manual',
                promptSource: 'manual',
                label: 'Manual copy edit',
            });

            const listed = f.getVersions('proposal.html');
            assert.deepEqual(
                listed.versions.map((version) => version.source),
                ['ai', 'ai', 'manual'],
            );
            assert.deepEqual(
                listed.versions.map((version) => version.version),
                [1, 2, 3],
            );
            assert.equal(listed.versions.filter((version) => version.current).length, 1);
        }
        finally {
            await f.close();
        }
    });

    await t.test('recusa arquivos não HTML e HTML ausente sem histórico', async () => {
        const f = fixture();
        try {
            assert.throws(
                () => f.getVersions('notes.txt'),
                (error) => error.status === 400,
            );
            assert.throws(
                () => f.getVersions('missing.html'),
                (error) => error.status === 404,
            );
        }
        finally {
            await f.close();
        }
    });
});

test('OD081 · grava edição manual enviada pela prévia e cria versão', async () => {
    const f = fixture();
    try {
        fs.writeFileSync(path.join(f.projectDir, 'index.html'),
            '<html><body><h1>Antes</h1></body></html>');
        const editado = '<html><body><h1 style="color: rgb(91, 58, 36)">Antes</h1></body></html>';
        await f.saveEdited({ projeto: f.projectId, nome: 'index.html', conteudo: editado });
        assert.equal(fs.readFileSync(path.join(f.projectDir, 'index.html'), 'utf8'), editado);
        const listed = f.getVersions('index.html');
        assert.equal(listed.versions.length, 2);
        assert.equal(listed.versions.at(-1).source, 'manual');
        assert.equal(listed.versions.at(-1).current, true);
    }
    finally {
        await f.close();
    }
});

test('OD085/OD089 · rota HTTP devolve Recusa 400 em manifesto inválido e duplicata', async () => {
    const f = fixture();
    const corpo = '<html><body>Ensaio sintético</body></html>';
    try {
        await assert.rejects(f.createArtifact({
            projeto: f.projectId,
            nome: 'recusa.html',
            conteudo: corpo,
            manifesto: {
                kind: 'html', renderer: 'html', exports: ['html'],
                supportingFiles: ['../fora.txt'],
            },
        }), (error) => error.status === 400);
        await f.createArtifact({
            projeto: f.projectId,
            nome: 'unico.html',
            conteudo: corpo,
        });
        await assert.rejects(f.createArtifact({
            projeto: f.projectId,
            nome: 'unico.html',
            conteudo: 'sobrescrita',
        }), (error) => error.status === 400);
        assert.equal(fs.readFileSync(path.join(f.projectDir, 'unico.html'), 'utf8'), corpo);
    }
    finally {
        await f.close();
    }
});
