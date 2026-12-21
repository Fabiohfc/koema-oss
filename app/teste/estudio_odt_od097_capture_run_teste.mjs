// OD097 · captureRun — casos portados do Open Design (apps/daemon/tests):
//   chat-artifacts-run-capture.test.ts                 (6)
//   chat-artifacts-media-kind-snapshot-policy.test.ts  (9)
//   chat-artifacts/motion-cover.test.ts                (9, contando cada linha de it.each)
//   chat-artifacts-telemetry.test.ts                   (6)
// Mesmas entradas e expectativas. Só muda a infraestrutura: vitest -> node:test,
// better-sqlite3/openDatabase -> node:sqlite com as tabelas-pai mínimas, @ffmpeg-installer -> ffmpeg do sistema.
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
const spawnSyncFfmpeg = () => spawnSync('ffmpeg', ['-version']).status === 0;
import { promisify } from 'node:util';

import { createChatArtifactBlobStore } from '../servidor/estudio/artefatos/chat-blobs.mjs';
import {
    deleteWorkspaceArtifact,
    getChatArtifactSnapshot,
    getLiveWorkspaceArtifactByPath,
    insertSnapshotIntent,
    migrateChatArtifacts,
    renameWorkspaceArtifactPath,
    totalSnapshotBytes,
} from '../servidor/estudio/artefatos/chat-store.mjs';
import {
    attachChatArtifactThumbnail,
    captureChatArtifactSnapshotFromBytes,
    captureChatArtifactSnapshotFromPath,
    captureRunChatArtifactSnapshots,
    chatArtifactCaptureResultProps,
    projectChatArtifactRefs,
} from '../servidor/estudio/artefatos/chat-captura.mjs';
import {
    CHAT_ARTIFACT_FFMPEG,
    freezeAndRenderChatArtifactCovers,
    readMotionCoverSpec,
} from '../servidor/estudio/artefatos/chat-capas.mjs';
import { reconcileChatArtifactSnapshots } from '../servidor/estudio/artefatos/chat-reconcile.mjs';

// ---------------------------------------------------------------------------
// infraestrutura (equivalente a openDatabase/closeDatabase do daemon do OD)
// ---------------------------------------------------------------------------

const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
let openDb = null;

function openDatabase(dataDir) {
    fs.mkdirSync(dataDir, { recursive: true });
    const db = new DatabaseSync(path.join(dataDir, 'app.sqlite'));
    db.exec('PRAGMA foreign_keys = ON');
    db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY, created_at INTEGER, updated_at INTEGER);
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
        created_at INTEGER, updated_at INTEGER);
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY, conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT, content TEXT, position INTEGER, created_at INTEGER,
        run_id TEXT, run_status TEXT);
    `);
    migrateChatArtifacts(db);
    openDb = db;
    return db;
}

function closeDatabase() {
    if (openDb?.isOpen) openDb.close();
    openDb = null;
}

const bytes = (text) => Buffer.from(text, 'utf8');
const sha256 = (buf) => `sha256:${createHash('sha256').update(buf).digest('hex')}`;

function seedProject(db) {
    const now = Date.now();
    db.prepare('INSERT INTO projects (id, created_at, updated_at) VALUES (?, ?, ?)')
        .run('proj-1', now, now);
    db.prepare('INSERT INTO conversations (id, project_id, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .run('conv-1', 'proj-1', now, now);
    db.prepare(
        `INSERT INTO messages (id, conversation_id, role, content, position, created_at)
         VALUES ('msg-1', 'conv-1', 'assistant', '', 0, ?)`,
    ).run(now);
}

function snapshotDigest(db, snapshotId) {
    return getChatArtifactSnapshot(db, snapshotId)?.contentDigest;
}

describe('OD097 · captureRun', () => {
    // -----------------------------------------------------------------------
    // chat-artifacts-run-capture.test.ts
    // -----------------------------------------------------------------------
    describe('run terminal chat artifact capture', () => {
        let dataDir;
        let projectRoot;

        beforeEach(() => {
            dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-runcap-data-'));
            projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'od-runcap-proj-'));
        });

        afterEach(() => {
            closeDatabase();
            fs.rmSync(dataDir, { recursive: true, force: true });
            fs.rmSync(projectRoot, { recursive: true, force: true });
        });

        function deps() {
            const db = openDatabase(dataDir);
            const blobs = createChatArtifactBlobStore({ dataDir });
            seedProject(db);
            return { db, blobs };
        }

        function writeProjectFile(rel, content) {
            const abs = path.join(projectRoot, rel);
            fs.mkdirSync(path.dirname(abs), { recursive: true });
            fs.writeFileSync(abs, content);
            return abs;
        }

        it('gives an image the immutable-snapshot policy and HTML the latest policy', async () => {
            const d = deps();
            writeProjectFile('hero.png', bytes('png-bytes'));
            writeProjectFile('page.html', bytes('<html>v1</html>'));

            await captureRunChatArtifactSnapshots(d, {
                projectId: 'proj-1',
                projectRoot,
                messageId: 'msg-1',
                runId: 'run-1',
                touchedPaths: [path.join(projectRoot, 'hero.png'), path.join(projectRoot, 'page.html')],
            });

            const refs = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1');
            const image = refs.find((r) => r.label === 'hero.png');
            const html = refs.find((r) => r.label === 'page.html');

            assert.equal(image?.displayPolicy, 'immutable_snapshot');
            assert.equal(image?.snapshotState, 'ready');
            assert.ok(image?.workspaceArtifactId);
            assert.ok(!Object.hasOwn(image, 'openPolicy'));
            assert.equal(image?.snapshotUrl,
                `/api/projects/proj-1/chat-artifact-snapshots/${image?.snapshotId}/content`);

            assert.equal(html?.displayPolicy, 'latest_with_static_preview');
            assert.ok(html?.workspaceArtifactId);
            assert.equal(html?.thumbnailUrl, undefined);
            assert.equal(html?.snapshotUrl, undefined);
            assert.equal(html?.snapshotState, 'legacy_unavailable');
        });

        it('reuses the exact provider bytes the media path already captured', async () => {
            const d = deps();
            const provider = bytes('exact-provider-bytes');
            const strong = await captureChatArtifactSnapshotFromBytes(d, {
                projectId: 'proj-1',
                projectRelativePath: 'hero.png',
                kind: 'image',
                bytes: provider,
                runId: 'run-1',
                mediaTaskId: 'task-1',
            });
            writeProjectFile('hero.png', bytes('a-totally-different-image'));

            await captureRunChatArtifactSnapshots(d, {
                projectId: 'proj-1',
                projectRoot,
                messageId: 'msg-1',
                runId: 'run-1',
                touchedPaths: [path.join(projectRoot, 'hero.png')],
            });

            const refs = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1');
            assert.equal(refs.length, 1);
            assert.equal(refs[0]?.snapshotId, strong.snapshotId);
            assert.equal(snapshotDigest(d.db, refs[0].snapshotId), sha256(provider));
        });

        it('does not let one run reuse another run snapshot of the same path', async () => {
            const d = deps();
            await captureChatArtifactSnapshotFromBytes(d, {
                projectId: 'proj-1',
                projectRelativePath: 'hero.png',
                kind: 'image',
                bytes: bytes('older-run-bytes'),
                runId: 'run-0',
            });
            writeProjectFile('hero.png', bytes('this-run-bytes'));

            await captureRunChatArtifactSnapshots(d, {
                projectId: 'proj-1',
                projectRoot,
                messageId: 'msg-1',
                runId: 'run-1',
                touchedPaths: [path.join(projectRoot, 'hero.png')],
            });

            const refs = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1');
            assert.equal(snapshotDigest(d.db, refs[0].snapshotId), sha256(bytes('this-run-bytes')));
        });

        it('refuses paths that escape the project root', async () => {
            const d = deps();
            const outside = path.join(os.tmpdir(), 'od-runcap-outside.png');
            fs.writeFileSync(outside, bytes('outside'));
            try {
                await captureRunChatArtifactSnapshots(d, {
                    projectId: 'proj-1',
                    projectRoot,
                    messageId: 'msg-1',
                    runId: 'run-1',
                    touchedPaths: [outside],
                });
                assert.equal(projectChatArtifactRefs(d.db, 'proj-1', 'msg-1').length, 0);
            } finally {
                fs.rmSync(outside, { force: true });
            }
        });

        it('an HTML ref follows a rename; an image ref stays on its snapshot', async () => {
            const d = deps();
            writeProjectFile('hero.png', bytes('image-v1'));
            writeProjectFile('page.html', bytes('<html>v1</html>'));
            await captureRunChatArtifactSnapshots(d, {
                projectId: 'proj-1',
                projectRoot,
                messageId: 'msg-1',
                runId: 'run-1',
                touchedPaths: [path.join(projectRoot, 'hero.png'), path.join(projectRoot, 'page.html')],
            });

            renameWorkspaceArtifactPath(d.db, 'proj-1', 'page.html', 'renamed.html');
            deleteWorkspaceArtifact(d.db, 'proj-1', 'hero.png');

            const refs = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1');
            const html = refs.find((r) => r.label === 'page.html');
            const image = refs.find((r) => r.label === 'hero.png');
            assert.equal(html?.label, 'page.html');
            assert.ok(html?.workspaceArtifactId);
            assert.equal(image?.snapshotState, 'ready');
            assert.ok(image?.snapshotUrl.includes('/chat-artifact-snapshots/'));
        });

        it('attaches a rendered cover to an HTML ref and reports it ready', async () => {
            const d = deps();
            writeProjectFile('page.html', bytes('<html>v1</html>'));
            await captureRunChatArtifactSnapshots(d, {
                projectId: 'proj-1',
                projectRoot,
                messageId: 'msg-1',
                runId: 'run-1',
                touchedPaths: [path.join(projectRoot, 'page.html')],
            });
            const before = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1')[0];
            assert.equal(before?.thumbnailUrl, undefined);

            const attached = await attachChatArtifactThumbnail(d, {
                messageArtifactId: before.id,
                bytes: bytes('fake-png-cover'),
                mime: 'image/png',
            });
            assert.equal(attached.state, 'ready');

            const after = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1')[0];
            assert.equal(after?.snapshotState, 'ready');
            assert.equal(after?.thumbnailUrl,
                `/api/projects/proj-1/chat-artifact-snapshots/${after?.snapshotId}/thumbnail`);
            assert.ok(after?.workspaceArtifactId);
        });
    });

    // -----------------------------------------------------------------------
    // chat-artifacts-media-kind-snapshot-policy.test.ts
    // -----------------------------------------------------------------------
    describe('video and audio are not immutable originals (user ruling 2026-09-02)', () => {
        let dataDir;
        let projectRoot;

        beforeEach(() => {
            dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-mediakind-data-'));
            projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'od-mediakind-proj-'));
        });

        afterEach(() => {
            closeDatabase();
            fs.rmSync(dataDir, { recursive: true, force: true });
            fs.rmSync(projectRoot, { recursive: true, force: true });
        });

        function deps() {
            const db = openDatabase(dataDir);
            const blobs = createChatArtifactBlobStore({ dataDir });
            seedProject(db);
            return { db, blobs };
        }

        function writeProjectFile(rel, content) {
            const abs = path.join(projectRoot, rel);
            fs.mkdirSync(path.dirname(abs), { recursive: true });
            fs.writeFileSync(abs, content);
            return abs;
        }

        function countSnapshots(db, projectRelativePath) {
            return db.prepare('SELECT COUNT(*) AS n FROM chat_artifact_snapshots WHERE source_path_at_capture = ?')
                .get(projectRelativePath).n;
        }

        it('gives a run-produced video and audio the latest policy and stores no bytes', async () => {
            const d = deps();
            writeProjectFile('clip.mp4', bytes('mp4-bytes'));
            writeProjectFile('voice.mp3', bytes('mp3-bytes'));

            await captureRunChatArtifactSnapshots(d, {
                projectId: 'proj-1',
                projectRoot,
                messageId: 'msg-1',
                runId: 'run-1',
                touchedPaths: [path.join(projectRoot, 'clip.mp4'), path.join(projectRoot, 'voice.mp3')],
            });

            const refs = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1');
            const video = refs.find((r) => r.label === 'clip.mp4');
            const audio = refs.find((r) => r.label === 'voice.mp3');

            for (const ref of [video, audio]) {
                assert.equal(ref?.displayPolicy, 'latest_with_static_preview');
                assert.equal(ref?.snapshotId, undefined);
                assert.equal(ref?.snapshotUrl, undefined);
                assert.equal(ref?.thumbnailUrl, undefined);
                assert.equal(ref?.snapshotState, 'legacy_unavailable');
                assert.ok(ref?.workspaceArtifactId);
            }

            assert.equal(countSnapshots(d.db, 'clip.mp4'), 0);
            assert.equal(countSnapshots(d.db, 'voice.mp3'), 0);
            assert.equal(totalSnapshotBytes(d.db), 0);
        });

        it('refuses to freeze provider video bytes at the capture chokepoint', async () => {
            const d = deps();
            const provider = bytes('sixty-megabytes-of-mp4-pretend');
            const result = await captureChatArtifactSnapshotFromBytes(d, {
                projectId: 'proj-1',
                projectRelativePath: 'clip.mp4',
                kind: 'video',
                mime: 'video/mp4',
                bytes: provider,
                runId: 'run-1',
                mediaTaskId: 'task-1',
                sourceMtime: 1_700_000_000_000,
            });

            assert.equal(result.state, 'skipped');
            assert.equal(countSnapshots(d.db, 'clip.mp4'), 0);
            assert.equal(totalSnapshotBytes(d.db), 0);

            const workspace = getLiveWorkspaceArtifactByPath(d.db, 'proj-1', 'clip.mp4');
            assert.equal(workspace?.id, result.workspaceArtifactId);
            assert.equal(workspace?.currentSize, provider.byteLength);
        });

        it('refuses audio bytes at the chokepoint too', async () => {
            const d = deps();
            const result = await captureChatArtifactSnapshotFromBytes(d, {
                projectId: 'proj-1',
                projectRelativePath: 'voice.mp3',
                kind: 'audio',
                mime: 'audio/mpeg',
                bytes: bytes('mp3-provider-bytes'),
                runId: 'run-1',
            });

            assert.equal(result.state, 'skipped');
            assert.equal(countSnapshots(d.db, 'voice.mp3'), 0);
            assert.equal(totalSnapshotBytes(d.db), 0);
        });

        it('refuses a video at the path chokepoint too', async () => {
            const d = deps();
            const abs = writeProjectFile('clip.mp4', bytes('mp4-on-disk'));
            const result = await captureChatArtifactSnapshotFromPath(d, {
                projectId: 'proj-1',
                projectRelativePath: 'clip.mp4',
                kind: 'video',
                absolutePath: abs,
            });

            assert.equal(result.state, 'skipped');
            assert.equal(countSnapshots(d.db, 'clip.mp4'), 0);
            assert.equal(totalSnapshotBytes(d.db), 0);
        });

        it('retires a residual pending video intent instead of re-capturing it', async () => {
            const d = deps();
            const abs = writeProjectFile('clip.mp4', bytes('mp4-on-disk'));
            const stat = fs.statSync(abs);
            insertSnapshotIntent(d.db, {
                id: 'residual-video',
                projectId: 'proj-1',
                sourcePathAtCapture: 'clip.mp4',
                kind: 'video',
                expectedSize: stat.size,
                expectedMtime: stat.mtimeMs,
                expectedDigest: null,
                tempKey: d.blobs.newTempKey(),
            });

            const report = await reconcileChatArtifactSnapshots({ ...d, resolveSourcePath: () => abs });

            assert.equal(report.completed, 0);
            const row = getChatArtifactSnapshot(d.db, 'residual-video');
            assert.equal(row?.captureState, 'failed');
            assert.equal(row?.failureCode, 'not_captured');
            assert.equal(totalSnapshotBytes(d.db), 0);
            assert.equal(countSnapshots(d.db, 'clip.mp4'), 1);
        });

        it('still snapshots an image original in the same run', async () => {
            const d = deps();
            writeProjectFile('hero.png', bytes('png-bytes'));
            writeProjectFile('clip.mp4', bytes('mp4-bytes'));

            await captureRunChatArtifactSnapshots(d, {
                projectId: 'proj-1',
                projectRoot,
                messageId: 'msg-1',
                runId: 'run-1',
                touchedPaths: [path.join(projectRoot, 'hero.png'), path.join(projectRoot, 'clip.mp4')],
            });

            const refs = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1');
            const image = refs.find((r) => r.label === 'hero.png');
            assert.equal(image?.displayPolicy, 'immutable_snapshot');
            assert.equal(image?.snapshotState, 'ready');
            assert.ok(image?.snapshotUrl.includes('/chat-artifact-snapshots/'));
            assert.equal(countSnapshots(d.db, 'hero.png'), 1);
            assert.equal(totalSnapshotBytes(d.db), bytes('png-bytes').byteLength);
        });

        it('still freezes provider image bytes at the chokepoint', async () => {
            const d = deps();
            const result = await captureChatArtifactSnapshotFromBytes(d, {
                projectId: 'proj-1',
                projectRelativePath: 'hero.png',
                kind: 'image',
                mime: 'image/png',
                bytes: bytes('provider-png'),
                runId: 'run-1',
            });
            assert.equal(result.state, 'ready');
            assert.equal(result.byteSize, bytes('provider-png').byteLength);
            assert.equal(countSnapshots(d.db, 'hero.png'), 1);
        });

        it('still snapshots a sketch original', async () => {
            const d = deps();
            writeProjectFile('diagram.svg', bytes('<svg/>'));
            await captureRunChatArtifactSnapshots(d, {
                projectId: 'proj-1',
                projectRoot,
                messageId: 'msg-1',
                runId: 'run-1',
                touchedPaths: [path.join(projectRoot, 'diagram.svg')],
            });
            const ref = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1')[0];
            assert.equal(ref?.kind, 'sketch');
            assert.equal(ref?.displayPolicy, 'immutable_snapshot');
            assert.equal(ref?.snapshotState, 'ready');
        });

        it('still attaches an HTML cover — the gate is on originals, not on covers', async () => {
            const d = deps();
            writeProjectFile('page.html', bytes('<html>v1</html>'));
            await captureRunChatArtifactSnapshots(d, {
                projectId: 'proj-1',
                projectRoot,
                messageId: 'msg-1',
                runId: 'run-1',
                touchedPaths: [path.join(projectRoot, 'page.html')],
            });
            const before = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1')[0];

            const attached = await attachChatArtifactThumbnail(d, {
                messageArtifactId: before.id,
                bytes: bytes('fake-png-cover'),
                mime: 'image/png',
            });
            assert.equal(attached.state, 'ready');

            const after = projectChatArtifactRefs(d.db, 'proj-1', 'msg-1')[0];
            assert.ok(after?.thumbnailUrl.includes('/chat-artifact-snapshots/'));
        });
    });

    // -----------------------------------------------------------------------
    // chat-artifacts/motion-cover.test.ts
    // -----------------------------------------------------------------------
    // ffmpeg é do sistema; o runner do CI não traz: pula com aviso em vez de falhar
    describe('motion cover', { skip: spawnSyncFfmpeg() ? false : 'precisa do ffmpeg instalado' }, () => {
        const exec = promisify(execFile);
        let root;
        afterEach(async () => {
            closeDatabase();
            if (root) await fs.promises.rm(root, { recursive: true, force: true });
        });

        async function capture(poster, overwrite = false, dimensions = { width: 320, duration: 2 }) {
            root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'od-motion-cover-'));
            const dataDir = path.join(root, 'data');
            const db = openDatabase(dataDir);
            db.prepare('INSERT INTO projects (id,created_at,updated_at) VALUES (?,?,?)').run('p', 1, 1);
            db.prepare('INSERT INTO conversations (id,project_id,created_at,updated_at) VALUES (?,?,?,?)').run('c', 'p', 1, 1);
            db.prepare(
                `INSERT INTO messages (id, conversation_id, role, content, position, created_at, run_id, run_status)
                 VALUES ('m', 'c', 'assistant', 'Motion film', 0, 1, 'r', 'succeeded')`,
            ).run();
            const video = path.join(root, 'film.mp4');
            await exec(CHAT_ARTIFACT_FFMPEG, [
                '-y', '-loglevel', 'error',
                '-f', 'lavfi', '-i', 'color=black:s=320x180:r=10:d=1',
                '-f', 'lavfi', '-i', 'color=red:s=320x180:r=10:d=1',
                '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0',
                '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video,
            ]);
            const source = path.join(root, 'index.html');
            const posterAttr = poster === undefined ? '' : `data-poster-time="${poster}"`;
            await fs.promises.writeFile(source,
                '<meta name="od-motion-output" content="video"><link rel="alternate" type="video/mp4" href="film.mp4">'
                + `<main data-composition-id="main" data-duration="${dimensions.duration}" `
                + `data-width="${dimensions.width}" data-height="180" ${posterAttr}></main>`);
            const deps = { db, blobs: createChatArtifactBlobStore({ dataDir }) };
            const captured = await captureRunChatArtifactSnapshots(deps, {
                projectId: 'p', projectRoot: root, messageId: 'm', runId: 'r', touchedPaths: [source, video],
            });
            const extractor = async ({ outputPath }) => {
                await exec(CHAT_ARTIFACT_FFMPEG, ['-y', '-loglevel', 'error', '-i', video, '-frames:v', '1', outputPath]);
                await fs.promises.appendFile(source, '<!-- changed -->');
            };
            const report = await freezeAndRenderChatArtifactCovers(deps, {
                projectRoot: root, rows: captured.rows, renderer: null,
                ...(overwrite ? { videoFrameExtractor: extractor } : {}),
            });
            return { report, refs: projectChatArtifactRefs(db, 'p', 'm'), deps };
        }

        it('extracts the authored time and shares the frozen 16:9 cover without a desktop renderer', async () => {
            const { refs, deps } = await capture('1.2');
            const html = refs.find((ref) => ref.kind === 'html');
            const video = refs.find((ref) => ref.kind === 'video');
            assert.equal(html.snapshotState, 'ready');
            assert.equal(video.snapshotState, 'ready');
            assert.equal(video.motionPreview.width, 320);
            assert.equal(video.motionPreview.height, 180);
            assert.equal(video.motionPreview.posterTime, 1.2);
            assert.deepEqual(html.motionPreview, video.motionPreview);
            const ids = [html, video].map((ref) => ref.snapshotId);
            const db = deps.db;
            const rows = ids.map((id) => db.prepare(
                'SELECT thumbnail_digest AS digest FROM chat_artifact_snapshots WHERE id=?').get(id));
            assert.equal(rows[0].digest, rows[1].digest);
            const blob = db.prepare('SELECT storage_key AS key FROM chat_artifact_blobs WHERE digest=?').get(rows[0].digest);
            const { stdout } = await exec(CHAT_ARTIFACT_FFMPEG, [
                '-loglevel', 'error', '-i', path.join(root, 'data/chat-artifact-blobs', blob.key),
                '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
            ], { encoding: 'buffer' });
            assert.ok(stdout[0] > 180);
            assert.ok(stdout[1] < 30);
        });

        for (const time of ['-1', '2', 'NaN']) {
            it(`refuses invalid authored poster time ${time} without substituting a first frame`, async () => {
                const { refs, report } = await capture(time);
                assert.equal(report.failed, 2);
                assert.equal(refs.every((ref) => ref.snapshotState === 'failed' && !ref.thumbnailUrl), true);
            });
        }

        it('refuses a cover if the source changes while its frame is decoded', async () => {
            const { refs } = await capture('1.2', true);
            assert.equal(refs.every((ref) => ref.snapshotState === 'failed'), true);
        });

        for (const dimensions of [{ width: 640, duration: 2 }, { width: 320, duration: 3 }]) {
            const label = JSON.stringify(dimensions);
            it(`verifies the real MP4 against declared dimensions/clock ${label}`, async () => {
                const { refs, report } = await capture('1.2', false, dimensions);
                assert.equal(report.failed, 2);
                assert.equal(refs.every((ref) => ref.snapshotState === 'failed' && !ref.motionPreview), true);
            });
        }

        it('retains first-frame compatibility for legacy sources without a poster declaration', async () => {
            const { refs, report } = await capture(undefined);
            const video = refs.find((ref) => ref.kind === 'video');
            assert.equal(report.frozen, 1);
            assert.equal(video.snapshotState, 'ready');
            assert.equal(video.motionPreview, undefined);
        });

        it('refuses an explicit cover declaration without composition dimensions', () => {
            assert.throws(() => readMotionCoverSpec(
                '<meta name="od-motion-output" content="video"><link rel="alternate" type="video/mp4" href="film.mp4">'
                + '<main data-composition-id="main" data-poster-time="1"></main>', 'index.html'));
        });
    });

    // -----------------------------------------------------------------------
    // chat-artifacts-telemetry.test.ts
    // -----------------------------------------------------------------------
    function report(over = {}) {
        return { refs: 0, captured: 0, reused: 0, failed: 0, failureCodes: {}, rows: [], ...over };
    }

    describe('chat artifact capture telemetry', () => {
        it('breaks source_changed out of the failure total', () => {
            const props = chatArtifactCaptureResultProps({
                projectId: 'proj-1',
                runId: 'run-1',
                report: report({ refs: 3, captured: 1, failed: 2, failureCodes: { source_changed: 1, quota_exceeded: 1 } }),
            });
            assert.ok(props);
            assert.equal(props.source_changed_count, 1);
            assert.equal(props.failed_count, 2);
            assert.equal(props.result, 'degraded');
        });

        it('reports zero rather than nothing when no source changed', () => {
            const props = chatArtifactCaptureResultProps({
                projectId: 'proj-1',
                runId: 'run-1',
                report: report({ refs: 2, captured: 1, failed: 1, failureCodes: { quota_exceeded: 1 } }),
            });
            assert.equal(props.source_changed_count, 0);
            assert.equal(props.failed_count, 1);
        });

        it('calls a fully reused turn a success', () => {
            const props = chatArtifactCaptureResultProps({
                projectId: 'proj-1',
                runId: 'run-1',
                report: report({ refs: 2, reused: 2 }),
            });
            assert.equal(props.result, 'success');
            assert.equal(props.reused_count, 2);
            assert.equal(props.captured_count, 0);
        });

        it('says nothing at all about a turn that produced no cards', () => {
            assert.equal(chatArtifactCaptureResultProps({ projectId: 'proj-1', runId: 'run-1', report: report() }), null);
        });

        it('carries counts and ids only', () => {
            const props = chatArtifactCaptureResultProps({
                projectId: 'proj-1',
                runId: 'run-1',
                report: report({ refs: 1, captured: 1 }),
            });
            assert.deepEqual(Object.keys(props).sort(), [
                'area',
                'captured_count',
                'failed_count',
                'page_name',
                'project_id',
                'ref_count',
                'result',
                'reused_count',
                'run_id',
                'source_changed_count',
            ]);
            const serialized = JSON.stringify(props);
            for (const forbidden of ['sha256', '.png', '.html', '/', 'byte']) {
                assert.ok(!serialized.includes(forbidden), `event leaked ${forbidden}`);
            }
        });
    });

    describe('run capture counts a drifted source under source_changed', () => {
        let dataDir;
        let projectRoot;

        beforeEach(() => {
            dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-chatart-tel-data-'));
            projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'od-chatart-tel-proj-'));
        });

        afterEach(() => {
            closeDatabase();
            fs.rmSync(dataDir, { recursive: true, force: true });
            fs.rmSync(projectRoot, { recursive: true, force: true });
        });

        it('files a missing source as its own code, not as an untyped failure', async () => {
            const db = openDatabase(dataDir);
            const blobs = createChatArtifactBlobStore({ dataDir });
            seedProject(db);

            fs.mkdirSync(projectRoot, { recursive: true });
            fs.writeFileSync(path.join(projectRoot, 'kept.png'), Buffer.from('real-bytes', 'utf8'));

            const captured = await captureRunChatArtifactSnapshots({ db, blobs }, {
                projectId: 'proj-1',
                projectRoot,
                messageId: 'msg-1',
                runId: 'run-1',
                touchedPaths: [path.join(projectRoot, 'kept.png'), path.join(projectRoot, 'vanished.png')],
            });

            assert.equal(captured.captured, 1);
            assert.equal(captured.failed, 1);
            assert.deepEqual(captured.failureCodes, { source_missing: 1 });

            const props = chatArtifactCaptureResultProps({ projectId: 'proj-1', runId: 'run-1', report: captured });
            assert.equal(props.failed_count, 1);
            assert.equal(props.source_changed_count, 0);
        });
    });
});
