import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLiveArtifactStore } from '../servidor/estudio/artefatos/vivos.mjs';

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-od102-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const store = createLiveArtifactStore(root);
    return { root, store };
}

// Porta de apps/daemon/tests/live-artifacts-store.test.ts:432.
test('OD102 · lock concorrente falha no mesmo artefato e permite artefatos distintos', (t) => {
    const { root, store } = fixture(t);
    store.createLiveArtifact({ id: 'sales', template: '' });
    store.createLiveArtifact({ id: 'other-sales', template: '' });

    const first = store.acquireLiveArtifactRefreshLock('sales');
    assert.equal(first.metadata.refreshId, 'refresh-000001');
    assert.throws(
        () => store.acquireLiveArtifactRefreshLock('sales'),
        (error) => error.name === 'LiveArtifactRefreshLockError',
    );

    const second = store.acquireLiveArtifactRefreshLock('other-sales');
    assert.notEqual(first.lockPath, second.lockPath);
    assert.deepEqual(JSON.parse(fs.readFileSync(first.lockPath, 'utf8')), first.metadata);
    assert.equal(first.metadata.projectId, 'local');
    assert.equal(first.metadata.artifactId, 'sales');
    assert.equal(typeof first.metadata.acquiredAt, 'string');
    first.release();
    second.release();
    assert.ok(fs.existsSync(root));
});

// Porta de apps/daemon/tests/live-artifacts-store.test.ts:481.
test('OD102 · permite adquirir novamente depois de liberar e gera lockId novo', (t) => {
    const { store } = fixture(t);
    store.createLiveArtifact({ id: 'sales', template: '' });

    const first = store.acquireLiveArtifactRefreshLock('sales');
    first.release();
    assert.equal(fs.existsSync(first.lockPath), false);

    const second = store.acquireLiveArtifactRefreshLock('sales');
    assert.notEqual(second.metadata.lockId, first.metadata.lockId);
    second.release();
});

// Porta de apps/daemon/tests/live-artifacts-store.test.ts:608.
test('OD102 · aloca IDs de refresh monotônicos entre locks liberados', (t) => {
    const { store } = fixture(t);
    store.createLiveArtifact({ id: 'sales', template: '' });

    const first = store.acquireLiveArtifactRefreshLock('sales');
    assert.deepEqual(
        [first.metadata.refreshId, first.metadata.refreshOrdinal],
        ['refresh-000001', 1],
    );
    first.release();

    const second = store.acquireLiveArtifactRefreshLock('sales');
    assert.deepEqual(
        [second.metadata.refreshId, second.metadata.refreshOrdinal],
        ['refresh-000002', 2],
    );
    second.release();
});
