// Recuperação de crash dos snapshots de artefato de chat, sobre o mesmo banco de chat-store.mjs.
// Porta de apps/daemon/src/chat-artifacts/reconcile.ts. Nenhum estado residual se resolve copiando
// o arquivo ATUAL: snapshot que não prova ter os bytes do turno vira linha `failed` honesta.
import fs from 'node:fs';

import { captureChatArtifactSnapshotFromPath } from './chat-captura.mjs';
import {
    getChatArtifactBlob,
    listSnapshotsByState,
    markSnapshotFailed,
    markSnapshotReady,
    transacao,
    upsertChatArtifactBlob,
} from './chat-store.mjs';

const DEFAULT_TEMP_GRACE_MS = 60 * 60 * 1000;

// porta de apps/daemon/src/chat-artifacts/reconcile.ts:62
export async function reconcileChatArtifactSnapshots(deps) {
    const report = { scanned: 0, completed: 0, failed: 0, blobMissing: 0, tempsSwept: 0 };
    const pending = listSnapshotsByState(deps.db, 'pending');
    report.scanned = pending.length;
    for (const row of pending) {
        const settled = row.expectedDigest
            ? await recoverInMemoryIntent(deps, row)
            : await recoverPathIntent(deps, row);
        if (settled === 'completed') report.completed += 1;
        else report.failed += 1;
    }
    report.blobMissing = await failSnapshotsWithMissingBlobs(deps);
    report.tempsSwept = await sweepUnclaimedTemps(deps);
    return report;
}

// porta de apps/daemon/src/chat-artifacts/reconcile.ts:97 — digest esperado torna a recuperação determinística.
async function recoverInMemoryIntent(deps, row) {
    const digest = row.expectedDigest;
    if (!digest) return 'failed';
    const now = deps.now ? deps.now() : Date.now();

    const storageKey = deps.blobs.storageKeyFor(digest);
    if (await deps.blobs.hasBlob(storageKey)) {
        const byteSize = row.expectedSize ?? (getChatArtifactBlob(deps.db, digest)?.byteSize ?? 0);
        finishReady(deps, row, digest, storageKey, byteSize, now);
        return 'completed';
    }

    if (row.tempKey) {
        try {
            const installedKey = await deps.blobs.installTemp(row.tempKey, digest);
            finishReady(deps, row, digest, installedKey, row.expectedSize ?? 0, now);
            return 'completed';
        } catch {
            // Bytes do provedor viviam na RAM: não há fonte para reler.
            if (row.tempKey) await deps.blobs.discardTemp(row.tempKey);
        }
    }
    markSnapshotFailed(deps.db, row.id, 'interrupted');
    return 'failed';
}

// porta de apps/daemon/src/chat-artifacts/reconcile.ts:135 — só termina se o arquivo ainda é a versão gravada.
async function recoverPathIntent(deps, row) {
    if (row.tempKey) await deps.blobs.discardTemp(row.tempKey);
    const absolutePath = deps.resolveSourcePath?.(row.projectId, row.sourcePathAtCapture) ?? null;
    if (!absolutePath) {
        markSnapshotFailed(deps.db, row.id, 'interrupted');
        return 'failed';
    }
    let stat;
    try {
        stat = await fs.promises.stat(absolutePath);
    } catch {
        markSnapshotFailed(deps.db, row.id, 'source_missing');
        return 'failed';
    }
    const sizeMatches = row.expectedSize === null || row.expectedSize === stat.size;
    const mtimeMatches = row.expectedMtime === null || row.expectedMtime === stat.mtimeMs;
    if (!sizeMatches || !mtimeMatches) {
        markSnapshotFailed(deps.db, row.id, 'source_changed');
        return 'failed';
    }
    const expected = {};
    if (row.expectedSize !== null) expected.size = row.expectedSize;
    if (row.expectedMtime !== null) expected.mtimeMs = row.expectedMtime;
    const recaptured = await captureChatArtifactSnapshotFromPath(
        {
            db: deps.db,
            blobs: deps.blobs,
            ...(deps.quota ? { quota: deps.quota } : {}),
            ...(deps.now ? { now: deps.now } : {}),
        },
        {
            projectId: row.projectId,
            projectRelativePath: row.sourcePathAtCapture,
            kind: row.kind,
            ...(row.mime ? { mime: row.mime } : {}),
            absolutePath,
            ...(row.runId ? { runId: row.runId } : {}),
            expected,
        },
    );
    if (recaptured.state === 'skipped') {
        // Intenção de um tipo que esta build não guarda mais (vídeo/áudio): aposenta, não termina.
        markSnapshotFailed(deps.db, row.id, 'not_captured');
        return 'failed';
    }
    if (recaptured.state !== 'ready' || !recaptured.contentDigest) {
        markSnapshotFailed(deps.db, row.id, recaptured.failureCode ?? 'internal_error');
        return 'failed';
    }
    const now = deps.now ? deps.now() : Date.now();
    markSnapshotReady(deps.db, {
        id: row.id,
        contentDigest: recaptured.contentDigest,
        sourceSize: stat.size,
        sourceMtime: stat.mtimeMs,
        now,
    });
    deps.db.prepare('DELETE FROM chat_artifact_snapshots WHERE id = ?').run(recaptured.snapshotId);
    return 'completed';
}

// porta de apps/daemon/src/chat-artifacts/reconcile.ts:209
function finishReady(deps, row, digest, storageKey, byteSize, now) {
    transacao(deps.db, () => {
        upsertChatArtifactBlob(deps.db, { digest, storageKey, byteSize, mime: row.mime, now });
        markSnapshotReady(deps.db, {
            id: row.id,
            contentDigest: digest,
            sourceSize: row.expectedSize,
            sourceMtime: row.expectedMtime,
            now,
        });
    });
}

// porta de apps/daemon/src/chat-artifacts/reconcile.ts:242 — ready com blob sumido deixa de dizer ready.
async function failSnapshotsWithMissingBlobs(deps) {
    const blobs = deps.db.prepare(
        'SELECT digest, storage_key AS storageKey, byte_size AS byteSize FROM chat_artifact_blobs',
    ).all();
    let failed = 0;
    for (const blob of blobs) {
        let ok = false;
        try {
            ok = await deps.blobs.verifyBlob(blob.storageKey, blob.byteSize);
        } catch {
            ok = false;
        }
        if (ok) continue;
        const affected = deps.db.prepare(
            `SELECT id FROM chat_artifact_snapshots
              WHERE (content_digest = ? OR thumbnail_digest = ?)
                AND capture_state = 'ready'`,
        ).all(blob.digest, blob.digest);
        for (const row of affected) {
            markSnapshotFailed(deps.db, row.id, 'blob_missing');
            failed += 1;
        }
        deps.db.prepare('DELETE FROM chat_artifact_blobs WHERE digest = ?').run(blob.digest);
    }
    return failed;
}

// porta de apps/daemon/src/chat-artifacts/reconcile.ts:274 — carência protege temp de captura em andamento.
async function sweepUnclaimedTemps(deps) {
    const grace = deps.tempGraceMs ?? DEFAULT_TEMP_GRACE_MS;
    const now = deps.now ? deps.now() : Date.now();
    const claimed = new Set(deps.db.prepare(
        `SELECT temp_key AS tempKey FROM chat_artifact_snapshots
          WHERE capture_state = 'pending' AND temp_key IS NOT NULL AND temp_key <> ''`,
    ).all().map((r) => r.tempKey));
    let swept = 0;
    for (const entry of await deps.blobs.listTempEntries()) {
        if (claimed.has(entry.key)) continue;
        if (now - entry.mtimeMs < grace) continue;
        await deps.blobs.discardTemp(entry.key);
        swept += 1;
    }
    return swept;
}
