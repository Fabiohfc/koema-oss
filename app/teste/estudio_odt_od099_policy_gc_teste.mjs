import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createChatArtifactStore } from '../servidor/estudio/artefatos/chat-blobs.mjs';
import {
    resolveChatArtifactMaintenanceIntervalMs,
    runChatArtifactMaintenancePass,
    startChatArtifactMaintenance,
} from '../servidor/estudio/artefatos/chat-maintenance.mjs';

const DAY = 24 * 60 * 60 * 1000;
const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'od099-'));

function makeStore(root) {
    return createChatArtifactStore(path.join(root, 'data'));
}

function ageSnapshot(root, id, ageMs) {
    const file = path.join(root, 'data', 'runs.json');
    const runs = JSON.parse(fs.readFileSync(file, 'utf8'));
    runs.snapshots[id].createdAt = Date.now() - ageMs;
    fs.writeFileSync(file, JSON.stringify(runs, null, 2));
    return runs.snapshots[id].sha256;
}

function captureImage(store, root, fileName, content) {
    const projectRoot = path.join(root, 'project');
    fs.mkdirSync(projectRoot, { recursive: true });
    const file = path.join(projectRoot, fileName);
    fs.writeFileSync(file, content);
    return store.captureRunChatArtifactSnapshots({
        projectId: 'project-1',
        projectRoot,
        messageId: `message-${fileName}`,
        runId: `run-${fileName}`,
        touchedPaths: [file],
    }).then((report) => report.rows[0]);
}

test('OD099 · GC mantém blob referenciado por mensagem', async () => {
    const root = temporary();
    try {
        const store = makeStore(root);
        const reference = await captureImage(store, root, 'live.png', 'keep');
        const digest = ageSnapshot(root, reference.snapshotId, 2 * DAY);
        assert.equal(store.gc({ now: Date.now() + DAY, snapshotGraceMs: 0,
            blobGraceMs: 0 }).blobsSwept, 0);
        assert.equal(store.get(digest).toString(), 'keep');
        assert.ok(store.readSnapshot(reference.snapshotId));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD099 · GC remove snapshot e blob sem referência após a retenção', async () => {
    const root = temporary();
    try {
        const store = makeStore(root);
        const reference = await captureImage(store, root, 'old.png', 'drop');
        const digest = ageSnapshot(root, reference.snapshotId, 2 * DAY);
        const runsFile = path.join(root, 'data', 'runs.json');
        const runs = JSON.parse(fs.readFileSync(runsFile, 'utf8'));
        delete runs.messages[`message-old.png`];
        fs.writeFileSync(runsFile, JSON.stringify(runs, null, 2));
        const report = store.gc({ now: Date.now() + DAY,
            snapshotGraceMs: DAY, blobGraceMs: 0 });
        assert.equal(report.snapshotsSwept, 1);
        assert.equal(report.blobsSwept, 1);
        assert.ok(report.bytesReclaimed > 0);
        assert.throws(() => store.get(digest));
        assert.equal(store.readSnapshot(reference.snapshotId), null);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD099 · GC preserva snapshot órfão ainda dentro da retenção', async () => {
    const root = temporary();
    try {
        const store = makeStore(root);
        const reference = await captureImage(store, root, 'fresh.png', 'fresh');
        const report = store.gc({ now: Date.now(), snapshotGraceMs: DAY,
            blobGraceMs: 0 });
        assert.equal(report.snapshotsSwept, 0);
        assert.ok(store.readSnapshot(reference.snapshotId));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD099 · GC preserva blob compartilhado enquanto um snapshot segue referenciado', async () => {
    const root = temporary();
    try {
        const store = makeStore(root);
        const a = await captureImage(store, root, 'a.png', 'shared');
        const b = await captureImage(store, root, 'b.png', 'shared');
        const digest = ageSnapshot(root, a.snapshotId, 2 * DAY);
        ageSnapshot(root, b.snapshotId, 2 * DAY);
        const runsFile = path.join(root, 'data', 'runs.json');
        const runs = JSON.parse(fs.readFileSync(runsFile, 'utf8'));
        delete runs.messages['message-a.png'];
        fs.writeFileSync(runsFile, JSON.stringify(runs, null, 2));
        assert.equal(store.gc({ now: Date.now() + DAY,
            snapshotGraceMs: DAY, blobGraceMs: 0 }).blobsSwept, 0);
        assert.equal(store.get(digest).toString(), 'shared');
        assert.ok(store.readSnapshot(b.snapshotId));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD099 · GC remove arquivo de objeto órfão após a retenção', async () => {
    const root = temporary();
    try {
        const store = makeStore(root);
        const blobStore = store.blobStore;
        const bytes = Buffer.from('orphan');
        const expectedDigest = `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
        const tempKey = blobStore.newTempKey();
        const written = await blobStore.writeTempFromBytes(tempKey, bytes);
        const storageKey = await blobStore.installTemp(tempKey, written.digest);
        const object = blobStore.resolveStorageKey(storageKey);
        const old = Date.now() - 2 * DAY;
        fs.utimesSync(object, old / 1000, old / 1000);
        assert.equal(store.gc({ now: Date.now(), blobGraceMs: DAY }).orphanFilesSwept, 1);
        assert.equal(fs.existsSync(object), false);
        assert.equal(written.digest, expectedDigest);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD099 · dry-run relata candidatos e não apaga dados', async () => {
    const root = temporary();
    try {
        const store = makeStore(root);
        const reference = await captureImage(store, root, 'dry.png', 'dry');
        const digest = ageSnapshot(root, reference.snapshotId, 2 * DAY);
        const runsFile = path.join(root, 'data', 'runs.json');
        const runs = JSON.parse(fs.readFileSync(runsFile, 'utf8'));
        delete runs.messages['message-dry.png'];
        fs.writeFileSync(runsFile, JSON.stringify(runs, null, 2));
        const report = store.gc({ now: Date.now() + DAY,
            snapshotGraceMs: DAY, blobGraceMs: 0, dryRun: true });
        assert.equal(report.snapshotsSwept, 1);
        assert.equal(report.blobsSwept, 1);
        assert.ok(digest);
        assert.ok(store.readSnapshot(reference.snapshotId));
        assert.equal(store.get(digest).toString(), 'dry');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD099 · policy deixa vídeo e áudio no workspace e congela imagem', async () => {
    const root = temporary();
    try {
        const store = makeStore(root);
        const projectRoot = path.join(root, 'project');
        fs.mkdirSync(projectRoot, { recursive: true });
        for (const name of ['clip.mp4', 'voice.mp3', 'hero.png']) {
            fs.writeFileSync(path.join(projectRoot, name), name);
        }
        const report = await store.captureRunChatArtifactSnapshots({
            projectId: 'project-1', projectRoot, messageId: 'media-message',
            runId: 'media-run',
            touchedPaths: ['clip.mp4', 'voice.mp3', 'hero.png']
                .map((name) => path.join(projectRoot, name)),
        });
        const video = report.rows.find((item) => item.label === 'clip.mp4');
        const audio = report.rows.find((item) => item.label === 'voice.mp3');
        const image = report.rows.find((item) => item.label === 'hero.png');
        for (const item of [video, audio]) {
            assert.equal(item.displayPolicy, 'latest_with_static_preview');
            assert.equal(item.snapshotId, null);
            assert.equal(item.snapshotState, 'legacy_unavailable');
            assert.ok(item.workspaceArtifactId);
        }
        assert.equal(image.displayPolicy, 'immutable_snapshot');
        assert.equal(image.snapshotState, 'ready');
        assert.equal(store.usage().blobs, 1);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('OD099 · intervalo periódico fica desligado até configuração explícita', () => {
    assert.equal(resolveChatArtifactMaintenanceIntervalMs({}), 0);
    assert.equal(resolveChatArtifactMaintenanceIntervalMs({
        OD_CHAT_ARTIFACT_MAINTENANCE_INTERVAL_MS: '',
    }), 0);
    assert.equal(resolveChatArtifactMaintenanceIntervalMs({
        OD_CHAT_ARTIFACT_MAINTENANCE_INTERVAL_MS: 'seis horas',
    }), 0);
    assert.equal(resolveChatArtifactMaintenanceIntervalMs({
        OD_CHAT_ARTIFACT_MAINTENANCE_INTERVAL_MS: '-1',
    }), 0);
    assert.equal(resolveChatArtifactMaintenanceIntervalMs({
        OD_CHAT_ARTIFACT_MAINTENANCE_INTERVAL_MS: '900000',
    }), 900000);
});

test('OD099 · executa a varredura inicial mesmo sem loop periódico', async () => {
    let passes = 0;
    const handle = startChatArtifactMaintenance({
        store: {
            reconcileSnapshots: async () => ({ completed: 0 }),
            gc: () => ({ snapshotsSwept: 0, blobsSwept: 0, orphanFilesSwept: 0 }),
        },
        intervalMs: 0,
        onPass: () => { passes += 1; },
    });
    assert.equal(handle.enabled, false);
    await handle.stop();
    assert.equal(passes, 1);
});

test('OD099 · repete a manutenção quando o operador define um intervalo', async () => {
    let passes = 0;
    const handle = startChatArtifactMaintenance({
        store: {
            reconcileSnapshots: async () => ({ completed: 0 }),
            gc: () => ({ snapshotsSwept: 0, blobsSwept: 0, orphanFilesSwept: 0 }),
        },
        intervalMs: 10,
        onPass: () => { passes += 1; },
    });
    assert.equal(handle.enabled, true);
    await settle(45);
    await handle.stop();
    assert.ok(passes > 1);
});

test('OD099 · descarta ticks sobrepostos sem executar duas varreduras juntas', async () => {
    let inside = 0;
    let maximum = 0;
    let passes = 0;
    const handle = startChatArtifactMaintenance({
        store: {
            reconcileSnapshots: async () => {
                inside += 1;
                maximum = Math.max(maximum, inside);
                await settle(35);
                inside -= 1;
                return { completed: 0 };
            },
            gc: () => ({ snapshotsSwept: 0, blobsSwept: 0, orphanFilesSwept: 0 }),
        },
        intervalMs: 5,
        onPass: () => { passes += 1; },
    });
    await settle(100);
    await handle.stop();
    assert.equal(maximum, 1);
    assert.ok(handle.overlappedTicks > 0);
    assert.ok(passes > 1);
});

test('OD099 · stop impede novas passagens depois de desligar o loop', async () => {
    let passes = 0;
    const handle = startChatArtifactMaintenance({
        store: {
            reconcileSnapshots: async () => ({ completed: 0 }),
            gc: () => ({ snapshotsSwept: 0, blobsSwept: 0, orphanFilesSwept: 0 }),
        },
        intervalMs: 10,
        onPass: () => { passes += 1; },
    });
    await settle(35);
    await handle.stop();
    const stoppedAt = passes;
    assert.equal(handle.enabled, false);
    await settle(40);
    assert.equal(passes, stoppedAt);
});

test('OD099 · stop aguarda a passagem ativa antes de liberar o armazenamento', async () => {
    let finished = false;
    const handle = startChatArtifactMaintenance({
        store: {
            reconcileSnapshots: async () => {
                await settle(35);
                return { completed: 0 };
            },
            gc: () => ({ snapshotsSwept: 0, blobsSwept: 0, orphanFilesSwept: 0 }),
        },
        intervalMs: 0,
        onPass: () => { finished = true; },
    });
    assert.equal(finished, false);
    await handle.stop();
    assert.equal(finished, true);
});

test('OD099 · reconcilia captura interrompida antes de coletar snapshots', async () => {
    const order = [];
    const report = await runChatArtifactMaintenancePass({
        reconcileSnapshots: async () => {
            order.push('reconcile');
            return { failed: 1 };
        },
        gc: () => {
            order.push('gc');
            return { snapshotsSwept: 1 };
        },
    });
    assert.deepEqual(order, ['reconcile', 'gc']);
    assert.equal(report.reconcile.failed, 1);
    assert.equal(report.gc.snapshotsSwept, 1);
});

