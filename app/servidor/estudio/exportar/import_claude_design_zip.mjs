// Porta de apps/daemon/src/design/claude-design-import.ts:25.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_FILES = 5000;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

export async function importClaudeDesignZip(zipPath, projectDir) {
    return importClaudeDesignZipBuffer(await readFile(zipPath), projectDir);
}

export async function importClaudeDesignZipBuffer(zip, projectDir) {
    if (!Buffer.isBuffer(zip)) throw new TypeError('zip buffer required');
    const entries = readCentralDirectory(zip);
    const files = [];
    let totalBytes = 0;

    for (const entry of entries) {
        if (entry.isDirectory) continue;
        if (files.length >= MAX_FILES) throw new Error('zip contains too many files');
        const relPath = sanitizeZipPath(entry.name);
        if (entry.uncompressedSize > MAX_FILE_BYTES) {
            throw new Error(`zip file too large: ${relPath}`);
        }

        const body = readEntryBody(zip, entry);
        if (body.length > MAX_FILE_BYTES) {
            throw new Error(`zip file too large: ${relPath}`);
        }
        if (entry.uncompressedSize > 0 && body.length !== entry.uncompressedSize) {
            throw new Error(`zip entry size mismatch: ${relPath}`);
        }
        totalBytes += body.length;
        if (totalBytes > MAX_TOTAL_BYTES) throw new Error('zip is too large');
        files.push({ path: relPath, body: normalizeImportedFile(relPath, body) });
    }

    if (files.length === 0) throw new Error('zip contains no files');
    const entryFile = chooseEntryFile(files.map((file) => file.path));
    if (!entryFile) throw new Error('zip does not contain an HTML file');

    const dirCreates = new Map();
    const ensureDir = (dir) => {
        let pending = dirCreates.get(dir);
        if (!pending) {
            pending = mkdir(dir, { recursive: true });
            dirCreates.set(dir, pending);
        }
        return pending;
    };

    await mkdir(projectDir, { recursive: true });
    await Promise.all(files.map(async (file) => {
        const target = safeJoin(projectDir, file.path);
        await ensureDir(path.dirname(target));
        await writeFile(target, file.body);
    }));

    return { entryFile, files: files.map((file) => file.path) };
}

function normalizeImportedFile(relPath, body) {
    if (path.basename(relPath) !== 'design-canvas.jsx') return body;
    const source = body.toString('utf8');
    const normalized = normalizeDesignCanvasWheelHandling(source);
    if (!normalized.wheelMatched || !normalized.gestureMatched) {
        const missing = [];
        if (!normalized.wheelMatched) missing.push('wheel-handler');
        if (!normalized.gestureMatched) missing.push('gesture-handler');
        console.warn(
            '[claude-design-import] design-canvas.jsx found but '
            + `${missing.join(' + ')} rewrite regex(es) did not match; `
            + 'imported canvas may zoom on scroll or behave unexpectedly. '
            + 'Update normalizeDesignCanvasWheelHandling to match the new template.',
        );
    }
    return normalized.result === source ? body : Buffer.from(normalized.result, 'utf8');
}

function normalizeDesignCanvasWheelHandling(source) {
    const wheelBlock = /    \/\/ Mouse-wheel vs trackpad-scroll heuristic\.[\s\S]*?    const onWheel = \(e\) => \{\n[\s\S]*?    \};\n/;
    const gestureBlock = new RegExp(
        String.raw`    \/\/ Safari sends native gesture\* events for trackpad pinch with a smooth\n`
        + String.raw`[\s\S]*?    const onGestureEnd = \(e\) => \{ e\.preventDefault\(\); isGesturing = false; \};`,
    );
    const wheelMatched = wheelBlock.test(source);
    const gestureMatched = gestureBlock.test(source);
    if (!wheelMatched) return { result: source, wheelMatched, gestureMatched };

    const normalizedWheel = source.replace(wheelBlock, `    // Plain wheel input should pan the infinite canvas. Claude Design exports
    // previously guessed that large integer vertical deltas were mouse-wheel
    // zoom clicks, but macOS trackpads can emit the same shape during ordinary
    // two-finger scrolling. Keep zoom explicit via Cmd+wheel or the host
    // toolbar so vertical navigation cannot accidentally scale the canvas.
    const wheelDeltaToPixels = (delta, mode, axis) => {
      const px = mode === 1 ? delta * 16 : mode === 2 ? delta * 160 : delta;
      const limit = axis === 'y' ? 72 : 160;
      return Math.max(-limit, Math.min(limit, px));
    };
    const panByWheel = (e) => {
      const dx = wheelDeltaToPixels(e.deltaX || 0, e.deltaMode || 0, 'x');
      const dy = wheelDeltaToPixels(e.deltaY || 0, e.deltaMode || 0, 'y');
      tf.current.x -= dx;
      tf.current.y -= dy;
      apply();
    };

    // Cmd+wheel still zooms; split notched mouse wheels from smooth pinch.
    const isNotchedWheel = (e) =>
      e.deltaMode !== 0 ||
      (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 40);
    const onWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (isGesturing) return;
      if (e.ctrlKey || e.metaKey) {
        const factor = isNotchedWheel(e)
          ? Math.exp(-Math.sign(e.deltaY) * 0.18)
          : Math.exp(-e.deltaY * 0.01);
        zoomAt(e.clientX, e.clientY, factor);
        return;
      }
      panByWheel(e);
    };
`);
    if (!gestureMatched) {
        return { result: normalizedWheel, wheelMatched, gestureMatched };
    }
    const result = normalizedWheel.replace(gestureBlock, `    // Ignore native Safari gestures; explicit zoom is Cmd+wheel or toolbar.
    let isGesturing = false;
    const onGestureStart = (e) => { e.preventDefault(); e.stopPropagation(); isGesturing = true; };
    const onGestureChange = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const onGestureEnd = (e) => {
      e.preventDefault();
      e.stopPropagation();
      isGesturing = false;
    };`);
    return { result, wheelMatched, gestureMatched };
}

function readCentralDirectory(zip) {
    const offset = findEndOfCentralDirectory(zip);
    const entryCount = zip.readUInt16LE(offset + 10);
    const centralSize = zip.readUInt32LE(offset + 12);
    const centralOffset = zip.readUInt32LE(offset + 16);
    if (centralOffset + centralSize > zip.length) {
        throw new Error('invalid zip central directory');
    }

    const entries = [];
    let cursor = centralOffset;
    for (let i = 0; i < entryCount; i += 1) {
        if (zip.readUInt32LE(cursor) !== CENTRAL_SIG) {
            throw new Error('invalid zip central directory entry');
        }
        const flags = zip.readUInt16LE(cursor + 8);
        const method = zip.readUInt16LE(cursor + 10);
        const compressedSize = zip.readUInt32LE(cursor + 20);
        const uncompressedSize = zip.readUInt32LE(cursor + 24);
        const nameLen = zip.readUInt16LE(cursor + 28);
        const extraLen = zip.readUInt16LE(cursor + 30);
        const commentLen = zip.readUInt16LE(cursor + 32);
        const localOffset = zip.readUInt32LE(cursor + 42);
        const name = zip.slice(cursor + 46, cursor + 46 + nameLen).toString('utf8');
        if ((flags & 1) !== 0) throw new Error('encrypted zip entries are not supported');
        if (method !== 0 && method !== 8) {
            throw new Error(`unsupported zip compression method: ${method}`);
        }
        entries.push({
            name,
            method,
            compressedSize,
            uncompressedSize,
            localOffset,
            isDirectory: name.endsWith('/'),
        });
        cursor += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
}

function findEndOfCentralDirectory(zip) {
    const min = Math.max(0, zip.length - 0xffff - 22);
    for (let i = zip.length - 22; i >= min; i -= 1) {
        if (zip.readUInt32LE(i) === EOCD_SIG) return i;
    }
    throw new Error('invalid zip: missing central directory');
}

function readEntryBody(zip, entry) {
    const offset = entry.localOffset;
    if (zip.readUInt32LE(offset) !== LOCAL_SIG) {
        throw new Error(`invalid zip local header: ${entry.name}`);
    }
    const nameLen = zip.readUInt16LE(offset + 26);
    const extraLen = zip.readUInt16LE(offset + 28);
    const bodyStart = offset + 30 + nameLen + extraLen;
    const bodyEnd = bodyStart + entry.compressedSize;
    if (bodyEnd > zip.length) throw new Error(`zip entry exceeds archive: ${entry.name}`);
    const compressed = zip.slice(bodyStart, bodyEnd);
    if (entry.method === 0) return Buffer.from(compressed);
    if (compressed.length === 0) return Buffer.alloc(0);
    const cap = entry.uncompressedSize > 0 ? entry.uncompressedSize : MAX_FILE_BYTES;
    return inflateRawSync(compressed, { maxOutputLength: cap });
}

function sanitizeZipPath(name) {
    if (name.includes('\0')) throw new Error('invalid zip file name');
    const normalized = name.replace(/\\/g, '/');
    if (/^[A-Za-z]:/.test(normalized) || normalized.startsWith('/')) {
        throw new Error('absolute zip paths are not allowed');
    }
    const parts = normalized.split('/').filter(Boolean);
    if (parts.length === 0 || parts.some((part) => part === '.' || part === '..')) {
        throw new Error('invalid file name');
    }
    if (parts.some((part) => ['.file-versions', '.live-artifacts'].includes(part))) {
        throw new Error('reserved project path');
    }
    return parts.join('/');
}

function chooseEntryFile(paths) {
    const html = paths.filter((file) => /\.html?$/i.test(file));
    if (html.length === 0) return null;
    const lower = new Map(html.map((file) => [file.toLowerCase(), file]));
    return lower.get('index.html') ?? html.find((file) => !file.includes('/')) ?? html[0] ?? null;
}

function safeJoin(root, relPath) {
    const target = path.resolve(root, relPath);
    if (!target.startsWith(root + path.sep) && target !== root) {
        throw new Error('path escapes project dir');
    }
    return target;
}
