// Porta de apps/daemon/src/artifact-focus-marker.ts:1.
import fs from 'node:fs';
import path from 'node:path';

export function resolveArtifactFocusProjectPath(raw, projectRoot) {
    if (typeof raw !== 'string') return null;
    const value = raw.trim().replace(/^[`"'“‘]+|[`"'”’]+$/g, '').trim();
    if (!value || value.includes('\0')) return null;
    const normalized = value.replace(/\\/g, '/');
    if (normalized.startsWith('//')) return null;
    if (path.posix.isAbsolute(normalized) || /^[A-Za-z]:\//.test(normalized)) {
        if (!projectRoot) return null;
        const root = path.resolve(projectRoot);
        const absolute = path.resolve(normalized);
        const relative = path.relative(root, absolute);
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
        return normalize(relative);
    }
    return normalize(normalized);
}

function normalize(value) {
    const clean = path.posix.normalize(value.replace(/\\/g, '/'));
    if (!clean || clean === '.' || clean === '..' || clean.startsWith('../')) return null;
    if (clean.split('/').some((part) => part === '..')) return null;
    return clean;
}

export function createArtifactFocusMarkerStripper({
    key, projectRoot, emit = () => {}, probeFile,
}) {
    const root = projectRoot ? path.resolve(projectRoot) : null;
    const runKey = typeof key === 'string' && key ? key : null;
    let held = '';
    let pending = null;
    let released = null;
    const probe = probeFile || (async (absolute) => {
        try {
            const real = await fs.promises.realpath(absolute);
            const realRoot = await fs.promises.realpath(root);
            const relative = path.relative(realRoot, real);
            if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
            const stat = await fs.promises.stat(real);
            return stat.isFile() ? { size: stat.size } : null;
        } catch { return null; }
    });
    async function settlePath(relative) {
        if (!root || released === relative) return false;
        const found = await probe(path.resolve(root, relative)).catch(() => null);
        if (!found || found.size <= 0 || released === relative) {
            pending = released === relative ? null : relative;
            return false;
        }
        released = relative;
        pending = null;
        emit({ open: relative });
        return true;
    }
    function accept(tag) {
        const attrs = Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*["']([^"']*)["']/g)]
            .map((match) => [match[1], match[2]]));
        if (!runKey || attrs.key !== runKey || !root) return;
        const open = resolveArtifactFocusProjectPath(attrs.open, root);
        if (open) {
            pending = open;
            void settlePath(open);
        }
        const show = [...new Set((attrs.show || '').split(',')
            .map((item) => resolveArtifactFocusProjectPath(item, root)).filter(Boolean))];
        if (show.length) emit({ show });
    }
    function strip(delta) {
        let buffer = held + String(delta ?? '');
        held = '';
        let visible = '';
        while (buffer) {
            const index = buffer.toLowerCase().indexOf('<od-focus');
            const close = buffer.toLowerCase().indexOf('</od-focus');
            const start = index < 0 ? close : close < 0 ? index : Math.min(index, close);
            if (start < 0) {
                const lt = buffer.lastIndexOf('<');
                const tail = lt >= 0 && '<od-focus'.startsWith(buffer.slice(lt).toLowerCase())
                    ? buffer.slice(lt) : '';
                visible += tail ? buffer.slice(0, -tail.length) : buffer;
                held = tail;
                break;
            }
            const prefix = buffer.slice(start).toLowerCase();
            if (prefix === '<od-focus' || prefix === '</od-focus') {
                visible += buffer.slice(0, start);
                held = buffer.slice(start);
                break;
            }
            const boundary = buffer[start + (start === index ? 9 : 10)];
            if (boundary && !/[\s/>]/.test(boundary)) {
                visible += buffer.slice(0, start + 1);
                buffer = buffer.slice(start + 1);
                continue;
            }
            visible += buffer.slice(0, start);
            const end = buffer.indexOf('>', start);
            if (end < 0) {
                held = buffer.slice(start);
                break;
            }
            const tag = buffer.slice(start, end + 1);
            if (!tag.startsWith('</')) accept(tag);
            buffer = buffer.slice(end + 1);
        }
        return visible;
    }
    return {
        strip,
        async settle() {
            if (!pending) return false;
            return settlePath(pending);
        },
        flush() {
            const rest = held;
            held = '';
            return /^<\/?od-focus\b/i.test(rest) ? '' : rest;
        },
    };
}
