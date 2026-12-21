import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
    createProjectFileVersion,
    createProjectFileVersionSync,
    listProjectFileVersions,
    markProjectFileVersionStoreDeleted,
} from '../servidor/estudio/versoes/versoes.mjs';

describe('OD110 · createProjectFileVersion', () => {
    const roots = new Set();

    after(() => {
        for (const root of roots)
            fs.rmSync(root, { recursive: true, force: true });
    });

    function project() {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-od110-'));
        roots.add(root);
        return root;
    }

    it('caminho síncrono da tela: restauração recebe o rótulo de nextLabel (project-file-versions.ts:419-423)', () => {
        const root = project();
        const first = createProjectFileVersionSync(root, 'brand.html', '<body>um</body>', { promptSource: 'ai' });
        createProjectFileVersionSync(root, 'brand.html', '<body>dois</body>', { promptSource: 'ai' });
        const restored = createProjectFileVersionSync(root, 'brand.html', '<body>um</body>', {
            source: 'restore', restoreFromVersionId: first.id,
        });
        assert.equal(restored.source, 'restore');
        assert.equal(restored.label, `Version ${restored.version} · restored from v${first.version}`);
        const plain = createProjectFileVersionSync(root, 'brand.html', '<body>tres</body>', { promptSource: 'ai' });
        assert.equal(plain.label, `Version ${plain.version}`);
    });

    // Pai manual só chega pelo caminho assíncrono (rota POST de versões, artefatos/rotas.mjs:237-255); a tela usa o síncrono
    // só com promptSource 'ai' (estudio.mjs:1912), e nele o snapshot antes da sobrescrita (OD112) vira a versão atual.
    for (const [nome, cria] of [['assíncrono', (...a) => createProjectFileVersion(...a)]]) {
        it(`pai manual só vale se for a versão atual (${nome}; project-file-versions.ts:515-518,548-550)`, async () => {
            const root = project();
            const v1 = await cria(root, 'brand.html', '<body>um</body>', { promptSource: 'ai', origin: { entrySurface: 'od_cli' } });
            const v2 = await cria(root, 'brand.html', '<body>dois</body>', { promptSource: 'ai' });
            const antigo = await cria(root, 'brand.html', '<body>tres</body>', { source: 'manual', parentVersionId: v1.id, origin: { entrySurface: 'external_mcp' } });
            assert.equal(antigo.parentVersionId, undefined);
            assert.equal(antigo.origin, undefined);
            const atual = await cria(root, 'brand.html', '<body>quatro</body>', { source: 'manual', parentVersionId: antigo.id });
            assert.equal(atual.parentVersionId, antigo.id);
            const comOrigem = await cria(root, 'brand.html', '<body>cinco</body>', { promptSource: 'ai', origin: { entrySurface: 'od_cli' } });
            const herda = await cria(root, 'brand.html', '<body>seis</body>', { source: 'manual', parentVersionId: comOrigem.id, origin: { entrySurface: 'external_mcp' } });
            assert.deepEqual(herda.origin, { entrySurface: 'od_cli' });
            assert.ok(v2.id);
        });
    }

    it('appends explicit checkpoints when content is unchanged', async () => {
        const root = project();
        const first = await createProjectFileVersion(root, 'brand.html', '<body>same</body>', {
            source: 'manual',
            label: 'First checkpoint',
        });
        const second = await createProjectFileVersion(root, 'brand.html', '<body>same</body>', {
            source: 'manual',
            label: 'Named checkpoint',
        });

        assert.notEqual(first.id, second.id);
        assert.equal(second.version, 2);
        assert.equal(second.label, 'Named checkpoint');
        assert.deepEqual(
            listProjectFileVersions(root, 'brand.html').versions.map((item) => item.current),
            [false, true],
        );
    });

    it('stores the exact UTF-8 digest and bounded artifact origin', async () => {
        const root = project();
        const content = '<html><body>你好 OpenDesign</body></html>';
        const digest = crypto.createHash('sha256').update(content, 'utf8').digest('hex');
        const origin = {
            entrySurface: 'external_mcp',
            externalPluginId: 'open-design',
            pluginWorkflowId: '018f6f2e-2222-7222-8222-222222222222',
            runId: 'run-1',
        };
        const version = await createProjectFileVersion(root, 'brand.html', content, {
            source: 'ai',
            promptSource: 'message',
            prompt: 'create this page',
            origin,
        });

        assert.equal(version.contentDigest, digest);
        assert.equal(version.sha256, digest);
        assert.equal(version.promptSource, 'message');
        assert.equal(version.prompt, 'create this page');
        assert.deepEqual(version.origin, origin);
        assert.equal(version.fileName, 'brand.html');
        assert.equal(version.size, Buffer.byteLength(content));
        assert.equal(version.mime, 'text/html; charset=utf-8');
        assert.equal(version.kind, 'html');
        assert.equal(version.contentPath, `${version.id}.bin`);
        assert.equal(version.current, true);
        assert.equal(version.currentVersionId, version.id);
        assert.equal(fs.readFileSync(path.join(root, 'brand.html'), 'utf8'), content);
        const versionDir = path.join(root, '.versions',
            crypto.createHash('sha256').update('brand.html').digest('hex'));
        const persisted = JSON.parse(fs.readFileSync(
            path.join(versionDir, 'index.json'), 'utf8'))[0];
        assert.equal(persisted.fileName, 'brand.html');
        assert.equal(persisted.mime, 'text/html; charset=utf-8');
        assert.equal(persisted.kind, 'html');
        assert.equal(persisted.contentPath, `${version.id}.bin`);
        assert.equal(persisted.currentVersionId, version.id);
        assert.equal(persisted.current, true);
        assert.equal(version.createdAtMs, Date.parse(version.createdAt));
    });

    it('inherits origin only through the current explicit parent and through restore', async () => {
        const root = project();
        const origin = {
            entrySurface: 'external_mcp',
            externalPluginId: 'open-design',
            pluginWorkflowId: 'workflow-1',
            runId: 'run-1',
        };
        const first = await createProjectFileVersion(root, 'brand.html', 'generated', {
            source: 'ai',
            origin,
        });
        const manual = await createProjectFileVersion(root, 'brand.html', 'edited', {
            source: 'manual',
            parentVersionId: first.id,
        });
        assert.equal(manual.parentVersionId, first.id);
        assert.deepEqual(manual.origin, origin);

        const stale = await createProjectFileVersion(root, 'brand.html', 'edited again', {
            source: 'manual',
            parentVersionId: first.id,
        });
        assert.equal(stale.parentVersionId, undefined);
        assert.equal(stale.origin, undefined);

        const restored = await createProjectFileVersion(root, 'brand.html', 'edited', {
            source: 'restore',
            restoreFromVersionId: manual.id,
        });
        assert.equal(restored.parentVersionId, manual.id);
        assert.equal(restored.restoreFromVersionId, manual.id);
        assert.deepEqual(restored.origin, origin);
    });

    it('serializes concurrent checkpoint creation without losing entries', async () => {
        const root = project();
        const labels = Array.from({ length: 12 }, (_, index) => `Checkpoint ${index + 1}`);
        const created = await Promise.all(labels.map((label, index) =>
            createProjectFileVersion(root, 'brand.html', `<body>v${index + 1}</body>`, {
                source: 'manual',
                label,
            })));
        const versions = listProjectFileVersions(root, 'brand.html').versions;

        assert.equal(new Set(created.map((item) => item.id)).size, labels.length);
        assert.equal(versions.length, labels.length);
        assert.deepEqual(new Set(versions.map((item) => item.label)), new Set(labels));
        assert.deepEqual(versions.map((item) => item.version).sort((a, b) => a - b),
            labels.map((_, index) => index + 1));
        assert.equal(versions.filter((item) => item.current).length, 1);
    });

    it('rejects stale expected digests without changing the current file', async () => {
        const root = project();
        await createProjectFileVersion(root, 'brand.html', 'current');

        await assert.rejects(
            createProjectFileVersion(root, 'brand.html', 'replacement', {
                expectedSha256: '0'.repeat(64),
            }),
            /conflito: arquivo mudou desde a leitura/,
        );
        assert.equal(fs.readFileSync(path.join(root, 'brand.html'), 'utf8'), 'current');
    });

    it('preserves every concurrently created checkpoint', async () => {
        const root = project();
        const labels = Array.from({ length: 12 }, (_, index) => `Checkpoint ${index + 1}`);
        const created = await Promise.all(labels.map((label, index) =>
            createProjectFileVersion(root, 'brand.html', `<body>v${index + 1}</body>`, {
                source: 'manual', label,
            })));
        const versions = listProjectFileVersions(root, 'brand.html').versions;

        assert.equal(new Set(created.map((item) => item.id)).size, labels.length);
        assert.equal(versions.length, labels.length);
        assert.deepEqual(new Set(versions.map((item) => item.label)), new Set(labels));
        assert.equal(versions.filter((item) => item.current).length, 1);
    });

    it('rotates deleted history when the path is reused', async () => {
        const root = project();
        const oldVersion = await createProjectFileVersion(root, 'brand.html', 'old', {
            source: 'manual', label: 'Old file',
        });
        await markProjectFileVersionStoreDeleted(root, 'brand.html');
        fs.unlinkSync(path.join(root, 'brand.html'));

        const current = await createProjectFileVersion(root, 'brand.html', 'new', {
            source: 'manual', label: 'Reused path',
        });
        const versions = listProjectFileVersions(root, 'brand.html').versions;

        assert.equal(versions.length, 1);
        assert.equal(versions[0].id, current.id);
        assert.equal(versions[0].version, 1);
        assert.notEqual(versions[0].id, oldVersion.id);
    });

    it('OD project-file-versions.ts:426 rejects invalid and reserved file paths', async () => {
        const root = project();
        for (const name of ['', '/absolute.html', 'C:\\drive.html', '../escape.html', 'a/../escape.html', 'bad\0name.html', 'bad\nname.html']) {
            await assert.rejects(createProjectFileVersion(root, name, 'synthetic'), /invalid file name/);
        }
        await assert.rejects(createProjectFileVersion(root, '.file-versions/x.html', 'synthetic'), /reserved project path/);
        await assert.rejects(createProjectFileVersion(root, '.versions/x.html', 'synthetic'), /reserved project path/);
    });

    it('OD project-file-versions.ts:491-560 has no checkpoint content size limit', async () => {
        const root = project();
        const content = 'x'.repeat(256 * 1024 + 1);
        const version = await createProjectFileVersion(root, 'large.html', content);
        assert.equal(version.size, Buffer.byteLength(content));
        assert.equal(version.contentDigest, crypto.createHash('sha256').update(content).digest('hex'));
    });

    it('adds the OD registry fields to the synchronous creation result and index', () => {
        const root = project();
        const version = createProjectFileVersionSync(root, 'index.html', '<main>synthetic</main>', {
            promptSource: 'manual', prompt: 'synthetic prompt', label: 'Synthetic', now: () => 1234,
        });
        assert.equal(version.fileName, 'index.html');
        assert.equal(version.mime, 'text/html; charset=utf-8');
        assert.equal(version.kind, 'html');
        assert.equal(version.contentPath, `${version.id}.bin`);
        assert.equal(version.currentVersionId, version.id);
        assert.equal(version.current, true);
        assert.equal(version.createdAtMs, 1234);
        assert.equal(version.prompt, 'synthetic prompt');
        const versionDir = path.join(root, '.versions',
            crypto.createHash('sha256').update('index.html').digest('hex'));
        const index = JSON.parse(fs.readFileSync(
            path.join(versionDir, 'index.json'), 'utf8'));
        assert.deepEqual(index[0], version);
    });

    it.skip([
        'OD project-file-versions.test.ts:394 keeps checkpoints visible when version creation races HTML rename.',
        'Motivo: renameProjectFileVersionStore só é chamado pela rota OD de renomear arquivo',
        '(apps/daemon/src/routes/project/index.ts:8027), que o Estúdio Koema não expõe.',
    ].join(' '), () => {});
});
