import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {
    createChatArtifactStore,
    reconcileChatArtifactSnapshots,
} from '../servidor/estudio/artefatos/chat-blobs.mjs';

const bytes = (value) => Buffer.from(value, 'utf8');
const digest = (value) => `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
const temporary = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

// Portado de apps/daemon/tests/chat-artifacts-recovery.test.ts.
test('OD098 · crash AFTER the temp was written hashes it and completes the commit', async () => {
    const root = temporary('od098-temp-');
    try {
        const store = createChatArtifactStore(root);
        const payload = bytes('recovered-bytes');
        const expectedDigest = digest(payload);
        const tempKey = store.blobStore.newTempKey();
        await store.blobStore.writeTempFromBytes(tempKey, payload);
        store.insertSnapshotIntent({
            id: 'snap-1', projectId: 'proj-1', sourcePathAtCapture: 'hero.png',
            kind: 'image', expectedSize: payload.byteLength,
            expectedDigest, tempKey,
        });

        const report = await reconcileChatArtifactSnapshots(store);
        assert.equal(report.completed, 1);
        assert.equal(store.readSnapshot('snap-1').captureState, 'ready');
        assert.equal(store.readSnapshot('snap-1').contentDigest, expectedDigest);
        assert.ok(store.readBlobRow(expectedDigest));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD098 · crash AFTER blob install and before ready flip completes', async () => {
    const root = temporary('od098-installed-');
    try {
        const store = createChatArtifactStore(root);
        const payload = bytes('installed-already');
        const expectedDigest = digest(payload);
        const tempKey = store.blobStore.newTempKey();
        await store.blobStore.writeTempFromBytes(tempKey, payload);
        const storageKey = await store.blobStore.installTemp(tempKey, expectedDigest);
        store.writeBlobRow(expectedDigest, storageKey, payload.byteLength, null, Date.now());
        store.insertSnapshotIntent({
            id: 'snap-2', projectId: 'proj-1', sourcePathAtCapture: 'hero.png',
            kind: 'image', expectedSize: payload.byteLength,
            expectedDigest, tempKey,
        });

        const report = await reconcileChatArtifactSnapshots(store);
        assert.equal(report.completed, 1);
        assert.equal(store.readSnapshot('snap-2').captureState, 'ready');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD098 · crash BEFORE the temp was written fails as interrupted', async () => {
    const root = temporary('od098-missing-temp-');
    try {
        const store = createChatArtifactStore(root);
        const expectedDigest = digest(bytes('never-staged'));
        store.insertSnapshotIntent({
            id: 'snap-3', projectId: 'proj-1', sourcePathAtCapture: 'hero.png',
            kind: 'image', expectedSize: 12, expectedDigest,
            tempKey: store.blobStore.newTempKey(),
        });

        const report = await reconcileChatArtifactSnapshots(store);
        assert.equal(report.failed, 1);
        assert.equal(store.readSnapshot('snap-3').captureState, 'failed');
        assert.equal(store.readSnapshot('snap-3').failureCode, 'interrupted');
        assert.equal(store.readBlobRow(expectedDigest), null);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD098 · path intent recaptures only when the source fingerprint matches', async () => {
    const root = temporary('od098-path-match-');
    const work = temporary('od098-work-');
    try {
        const store = createChatArtifactStore(root);
        const filePath = path.join(work, 'hero.png');
        fs.writeFileSync(filePath, bytes('png-v1'));
        const stat = fs.statSync(filePath);
        store.insertSnapshotIntent({
            id: 'snap-4', projectId: 'proj-1', sourcePathAtCapture: 'hero.png',
            kind: 'image', expectedSize: stat.size, expectedMtime: stat.mtimeMs,
            expectedDigest: null, tempKey: store.blobStore.newTempKey(),
        });

        const report = await reconcileChatArtifactSnapshots(store, {
            resolveSourcePath: () => filePath,
        });
        assert.equal(report.completed, 1);
        assert.equal(store.readSnapshot('snap-4').contentDigest, digest(bytes('png-v1')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(work, { recursive: true, force: true });
    }
});

test('OD098 · changed path source fails as source_changed without a second intent', async () => {
    const root = temporary('od098-path-changed-');
    const work = temporary('od098-work-');
    try {
        const store = createChatArtifactStore(root);
        const filePath = path.join(work, 'hero.png');
        fs.writeFileSync(filePath, bytes('png-v1'));
        const stat = fs.statSync(filePath);
        fs.writeFileSync(filePath, bytes('png-v2-different-length'));
        store.insertSnapshotIntent({
            id: 'snap-5', projectId: 'proj-1', sourcePathAtCapture: 'hero.png',
            kind: 'image', expectedSize: stat.size, expectedMtime: stat.mtimeMs,
            expectedDigest: null, tempKey: store.blobStore.newTempKey(),
        });

        const report = await reconcileChatArtifactSnapshots(store, {
            resolveSourcePath: () => filePath,
        });
        assert.equal(report.failed, 1);
        assert.equal(store.readSnapshot('snap-5').failureCode, 'source_changed');
        assert.equal(store.readSnapshot('snap-5').captureState, 'failed');
        assert.equal(store.usage().blobs, 0);
        assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'runs.json')))
            .snapshots).length, 1);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(work, { recursive: true, force: true });
    }
});

test('OD098 · missing blob file fails its ready snapshot as blob_missing', async () => {
    const root = temporary('od098-blob-missing-');
    try {
        const store = createChatArtifactStore(root);
        const payload = bytes('will-vanish');
        const expectedDigest = digest(payload);
        const tempKey = store.blobStore.newTempKey();
        await store.blobStore.writeTempFromBytes(tempKey, payload);
        const storageKey = await store.blobStore.installTemp(tempKey, expectedDigest);
        store.writeBlobRow(expectedDigest, storageKey, payload.byteLength, null, Date.now());
        store.insertSnapshotIntent({
            id: 'snap-6', projectId: 'proj-1', sourcePathAtCapture: 'hero.png',
            kind: 'image', expectedDigest, tempKey: null,
        });
        store.setSnapshotState('snap-6', 'ready', {
            contentDigest: expectedDigest, readyAt: Date.now(), tempKey: null,
        });
        await store.blobStore.removeBlob(storageKey);

        const report = await reconcileChatArtifactSnapshots(store);
        assert.equal(report.blobMissing, 1);
        assert.equal(store.readSnapshot('snap-6').captureState, 'failed');
        assert.equal(store.readSnapshot('snap-6').failureCode, 'blob_missing');
        assert.equal(store.readBlobRow(expectedDigest), null);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD098 · sweeps stale unclaimed temps and spares fresh ones', async () => {
    const root = temporary('od098-temp-sweep-');
    try {
        const store = createChatArtifactStore(root);
        const staleKey = store.blobStore.newTempKey();
        await store.blobStore.writeTempFromBytes(staleKey, bytes('stale'));
        const freshKey = store.blobStore.newTempKey();
        await store.blobStore.writeTempFromBytes(freshKey, bytes('fresh'));
        const stalePath = store.blobStore.resolveStorageKey(staleKey);
        const now = Date.now();
        const old = now - 24 * 60 * 60 * 1000;
        fs.utimesSync(stalePath, old / 1000, old / 1000);

        const report = await reconcileChatArtifactSnapshots(store, {
            tempGraceMs: 60 * 60 * 1000,
            now: () => now,
        });
        assert.equal(report.tempsSwept, 1);
        const remaining = (await store.blobStore.listTempEntries()).map((entry) => entry.key);
        assert.deepEqual(remaining, [freshKey]);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
