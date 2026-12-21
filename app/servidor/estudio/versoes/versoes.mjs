// Porta de apps/daemon/src/project-file-versions.ts:154,439,451,476,664.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const locks = new Map();
const VERSION_ID_RE = /^[A-Za-z0-9_-]+$/u;
const RESERVED_VERSION_PATHS = new Set(['.file-versions', '.versions', '.live-artifacts']);
const resolveFile = (root, name) => {
    if (typeof name !== 'string' || !name || path.isAbsolute(name) || name.includes('\0') || name.split(/[\\/]/).some((p) => p === '..' || p === '.'))
        throw new Error('nome de arquivo inválido');
    const base = path.resolve(root), file = path.resolve(base, name);
    if (!file.startsWith(`${base}${path.sep}`))
        throw new Error('arquivo fora do projeto');
    for (let p = path.dirname(file); p !== base && p.startsWith(base); p = path.dirname(p)) {
        try {
            if (fs.lstatSync(p).isSymbolicLink())
                throw new Error('link simbólico recusado');
        }
        catch (e) {
            if (e.code !== 'ENOENT')
                throw e;
        }
    }
    try {
        if (fs.lstatSync(file).isSymbolicLink())
            throw new Error('link simbólico recusado');
    }
    catch (e) {
        if (e.code !== 'ENOENT')
            throw e;
    }
    return file;
};
const validateCreateFileName = (root, raw) => {
    if (typeof raw !== 'string' || !raw.trim()) throw new Error('invalid file name');
    const normalized = raw.replace(/\\/g, '/');
    if (raw.includes('\0') || /^[A-Za-z]:/.test(normalized) || normalized.startsWith('/')) throw new Error('invalid file name');
    const parts = normalized.split('/').filter(Boolean);
    if (!parts.length || parts.some((part) => part === '.' || part === '..' || /[\x00-\x1f\x7f]/.test(part))) throw new Error('invalid file name');
    if (parts.some((part) => RESERVED_VERSION_PATHS.has(part))) throw new Error('reserved project path');
    const safe = parts.join('/');
    resolveFile(root, safe);
    return safe;
};
const odFileKind = (name) => {
    const ext = path.extname(name).toLowerCase();
    if (name.endsWith('.sketch.json') || ext === '.svg'
        || (name.startsWith('sketch-') && /^\.(png|jpe?g|gif|webp|avif)$/.test(ext))) {
        return 'sketch';
    }
    if (/^\.html?$/.test(ext)) return 'html';
    if (/^\.(png|jpe?g|gif|webp|avif)$/.test(ext)) {
        return name.startsWith('sketch-') ? 'sketch' : 'image';
    }
    if (/^\.(mp4|webm|mov)$/.test(ext)) return 'video';
    if (/^\.(mp3|wav|m4a)$/.test(ext)) return 'audio';
    if (ext === '.pdf') return 'pdf';
    if (ext === '.docx') return 'document';
    if (ext === '.pptx') return 'presentation';
    if (ext === '.xlsx') return 'spreadsheet';
    if (/^\.(md|txt)$/.test(ext)) return 'text';
    if (/^\.(js|mjs|cjs|ts|tsx|json|css|py)$/.test(ext)) return 'code';
    return 'binary';
};
const OD_MIME = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.cjs': 'text/javascript; charset=utf-8',
    '.jsx': 'text/javascript; charset=utf-8',
    '.ts': 'text/typescript; charset=utf-8',
    '.tsx': 'text/javascript; charset=utf-8',
    '.py': 'text/x-python; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
};
// OD project-file-versions.ts:515-518,548: o pai manual só vale se for a versão atual (currentVersionId) e tiver digest.
// Na Koema, cada criação marca a nova entrada current:true e desmarca as outras (versoes.mjs: index.map current:false).
const explicitCurrentParent = (index, requested) => {
    if (typeof requested !== 'string' || !requested) return undefined;
    // o snapshot de ensureCurrent também vira a atual, como no OD (createProjectFileVersionUnlocked, :718).
    const atual = index.find((entry) => entry.current === true);
    return atual && atual.id === requested && (atual.contentDigest || atual.sha256) ? atual : undefined;
};
const odMime = (name) => OD_MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
const versionDir = (root, name) => {
    const base = path.resolve(root), store = path.join(base, '.versions');
    try {
        if (fs.lstatSync(store).isSymbolicLink())
            throw new Error('store de versões não pode ser link simbólico');
    }
    catch (e) {
        if (e.code !== 'ENOENT')
            throw e;
    }
    return path.join(store, crypto.createHash('sha256').update(name).digest('hex'));
};
const readIndex = (dir) => { try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
}
catch (e) {
    if (e.code === 'ENOENT')
        return [];
    throw e;
} };
const writeAtomic = (file, bytes) => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, bytes, { mode: 0o600 });
    fs.renameSync(tmp, file);
};
// porta de apps/daemon/src/project-file-versions.ts:154.
// No app, o root é a pasta do projeto; a forma antiga root/name segue compatível.
export async function withProjectFileVersionLock(root, projectOrName, fileOrFn, metadataOrFn, maybeFn) {
    const hasProjectId = typeof maybeFn === 'function';
    const projectId = hasProjectId ? projectOrName : null;
    const projectRoot = hasProjectId ? path.resolve(root, projectId) : path.resolve(root);
    const name = hasProjectId ? fileOrFn : projectOrName;
    const fn = hasProjectId ? maybeFn : fileOrFn;
    if (hasProjectId && (!/^[A-Za-z0-9._-]{1,128}$/.test(projectId)
        || /^\.+$/.test(projectId))) {
        throw new Error('invalid project id');
    }
    const safeName = validateVersionFileName(projectRoot, name);
    const key = `${path.resolve(root)}\0${projectId ?? ''}\0${safeName}`;
    const previous = locks.get(key) || Promise.resolve();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const next = previous.then(() => gate, () => gate);
    locks.set(key, next);
    await previous.catch(() => undefined);
    try {
        return await fn({
            safeName,
            createVersion: (content, options = {}) => createProjectFileVersion(
                projectRoot,
                safeName,
                content,
                { ...options, __versionLockHeld: true },
            ),
            ensureCurrentVersion: (content, options = {}) => ensureProjectFileVersionContent(
                projectRoot,
                safeName,
                content,
                options,
            ),
            matchVersionContent: (content, versionId) => matchProjectFileVersionContent(
                projectRoot,
                safeName,
                content,
                versionId,
            ),
        });
    }
    finally {
        release();
        if (locks.get(key) === next)
            locks.delete(key);
    }
}
function validateVersionFileName(root, name) {
    const file = resolveFile(root, name);
    return path.relative(path.resolve(root), file).split(path.sep).join('/');
}
function normalizeVersionOrigin(origin) {
    if (!origin || typeof origin !== 'object') return null;
    const surfaces = ['open_design_ui', 'od_cli', 'external_mcp', 'unknown'];
    if (!surfaces.includes(origin.entrySurface)) return null;
    if (origin.entrySurface === 'unknown') return { entrySurface: 'unknown' };

    const id = (value) => typeof value === 'string'
        && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
    return {
        entrySurface: origin.entrySurface,
        ...(origin.externalPluginId === 'open-design'
            ? { externalPluginId: 'open-design' }
            : {}),
        ...(id(origin.pluginWorkflowId)
            ? { pluginWorkflowId: origin.pluginWorkflowId }
            : {}),
        ...(id(origin.runId) ? { runId: origin.runId } : {}),
    };
}
function ensureProjectFileVersionContent(root, name, content, options = {}) {
    const { promptSource = 'snapshot', now = Date.now } = options;
    const bytes = Buffer.isBuffer(content)
        ? content
        : Buffer.from(String(content ?? ''), 'utf8');
    const digest = sha(bytes);
    const dir = versionDir(root, name);
    const index = readIndex(dir);
    const latest = index.at(-1);
    const source = ['ai', 'manual', 'restore', 'sync'].includes(options.source)
        ? options.source
        : options.restoreFromVersionId || promptSource === 'restore'
            ? 'restore'
            : promptSource === 'manual' ? 'manual' : 'ai';
    const normalizedOrigin = normalizeVersionOrigin(options.origin);
    const sameOrigin = JSON.stringify(normalizeVersionOrigin(latest?.origin))
        === JSON.stringify(normalizedOrigin);

    const reusableSnapshot = options.dedupeCurrent
        ? source !== 'ai' || sameOrigin
        : latest?.currentSnapshot === true;
    if (latest?.sha256 === digest && reusableSnapshot) {
        return latest;
    }

    const item = {
        id: crypto.randomUUID(),
        version: index.length + 1,
        sha256: digest,
        contentDigest: digest,
        bytes: bytes.length,
        size: bytes.length,
        createdAt: new Date(now()).toISOString(),
        source,
        prompt: typeof options.prompt === 'string' ? options.prompt : null,
        promptSource,
        ...(typeof options.label === 'string' && options.label.trim()
            ? { label: options.label.trim() }
            : {}),
        ...(normalizedOrigin ? { origin: normalizedOrigin } : {}),
        current: true,
        currentSnapshot: true,
    };
    const updatedIndex = index.map((entry) => ({ ...entry, current: false }));
    writeAtomic(path.join(dir, `${item.id}.bin`), bytes);
    writeAtomic(path.join(dir, 'index.json'), JSON.stringify([...updatedIndex, item]));
    return item;
}
function matchProjectFileVersionContent(root, name, content, versionId) {
    const index = readIndex(versionDir(root, name));
    const file = resolveFile(root, name);
    const currentBytes = fs.existsSync(file) ? fs.readFileSync(file) : null;
    const currentId = currentBytes
        ? [...index].reverse().find((item) => item.sha256 === sha(currentBytes))?.id
        : null;
    const id = versionId === undefined ? currentId : String(versionId);
    if (!id) return { status: 'missing_version', version: null };
    const item = index.find((entry) => entry.id === id);
    if (!item) return { status: 'missing_version', version: null };
    const version = { ...item, current: item.id === currentId };
    if (!item.contentDigest && !item.sha256) return { status: 'unknown', version };
    return {
        status: sha(Buffer.from(String(content ?? ''), 'utf8')) === (item.contentDigest || item.sha256)
            ? 'matched'
            : 'digest_mismatch',
        version,
    };
}
// porta de apps/daemon/src/project-file-versions.ts:439.
export function listProjectFileVersions(root, name) {
    const dir = versionDir(root, name);
    const index = readIndex(dir);
    const file = resolveFile(root, name);
    const exists = fs.existsSync(file) && fs.statSync(file).isFile();
    const bytes = exists ? fs.readFileSync(file) : null;
    const digest = bytes ? sha(bytes) : null;
    const current = bytes ? { sha256: digest, bytes: bytes.length } : null;
    const currentId = index.at(-1)?.id ?? null;
    // porta de apps/daemon/src/project-file-versions.ts:285-310.
    const versions = index.flatMap((item, indexAtual) => {
        if (typeof item.id !== 'string' || !VERSION_ID_RE.test(item.id)) return [];
        const version = Number.isFinite(Number(item.version)) ? Number(item.version) : indexAtual + 1;
        const promptSource = ['message', 'project', 'manual', 'restore'].includes(item.promptSource)
            ? item.promptSource : undefined;
        const restoreFromVersionId = typeof item.restoreFromVersionId === 'string'
            && VERSION_ID_RE.test(item.restoreFromVersionId);
        const source = ['ai', 'manual', 'restore', 'sync'].includes(item.source)
            ? item.source
            : restoreFromVersionId || promptSource === 'restore' ? 'restore'
                : promptSource === 'manual' ? 'manual' : 'ai';
        return [{
            ...item,
            version,
            label: typeof item.label === 'string' && item.label.trim()
                ? item.label : `Version ${version}`,
            source,
            current: item.id === currentId,
        }];
    });
    return { versions, current };
}
// porta de apps/daemon/src/project-file-versions.ts:451.
export function readProjectFileVersion(root, name, id) {
    if (!/^[a-f0-9-]{1,64}$/.test(String(id))) {
        throw new Error('id de versão inválido');
    }

    const dir = versionDir(root, name);
    const item = readIndex(dir).find((version) => version.id === id);
    if (!item) {
        throw new Error('versão não encontrada');
    }

    const content = fs.readFileSync(path.join(dir, `${id}.bin`));
    if (sha(content) !== item.sha256) {
        throw new Error('versão corrompida');
    }
    return { ...item, content };
}
// porta de apps/daemon/src/project-file-versions.ts:664.
export function ensureCurrentProjectFileVersion(root, name, contentOrOptions, options = {}) {
    const file = resolveFile(root, name);
    if (!/\.html?$/i.test(name)) return null;

    const hasExplicitContent = typeof contentOrOptions === 'string'
        || Buffer.isBuffer(contentOrOptions);
    const settings = hasExplicitContent ? options : contentOrOptions || {};
    let content;

    if (hasExplicitContent) {
        content = contentOrOptions;
    }
    else {
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
        content = fs.readFileSync(file);
    }

    return ensureProjectFileVersionContent(root, name, content, {
        ...settings,
        dedupeCurrent: hasExplicitContent,
    });
}
export function createProjectFileVersionSync(root, name, content, options = {}) {
    const { promptSource = 'ai', expectedSha256, now = Date.now } = options;
    name = validateCreateFileName(root, name);
    const file = resolveFile(root, name), dir = versionDir(root, name), lock = `${dir}.lock`;
    fs.mkdirSync(path.dirname(dir), { recursive: true, mode: 0o700 });
    let fd;
    try {
        fd = fs.openSync(lock, 'wx', 0o600);
    }
    catch (e) {
        if (e.code === 'EEXIST')
            throw new Error('gravação concorrente: versão do arquivo bloqueada');
        throw e;
    }
    try {
        const current = fs.existsSync(file) ? fs.readFileSync(file) : null;
        if (expectedSha256 !== undefined && (current ? sha(current) : null) !== expectedSha256)
            throw new Error('conflito: arquivo mudou desde a leitura');
        if (current)
            ensureCurrentProjectFileVersion(root, name, { promptSource: 'before-overwrite', now });
        const bytes = Buffer.isBuffer(content) ? content : Buffer.from(String(content));
        const index = readIndex(dir), id = crypto.randomUUID();
        const version = index.reduce((max, entry) => Math.max(max, Number(entry.version) || 0), 0) + 1;
        const source = ['ai', 'manual', 'restore', 'sync'].includes(options.source)
            ? options.source
            : options.restoreFromVersionId || promptSource === 'restore' ? 'restore'
                : promptSource === 'manual' ? 'manual' : 'ai';
        const parent = source === 'restore'
            ? index.find((entry) => entry.id === options.restoreFromVersionId)
            : source === 'manual' ? explicitCurrentParent(index, options.parentVersionId) : undefined;
        // OD project-file-versions.ts:545-553: origem do pai (restore/manual) ou de options só em 'ai'.
        const origin = normalizeVersionOrigin(source === 'ai' ? options.origin : parent?.origin);
        // porta de apps/daemon/src/project-file-versions.ts:520-541.
        const createdAtMs = now(), digest = sha(bytes);
        const item = {
            id,
            version,
            fileName: name,
            label: typeof options.label === 'string' && options.label.trim()
                // porta de nextLabel (project-file-versions.ts:419-423)
                ? options.label.trim() : `Version ${version}${source === 'restore' && Number.isFinite(parent?.version) ? ` · restored from v${parent.version}` : ''}`,
            source,
            sha256: digest,
            contentDigest: digest,
            bytes: bytes.length,
            size: bytes.length,
            mime: odMime(name),
            kind: odFileKind(name),
            contentPath: `${id}.bin`,
            currentVersionId: id,
            createdAt: new Date(createdAtMs).toISOString(),
            createdAtMs,
            prompt: typeof options.prompt === 'string' ? options.prompt.trim() || null : null,
            promptSource,
            current: true,
            currentSnapshot: false,
            ...(typeof options.restoreFromVersionId === 'string'
                && VERSION_ID_RE.test(options.restoreFromVersionId)
                ? { restoreFromVersionId: options.restoreFromVersionId } : {}),
            ...(parent ? { parentVersionId: parent.id } : {}),
            ...(origin ? { origin } : {}),
        };
        writeAtomic(path.join(dir, `${id}.bin`), bytes);
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        writeAtomic(file, bytes);
        const updatedIndex = index.map((entry) => ({
            ...entry,
            current: false,
            currentVersionId: id,
        }));
        writeAtomic(path.join(dir, 'index.json'), JSON.stringify([...updatedIndex, item]));
        return item;
    }
    finally {
        fs.closeSync(fd);
        fs.rmSync(lock, { force: true });
    }
}
// porta de apps/daemon/src/project-file-versions.ts:476.
export async function createProjectFileVersion(root, name, content, options = {}) {
    name = validateCreateFileName(root, name);
    const create = async () => {
        const file = resolveFile(root, name);
        const currentBytes = fs.existsSync(file) ? fs.readFileSync(file) : null;
        if (options.expectedSha256 !== undefined
            && (currentBytes ? sha(currentBytes) : null) !== options.expectedSha256)
            throw new Error('conflito: arquivo mudou desde a leitura');
        const now = options.now || Date.now;
        const dir = versionDir(root, name);
        const deletedMarker = path.join(dir, 'deleted.json');
        let index = readIndex(dir);
        const restoreId = typeof options.restoreFromVersionId === 'string'
            ? options.restoreFromVersionId
            : undefined;
        const restoringDeletedHistory = Boolean(
            restoreId && index.some((entry) => entry.id === restoreId),
        );
        if (fs.existsSync(deletedMarker) && !restoringDeletedHistory) {
            fs.rmSync(dir, { recursive: true, force: true });
            fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
            index = [];
        }
        const priorIndex = index;
        const requestedBytes = Buffer.isBuffer(content)
            ? content
            : Buffer.from(String(content ?? ''), 'utf8');
        // OD creates the requested checkpoint directly; identical current bytes are not a before-overwrite.
        // porta de project-file-versions.ts:491-520.
        if (currentBytes && !currentBytes.equals(requestedBytes)
            && options.promptSource !== 'restore'
            && !priorIndex.some((entry) => entry.sha256 === sha(currentBytes)))
            ensureCurrentProjectFileVersion(root, name, { promptSource: 'before-overwrite', now });
        index = readIndex(dir);
        const bytes = Buffer.isBuffer(content)
            ? content
            : Buffer.from(String(content ?? ''), 'utf8');
        const id = crypto.randomUUID();
        const version = index.reduce((max, entry) =>
            Math.max(max, Number(entry.version) || 0), 0) + 1;
        const restored = restoreId
            ? index.find((entry) => entry.id === restoreId)
            : undefined;
        const source = ['ai', 'manual', 'restore', 'sync'].includes(options.source)
            ? options.source
            : restoreId || options.promptSource === 'restore'
                ? 'restore'
                : options.promptSource === 'manual' ? 'manual' : 'ai';
        const currentId = currentBytes
            ? [...index].reverse().find((entry) => entry.sha256 === sha(currentBytes))?.id
            : undefined;
        const parent = source === 'restore'
            ? restored
            : source === 'manual' ? explicitCurrentParent(index, options.parentVersionId) : undefined;
        // OD project-file-versions.ts:545-553: origem do pai (restore/manual) ou de options só em 'ai'.
        const originInput = source === 'ai' ? options.origin : parent?.origin;
        const origin = originInput && typeof originInput === 'object'
            && ['open_design_ui', 'od_cli', 'external_mcp', 'unknown']
                .includes(originInput.entrySurface)
            ? originInput.entrySurface === 'unknown'
                ? { entrySurface: 'unknown' }
                : {
                    entrySurface: originInput.entrySurface,
                    ...(originInput.externalPluginId === 'open-design'
                        ? { externalPluginId: 'open-design' } : {}),
                    ...(typeof originInput.pluginWorkflowId === 'string'
                        && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(originInput.pluginWorkflowId)
                        ? { pluginWorkflowId: originInput.pluginWorkflowId } : {}),
                    ...(typeof originInput.runId === 'string'
                        && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(originInput.runId)
                        ? { runId: originInput.runId } : {}),
                }
            : undefined;
        const digest = sha(bytes);
        const createdAtMs = now();
        const item = {
            id,
            version,
            fileName: name,
            label: typeof options.label === 'string' && options.label.trim()
                ? options.label.trim()
                : `Version ${version}${restored?.version ? ` · restored from v${restored.version}` : ''}`,
            sha256: digest,
            contentDigest: digest,
            bytes: bytes.length,
            size: bytes.length,
            mime: odMime(name),
            kind: odFileKind(name),
            contentPath: `${id}.bin`,
            currentVersionId: id,
            current: true,
            createdAt: new Date(createdAtMs).toISOString(),
            createdAtMs,
            source,
            prompt: typeof options.prompt === 'string' && options.prompt.trim()
                ? options.prompt.trim() : null,
            ...(options.promptSource ? { promptSource: options.promptSource } : {}),
            ...(restoreId ? { restoreFromVersionId: restoreId } : {}),
            ...(parent ? { parentVersionId: parent.id } : {}),
            ...(origin ? { origin } : {}),
            currentSnapshot: false,
        };
        writeAtomic(path.join(dir, `${id}.bin`), bytes);
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        writeAtomic(file, bytes);
        const updatedIndex = index.map((entry) => ({
            ...entry,
            current: false,
            currentVersionId: id,
        }));
        writeAtomic(path.join(dir, 'index.json'), JSON.stringify([...updatedIndex, item]));
        fs.rmSync(deletedMarker, { force: true });
        return item;
    };
    if (options.__versionLockHeld) return create();
    return withProjectFileVersionLock(root, name, create);
}
export async function restoreProjectFileVersion(root, name, id, options = {}) {
    const old = readProjectFileVersion(root, name, id);
    return withProjectFileVersionLock(root, name, async (lock) => {
        const file = resolveFile(root, name);
        writeAtomic(file, old.content);
        try {
            return await lock.createVersion(old.content, {
                ...options,
                promptSource: options.promptSource || 'restore',
                source: 'restore',
                restoreFromVersionId: id,
            });
        }
        catch (error) {
            error.restoredContent = old.content;
            throw error;
        }
    });
}

// porta de apps/daemon/src/project-file-versions.ts:563.
export async function markProjectFileVersionStoreDeleted(root, name) {
    const safeName = validateVersionFileName(root, name);
    return withProjectFileVersionLock(root, safeName, () => {
        const dir = versionDir(root, safeName);
        writeAtomic(
            path.join(dir, 'deleted.json'),
            JSON.stringify({ deletedAt: Date.now() }),
        );
    });
}
export function buildProjectPreviewUrl({ baseUrl, projectId, fileName, key }) {
    if (!key)
        throw new Error('chave de prévia obrigatória');
    const base = String(baseUrl).replace(/\/$/, '');
    const query = `projeto=${encodeURIComponent(projectId)}`
        + `&caminho=${encodeURIComponent(fileName)}&k=${encodeURIComponent(key)}`;
    return `${base}/api/k/estudio/arquivo?${query}`;
}
