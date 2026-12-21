// Persistência dos artefatos de chat (OD097) sobre node:sqlite.
// Porta de apps/daemon/src/chat-artifacts/{store,quota,policy,mime}.ts e de
// apps/daemon/src/projects.ts (kindFor/mimeFor). Só a infraestrutura muda:
// better-sqlite3 vira DatabaseSync e `db.transaction` vira `transacao`.
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// ---------------------------------------------------------------------------
// infraestrutura
// ---------------------------------------------------------------------------

// better-sqlite3 tem db.transaction(fn); DatabaseSync não. Mesmo efeito: tudo ou nada.
export function transacao(db, fn) {
    db.exec('BEGIN');
    try {
        const result = fn();
        db.exec('COMMIT');
        return result;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

// ---------------------------------------------------------------------------
// mime.ts / projects.ts
// ---------------------------------------------------------------------------

// porta de apps/daemon/src/projects.ts:1607
const EXT_MIME = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.cjs': 'text/javascript; charset=utf-8',
    '.jsx': 'text/javascript; charset=utf-8',
    '.ts': 'text/typescript; charset=utf-8',
    '.py': 'text/x-python; charset=utf-8',
    '.tsx': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
};

// porta de apps/daemon/src/projects.ts:1741 (kindFor)
export function kindForArtifactPath(name) {
    if (name.endsWith('.sketch.json')) return 'sketch';
    const ext = path.extname(name).toLowerCase();
    if (ext === '.html' || ext === '.htm') return 'html';
    if (ext === '.svg') return 'sketch';
    if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif'].includes(ext)) {
        if (name.startsWith('sketch-')) return 'sketch';
        return 'image';
    }
    if (['.mp4', '.mov', '.webm'].includes(ext)) return 'video';
    if (['.mp3', '.wav', '.m4a'].includes(ext)) return 'audio';
    if (['.md', '.txt'].includes(ext)) return 'text';
    if (['.js', '.mjs', '.cjs', '.ts', '.tsx', '.json', '.css', '.py'].includes(ext)) return 'code';
    if (ext === '.pdf') return 'pdf';
    if (ext === '.docx') return 'document';
    if (ext === '.pptx') return 'presentation';
    if (ext === '.xlsx') return 'spreadsheet';
    return 'binary';
}

// porta de apps/daemon/src/projects.ts:1645 (mimeFor)
export function mimeForArtifactPath(name) {
    return EXT_MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
}

// ---------------------------------------------------------------------------
// policy.ts
// ---------------------------------------------------------------------------

// porta de apps/daemon/src/chat-artifacts/policy.ts:54 — vídeo/áudio fora por decisão de capacidade.
const IMMUTABLE_ORIGINAL_KINDS = new Set(['image', 'sketch']);

// porta de apps/daemon/src/chat-artifacts/policy.ts:56
export function chatArtifactPolicyForKind(kind) {
    if (IMMUTABLE_ORIGINAL_KINDS.has(kind)) {
        return { displayPolicy: 'immutable_snapshot', capturesContent: true, wantsStaticCover: false };
    }
    return { displayPolicy: 'latest_with_static_preview', capturesContent: false, wantsStaticCover: true };
}

// porta de apps/daemon/src/chat-artifacts/policy.ts:83
export function chatArtifactKindStoresOriginalBytes(kind) {
    return chatArtifactPolicyForKind(kind).capturesContent;
}

// ---------------------------------------------------------------------------
// quota.ts
// ---------------------------------------------------------------------------

const MiB = 1024 * 1024;

// porta de apps/daemon/src/chat-artifacts/quota.ts:22
export const DEFAULT_CHAT_ARTIFACT_QUOTA = Object.freeze({
    perBlobMaxBytes: 64 * MiB,
    thumbnailMaxBytes: 8 * MiB,
    projectMaxBytes: 2048 * MiB,
    totalMaxBytes: 8192 * MiB,
});

function positiveInt(raw, fallback) {
    if (typeof raw !== 'string') return fallback;
    const parsed = Number.parseInt(raw.trim(), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

// porta de apps/daemon/src/chat-artifacts/quota.ts:39
export function resolveChatArtifactQuota(env = process.env) {
    const d = DEFAULT_CHAT_ARTIFACT_QUOTA;
    return {
        perBlobMaxBytes: positiveInt(env.OD_CHAT_ARTIFACT_BLOB_MAX_BYTES, d.perBlobMaxBytes),
        thumbnailMaxBytes: positiveInt(env.OD_CHAT_ARTIFACT_THUMBNAIL_MAX_BYTES, d.thumbnailMaxBytes),
        projectMaxBytes: positiveInt(env.OD_CHAT_ARTIFACT_PROJECT_MAX_BYTES, d.projectMaxBytes),
        totalMaxBytes: positiveInt(env.OD_CHAT_ARTIFACT_TOTAL_MAX_BYTES, d.totalMaxBytes),
    };
}

// porta de apps/daemon/src/chat-artifacts/quota.ts:69
export function projectSnapshotBytes(db, projectId) {
    const row = db.prepare(
        `SELECT COALESCE(SUM(b.byte_size), 0) AS total
           FROM chat_artifact_blobs b
          WHERE b.digest IN (
                  SELECT content_digest FROM chat_artifact_snapshots
                   WHERE project_id = ? AND capture_state = 'ready'
                     AND content_digest IS NOT NULL
                  UNION
                  SELECT thumbnail_digest FROM chat_artifact_snapshots
                   WHERE project_id = ? AND capture_state = 'ready'
                     AND thumbnail_digest IS NOT NULL
                )`,
    ).get(projectId, projectId);
    return Number(row?.total ?? 0);
}

// porta de apps/daemon/src/chat-artifacts/quota.ts:92
export function totalSnapshotBytes(db) {
    const row = db.prepare('SELECT COALESCE(SUM(byte_size), 0) AS total FROM chat_artifact_blobs').get();
    return Number(row?.total ?? 0);
}

// ---------------------------------------------------------------------------
// store.ts
// ---------------------------------------------------------------------------

const WORKSPACE_ARTIFACT_COLS = `
  id, project_id AS projectId, current_path AS currentPath, kind, mime,
  current_digest AS currentDigest, current_size AS currentSize,
  current_mtime AS currentMtime, created_at AS createdAt,
  updated_at AS updatedAt, deleted_at AS deletedAt
`;

const SNAPSHOT_COLS = `
  id, project_id AS projectId, workspace_artifact_id AS workspaceArtifactId,
  source_path_at_capture AS sourcePathAtCapture, kind, mime,
  content_digest AS contentDigest, thumbnail_digest AS thumbnailDigest,
  motion_preview_json AS motionPreviewJson, source_size AS sourceSize,
  source_mtime AS sourceMtime, expected_size AS expectedSize,
  expected_mtime AS expectedMtime, expected_digest AS expectedDigest,
  temp_key AS tempKey, run_id AS runId, media_task_id AS mediaTaskId,
  capture_state AS captureState, failure_code AS failureCode,
  created_at AS createdAt, ready_at AS readyAt
`;

const MESSAGE_ARTIFACT_COLS = `
  id, message_id AS messageId, ordinal, snapshot_id AS snapshotId,
  workspace_artifact_id AS workspaceArtifactId, display_policy AS displayPolicy,
  label_at_capture AS labelAtCapture, kind, html_version_id AS htmlVersionId,
  created_at AS createdAt
`;

const BLOB_COLS = `
  digest, storage_key AS storageKey, byte_size AS byteSize, mime,
  created_at AS createdAt, last_verified_at AS lastVerifiedAt
`;

const MESSAGE_ARTIFACTS_TABLE = (name) => `
    CREATE TABLE ${name} (
      message_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      id TEXT NOT NULL UNIQUE,
      snapshot_id TEXT,
      workspace_artifact_id TEXT,
      display_policy TEXT NOT NULL CHECK (display_policy IN
        ('latest_with_static_preview','immutable_snapshot')),
      label_at_capture TEXT NOT NULL,
      kind TEXT NOT NULL,
      html_version_id TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (message_id, ordinal),
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE,
      FOREIGN KEY(snapshot_id) REFERENCES chat_artifact_snapshots(id) ON DELETE SET NULL,
      FOREIGN KEY(workspace_artifact_id) REFERENCES workspace_artifacts(id) ON DELETE SET NULL
    );`;

// porta de apps/daemon/src/chat-artifacts/store.ts:140
// shortcut: migrateCommentFileRetirements/assertCommentFileNotPending (collab de comentários do OD)
// não existem na Koema; portar junto quando a colaboração por comentário-arquivo vier.
export function migrateChatArtifacts(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_artifacts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      current_path TEXT,
      kind TEXT NOT NULL,
      mime TEXT,
      current_digest TEXT,
      current_size INTEGER,
      current_mtime INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
      FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_artifacts_live_path
      ON workspace_artifacts(project_id, current_path)
      WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_workspace_artifacts_project
      ON workspace_artifacts(project_id, updated_at DESC);
    CREATE TABLE IF NOT EXISTS chat_artifact_blobs (
      digest TEXT PRIMARY KEY,
      storage_key TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      mime TEXT,
      created_at INTEGER NOT NULL,
      last_verified_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS chat_artifact_snapshots (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      workspace_artifact_id TEXT,
      source_path_at_capture TEXT NOT NULL,
      kind TEXT NOT NULL,
      mime TEXT,
      content_digest TEXT,
      thumbnail_digest TEXT,
      source_size INTEGER,
      source_mtime INTEGER,
      expected_size INTEGER,
      expected_mtime INTEGER,
      expected_digest TEXT,
      temp_key TEXT,
      run_id TEXT,
      media_task_id TEXT,
      capture_state TEXT NOT NULL CHECK (capture_state IN
        ('pending','ready','failed','orphaned')),
      failure_code TEXT,
      created_at INTEGER NOT NULL,
      ready_at INTEGER,
      FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY(workspace_artifact_id) REFERENCES workspace_artifacts(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chat_artifact_snapshots_project
      ON chat_artifact_snapshots(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_artifact_snapshots_state
      ON chat_artifact_snapshots(capture_state, created_at);
    CREATE INDEX IF NOT EXISTS idx_chat_artifact_snapshots_content
      ON chat_artifact_snapshots(content_digest);
    CREATE INDEX IF NOT EXISTS idx_chat_artifact_snapshots_thumbnail
      ON chat_artifact_snapshots(thumbnail_digest);
    ${MESSAGE_ARTIFACTS_TABLE('IF NOT EXISTS message_artifacts')}
    CREATE INDEX IF NOT EXISTS idx_message_artifacts_snapshot
      ON message_artifacts(snapshot_id);
  `);
    dropLegacyOpenPolicyColumn(db);
    const columns = db.prepare('PRAGMA table_info(chat_artifact_snapshots)').all();
    if (!columns.some((column) => column.name === 'motion_preview_json')) {
        db.exec('ALTER TABLE chat_artifact_snapshots ADD COLUMN motion_preview_json TEXT');
    }
}

// porta de apps/daemon/src/chat-artifacts/store.ts:257
export function setSnapshotMotionPreview(db, id, preview) {
    db.prepare('UPDATE chat_artifact_snapshots SET motion_preview_json = ? WHERE id = ?')
        .run(JSON.stringify(preview), id);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:270
function dropLegacyOpenPolicyColumn(db) {
    const columns = db.prepare(`SELECT name FROM pragma_table_info('message_artifacts')`).all();
    if (!columns.some((column) => column.name === 'open_policy')) return;
    db.exec(`
    PRAGMA foreign_keys = OFF;
    BEGIN;
    ${MESSAGE_ARTIFACTS_TABLE('message_artifacts__rebuild')}
    INSERT INTO message_artifacts__rebuild
      (message_id, ordinal, id, snapshot_id, workspace_artifact_id,
       display_policy, label_at_capture, kind, html_version_id, created_at)
      SELECT message_id, ordinal, id, snapshot_id, workspace_artifact_id,
             display_policy, label_at_capture, kind, html_version_id, created_at
        FROM message_artifacts;
    DROP TABLE message_artifacts;
    ALTER TABLE message_artifacts__rebuild RENAME TO message_artifacts;
    CREATE INDEX IF NOT EXISTS idx_message_artifacts_snapshot
      ON message_artifacts(snapshot_id);
    COMMIT;
    PRAGMA foreign_keys = ON;
  `);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:335
export function ensureWorkspaceArtifactForPath(db, input) {
    const now = input.now ?? Date.now();
    const existing = getLiveWorkspaceArtifactByPath(db, input.projectId, input.path);
    if (existing) {
        db.prepare(
            `UPDATE workspace_artifacts
                SET kind = ?, mime = COALESCE(?, mime),
                    current_digest = COALESCE(?, current_digest),
                    current_size = COALESCE(?, current_size),
                    current_mtime = COALESCE(?, current_mtime),
                    updated_at = ?
              WHERE id = ?`,
        ).run(
            input.kind,
            input.mime ?? null,
            input.digest ?? null,
            input.size ?? null,
            input.mtime ?? null,
            now,
            existing.id,
        );
        const refreshed = getWorkspaceArtifact(db, existing.id);
        if (!refreshed) throw new Error('workspace artifact vanished after update');
        return refreshed;
    }
    const id = randomUUID();
    db.prepare(
        `INSERT INTO workspace_artifacts
           (id, project_id, current_path, kind, mime, current_digest,
            current_size, current_mtime, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    ).run(
        id,
        input.projectId,
        input.path,
        input.kind,
        input.mime ?? null,
        input.digest ?? null,
        input.size ?? null,
        input.mtime ?? null,
        now,
        now,
    );
    const created = getWorkspaceArtifact(db, id);
    if (!created) throw new Error('workspace artifact vanished after insert');
    return created;
}

// porta de apps/daemon/src/chat-artifacts/store.ts:394
export function getWorkspaceArtifact(db, id) {
    return db.prepare(`SELECT ${WORKSPACE_ARTIFACT_COLS} FROM workspace_artifacts WHERE id = ?`).get(id) ?? null;
}

// porta de apps/daemon/src/chat-artifacts/store.ts:404
export function getLiveWorkspaceArtifactByPath(db, projectId, filePath) {
    return db.prepare(
        `SELECT ${WORKSPACE_ARTIFACT_COLS} FROM workspace_artifacts
          WHERE project_id = ? AND current_path = ? AND deleted_at IS NULL`,
    ).get(projectId, filePath) ?? null;
}

// porta de apps/daemon/src/chat-artifacts/store.ts:423
export function renameWorkspaceArtifactPath(db, projectId, fromPath, toPath, now = Date.now()) {
    const existing = getLiveWorkspaceArtifactByPath(db, projectId, fromPath);
    if (!existing) return null;
    const collision = getLiveWorkspaceArtifactByPath(db, projectId, toPath);
    if (collision && collision.id !== existing.id) {
        tombstoneWorkspaceArtifactRow(db, collision.id, now);
    }
    db.prepare('UPDATE workspace_artifacts SET current_path = ?, updated_at = ? WHERE id = ?')
        .run(toPath, now, existing.id);
    return getWorkspaceArtifact(db, existing.id);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:449
export function deleteWorkspaceArtifact(db, projectId, filePath, now = Date.now()) {
    const existing = getLiveWorkspaceArtifactByPath(db, projectId, filePath);
    if (!existing) return null;
    tombstoneWorkspaceArtifactRow(db, existing.id, now);
    return getWorkspaceArtifact(db, existing.id);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:462
export function deleteProjectWorkspaceArtifacts(db, projectId, now = Date.now()) {
    db.prepare(
        `UPDATE workspace_artifacts SET current_path = NULL, deleted_at = ?, updated_at = ?
          WHERE project_id = ? AND deleted_at IS NULL`,
    ).run(now, now, projectId);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:468
export function deleteWorkspaceArtifactsInFolder(db, projectId, folderPath, now = Date.now()) {
    db.prepare(
        `UPDATE workspace_artifacts SET current_path = NULL, deleted_at = ?, updated_at = ?
          WHERE project_id = ? AND deleted_at IS NULL
            AND substr(current_path, 1, length(?) + 1) = ? || '/'`,
    ).run(now, now, projectId, folderPath, folderPath);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:474
function tombstoneWorkspaceArtifactRow(db, id, now) {
    db.prepare(
        'UPDATE workspace_artifacts SET current_path = NULL, deleted_at = ?, updated_at = ? WHERE id = ?',
    ).run(now, now, id);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:486
export function getChatArtifactBlob(db, digest) {
    return db.prepare(`SELECT ${BLOB_COLS} FROM chat_artifact_blobs WHERE digest = ?`).get(digest) ?? null;
}

// porta de apps/daemon/src/chat-artifacts/store.ts:496
export function upsertChatArtifactBlob(db, input) {
    const now = input.now ?? Date.now();
    db.prepare(
        `INSERT INTO chat_artifact_blobs
           (digest, storage_key, byte_size, mime, created_at, last_verified_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(digest) DO UPDATE SET
           storage_key = excluded.storage_key,
           byte_size = excluded.byte_size,
           mime = COALESCE(chat_artifact_blobs.mime, excluded.mime),
           last_verified_at = excluded.last_verified_at`,
    ).run(input.digest, input.storageKey, input.byteSize, input.mime ?? null, now, now);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:540 — fase 1: a intenção durável vem antes dos bytes.
export function insertSnapshotIntent(db, input) {
    const now = input.now ?? Date.now();
    db.prepare(
        `INSERT INTO chat_artifact_snapshots
           (id, project_id, workspace_artifact_id, source_path_at_capture, kind, mime,
            content_digest, thumbnail_digest, source_size, source_mtime,
            expected_size, expected_mtime, expected_digest, temp_key,
            run_id, media_task_id, capture_state, failure_code, created_at, ready_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, NULL)`,
    ).run(
        input.id,
        input.projectId,
        input.workspaceArtifactId ?? null,
        input.sourcePathAtCapture,
        input.kind,
        input.mime ?? null,
        input.expectedSize ?? null,
        input.expectedMtime ?? null,
        input.expectedSize ?? null,
        input.expectedMtime ?? null,
        input.expectedDigest ?? null,
        input.tempKey ?? null,
        input.runId ?? null,
        input.mediaTaskId ?? null,
        now,
    );
    const row = getChatArtifactSnapshot(db, input.id);
    if (!row) throw new Error('snapshot intent vanished after insert');
    return row;
}

// porta de apps/daemon/src/chat-artifacts/store.ts:574
export function getChatArtifactSnapshot(db, id) {
    return db.prepare(`SELECT ${SNAPSHOT_COLS} FROM chat_artifact_snapshots WHERE id = ?`).get(id) ?? null;
}

// porta de apps/daemon/src/chat-artifacts/store.ts:594 — fase 4: ready só com o blob instalado.
export function markSnapshotReady(db, input) {
    const now = input.now ?? Date.now();
    db.prepare(
        `UPDATE chat_artifact_snapshots
            SET capture_state = 'ready',
                failure_code = NULL,
                content_digest = COALESCE(?, content_digest),
                thumbnail_digest = COALESCE(?, thumbnail_digest),
                source_size = COALESCE(?, source_size),
                source_mtime = COALESCE(?, source_mtime),
                temp_key = NULL,
                ready_at = ?
          WHERE id = ?`,
    ).run(
        input.contentDigest ?? null,
        input.thumbnailDigest ?? null,
        input.sourceSize ?? null,
        input.sourceMtime ?? null,
        now,
        input.id,
    );
}

// porta de apps/daemon/src/chat-artifacts/store.ts:617
export function markSnapshotFailed(db, id, failureCode) {
    db.prepare(
        `UPDATE chat_artifact_snapshots
            SET capture_state = 'failed', failure_code = ?, temp_key = NULL
          WHERE id = ?`,
    ).run(failureCode, id);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:629
export function listSnapshotsByState(db, state, limit = 500) {
    return db.prepare(
        `SELECT ${SNAPSHOT_COLS} FROM chat_artifact_snapshots
          WHERE capture_state = ?
          ORDER BY created_at ASC
          LIMIT ?`,
    ).all(state, limit);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:663
export function replaceMessageArtifacts(db, messageId, refs, now = Date.now()) {
    transacao(db, () => {
        db.prepare('DELETE FROM message_artifacts WHERE message_id = ?').run(messageId);
        refs.forEach((ref, ordinal) => {
            db.prepare(
                `INSERT INTO message_artifacts
                   (message_id, ordinal, id, snapshot_id, workspace_artifact_id,
                    display_policy, label_at_capture, kind, html_version_id, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            ).run(
                messageId,
                ordinal,
                ref.id ?? randomUUID(),
                ref.snapshotId ?? null,
                ref.workspaceArtifactId ?? null,
                ref.displayPolicy,
                ref.label,
                ref.kind,
                ref.htmlVersionId ?? null,
                now,
            );
        });
    });
    return listMessageArtifactRows(db, messageId);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:696
export function listMessageArtifactRows(db, messageId) {
    return db.prepare(
        `SELECT ${MESSAGE_ARTIFACT_COLS} FROM message_artifacts
          WHERE message_id = ? ORDER BY ordinal ASC`,
    ).all(messageId);
}

// porta de apps/daemon/src/chat-artifacts/store.ts:708
export function listMessageArtifactRowsForConversation(db, conversationId) {
    const rows = db.prepare(
        `SELECT ${MESSAGE_ARTIFACT_COLS} FROM message_artifacts
          WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ?)
          ORDER BY message_id ASC, ordinal ASC`,
    ).all(conversationId);
    const grouped = new Map();
    for (const row of rows) {
        const bucket = grouped.get(row.messageId);
        if (bucket) bucket.push(row);
        else grouped.set(row.messageId, [row]);
    }
    return grouped;
}

// porta de apps/daemon/src/chat-artifacts/store.ts:728
export function getMessageArtifactRowById(db, id) {
    return db.prepare(`SELECT ${MESSAGE_ARTIFACT_COLS} FROM message_artifacts WHERE id = ?`).get(id) ?? null;
}

// porta de apps/daemon/src/chat-artifacts/store.ts:749 — só preenche linhagem ainda vazia.
export function setMessageArtifactHtmlVersionIds(db, messageId, versionIdByLabel) {
    if (versionIdByLabel.size === 0) return 0;
    const update = db.prepare(
        `UPDATE message_artifacts
            SET html_version_id = ?
          WHERE message_id = ? AND label_at_capture = ? AND html_version_id IS NULL`,
    );
    let filled = 0;
    transacao(db, () => {
        for (const [label, versionId] of versionIdByLabel) {
            if (!label || !versionId) continue;
            filled += Number(update.run(versionId, messageId, label).changes);
        }
    });
    return filled;
}
