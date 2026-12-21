// Porta de apps/daemon/src/chat-artifacts/blob-store.ts:1.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const BLOB_ROOT = 'chat-artifact-blobs';
const OBJECTS = 'objects';
const TEMP = 'tmp';
const OBJECT_KEY = /^objects\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{64}$/;
const TEMP_KEY = /^tmp\/[0-9a-f-]{36}\.part$/;

function digestHex(value) {
    const match = /^sha256:([a-f0-9]{64})$/.exec(String(value));
    return match?.[1] || null;
}

function hashFile(file) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(file);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve(`sha256:${hash.digest('hex')}`));
    });
}

function existsError(error) {
    return error && typeof error === 'object' && error.code === 'EEXIST';
}

export function createChatArtifactBlobStore({ dataDir }) {
    if (typeof dataDir !== 'string' || !path.isAbsolute(dataDir)) {
        throw new Error('data root must be an absolute path');
    }

    const root = path.join(dataDir, BLOB_ROOT);

    function newTempKey() {
        return `${TEMP}/${crypto.randomUUID()}.part`;
    }

    function storageKeyFor(digest) {
        const hex = digestHex(digest);
        if (!hex) throw new Error('invalid content digest');
        return `${OBJECTS}/${hex.slice(0, 2)}/${hex.slice(2, 4)}/${hex}`;
    }

    function resolveStorageKey(key) {
        if (typeof key !== 'string' || (!OBJECT_KEY.test(key) && !TEMP_KEY.test(key))) {
            throw new Error(`invalid blob storage key: ${JSON.stringify(String(key).slice(0, 64))}`);
        }
        const resolved = path.resolve(root, key);
        const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
        if (!resolved.startsWith(rootWithSep)) {
            throw new Error('invalid blob storage key: escapes the blob root');
        }
        return resolved;
    }

    async function writeTempFromBytes(tempKey, bytes) {
        const target = resolveStorageKey(tempKey);
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        const handle = await fs.promises.open(target, 'wx');
        try {
            await handle.writeFile(bytes);
            await handle.sync();
        } finally {
            await handle.close();
        }
        return {
            digest: `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`,
            byteSize: bytes.byteLength,
        };
    }

    async function writeTempFromPath(tempKey, sourceAbsolutePath) {
        const target = resolveStorageKey(tempKey);
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        const hash = crypto.createHash('sha256');
        let byteSize = 0;
        const source = fs.createReadStream(sourceAbsolutePath);
        const sink = fs.createWriteStream(target, { flags: 'wx' });
        source.on('data', (chunk) => {
            const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            hash.update(bytes);
            byteSize += bytes.byteLength;
        });
        await pipeline(source, sink);
        return { digest: `sha256:${hash.digest('hex')}`, byteSize };
    }

    async function discardTemp(tempKey) {
        try {
            await fs.promises.rm(resolveStorageKey(tempKey), { force: true });
        } catch {
            // The reconciler can sweep a temp file that the OS refuses to remove.
        }
    }

    async function installTemp(tempKey, digest) {
        const tempPath = resolveStorageKey(tempKey);
        if (!digestHex(digest)) {
            await discardTemp(tempKey);
            throw new Error('invalid content digest');
        }
        const actual = await hashFile(tempPath);
        if (actual !== digest) {
            await discardTemp(tempKey);
            throw new Error(`blob digest mismatch: temp hashed to ${actual}, caller claimed ${digest}`);
        }
        const storageKey = storageKeyFor(digest);
        const finalPath = resolveStorageKey(storageKey);
        await fs.promises.mkdir(path.dirname(finalPath), { recursive: true });
        try {
            await fs.promises.link(tempPath, finalPath);
        } catch (error) {
            if (!existsError(error)) {
                await discardTemp(tempKey);
                throw error;
            }
        }
        await discardTemp(tempKey);
        return storageKey;
    }

    async function listTempEntries() {
        const directory = path.join(root, TEMP);
        let names;
        try {
            names = await fs.promises.readdir(directory);
        } catch {
            return [];
        }
        const entries = [];
        for (const name of names) {
            const key = `${TEMP}/${name}`;
            if (!TEMP_KEY.test(key)) continue;
            try {
                const stat = await fs.promises.stat(path.join(directory, name));
                entries.push({ key, mtimeMs: stat.mtimeMs, byteSize: stat.size });
            } catch {
                // A concurrent sweep may remove the file between readdir and stat.
            }
        }
        return entries;
    }

    async function hasBlob(storageKey) {
        try {
            await fs.promises.access(resolveStorageKey(storageKey));
            return true;
        } catch {
            return false;
        }
    }

    function createBlobReadStream(storageKey) {
        return fs.createReadStream(resolveStorageKey(storageKey));
    }

    async function readBlob(storageKey) {
        return fs.promises.readFile(resolveStorageKey(storageKey));
    }

    async function verifyBlob(storageKey, expectedByteSize) {
        try {
            const stat = await fs.promises.stat(resolveStorageKey(storageKey));
            return stat.size === expectedByteSize;
        } catch {
            return false;
        }
    }

    async function removeBlob(storageKey) {
        await fs.promises.rm(resolveStorageKey(storageKey), { force: true });
    }

    async function listObjectKeys() {
        const keys = [];
        async function visit(directory, prefix) {
            let entries;
            try {
                entries = await fs.promises.readdir(directory, { withFileTypes: true });
            } catch {
                return;
            }
            for (const entry of entries) {
                const relative = `${prefix}/${entry.name}`;
                if (entry.isDirectory()) {
                    await visit(path.join(directory, entry.name), relative);
                } else if (entry.isFile() && OBJECT_KEY.test(relative)) {
                    keys.push(relative);
                }
            }
        }
        await visit(path.join(root, OBJECTS), OBJECTS);
        return keys;
    }

    return {
        root,
        newTempKey,
        storageKeyFor,
        resolveStorageKey,
        writeTempFromBytes,
        writeTempFromPath,
        installTemp,
        discardTemp,
        listTempEntries,
        hasBlob,
        readBlob,
        createBlobReadStream,
        verifyBlob,
        removeBlob,
        listObjectKeys,
    };
}

// Compatibilidade temporária com a API local anterior da onda 3.
export const CHAT_ARTIFACT_QUOTA = Object.freeze({
    maxBlobBytes: 32 * 1024 * 1024,
    maxTotalBytes: 512 * 1024 * 1024,
    maxRefs: 10000,
});

export function createChatArtifactStore(root, { quota = CHAT_ARTIFACT_QUOTA } = {}) {
    if (typeof root !== 'string' || !path.isAbsolute(root)) {
        throw new Error('data root must be an absolute path');
    }
    const blobs = path.join(root, 'blobs');
    const refsFile = path.join(root, 'refs.json');
    const runsFile = path.join(root, 'runs.json');
    const blobStore = createChatArtifactBlobStore({ dataDir: root });
    const ensure = () => fs.mkdirSync(blobs, { recursive: true, mode: 0o700 });

    function readRefs() {
        ensure();
        try {
            return JSON.parse(fs.readFileSync(refsFile, 'utf8'));
        } catch (error) {
            if (error.code === 'ENOENT') return {};
            throw error;
        }
    }

    function writeRefs(refs) {
        fs.writeFileSync(refsFile, JSON.stringify(refs, null, 2), { mode: 0o600 });
    }

    function readRuns() {
        ensure();
        try {
            const parsed = JSON.parse(fs.readFileSync(runsFile, 'utf8'));
            return {
                workspaces: {}, snapshots: {}, messages: {}, blobRows: {},
                ...parsed,
                blobRows: parsed.blobRows ?? {},
            };
        } catch (error) {
            if (error.code === 'ENOENT') {
                return { workspaces: {}, snapshots: {}, messages: {}, blobRows: {} };
            }
            throw error;
        }
    }

    function writeRuns(runs) {
        const temporaryFile = `${runsFile}.${crypto.randomUUID()}.tmp`;
        try {
            fs.writeFileSync(temporaryFile, JSON.stringify(runs, null, 2), { mode: 0o600 });
            fs.renameSync(temporaryFile, runsFile);
        } finally {
            fs.rmSync(temporaryFile, { force: true });
        }
    }

    function put(content, metadata = {}) {
        const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
        if (bytes.length > quota.maxBlobBytes) {
            throw new Error('blob excede cota individual');
        }
        const digest = crypto.createHash('sha256').update(bytes).digest('hex');
        const target = path.join(blobs, digest);
        const refs = readRefs();
        const total = Object.values(refs).reduce((sum, item) => sum + item.bytes, 0);
        if (!refs[digest] && total + bytes.length > quota.maxTotalBytes) {
            throw new Error('cota total de blobs excedida');
        }
        if (Object.keys(refs).length >= quota.maxRefs && !refs[digest]) {
            throw new Error('cota de referências excedida');
        }
        if (!fs.existsSync(target)) {
            fs.writeFileSync(target, bytes, { flag: 'wx', mode: 0o600 });
        }
        refs[digest] ||= {
            sha256: digest,
            bytes: bytes.length,
            createdAt: new Date().toISOString(),
            metadata,
            references: [],
        };
        writeRefs(refs);
        return { sha256: digest, bytes: bytes.length };
    }

    function get(digest) {
        if (!/^[a-f0-9]{64}$/.test(String(digest))) {
            throw new Error('hash inválido');
        }
        const bytes = fs.readFileSync(path.join(blobs, digest));
        if (crypto.createHash('sha256').update(bytes).digest('hex') !== digest) {
            throw new Error('blob corrompido');
        }
        return bytes;
    }

    function reconcile(references = []) {
        const refs = readRefs();
        for (const item of Object.values(refs)) item.references = [];
        for (const reference of references) {
            if (!reference || !refs[reference.sha256]) continue;
            refs[reference.sha256].references.push({
                conversationId: String(reference.conversationId),
                runId: String(reference.runId),
                artifactId: String(reference.artifactId),
            });
        }
        writeRefs(refs);
        return Object.keys(refs).length;
    }

    function insertSnapshotIntent(input) {
        const runs = readRuns();
        if (runs.snapshots[input.id]) throw new Error(`snapshot already exists: ${input.id}`);
        runs.snapshots[input.id] = {
            id: input.id,
            projectId: input.projectId,
            sourcePathAtCapture: input.sourcePathAtCapture,
            kind: input.kind,
            mime: input.mime ?? null,
            runId: input.runId ?? null,
            expectedSize: input.expectedSize ?? null,
            expectedMtime: input.expectedMtime ?? null,
            expectedDigest: input.expectedDigest ?? null,
            tempKey: input.tempKey ?? null,
            contentDigest: null,
            captureState: 'pending',
            failureCode: null,
            createdAt: new Date().toISOString(),
        };
        writeRuns(runs);
    }

    function readSnapshot(id) {
        return readRuns().snapshots[id] ?? null;
    }

    function readBlobRow(digest) {
        return readRuns().blobRows[digest] ?? null;
    }

    function writeBlobRow(digest, storageKey, byteSize, mime, now) {
        const runs = readRuns();
        runs.blobRows[digest] = {
            digest, storageKey, byteSize, mime: mime ?? null, createdAt: now,
        };
        writeRuns(runs);
    }

    function setSnapshotState(id, state, values = {}) {
        const runs = readRuns();
        const row = runs.snapshots[id];
        if (!row) throw new Error(`unknown snapshot: ${id}`);
        Object.assign(row, values, { captureState: state });
        writeRuns(runs);
    }

    // porta de apps/daemon/src/chat-artifacts/reconcile.ts:52.
    async function reconcileSnapshots({
        resolveSourcePath,
        tempGraceMs = 60 * 60 * 1000,
        now = Date.now,
    } = {}) {
        const report = {
            scanned: 0, completed: 0, failed: 0,
            blobMissing: 0, tempsSwept: 0,
        };
        const pending = Object.values(readRuns().snapshots)
            .filter((row) => row.captureState === 'pending');
        report.scanned = pending.length;
        for (const row of pending) {
            const outcome = row.expectedDigest
                ? await recoverMemoryIntent(row, now())
                : await recoverPathIntent(row);
            report[outcome === 'completed' ? 'completed' : 'failed'] += 1;
        }

        const current = readRuns();
        for (const blob of Object.values(current.blobRows)) {
            if (await blobStore.verifyBlob(blob.storageKey, blob.byteSize)) continue;
            const runs = readRuns();
            for (const snapshot of Object.values(runs.snapshots)) {
                if (snapshot.captureState !== 'ready'
                    || snapshot.contentDigest !== blob.digest) continue;
                snapshot.captureState = 'failed';
                snapshot.failureCode = 'blob_missing';
                report.blobMissing += 1;
            }
            delete runs.blobRows[blob.digest];
            writeRuns(runs);
        }

        const active = readRuns();
        const claimed = new Set(Object.values(active.snapshots)
            .filter((row) => row.captureState === 'pending' && row.tempKey)
            .map((row) => row.tempKey));
        for (const entry of await blobStore.listTempEntries()) {
            if (claimed.has(entry.key) || now() - entry.mtimeMs < tempGraceMs) continue;
            await blobStore.discardTemp(entry.key);
            report.tempsSwept += 1;
        }
        return report;

        async function recoverMemoryIntent(row, currentTime) {
            const storageKey = blobStore.storageKeyFor(row.expectedDigest);
            if (await blobStore.hasBlob(storageKey)) {
                const previous = readBlobRow(row.expectedDigest);
                finish(row, row.expectedDigest, storageKey,
                    row.expectedSize ?? previous?.byteSize ?? 0, currentTime);
                return 'completed';
            }
            if (row.tempKey) {
                try {
                    const installedKey = await blobStore.installTemp(row.tempKey, row.expectedDigest);
                    finish(row, row.expectedDigest, installedKey, row.expectedSize ?? 0, currentTime);
                    return 'completed';
                } catch {
                    await blobStore.discardTemp(row.tempKey);
                }
            }
            setSnapshotState(row.id, 'failed', { failureCode: 'interrupted' });
            return 'failed';
        }

        async function recoverPathIntent(row) {
            if (row.tempKey) await blobStore.discardTemp(row.tempKey);
            const sourcePath = resolveSourcePath?.(row.projectId, row.sourcePathAtCapture) ?? null;
            if (!sourcePath) {
                setSnapshotState(row.id, 'failed', { failureCode: 'interrupted' });
                return 'failed';
            }
            let stat;
            try {
                stat = await fs.promises.stat(sourcePath);
            } catch {
                setSnapshotState(row.id, 'failed', { failureCode: 'source_missing' });
                return 'failed';
            }
            if ((row.expectedSize !== null && row.expectedSize !== stat.size)
                || (row.expectedMtime !== null && row.expectedMtime !== stat.mtimeMs)) {
                setSnapshotState(row.id, 'failed', { failureCode: 'source_changed' });
                return 'failed';
            }
            try {
                const before = await fs.promises.stat(sourcePath);
                const content = await fs.promises.readFile(sourcePath);
                const after = await fs.promises.stat(sourcePath);
                if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
                    setSnapshotState(row.id, 'failed', { failureCode: 'source_changed' });
                    return 'failed';
                }
                if (['video', 'audio'].includes(row.kind)) {
                    setSnapshotState(row.id, 'failed', { failureCode: 'not_captured' });
                    return 'failed';
                }
                const tempKey = blobStore.newTempKey();
                const staged = await blobStore.writeTempFromBytes(tempKey, content);
                const storageKey = await blobStore.installTemp(tempKey, staged.digest);
                finish(row, staged.digest, storageKey, content.byteLength, now());
                const runs = readRuns();
                runs.snapshots[row.id].sourceSize = stat.size;
                runs.snapshots[row.id].sourceMtime = stat.mtimeMs;
                writeRuns(runs);
                return 'completed';
            } catch (error) {
                setSnapshotState(row.id, 'failed', {
                    failureCode: error.code === 'ENOENT' ? 'source_missing' : 'internal_error',
                });
                return 'failed';
            }
        }

        function finish(row, digest, storageKey, byteSize, currentTime) {
            writeBlobRow(digest, storageKey, byteSize, row.mime, currentTime);
            setSnapshotState(row.id, 'ready', {
                contentDigest: digest,
                sourceSize: row.expectedSize,
                sourceMtime: row.expectedMtime,
                readyAt: currentTime,
                failureCode: null,
                tempKey: null,
            });
        }
    }

    function captureRun(input) {
        if (input && Array.isArray(input.touchedPaths)) {
            return captureRunChatArtifacts(root, input, { put, readRuns, writeRuns });
        }
        const { conversationId, runId, artifacts = [] } = input ?? {};
        const captured = artifacts.map((artifact) => {
            const item = put(artifact.content, {
                name: artifact.name,
                mimeType: artifact.mimeType,
            });
            return {
                ...item,
                conversationId,
                runId,
                artifactId: String(artifact.id || item.sha256),
            };
        });
        const existing = Object.values(readRefs())
            .flatMap((item) => item.references || []);
        reconcile([...existing, ...captured]);
        return captured;
    }

    async function captureRunChatArtifactSnapshots(input) {
        return captureRun(input);
    }

    async function attachThumbnail({ messageArtifactId, bytes, mime = 'image/png' }) {
        const runs = readRuns();
        const ref = Object.values(runs.messages).flat().find((item) => item.id === messageArtifactId);
        if (!ref) throw new Error(`unknown message artifact ref: ${messageArtifactId}`);
        const item = put(bytes, { kind: ref.kind, mimeType: mime, role: 'thumbnail' });
        const snapshot = runs.snapshots[ref.snapshotId];
        if (snapshot) snapshot.thumbnailSha256 = item.sha256;
        else ref.thumbnailSha256 = item.sha256;
        writeRuns(runs);
        return { state: 'ready', sha256: item.sha256 };
    }

    // Porta de apps/daemon/src/chat-artifacts/gc.ts:45.
    function gc(options = {}) {
        const now = options.now ?? Date.now();
        const snapshotGraceMs = options.snapshotGraceMs ?? 24 * 60 * 60 * 1000;
        const blobGraceMs = options.blobGraceMs ?? 24 * 60 * 60 * 1000;
        const batchLimit = options.batchLimit ?? 1000;
        const dryRun = options.dryRun === true;
        const olderThan = options.olderThan ?? now - blobGraceMs;
        const refs = readRefs();
        const runs = readRuns();
        const report = {
            markedDigests: 0,
            snapshotsSwept: 0,
            blobsSwept: 0,
            bytesReclaimed: 0,
            orphanFilesSwept: 0,
            failures: 0,
            dryRun,
        };
        const referencedSnapshots = new Set(Object.values(runs.messages)
            .flatMap((message) => message || [])
            .map((reference) => reference.snapshotId)
            .filter(Boolean));
        const expiredSnapshots = Object.values(runs.snapshots)
            .filter((snapshot) => snapshot.state !== 'pending'
                && snapshot.captureState !== 'pending'
                && !referencedSnapshots.has(snapshot.id)
                && timestamp(snapshot.createdAt) < now - snapshotGraceMs)
            .sort((a, b) => timestamp(a.createdAt) - timestamp(b.createdAt))
            .slice(0, batchLimit);
        const expiredIds = new Set(expiredSnapshots.map((snapshot) => snapshot.id));
        report.snapshotsSwept = expiredSnapshots.length;
        const marked = new Set();

        for (const snapshot of Object.values(runs.snapshots)) {
            if (expiredIds.has(snapshot.id)) continue;
            if (snapshot.sha256) marked.add(snapshot.sha256);
            if (snapshot.contentDigest) marked.add(stripDigest(snapshot.contentDigest));
            if (snapshot.thumbnailSha256) marked.add(snapshot.thumbnailSha256);
            if (snapshot.thumbnailDigest) marked.add(stripDigest(snapshot.thumbnailDigest));
        }
        report.markedDigests = marked.size;

        const removeRuns = !dryRun && expiredSnapshots.length > 0;
        if (removeRuns) {
            for (const snapshot of expiredSnapshots) delete runs.snapshots[snapshot.id];
        }

        const refRows = Object.entries(refs)
            .sort((a, b) => timestamp(a[1].createdAt) - timestamp(b[1].createdAt))
            .slice(0, batchLimit);
        for (const [digest, item] of refRows) {
            if (marked.has(digest) || timestamp(item.createdAt) > olderThan) continue;
            report.blobsSwept += 1;
            report.bytesReclaimed += Number(item.bytes) || 0;
            if (!dryRun) {
                try {
                    fs.rmSync(path.join(blobs, digest), { force: true });
                    delete refs[digest];
                } catch {
                    report.failures += 1;
                }
            }
        }

        const blobRows = Object.entries(runs.blobRows)
            .sort((a, b) => timestamp(a[1].createdAt) - timestamp(b[1].createdAt))
            .slice(0, batchLimit);
        for (const [digest, row] of blobRows) {
            if (marked.has(stripDigest(digest)) || timestamp(row.createdAt) > now - blobGraceMs) continue;
            report.blobsSwept += 1;
            report.bytesReclaimed += Number(row.byteSize) || 0;
            if (!dryRun) {
                try {
                    fs.rmSync(blobStore.resolveStorageKey(row.storageKey), { force: true });
                    delete runs.blobRows[digest];
                } catch {
                    report.failures += 1;
                }
            }
        }

        if (!dryRun) {
            if (removeRuns) writeRuns(runs);
            writeRefs(refs);
        }
        report.orphanFilesSwept = sweepOrphanObjects(
            now, blobGraceMs, batchLimit, runs, dryRun,
        );
        return report;

        function timestamp(value) {
            const parsed = typeof value === 'number' ? value : Date.parse(value);
            return Number.isFinite(parsed) ? parsed : 0;
        }

        function stripDigest(value) {
            return String(value).replace(/^sha256:/, '');
        }

        function sweepOrphanObjects(currentTime, graceMs, limit, currentRuns, reportOnly) {
            let swept = 0;
            const known = new Set(Object.values(currentRuns.blobRows)
                .map((row) => row.storageKey));
            const objectRoot = path.join(root, 'chat-artifact-blobs', 'objects');
            const files = listFiles(objectRoot).slice(0, limit);
            for (const file of files) {
                const key = path.relative(root, file).split(path.sep).join('/');
                if (known.has(key)) continue;
                try {
                    const stat = fs.statSync(file);
                    if (currentTime - stat.mtimeMs >= graceMs) {
                        swept += 1;
                        if (!reportOnly) fs.rmSync(file, { force: true });
                    }
                } catch {
                    if (!reportOnly) report.failures += 1;
                }
            }
            return swept;
        }

        function listFiles(directory) {
            let entries;
            try {
                entries = fs.readdirSync(directory, { withFileTypes: true });
            } catch {
                return [];
            }
            return entries.flatMap((entry) => {
                const fullPath = path.join(directory, entry.name);
                return entry.isDirectory() ? listFiles(fullPath) : [fullPath];
            });
        }
    }

    function usage() {
        const refs = readRefs();
        const bytes = Object.values(refs).reduce((sum, item) => sum + item.bytes, 0);
        return { blobs: Object.keys(refs).length, bytes, quota: quota.maxTotalBytes };
    }

    return {
        put, get, captureRun, captureRunChatArtifactSnapshots, attachThumbnail,
        reconcile, reconcileSnapshots, insertSnapshotIntent,
        readSnapshot, readBlobRow, writeBlobRow, setSnapshotState,
        blobStore, gc, usage, root,
    };
}

// porta de apps/daemon/src/chat-artifacts/reconcile.ts:52.
export async function reconcileChatArtifactSnapshots(store, options = {}) {
    if (!store || typeof store.reconcileSnapshots !== 'function') {
        throw new TypeError('chat artifact store required');
    }
    return store.reconcileSnapshots(options);
}

function fileKind(relative) {
    const ext = path.extname(relative).toLowerCase();
    if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif'].includes(ext)) return 'image';
    if (['.svg'].includes(ext)) return 'sketch';
    if (['.mp4', '.mov', '.webm', '.mkv'].includes(ext)) return 'video';
    if (['.mp3', '.wav', '.ogg', '.m4a', '.flac'].includes(ext)) return 'audio';
    if (['.html', '.htm'].includes(ext)) return 'html';
    if (['.pptx'].includes(ext)) return 'slide';
    if (['.pdf', '.docx', '.md', '.txt'].includes(ext)) return 'document';
    return 'binary';
}

function projectRelative(projectRoot, absolute) {
    const rel = path.relative(projectRoot, path.resolve(absolute));
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
    return rel.split(path.sep).join('/');
}

function capturePolicy(kind) {
    const immutable = kind === 'image' || kind === 'sketch';
    return {
        displayPolicy: immutable ? 'immutable_snapshot' : 'latest_with_static_preview',
        capturesContent: immutable,
    };
}

// porta de apps/daemon/src/chat-artifacts/run-capture.ts:81.
async function captureRunChatArtifacts(_root, input, io) {
    const projectRoot = path.resolve(input.projectRoot);
    const runs = io.readRuns();
    const seen = new Set();
    const refs = [];
    const report = {
        refs: 0, captured: 0, reused: 0, failed: 0, failureCodes: {}, rows: [],
    };
    const maxRefs = input.maxRefs ?? 64;
    for (const absolute of input.touchedPaths ?? []) {
        if (refs.length >= maxRefs) break;
        const relative = projectRelative(projectRoot, absolute);
        if (!relative || seen.has(relative)) continue;
        seen.add(relative);
        const kind = fileKind(relative);
        const policy = capturePolicy(kind);
        const workspaceKey = `${input.projectId}\0${relative}`;
        const workspace = runs.workspaces[workspaceKey] ?? {
            id: crypto.randomUUID(), projectId: input.projectId, path: relative,
            kind, currentSize: null, currentMtime: null,
        };
        try {
            const stat = await fs.promises.stat(absolute);
            workspace.currentSize = stat.size;
            workspace.currentMtime = stat.mtimeMs;
        } catch {
            workspace.currentSize = null;
            workspace.currentMtime = null;
        }
        runs.workspaces[workspaceKey] = workspace;
        const ref = {
            id: crypto.randomUUID(), messageId: input.messageId,
            projectId: input.projectId, runId: input.runId ?? null,
            label: relative, kind, displayPolicy: policy.displayPolicy,
            workspaceArtifactId: workspace.id, snapshotId: null,
            snapshotState: 'legacy_unavailable',
        };
        if (policy.capturesContent) {
            const prior = Object.values(runs.snapshots).find((snapshot) =>
                snapshot.projectId === input.projectId
                && snapshot.runId === (input.runId ?? null)
                && snapshot.path === relative
                && snapshot.state === 'ready');
            if (prior) {
                ref.snapshotId = prior.id;
                ref.snapshotState = 'ready';
                report.reused += 1;
            } else {
                try {
                    const before = await fs.promises.stat(absolute);
                    const content = await fs.promises.readFile(absolute);
                    const after = await fs.promises.stat(absolute);
                    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
                        throw Object.assign(new Error('source changed during capture'), { code: 'source_changed' });
                    }
                    const stored = io.put(content, { kind, name: relative });
                    const snapshotId = crypto.randomUUID();
                    runs.snapshots[snapshotId] = {
                        id: snapshotId, projectId: input.projectId,
                        workspaceArtifactId: workspace.id, runId: input.runId ?? null,
                        path: relative, state: 'ready', sha256: stored.sha256,
                        byteSize: stored.bytes, createdAt: new Date().toISOString(),
                    };
                    ref.snapshotId = snapshotId;
                    ref.snapshotState = 'ready';
                    report.captured += 1;
                } catch (error) {
                    report.failed += 1;
                    const code = error.code === 'ENOENT' ? 'source_missing'
                        : error.code === 'source_changed' ? 'source_changed' : 'capture_failed';
                    report.failureCodes[code] = (report.failureCodes[code] ?? 0) + 1;
                    ref.snapshotState = 'failed';
                    ref.failureCode = code;
                }
            }
        }
        const lineage = input.htmlVersionIds?.[relative];
        if (lineage) ref.htmlVersionId = lineage;
        refs.push(ref);
        report.refs += 1;
    }
    if (refs.length) runs.messages[input.messageId] = refs;
    report.rows = refs;
    io.writeRuns(runs);
    return report;
}

export function chatArtifactCaptureResultProps({ projectId, runId, report }) {
    if (!report || report.refs === 0) return null;
    const failureCodes = report.failureCodes ?? {};
    return {
        area: 'chat_artifact_capture',
        page_name: 'chat',
        project_id: projectId,
        run_id: runId,
        ref_count: report.refs,
        captured_count: report.captured,
        reused_count: report.reused,
        failed_count: report.failed,
        source_changed_count: failureCodes.source_changed ?? 0,
        result: report.failed ? 'degraded' : 'success',
    };
}

export async function captureRunChatArtifactSnapshots(store, input) {
    if (!store || typeof store.captureRunChatArtifactSnapshots !== 'function') {
        throw new TypeError('chat artifact store required');
    }
    return store.captureRunChatArtifactSnapshots(input);
}

export function readMotionCoverSpec(html, sourcePath) {
    const declaresMotion = /<meta\s+name=["']od-motion-output["']\s+content=["']video["']/i.test(html);
    if (!declaresMotion) return null;
    const main = /<main\b([^>]*)>/i.exec(html)?.[1] ?? '';
    const value = (name) => new RegExp(`\\b${name}=["']([^"']*)["']`, 'i').exec(main)?.[1];
    const poster = value('data-poster-time');
    if (poster === undefined) return null;
    const width = Number(value('data-width'));
    const height = Number(value('data-height'));
    const duration = Number(value('data-duration'));
    const link = /<link\b([^>]*)>/i.exec(html)?.[1] ?? '';
    const attribute = (name) => new RegExp(`\\b${name}=["']([^"']+)["']`, 'i').exec(link)?.[1];
    const videoHref = attribute('href');
    if (!videoHref || !Number.isFinite(width) || !Number.isFinite(height)
        || width <= 0 || height <= 0) {
        throw new Error(`invalid motion cover declaration: ${sourcePath}`);
    }
    if (attribute('rel') !== 'alternate' || attribute('type') !== 'video/mp4'
        || /[?#\\]/.test(videoHref) || /^[a-z]+:|^\//i.test(videoHref)) {
        throw new Error(`invalid motion video link: ${sourcePath}`);
    }
    const videoPath = path.posix.normalize(path.posix.join(path.posix.dirname(sourcePath), videoHref));
    if (videoPath.startsWith('../') || !/\.mp4$/i.test(videoPath)) {
        throw new Error(`motion video path escapes the project: ${sourcePath}`);
    }
    const posterTime = poster === undefined ? undefined : Number(poster);
    if (poster !== undefined && (!Number.isFinite(posterTime) || posterTime < 0
        || !Number.isFinite(duration) || duration <= 0 || posterTime >= duration
        || !Number.isSafeInteger(width) || !Number.isSafeInteger(height)
        || width > 16384 || height > 16384)) {
        throw new Error(`invalid poster time in motion cover: ${sourcePath}`);
    }
    return {
        videoPath,
        width, height, duration,
        posterTime,
    };
}
