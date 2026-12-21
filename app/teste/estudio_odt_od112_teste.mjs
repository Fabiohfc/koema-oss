import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { describe, it } from 'node:test';
import {
    createProjectFileVersion,
    ensureCurrentProjectFileVersion,
    listProjectFileVersions,
    readProjectFileVersion,
} from '../servidor/estudio/versoes/versoes.mjs';

const createTempProject = () => fs.mkdtempSync(
    path.join(os.tmpdir(), 'estudio-od112-'),
);

describe('OD112 · ensureCurrentProjectFileVersion', () => {
    // OD: routes/project/index.ts:7507-7533 creates the requested HTML; project-file-versions.ts:520 numbers it once.
    it('cria checkpoint manual como primeira versão, sem snapshot fantasma', async () => {
        const project = createTempProject();
        try {
            const html = '<html><body>checkpoint</body></html>';
            fs.writeFileSync(path.join(project, 'brand.html'), html);

            const checkpoint = await createProjectFileVersion(
                project,
                'brand.html',
                html,
                {
                    source: 'manual',
                    promptSource: 'manual',
                    label: 'Known good checkpoint',
                },
            );
            const listed = listProjectFileVersions(project, 'brand.html');

            assert.equal(checkpoint.version, 1);
            assert.equal(checkpoint.source, 'manual');
            assert.equal(listed.versions.length, 1);
            assert.equal(listed.versions[0].id, checkpoint.id);
            assert.equal(listed.versions[0].current, true);
        }
        finally {
            fs.rmSync(project, { recursive: true, force: true });
        }
    });

    it('snapshots HTML, reuses unchanged current content, and records changes', () => {
        const project = createTempProject();
        try {
            const first = ensureCurrentProjectFileVersion(
                project,
                'brand.html',
                '<html><body>v1</body></html>',
                { prompt: 'first prompt', promptSource: 'message' },
            );
            const duplicate = ensureCurrentProjectFileVersion(
                project,
                'brand.html',
                '<html><body>v1</body></html>',
                { prompt: 'ignored prompt', promptSource: 'manual' },
            );
            const second = ensureCurrentProjectFileVersion(
                project,
                'brand.html',
                '<html><body>v2</body></html>',
                { prompt: 'second prompt', promptSource: 'message' },
            );

            assert.equal(first.source, 'ai');
            assert.equal(first.prompt, 'first prompt');
            assert.equal(duplicate.id, first.id);
            assert.equal(second.source, 'ai');
            assert.equal(second.prompt, 'second prompt');
            assert.notEqual(second.id, first.id);
            assert.equal(readProjectFileVersion(
                project,
                'brand.html',
                first.id,
            ).current, false);
            assert.equal(readProjectFileVersion(
                project,
                'brand.html',
                second.id,
            ).current, true);
            assert.equal(
                listProjectFileVersions(project, 'brand.html').versions.length,
                2,
            );
        }
        finally {
            fs.rmSync(project, { recursive: true, force: true });
        }
    });

    it('records manual provenance and ignores non-HTML files', () => {
        const project = createTempProject();
        try {
            const textVersion = ensureCurrentProjectFileVersion(
                project,
                'notes.txt',
                'plain text',
                { source: 'manual', promptSource: 'manual' },
            );
            const manual = ensureCurrentProjectFileVersion(
                project,
                'brand.html',
                '<html><body>manual</body></html>',
                {
                    source: 'manual',
                    promptSource: 'manual',
                    label: 'Manual text edit',
                },
            );

            assert.equal(textVersion, null);
            assert.equal(manual.source, 'manual');
            assert.equal(manual.promptSource, 'manual');
            assert.equal(manual.label, 'Manual text edit');
        }
        finally {
            fs.rmSync(project, { recursive: true, force: true });
        }
    });
});
