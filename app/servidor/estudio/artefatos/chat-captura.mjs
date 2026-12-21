// Captura dos artefatos de chat no fim da corrida (OD097).
// Porta de apps/daemon/src/chat-artifacts/{capture,run-capture,refs,telemetry}.ts.
// A ordem é o contrato: intenção durável -> temp com hash -> instalação atômica -> ready.
// Uma captura que não prova ter os bytes EXATOS daquele turno falha; nunca copia "o que está lá agora".
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

import {
    DEFAULT_CHAT_ARTIFACT_QUOTA,
    chatArtifactKindStoresOriginalBytes,
    chatArtifactPolicyForKind,
    ensureWorkspaceArtifactForPath,
    getChatArtifactBlob,
    getChatArtifactSnapshot,
    getMessageArtifactRowById,
    insertSnapshotIntent,
    kindForArtifactPath,
    listMessageArtifactRows,
    listMessageArtifactRowsForConversation,
    markSnapshotFailed,
    markSnapshotReady,
    mimeForArtifactPath,
    projectSnapshotBytes,
    replaceMessageArtifacts,
    totalSnapshotBytes,
    transacao,
    upsertChatArtifactBlob,
} from './chat-store.mjs';

// ---------------------------------------------------------------------------
// capture.ts
// ---------------------------------------------------------------------------

// porta de apps/daemon/src/chat-artifacts/capture.ts:103 — capa (thumbnail) não é original.
function mayStoreOriginalBytes(kind, role) {
    return role !== 'content' || chatArtifactKindStoresOriginalBytes(kind);
}

function skipped(workspaceArtifactId) {
    return { snapshotId: '', workspaceArtifactId, state: 'skipped' };
}

function quotaOf(deps) {
    return deps.quota ?? DEFAULT_CHAT_ARTIFACT_QUOTA;
}

function nowOf(deps) {
    return deps.now ? deps.now() : Date.now();
}

// porta de apps/daemon/src/chat-artifacts/capture.ts:126 — caminho forte: bytes já em memória.
export async function captureChatArtifactSnapshotFromBytes(deps, input) {
    const now = nowOf(deps);
    const role = input.role ?? 'content';
    const digest = `sha256:${createHash('sha256').update(input.bytes).digest('hex')}`;
    const byteSize = input.bytes.byteLength;

    // advanceWorkspaceLatest:false = capa; nada que descreva o CONTEÚDO do arquivo entra, nem o mime.
    const workspaceArtifact = ensureWorkspaceArtifactForPath(deps.db, {
        projectId: input.projectId,
        path: input.projectRelativePath,
        kind: input.kind,
        ...(input.advanceWorkspaceLatest === false
            ? {}
            : { mime: input.mime ?? null, digest, size: byteSize, mtime: input.sourceMtime ?? now }),
        now,
    });

    // O portão vem DEPOIS do ponteiro latest: largar a cópia não pode largar a identidade.
    if (!mayStoreOriginalBytes(input.kind, role)) return skipped(workspaceArtifact.id);

    const tempKey = deps.blobs.newTempKey();
    const snapshotId = randomUUID();
    insertSnapshotIntent(deps.db, {
        id: snapshotId,
        projectId: input.projectId,
        workspaceArtifactId: workspaceArtifact.id,
        sourcePathAtCapture: input.projectRelativePath,
        kind: input.kind,
        mime: input.mime ?? null,
        runId: input.runId ?? null,
        mediaTaskId: input.mediaTaskId ?? null,
        expectedSize: byteSize,
        expectedMtime: input.sourceMtime ?? null,
        expectedDigest: digest,
        tempKey,
        now,
    });

    const estouroCota = verificarCota(deps, { projectId: input.projectId, byteSize, role, digest });
    if (estouroCota) {
        markSnapshotFailed(deps.db, snapshotId, estouroCota);
        return failure(snapshotId, workspaceArtifact.id, estouroCota);
    }

    try {
        await deps.blobs.writeTempFromBytes(tempKey, input.bytes);
        const storageKey = await deps.blobs.installTemp(tempKey, digest);
        commitReady(deps, {
            snapshotId,
            role,
            digest,
            storageKey,
            byteSize,
            mime: input.mime ?? null,
            sourceSize: byteSize,
            sourceMtime: input.sourceMtime ?? null,
            now,
        });
    } catch (err) {
        await deps.blobs.discardTemp(tempKey);
        markSnapshotFailed(deps.db, snapshotId, 'internal_error');
        logCaptureFailure('bytes', input.projectRelativePath, err);
        return failure(snapshotId, workspaceArtifact.id, 'internal_error');
    }

    return { snapshotId, workspaceArtifactId: workspaceArtifact.id, state: 'ready', contentDigest: digest, byteSize };
}

// porta de apps/daemon/src/chat-artifacts/capture.ts:232 — caminho genérico: stat, cópia, stat; recusa deriva.
export async function captureChatArtifactSnapshotFromPath(deps, input) {
    const now = nowOf(deps);
    const role = input.role ?? 'content';

    const workspaceArtifact = ensureWorkspaceArtifactForPath(deps.db, {
        projectId: input.projectId,
        path: input.projectRelativePath,
        kind: input.kind,
        mime: input.mime ?? null,
        now,
    });

    if (!mayStoreOriginalBytes(input.kind, role)) return skipped(workspaceArtifact.id);

    let before;
    try {
        before = await fs.promises.stat(input.absolutePath);
    } catch {
        const failureCode = 'source_missing';
        const snapshotId = recordImmediateFailure(deps, {
            input, workspaceArtifactId: workspaceArtifact.id, now, failureCode,
        });
        return failure(snapshotId, workspaceArtifact.id, failureCode);
    }

    if (!fingerprintMatches(input.expected, before)) {
        const failureCode = 'source_changed';
        const snapshotId = recordImmediateFailure(deps, {
            input, workspaceArtifactId: workspaceArtifact.id, now, failureCode,
        });
        return failure(snapshotId, workspaceArtifact.id, failureCode);
    }

    const tempKey = deps.blobs.newTempKey();
    const snapshotId = randomUUID();
    insertSnapshotIntent(deps.db, {
        id: snapshotId,
        projectId: input.projectId,
        workspaceArtifactId: workspaceArtifact.id,
        sourcePathAtCapture: input.projectRelativePath,
        kind: input.kind,
        mime: input.mime ?? null,
        runId: input.runId ?? null,
        mediaTaskId: input.mediaTaskId ?? null,
        expectedSize: before.size,
        expectedMtime: before.mtimeMs,
        expectedDigest: null,
        tempKey,
        now,
    });

    const estouroCota = verificarCota(deps, { projectId: input.projectId, byteSize: before.size, role, digest: null });
    if (estouroCota) {
        markSnapshotFailed(deps.db, snapshotId, estouroCota);
        return failure(snapshotId, workspaceArtifact.id, estouroCota);
    }

    let written;
    try {
        written = await deps.blobs.writeTempFromPath(tempKey, input.absolutePath);
    } catch (err) {
        await deps.blobs.discardTemp(tempKey);
        markSnapshotFailed(deps.db, snapshotId, 'source_unreadable');
        logCaptureFailure('path', input.projectRelativePath, err);
        return failure(snapshotId, workspaceArtifact.id, 'source_unreadable');
    }

    // Segundo stat: uma escrita durante a cópia daria uma mistura de duas versões.
    let after;
    try {
        after = await fs.promises.stat(input.absolutePath);
    } catch {
        await deps.blobs.discardTemp(tempKey);
        markSnapshotFailed(deps.db, snapshotId, 'source_changed');
        return failure(snapshotId, workspaceArtifact.id, 'source_changed');
    }
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs || written.byteSize !== before.size) {
        await deps.blobs.discardTemp(tempKey);
        markSnapshotFailed(deps.db, snapshotId, 'source_changed');
        return failure(snapshotId, workspaceArtifact.id, 'source_changed');
    }

    try {
        const storageKey = await deps.blobs.installTemp(tempKey, written.digest);
        commitReady(deps, {
            snapshotId,
            role,
            digest: written.digest,
            storageKey,
            byteSize: written.byteSize,
            mime: input.mime ?? null,
            sourceSize: before.size,
            sourceMtime: before.mtimeMs,
            now,
        });
    } catch (err) {
        await deps.blobs.discardTemp(tempKey);
        markSnapshotFailed(deps.db, snapshotId, 'internal_error');
        logCaptureFailure('path', input.projectRelativePath, err);
        return failure(snapshotId, workspaceArtifact.id, 'internal_error');
    }

    ensureWorkspaceArtifactForPath(deps.db, {
        projectId: input.projectId,
        path: input.projectRelativePath,
        kind: input.kind,
        mime: input.mime ?? null,
        digest: written.digest,
        size: written.byteSize,
        mtime: before.mtimeMs,
        now,
    });

    return {
        snapshotId,
        workspaceArtifactId: workspaceArtifact.id,
        state: 'ready',
        contentDigest: written.digest,
        byteSize: written.byteSize,
    };
}

// porta de apps/daemon/src/chat-artifacts/capture.ts:379
function fingerprintMatches(expected, stat) {
    if (!expected) return true;
    if (typeof expected.size === 'number' && expected.size !== stat.size) return false;
    if (typeof expected.mtimeMs === 'number' && expected.mtimeMs !== stat.mtimeMs) return false;
    return true;
}

// porta de apps/daemon/src/chat-artifacts/capture.ts:389 — sem bytes em temp, nada para o reconciliador.
function recordImmediateFailure(deps, { input, workspaceArtifactId, now, failureCode }) {
    const snapshotId = randomUUID();
    insertSnapshotIntent(deps.db, {
        id: snapshotId,
        projectId: input.projectId,
        workspaceArtifactId,
        sourcePathAtCapture: input.projectRelativePath,
        kind: input.kind,
        mime: input.mime ?? null,
        runId: input.runId ?? null,
        mediaTaskId: input.mediaTaskId ?? null,
        expectedSize: input.expected?.size ?? null,
        expectedMtime: input.expected?.mtimeMs ?? null,
        expectedDigest: null,
        tempKey: null,
        now,
    });
    markSnapshotFailed(deps.db, snapshotId, failureCode);
    return snapshotId;
}

// porta de apps/daemon/src/chat-artifacts/capture.ts:425 — digest já instalado não custa byte novo.
function verificarCota(deps, { projectId, byteSize, role, digest }) {
    const quota = quotaOf(deps);
    const cap = role === 'thumbnail' ? quota.thumbnailMaxBytes : quota.perBlobMaxBytes;
    if (byteSize > cap) return 'too_large';
    if (digest && getChatArtifactBlob(deps.db, digest)) return null;
    if (projectSnapshotBytes(deps.db, projectId) + byteSize > quota.projectMaxBytes) return 'quota_exceeded';
    if (totalSnapshotBytes(deps.db) + byteSize > quota.totalMaxBytes) return 'quota_exceeded';
    return null;
}

// porta de apps/daemon/src/chat-artifacts/capture.ts:448 — uma transação vira índice de blob e snapshot.
function commitReady(deps, args) {
    transacao(deps.db, () => {
        upsertChatArtifactBlob(deps.db, {
            digest: args.digest,
            storageKey: args.storageKey,
            byteSize: args.byteSize,
            mime: args.mime,
            now: args.now,
        });
        markSnapshotReady(deps.db, {
            id: args.snapshotId,
            contentDigest: args.role === 'content' ? args.digest : null,
            thumbnailDigest: args.role === 'thumbnail' ? args.digest : null,
            sourceSize: args.sourceSize,
            sourceMtime: args.sourceMtime,
            now: args.now,
        });
    });
}

function failure(snapshotId, workspaceArtifactId, failureCode) {
    return { snapshotId, workspaceArtifactId, state: 'failed', failureCode };
}

function logCaptureFailure(source, filePath, err) {
    // Nunca bytes nem caminho absoluto: só o rótulo relativo ao projeto.
    const message = err instanceof Error ? err.message : String(err);
    try {
        console.warn(`[chat-artifacts] ${source} capture failed for ${filePath}: ${message}`);
    } catch {
        // log é melhor esforço
    }
}

// ---------------------------------------------------------------------------
// run-capture.ts
// ---------------------------------------------------------------------------

const DEFAULT_MAX_REFS = 64;

// porta de apps/daemon/src/chat-artifacts/run-capture.ts:81
export async function captureRunChatArtifactSnapshots(deps, input) {
    const report = { refs: 0, captured: 0, reused: 0, failed: 0, failureCodes: {}, rows: [] };
    const maxRefs = input.maxRefs ?? DEFAULT_MAX_REFS;
    const projectRoot = path.resolve(input.projectRoot);
    const seen = new Set();
    const refs = [];

    for (const absolute of input.touchedPaths) {
        if (refs.length >= maxRefs) break;
        const relative = projectRelativePath(projectRoot, absolute);
        // Caminho fora da raiz do projeto não é artefato deste projeto.
        if (!relative || seen.has(relative)) continue;
        seen.add(relative);

        const kind = kindForArtifactPath(relative);
        const mime = mimeForArtifactPath(relative);
        const policy = chatArtifactPolicyForKind(kind);

        if (!policy.capturesContent) {
            // HTML/doc/vídeo: o clique é a identidade viva; a capa chega depois por attachChatArtifactThumbnail.
            const workspace = await ensureLatestPointer(deps, { projectId: input.projectId, relative, absolute, kind, mime });
            if (!workspace) continue;
            const ref = { workspaceArtifactId: workspace, displayPolicy: policy.displayPolicy, label: relative, kind };
            const lineage = input.htmlVersionIds?.[relative];
            if (lineage) ref.htmlVersionId = lineage;
            refs.push(ref);
            report.refs += 1;
            continue;
        }

        const reused = findRunSnapshotForPath(deps, { projectId: input.projectId, relative, runId: input.runId });
        let result;
        if (reused) {
            result = {
                snapshotId: reused.id,
                workspaceArtifactId: reused.workspaceArtifactId ?? '',
                state: 'ready',
                ...(reused.contentDigest ? { contentDigest: reused.contentDigest } : {}),
            };
            report.reused += 1;
        } else {
            result = await captureChatArtifactSnapshotFromPath(deps, {
                projectId: input.projectId,
                projectRelativePath: relative,
                kind,
                ...(mime ? { mime } : {}),
                absolutePath: absolute,
                ...(input.runId ? { runId: input.runId } : {}),
            });
            if (result.state === 'ready') {
                report.captured += 1;
            } else if (result.state === 'failed') {
                report.failed += 1;
                // Falha sem código fica no total e fora do histograma.
                if (result.failureCode) {
                    report.failureCodes[result.failureCode] = (report.failureCodes[result.failureCode] ?? 0) + 1;
                }
            }
        }

        refs.push({
            snapshotId: result.snapshotId,
            workspaceArtifactId: result.workspaceArtifactId || null,
            displayPolicy: policy.displayPolicy,
            label: relative,
            kind,
        });
        report.refs += 1;
    }

    if (refs.length > 0) {
        report.rows = replaceMessageArtifacts(deps.db, input.messageId, refs);
    }
    return report;
}

// porta de apps/daemon/src/chat-artifacts/run-capture.ts:198 — a capa pode chegar depois; o original, nunca.
export async function attachChatArtifactThumbnail(deps, input) {
    const row = getMessageArtifactRowById(deps.db, input.messageArtifactId);
    if (!row) throw new Error(`unknown message artifact ref: ${input.messageArtifactId}`);
    const projectId = projectIdForRef(deps, row.workspaceArtifactId, row.snapshotId);
    if (!projectId) throw new Error('message artifact ref is not bound to a project');

    const existing = row.snapshotId ? getChatArtifactSnapshot(deps.db, row.snapshotId) : null;
    const captured = await captureChatArtifactSnapshotFromBytes(deps, {
        projectId,
        projectRelativePath: row.labelAtCapture,
        kind: row.kind,
        ...(input.mime ? { mime: input.mime } : {}),
        bytes: input.bytes,
        role: 'thumbnail',
        advanceWorkspaceLatest: false,
    });
    if (captured.state !== 'ready') return captured;

    if (existing && existing.captureState === 'ready') {
        // A ref já tem snapshot (original de imagem): a capa entra na mesma linha.
        const blobDigest = getChatArtifactSnapshot(deps.db, captured.snapshotId)?.contentDigest;
        if (blobDigest) {
            markSnapshotReady(deps.db, { id: existing.id, thumbnailDigest: blobDigest });
            deps.db.prepare('DELETE FROM chat_artifact_snapshots WHERE id = ?').run(captured.snapshotId);
            return { ...captured, snapshotId: existing.id };
        }
    }

    const fresh = getChatArtifactSnapshot(deps.db, captured.snapshotId);
    if (fresh?.contentDigest) {
        deps.db.prepare(
            `UPDATE chat_artifact_snapshots
                SET thumbnail_digest = content_digest, content_digest = NULL
              WHERE id = ?`,
        ).run(captured.snapshotId);
    }
    deps.db.prepare('UPDATE message_artifacts SET snapshot_id = ? WHERE id = ?').run(captured.snapshotId, row.id);
    return captured;
}

// porta de apps/daemon/src/chat-artifacts/run-capture.ts:257 — escopo da corrida: turno anterior não vale.
function findRunSnapshotForPath(deps, { projectId, relative, runId }) {
    if (!runId) return null;
    return deps.db.prepare(
        `SELECT id, workspace_artifact_id AS workspaceArtifactId,
                content_digest AS contentDigest
           FROM chat_artifact_snapshots
          WHERE project_id = ?
            AND run_id = ?
            AND source_path_at_capture = ?
            AND capture_state = 'ready'
            AND content_digest IS NOT NULL
          ORDER BY created_at DESC
          LIMIT 1`,
    ).get(projectId, runId, relative) ?? null;
}

// porta de apps/daemon/src/chat-artifacts/run-capture.ts:281
async function ensureLatestPointer(deps, args) {
    let size = null;
    let mtime = null;
    try {
        const stat = await fs.promises.stat(args.absolute);
        size = stat.size;
        mtime = stat.mtimeMs;
    } catch {
        // Sumiu entre o diff e aqui: ainda liga a identidade para o card dizer "apagado".
    }
    const workspace = ensureWorkspaceArtifactForPath(deps.db, {
        projectId: args.projectId,
        path: args.relative,
        kind: args.kind,
        mime: args.mime ?? null,
        size,
        mtime,
    });
    return workspace.id;
}

// porta de apps/daemon/src/chat-artifacts/run-capture.ts:312
function projectIdForRef(deps, workspaceArtifactId, snapshotId) {
    if (snapshotId) {
        const snapshot = getChatArtifactSnapshot(deps.db, snapshotId);
        if (snapshot) return snapshot.projectId;
    }
    if (workspaceArtifactId) {
        const row = deps.db.prepare('SELECT project_id AS projectId FROM workspace_artifacts WHERE id = ?')
            .get(workspaceArtifactId);
        if (row) return row.projectId;
    }
    return null;
}

// porta de apps/daemon/src/chat-artifacts/run-capture.ts:335
function projectRelativePath(projectRoot, absolute) {
    const resolved = path.resolve(absolute);
    const relative = path.relative(projectRoot, resolved);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`)) return null;
    if (path.isAbsolute(relative)) return null;
    return relative.split(path.sep).join('/');
}

// ---------------------------------------------------------------------------
// refs.ts
// ---------------------------------------------------------------------------

const PROJECT_FILE_KINDS = new Set([
    'html', 'image', 'video', 'audio', 'sketch', 'text', 'code',
    'pdf', 'document', 'presentation', 'spreadsheet', 'binary',
]);

// porta de apps/daemon/src/chat-artifacts/refs.ts:31
export function chatArtifactSnapshotContentUrl(projectId, snapshotId) {
    const p = encodeURIComponent(projectId);
    return `/api/projects/${p}/chat-artifact-snapshots/${encodeURIComponent(snapshotId)}/content`;
}

// porta de apps/daemon/src/chat-artifacts/refs.ts:35
export function chatArtifactSnapshotThumbnailUrl(projectId, snapshotId) {
    const p = encodeURIComponent(projectId);
    return `/api/projects/${p}/chat-artifact-snapshots/${encodeURIComponent(snapshotId)}/thumbnail`;
}

// porta de apps/daemon/src/chat-artifacts/refs.ts:39
export function projectChatArtifactRefs(db, projectId, messageId) {
    return listMessageArtifactRows(db, messageId).map((row) => toRef(db, projectId, row));
}

// porta de apps/daemon/src/chat-artifacts/refs.ts:51
export function projectConversationChatArtifactRefs(db, projectId, conversationId) {
    const out = new Map();
    for (const [messageId, rows] of listMessageArtifactRowsForConversation(db, conversationId)) {
        out.set(messageId, rows.map((row) => toRef(db, projectId, row)));
    }
    return out;
}

// porta de apps/daemon/src/chat-artifacts/refs.ts:64 — URL só depois de bytes instalados e verificados.
function toRef(db, projectId, row) {
    const snapshot = row.snapshotId ? getChatArtifactSnapshot(db, row.snapshotId) : null;
    const ref = {
        id: row.id,
        label: row.labelAtCapture,
        kind: PROJECT_FILE_KINDS.has(row.kind) ? row.kind : 'binary',
        displayPolicy: row.displayPolicy,
        snapshotState: refState(snapshot),
    };
    if (row.workspaceArtifactId) ref.workspaceArtifactId = row.workspaceArtifactId;
    if (!snapshot || snapshot.captureState !== 'ready') return ref;
    if (snapshot.motionPreviewJson) {
        try {
            ref.motionPreview = JSON.parse(snapshot.motionPreviewJson);
        } catch {
            // metadado antigo/ilegível usa a prévia comum
        }
    }
    ref.snapshotId = snapshot.id;
    if (snapshot.contentDigest) ref.snapshotUrl = chatArtifactSnapshotContentUrl(projectId, snapshot.id);
    if (snapshot.thumbnailDigest) ref.thumbnailUrl = chatArtifactSnapshotThumbnailUrl(projectId, snapshot.id);
    return ref;
}

// porta de apps/daemon/src/chat-artifacts/refs.ts:98 — sem linha = nunca tentado, não "failed".
function refState(snapshot) {
    if (!snapshot) return 'legacy_unavailable';
    if (snapshot.captureState === 'ready') return 'ready';
    if (snapshot.captureState === 'pending') return 'pending';
    return 'failed';
}

// ---------------------------------------------------------------------------
// telemetry.ts
// ---------------------------------------------------------------------------

// porta de apps/daemon/src/chat-artifacts/telemetry.ts:29 — só contagens e ids; null quando não há card.
export function chatArtifactCaptureResultProps(input) {
    const { report } = input;
    if (report.refs === 0) return null;
    const sourceChanged = report.failureCodes.source_changed ?? 0;
    return {
        page_name: 'studio',
        area: 'chat_artifact_capture',
        project_id: input.projectId,
        run_id: input.runId,
        ref_count: report.refs,
        captured_count: report.captured,
        reused_count: report.reused,
        failed_count: report.failed,
        // Lente sobre as falhas, não balde separado: o total continua incluindo.
        source_changed_count: sourceChanged,
        result: report.failed > 0 ? 'degraded' : 'success',
    };
}
