import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    inferLegacyManifest,
    resolveCreateArtifactManifest,
    sanitizeManifest,
    validateArtifactManifestInput,
} from '../servidor/estudio/artefatos/manifesto.mjs';

function validBase() {
    return {
        kind: 'html',
        renderer: 'html',
        title: 'Test',
        exports: ['html'],
    };
}

describe('OD085 · validateArtifactManifestInput', () => {
    it('rejects empty exports', () => {
        const result = validateArtifactManifestInput(
            { ...validBase(), exports: [] },
            'index.html',
        );
        assert.equal(result.ok, false);
    });

    it('rejects unsupported kind, renderer, and export', () => {
        assert.equal(validateArtifactManifestInput(
            { ...validBase(), kind: 'evil-kind' }, 'index.html',
        ).ok, false);
        assert.equal(validateArtifactManifestInput(
            { ...validBase(), renderer: 'evil-renderer' }, 'index.html',
        ).ok, false);
        assert.equal(validateArtifactManifestInput(
            { ...validBase(), exports: ['exe'] }, 'index.html',
        ).ok, false);
    });

    it('rejects traversal in supporting files', () => {
        const result = validateArtifactManifestInput(
            { ...validBase(), supportingFiles: ['../secret.txt'] },
            'index.html',
        );
        assert.equal(result.ok, false);
    });

    it('defaults status to complete and preserves valid statuses', () => {
        const complete = validateArtifactManifestInput(validBase(), 'index.html');
        const streaming = validateArtifactManifestInput(
            { ...validBase(), status: 'streaming' }, 'index.html',
        );
        assert.equal(complete.value.status, 'complete');
        assert.equal(streaming.value.status, 'streaming');
    });

    it('preserves updatedAt only when requested', () => {
        const input = { ...validBase(), updatedAt: '2026-05-01T00:00:00.000Z' };
        const preserved = validateArtifactManifestInput(input, 'index.html', {
            preserveUpdatedAt: true,
        });
        const refreshed = validateArtifactManifestInput(input, 'index.html');
        assert.equal(preserved.value.updatedAt, input.updatedAt);
        assert.notEqual(refreshed.value.updatedAt, input.updatedAt);
    });
});

describe('OD086 · sanitizeManifest', () => {
    it('sets version, defaults, and validation timestamps', () => {
        const result = sanitizeManifest(validBase(), 'index.html');
        assert.equal(result.version, 1);
        assert.equal(result.title, 'Test');
        assert.equal(result.entry, 'index.html');
        assert.equal(result.status, 'complete');
        assert.ok(result.createdAt);
        assert.ok(result.updatedAt);
    });
});

describe('OD087 · inferLegacyManifest', () => {
    it('infers Markdown document metadata', () => {
        const result = inferLegacyManifest('README.md');
        assert.equal(result.kind, 'markdown-document');
        assert.equal(result.renderer, 'markdown');
        assert.equal(result.status, 'complete');
        assert.deepEqual(result.exports, ['md', 'html', 'pdf', 'zip']);
    });

    it('infers SVG metadata', () => {
        const result = inferLegacyManifest('logo.svg');
        assert.equal(result.kind, 'svg');
        assert.equal(result.renderer, 'svg');
        assert.equal(result.status, 'complete');
        assert.deepEqual(result.exports, ['svg', 'zip']);
    });

    it('returns no inferred manifest for unsupported extensions', () => {
        assert.equal(inferLegacyManifest('component.jsx'), null);
    });
});

describe('OD088 · resolveCreateArtifactManifest', () => {
    it('infers a safe HTML manifest when input omits one', () => {
        const result = resolveCreateArtifactManifest({ name: 'deck.html' });
        assert.equal(result.kind, 'deck');
        assert.equal(result.renderer, 'deck-html');
        assert.equal(result.entry, 'deck.html');
    });

    it('requires an explicit manifest when inference is unavailable', () => {
        assert.throws(() => resolveCreateArtifactManifest({ name: 'component.jsx' }), {
            code: 'ARTIFACT_MANIFEST_REQUIRED',
        });
        assert.throws(() => resolveCreateArtifactManifest({
            name: 'component.jsx',
            artifactManifest: null,
        }), { code: 'ARTIFACT_MANIFEST_REQUIRED' });
    });

    it('rejects invalid explicit manifests before writing', () => {
        assert.throws(() => resolveCreateArtifactManifest({
            name: 'component.jsx',
            artifactManifest: { kind: 'react-component', exports: ['jsx'] },
        }), { code: 'ARTIFACT_MANIFEST_INVALID' });
    });
});
