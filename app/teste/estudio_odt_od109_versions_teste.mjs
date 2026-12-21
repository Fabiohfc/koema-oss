import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    createProjectFileVersion,
    listProjectFileVersions,
    readProjectFileVersion,
} from '../servidor/estudio/versoes/versoes.mjs';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-od109-'));
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

test('OD109 · lê conteúdo histórico pelo mesmo ID e confere digest', async () => {
    const root = temp();
    try {
        const first = await createProjectFileVersion(root, 'brand.html', '<body>v1</body>');
        await createProjectFileVersion(root, 'brand.html', '<body>v2</body>');

        const prior = readProjectFileVersion(root, 'brand.html', first.id);
        assert.equal(prior.content.toString(), '<body>v1</body>');
        assert.equal(digest(prior.content), first.sha256);
        assert.equal(
            listProjectFileVersions(root, 'brand.html').versions
                .find((version) => version.id === first.id).current,
            false,
        );
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD109 · reabre o mesmo ID e digest em uma nova instância do módulo', async () => {
    const root = temp();
    try {
        const version = await createProjectFileVersion(root, 'brand.html', '<body>saved</body>');
        const freshModule = await import(
            `../servidor/estudio/versoes/versoes.mjs?od109=${Date.now()}`
        );
        const reopened = freshModule.readProjectFileVersion(root, 'brand.html', version.id);

        assert.equal(reopened.id, version.id);
        assert.equal(reopened.sha256, version.sha256);
        assert.equal(reopened.content.toString(), '<body>saved</body>');
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD109 · recusa ID inseguro e versão inexistente', () => {
    const root = temp();
    try {
        assert.throws(
            () => readProjectFileVersion(root, 'brand.html', '../manifest.json'),
            /id de versão inválido/,
        );
        assert.throws(
            () => readProjectFileVersion(root, 'brand.html', 'a'.repeat(64)),
            /versão não encontrada/,
        );
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD109 · recusa bytes alterados cujo digest não corresponde ao índice', async () => {
    const root = temp();
    try {
        const version = await createProjectFileVersion(root, 'brand.html', '<body>safe</body>');
        const nameHash = digest(Buffer.from('brand.html'));
        const stored = path.join(root, '.versions', nameHash, `${version.id}.bin`);
        fs.writeFileSync(stored, '<body>changed</body>');

        assert.throws(
            () => readProjectFileVersion(root, 'brand.html', version.id),
            /versão corrompida/,
        );
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
