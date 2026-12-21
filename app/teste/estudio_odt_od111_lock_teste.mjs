import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProjectFileVersionSync, withProjectFileVersionLock } from '../servidor/estudio/versoes/versoes.mjs';

async function rejectsStalePreparation(writer) {
    const projectsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'od111-lock-'));
    const project = path.join(projectsRoot, 'p');
    const file = path.join(project, 'index.html');
    fs.mkdirSync(project);
    fs.writeFileSync(file, '<p>original</p>');
    let release;
    let entered;
    const gate = new Promise((resolve) => { release = resolve; });
    const ready = new Promise((resolve) => { entered = resolve; });
    try {
        const save = withProjectFileVersionLock(
            projectsRoot,
            'p',
            'index.html',
            undefined,
            async ({ safeName }) => {
                assert.equal(safeName, 'index.html');
                entered();
                await gate;
                const newer = '<p>newer external content</p>';
                if (writer === 'controlled') {
                    createProjectFileVersionSync(project, safeName, newer);
                } else {
                    fs.writeFileSync(file, newer);
                }
            },
        );
        await ready;
        const preparation = withProjectFileVersionLock(
            projectsRoot,
            'p',
            'index.html',
            undefined,
            async () => {
                const current = fs.readFileSync(file, 'utf8');
                if (current !== '<p>original</p>') {
                    const error = new Error('comment source changed');
                    error.code = 'COMMENT_SOURCE_CONFLICT';
                    throw error;
                }
            },
        );
        release();
        await save;
        await assert.rejects(preparation, { code: 'COMMENT_SOURCE_CONFLICT' });
        assert.equal(fs.readFileSync(file, 'utf8'), '<p>newer external content</p>');
    } finally {
        release?.();
        fs.rmSync(projectsRoot, { recursive: true, force: true });
    }
}

test('OD111 · writer controlado serializa e rejeita a preparação com fonte obsoleta', async () => {
    await rejectsStalePreparation('controlled');
});

test('OD111 · writer externo serializa e rejeita a preparação com fonte obsoleta', async () => {
    await rejectsStalePreparation('external');
});

test('OD111 · callback recebe operações de versão sob a mesma trava', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od111-context-'));
    fs.mkdirSync(path.join(root, 'p'));
    try {
        const result = await withProjectFileVersionLock(
            root,
            'p',
            'nested/index.html',
            undefined,
            async ({ safeName, createVersion, ensureCurrentVersion, matchVersionContent }) => {
                assert.equal(safeName, 'nested/index.html');
                const version = await createVersion('<p>v1</p>', { promptSource: 'manual' });
                const snapshot = ensureCurrentVersion('<p>v1</p>');
                const match = matchVersionContent('<p>v1</p>', version.id);
                const mismatch = matchVersionContent('<p>v2</p>', version.id);
                return { version, snapshot, match, mismatch };
            },
        );
        assert.equal(result.version.promptSource, 'manual');
        assert.equal(result.snapshot.sha256, result.version.sha256);
        assert.equal(result.match.status, 'matched');
        assert.equal(result.mismatch.status, 'digest_mismatch');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
