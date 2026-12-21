// Capas dos cards de artefato de chat (OD097): congelar o que o card vai mostrar no fim do turno.
// Porta de apps/daemon/src/chat-artifacts/{cover,video-cover,motion-cover}.ts.
// Infraestrutura trocada: @ffmpeg-installer -> ffmpeg do sistema (a Koema já o exige em onda1/rotas.mjs);
// cheerio -> leitor de tags local; StandaloneBundler da Koema (OD092) é síncrono, então readAsset também.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';

import { bundleStandaloneHtml } from './standalone.mjs';
import { attachChatArtifactThumbnail } from './chat-captura.mjs';
import {
    chatArtifactPolicyForKind,
    insertSnapshotIntent,
    markSnapshotFailed,
    mimeForArtifactPath,
    setSnapshotMotionPreview,
} from './chat-store.mjs';

const exec = promisify(execFile);

// O OD empacota o binário; a Koema usa o ffmpeg do PATH (injetável para teste via extractor).
export const CHAT_ARTIFACT_FFMPEG = process.env.KOEMA_FFMPEG || 'ffmpeg';

// porta de packages/sidecar-proto/src/index.ts:409 e :426
const FIRST_VIEWPORT_THUMBNAIL = 'first_viewport_thumbnail';
const RENDER_TIMEOUT = 'render_timeout';

// ---------------------------------------------------------------------------
// video-cover.ts
// ---------------------------------------------------------------------------

// porta de apps/daemon/src/chat-artifacts/video-cover.ts:50
export const CHAT_ARTIFACT_VIDEO_FRAME_TEMPO_LIMITE_MS = 10_000;
// porta de apps/daemon/src/chat-artifacts/video-cover.ts:57
export const CHAT_ARTIFACT_VIDEO_FRAME_MAX_PER_RUN = 4;
// porta de apps/daemon/src/chat-artifacts/video-cover.ts:66 — JPEG: quadro de vídeo é fotográfico.
export const CHAT_ARTIFACT_VIDEO_FRAME_MIME = 'image/jpeg';

// porta de apps/daemon/src/chat-artifacts/video-cover.ts:86
export function extractVideoFirstFrameWithFfmpeg(input) {
    return new Promise((resolve, reject) => {
        const seek = input.timeSeconds === undefined ? [] : ['-ss', String(input.timeSeconds)];
        const args = [
            '-y', '-nostdin', '-hide_banner', '-loglevel', 'error',
            ...seek,
            '-i', input.absolutePath,
            '-frames:v', '1', '-an', '-sn', '-f', 'image2', '-c:v', 'mjpeg', '-q:v', '4',
            input.outputPath,
        ];
        const child = spawn(CHAT_ARTIFACT_FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] });
        let stderr = '';
        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString('utf8');
            if (stderr.length > 4000) stderr = stderr.slice(-4000);
        });
        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error(`video first frame exceeded ${input.budgetMs}ms`));
        }, input.budgetMs);
        timer.unref?.();
        child.once('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.once('close', (code, signal) => {
            clearTimeout(timer);
            if (code === 0) return resolve();
            const why = signal ? `signal ${signal}` : `exit ${String(code)}`;
            reject(new Error(`ffmpeg first frame failed (${why}): ${stderr.trim()}`));
        });
    });
}

// porta de apps/daemon/src/chat-artifacts/video-cover.ts:150 — o par de stat em volta do decode é a garantia.
export async function freezeVideoFirstFrame(
    absolutePath,
    extract = extractVideoFirstFrameWithFfmpeg,
    tempoLimiteMs = CHAT_ARTIFACT_VIDEO_FRAME_TEMPO_LIMITE_MS,
    timeSeconds,
) {
    if (timeSeconds !== undefined && (!Number.isFinite(timeSeconds) || timeSeconds < 0)) {
        return { ok: false, failureCode: 'renderer_unavailable' };
    }
    let before;
    try {
        before = await fs.promises.stat(absolutePath);
    } catch {
        return { ok: false, failureCode: 'source_missing' };
    }
    if (!before.isFile()) return { ok: false, failureCode: 'source_missing' };

    let workDir;
    try {
        workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'od-video-frame-'));
    } catch {
        return { ok: false, failureCode: 'internal_error' };
    }
    const outputPath = path.join(workDir, 'frame.jpg');

    try {
        try {
            await extract({ absolutePath, outputPath, budgetMs: tempoLimiteMs,
                ...(timeSeconds === undefined ? {} : { timeSeconds }) });
        } catch (err) {
            const timedOut = err instanceof Error && /exceeded \d+ms/u.test(err.message);
            logVideoFrameFailure(absolutePath, err);
            return { ok: false, failureCode: timedOut ? 'timeout' : 'renderer_unavailable' };
        }

        let bytes;
        try {
            bytes = await fs.promises.readFile(outputPath);
        } catch {
            return { ok: false, failureCode: 'renderer_unavailable' };
        }
        // Saída vazia = ffmpeg dizendo sucesso sobre um fluxo que não decodificou.
        if (bytes.byteLength === 0) return { ok: false, failureCode: 'renderer_unavailable' };

        let after;
        try {
            after = await fs.promises.stat(absolutePath);
        } catch {
            return { ok: false, failureCode: 'source_changed' };
        }
        if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
            return { ok: false, failureCode: 'source_changed' };
        }
        return { ok: true, bytes, mime: CHAT_ARTIFACT_VIDEO_FRAME_MIME };
    } finally {
        await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
}

function logVideoFrameFailure(absolutePath, err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
        console.warn(`[chat-artifacts] video frame failed for ${path.basename(absolutePath)}: ${message}`);
    } catch {
        // log é melhor esforço
    }
}

// ---------------------------------------------------------------------------
// motion-cover.ts
// ---------------------------------------------------------------------------

class MotionCoverDeclarationError extends Error {
    constructor(message, videoPath) {
        super(message);
        this.videoPath = videoPath;
    }
}

// Substitui cheerio: lista tags de abertura com atributos (nome em minúsculas, primeiro vence).
// shortcut: não decodifica entidades nem ignora tags dentro de <script>/comentário; trocar por parser se aparecer.
function openingTags(html) {
    const tags = [];
    for (const match of html.matchAll(/<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g)) {
        const attrs = new Map();
        const attrRe = /([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
        for (const a of match[2].matchAll(attrRe)) {
            const name = a[1].toLowerCase();
            if (!attrs.has(name)) attrs.set(name, a[2] ?? a[3] ?? a[4] ?? '');
        }
        tags.push({ name: match[1].toLowerCase(), attrs });
    }
    return tags;
}

// porta de apps/daemon/src/chat-artifacts/motion-cover.ts:24 — declaração inválida é recusada, nunca trocada.
export function readMotionCoverSpec(html, sourcePath) {
    const tags = openingTags(html);
    const meta = tags.find((t) => t.name === 'meta' && t.attrs.get('name') === 'od-motion-output');
    if (meta?.attrs.get('content') !== 'video') return null;
    const root = tags.find((t) => t.attrs.has('data-composition-id'));
    const rawTime = root?.attrs.get('data-poster-time');
    if (rawTime === undefined) return null;
    const width = Number(root.attrs.get('data-width'));
    const height = Number(root.attrs.get('data-height'));
    const duration = Number(root.attrs.get('data-duration'));
    const posterTime = Number(rawTime);
    const link = tags.find((t) => t.name === 'link'
        && t.attrs.get('rel') === 'alternate' && t.attrs.get('type') === 'video/mp4');
    const href = link?.attrs.get('href');
    if (!href || /[?#\\]/.test(href) || /^[a-z]+:|^\//i.test(href)) {
        throw new MotionCoverDeclarationError('invalid Motion poster video link');
    }
    const videoPath = path.posix.normalize(path.posix.join(path.posix.dirname(sourcePath), href));
    if (videoPath.startsWith('../') || !/\.mp4$/i.test(videoPath)) {
        throw new MotionCoverDeclarationError('Motion poster video escapes the project');
    }
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
        || width <= 0 || height <= 0 || width > 16384 || height > 16384
        || !Number.isFinite(duration) || duration <= 0
        || !rawTime.trim() || !Number.isFinite(posterTime) || posterTime < 0 || posterTime >= duration) {
        throw new MotionCoverDeclarationError('invalid Motion poster declaration', videoPath);
    }
    return { width, height, duration, posterTime, sourcePath, videoPath };
}

// porta de apps/daemon/src/chat-artifacts/motion-cover.ts:51
async function inside(root, relative) {
    const file = await fs.promises.realpath(path.resolve(root, relative));
    if (!file.startsWith(root + path.sep)) throw new Error('Motion poster path escapes the project');
    return file;
}

// porta de apps/daemon/src/chat-artifacts/motion-cover.ts:58 — valida o fluxo real, não só o HTML.
async function verifyVideo(file, spec) {
    const args = ['-nostdin', '-hide_banner', '-i', file, '-map', '0:v:0', '-frames:v', '1', '-f', 'null', '-'];
    const { stderr } = await exec(CHAT_ARTIFACT_FFMPEG, args, { timeout: 10000, maxBuffer: 128 * 1024 });
    const clock = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(stderr);
    const size = /Video:[^\n]*?\b(\d{1,5})x(\d{1,5})\b/.exec(stderr);
    const duration = clock ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) : NaN;
    if (!size || Number(size[1]) !== spec.width || Number(size[2]) !== spec.height
        || !Number.isFinite(duration) || Math.abs(duration - spec.duration) > 0.05 || spec.posterTime >= duration) {
        throw new Error('Motion source and video dimensions/clock do not match');
    }
}

// porta de apps/daemon/src/chat-artifacts/motion-cover.ts:69
export async function freezeMotionArtifactCovers(deps, input) {
    const handled = new Set();
    const failures = [];
    let frozen = 0;
    let attempts = 0;
    let skippedCount = 0;
    const root = await fs.promises.realpath(input.projectRoot).catch(() => null);
    if (!root) return { handled, frozen, failures, attempts, skipped: skippedCount };
    for (const sourceRow of input.rows.filter((row) => row.kind === 'html')) {
        let source;
        let before;
        let spec;
        try {
            source = await inside(root, sourceRow.labelAtCapture);
            before = await fs.promises.stat(source);
            spec = readMotionCoverSpec(await fs.promises.readFile(source, 'utf8'), sourceRow.labelAtCapture);
            if (!spec) continue;
        } catch (error) {
            // Tempo declarado mas inválido não pode cair na lógica comum de screenshot.
            if (!(error instanceof MotionCoverDeclarationError)) continue;
            const related = input.rows.filter((row) => row.id === sourceRow.id
                || (row.kind === 'video' && row.labelAtCapture === error.videoPath));
            related.forEach((row) => {
                handled.add(row.id);
                failures.push({ row, code: 'renderer_unavailable' });
            });
            continue;
        }
        const related = input.rows.filter((row) => row.id === sourceRow.id
            || (row.kind === 'video' && row.labelAtCapture === spec.videoPath));
        related.forEach((row) => handled.add(row.id));
        if (attempts >= CHAT_ARTIFACT_VIDEO_FRAME_MAX_PER_RUN) {
            skippedCount += related.length;
            continue;
        }
        attempts++;
        let code = 'renderer_unavailable';
        try {
            const video = await inside(root, spec.videoPath);
            const videoBefore = await fs.promises.stat(video);
            await verifyVideo(video, spec);
            const cover = await freezeVideoFirstFrame(video, input.videoFrameExtractor, undefined, spec.posterTime);
            if (!cover.ok) {
                code = cover.failureCode;
                throw new Error(code);
            }
            const after = await fs.promises.stat(source);
            const videoAfter = await fs.promises.stat(video);
            if (before.size !== after.size || before.mtimeMs !== after.mtimeMs
                || videoBefore.size !== videoAfter.size || videoBefore.mtimeMs !== videoAfter.mtimeMs) {
                code = 'source_changed';
                throw new Error(code);
            }
            for (const row of related) {
                const result = await attachChatArtifactThumbnail(deps, {
                    messageArtifactId: row.id, bytes: cover.bytes, mime: cover.mime,
                });
                if (result.state !== 'ready' || !result.snapshotId) throw new Error('Motion cover could not be stored');
                setSnapshotMotionPreview(deps.db, result.snapshotId, spec);
                frozen++;
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.warn(`[chat-artifacts] Motion cover failed for ${sourceRow.labelAtCapture}: ${message}`);
            related.forEach((row) => failures.push({ row, code }));
        }
    }
    return { handled, frozen, failures, attempts, skipped: skippedCount };
}

// ---------------------------------------------------------------------------
// cover.ts
// ---------------------------------------------------------------------------

// porta de apps/daemon/src/chat-artifacts/cover.ts:83 — guarda externa se a janela de render travar.
export const CHAT_ARTIFACT_COVER_TEMPO_LIMITE_MS = 20_000;
// porta de apps/daemon/src/chat-artifacts/cover.ts:90
export const CHAT_ARTIFACT_COVER_MAX_PER_RUN = 8;

// porta de apps/daemon/src/chat-artifacts/cover.ts:145 — congela agora (await); o render HTML vai em segundo plano.
export async function freezeAndRenderChatArtifactCovers(deps, input) {
    const report = { frozen: 0, skipped: 0, failed: 0 };
    const projectRoot = path.resolve(input.projectRoot);
    const pending = [];
    const motion = await freezeMotionArtifactCovers(deps, input);
    let videoFrames = motion.attempts;
    report.frozen += motion.frozen;
    report.skipped += motion.skipped;
    for (const item of motion.failures) {
        recordCoverFailure(deps, item.row, item.code);
        report.failed++;
    }

    for (const row of input.rows) {
        if (motion.handled.has(row.id)) continue;
        if (wantsFrozenVideoFrame(row)) {
            if (videoFrames >= CHAT_ARTIFACT_VIDEO_FRAME_MAX_PER_RUN) {
                report.skipped += 1;
                continue;
            }
            videoFrames += 1;
            const outcome = await freezeVideoFrameCover(deps, projectRoot, row, input.videoFrameExtractor);
            if (outcome === 'frozen') report.frozen += 1;
            else report.failed += 1;
            continue;
        }
        if (!wantsRenderedCover(row)) {
            report.skipped += 1;
            continue;
        }
        // Sem renderizador não é falha deste turno.
        if (typeof input.renderer !== 'function' || pending.length >= CHAT_ARTIFACT_COVER_MAX_PER_RUN) {
            report.skipped += 1;
            continue;
        }
        const frozen = await freezeCoverDocument(projectRoot, row.labelAtCapture);
        if (!frozen.ok) {
            recordCoverFailure(deps, row, frozen.failureCode);
            report.failed += 1;
            continue;
        }
        pending.push({ row, render: frozen.render });
        report.frozen += 1;
    }

    if (pending.length > 0 && typeof input.renderer === 'function') {
        // Serial: o renderizador é uma janela só.
        void renderCoversSequentially(deps, input.renderer, pending, input.onRefsChanged);
    }
    return report;
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:215
function wantsRenderedCover(row) {
    if (row.kind !== 'html') return false;
    return coverable(row);
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:228
function wantsFrozenVideoFrame(row) {
    if (row.kind !== 'video') return false;
    return coverable(row);
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:239
function coverable(row) {
    if (!chatArtifactPolicyForKind(row.kind).wantsStaticCover) return false;
    return row.snapshotId == null && row.workspaceArtifactId != null;
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:251
async function freezeVideoFrameCover(deps, projectRoot, row, extractor) {
    const absolute = resolveInsideProject(projectRoot, row.labelAtCapture);
    if (!absolute) {
        recordCoverFailure(deps, row, 'source_missing');
        return 'failed';
    }
    const frozen = extractor ? await freezeVideoFirstFrame(absolute, extractor) : await freezeVideoFirstFrame(absolute);
    if (!frozen.ok) {
        recordCoverFailure(deps, row, frozen.failureCode);
        return 'failed';
    }
    try {
        await attachChatArtifactThumbnail(deps, { messageArtifactId: row.id, bytes: frozen.bytes, mime: frozen.mime });
    } catch (err) {
        logCoverFailure(row.labelAtCapture, err);
        try {
            recordCoverFailure(deps, row, 'internal_error');
        } catch {
            // melhor esforço
        }
        return 'failed';
    }
    return 'frozen';
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:300 — o mapa de testemunhas é o congelamento.
async function freezeCoverDocument(projectRoot, relativePath) {
    const entryAbsolute = resolveInsideProject(projectRoot, relativePath);
    if (!entryAbsolute) return { ok: false, failureCode: 'source_missing' };

    const witnesses = new Map();
    let html;
    try {
        const stat = await fs.promises.stat(entryAbsolute);
        witnesses.set(entryAbsolute, { size: stat.size, mtimeMs: stat.mtimeMs });
        html = await fs.promises.readFile(entryAbsolute, 'utf8');
    } catch {
        return { ok: false, failureCode: 'source_missing' };
    }

    const readAsset = (projectPath) => {
        const absolute = resolveInsideProject(projectRoot, projectPath);
        if (!absolute) return null;
        let stat;
        try {
            stat = fs.statSync(absolute);
        } catch {
            return null;
        }
        if (!stat.isFile()) return null;
        const buffer = fs.readFileSync(absolute);
        witnesses.set(absolute, { size: stat.size, mtimeMs: stat.mtimeMs });
        return { buffer, mime: mimeForArtifactPath(projectPath) ?? 'application/octet-stream', size: buffer.byteLength };
    };

    let bundled;
    try {
        bundled = await bundleStandaloneHtml({ entryPath: toProjectPath(relativePath), html, readAsset });
    } catch (err) {
        // Grafo que não fecha não tem congelamento completo; não cai para o arquivo vivo.
        logCoverFailure(relativePath, err);
        return { ok: false, failureCode: 'dependencies_incomplete' };
    }

    for (const [absolute, expected] of witnesses) {
        try {
            const stat = await fs.promises.stat(absolute);
            if (stat.size !== expected.size || stat.mtimeMs !== expected.mtimeMs) {
                return { ok: false, failureCode: 'source_changed' };
            }
        } catch {
            return { ok: false, failureCode: 'source_changed' };
        }
    }

    return {
        ok: true,
        render: {
            captureMode: FIRST_VIEWPORT_THUMBNAIL,
            deck: false,
            format: 'image',
            html: bundled.html,
            imageFormat: 'png',
            title: path.posix.basename(toProjectPath(relativePath)) || 'artifact',
            // Sem baseHref de propósito: o render tardio não tem endereço para o workspace vivo.
        },
    };
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:380
async function renderCoversSequentially(deps, renderer, pending, onRefsChanged) {
    for (const item of pending) {
        try {
            await renderOneCover(deps, renderer, item.row, item.render, onRefsChanged);
        } catch (err) {
            logCoverFailure(item.row.labelAtCapture, err);
            try {
                recordCoverFailure(deps, item.row, 'internal_error');
            } catch {
                // melhor esforço
            }
        }
    }
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:402
async function renderOneCover(deps, renderer, row, render, onRefsChanged) {
    let result;
    try {
        result = await withTimeout(renderer(render), CHAT_ARTIFACT_COVER_TEMPO_LIMITE_MS,
            (err) => logCoverFailure(row.labelAtCapture, err));
    } catch (err) {
        logCoverFailure(row.labelAtCapture, err);
        const code = err instanceof CoverTimeoutError ? 'timeout' : 'renderer_unavailable';
        recordCoverFailure(deps, row, code);
        return;
    }

    if (!result?.ok || typeof result.path !== 'string' || result.path.length === 0) {
        recordCoverFailure(deps, row, coverFailureCodeFor(result));
        return;
    }

    try {
        const bytes = await fs.promises.readFile(result.path);
        await attachChatArtifactThumbnail(deps, { messageArtifactId: row.id, bytes, mime: result.mime || 'image/png' });
        try {
            onRefsChanged?.(row);
        } catch (err) {
            logCoverFailure(row.labelAtCapture, err);
        }
    } finally {
        await fs.promises.rm(result.path, { force: true }).catch(() => {});
    }
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:449
function coverFailureCodeFor(result) {
    if (result?.code === RENDER_TIMEOUT) return 'timeout';
    return 'renderer_unavailable';
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:463 — falha honesta; a ref mantém o clique no latest.
function recordCoverFailure(deps, row, failureCode) {
    const projectId = projectIdForWorkspaceArtifact(deps, row.workspaceArtifactId);
    if (!projectId) return;
    const snapshotId = randomUUID();
    const now = deps.now ? deps.now() : Date.now();
    insertSnapshotIntent(deps.db, {
        id: snapshotId,
        projectId,
        workspaceArtifactId: row.workspaceArtifactId,
        sourcePathAtCapture: row.labelAtCapture,
        kind: row.kind,
        mime: mimeForArtifactPath(row.labelAtCapture) ?? null,
        runId: null,
        mediaTaskId: null,
        expectedSize: null,
        expectedMtime: null,
        expectedDigest: null,
        tempKey: null,
        now,
    });
    markSnapshotFailed(deps.db, snapshotId, failureCode);
    deps.db.prepare('UPDATE message_artifacts SET snapshot_id = ? WHERE id = ? AND snapshot_id IS NULL')
        .run(snapshotId, row.id);
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:494
function projectIdForWorkspaceArtifact(deps, workspaceArtifactId) {
    if (!workspaceArtifactId) return null;
    const row = deps.db.prepare('SELECT project_id AS projectId FROM workspace_artifacts WHERE id = ?')
        .get(workspaceArtifactId);
    return row?.projectId ?? null;
}

class CoverTimeoutError extends Error {
    constructor(tempoLimiteMs) {
        super(`chat artifact cover exceeded ${tempoLimiteMs}ms`);
        this.name = 'CoverTimeoutError';
    }
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:512 — Promise.race não cancela; saída tardia é apagada.
async function withTimeout(work, tempoLimiteMs, onLateCleanupFailure) {
    let timer;
    let timedOut = false;
    const ownedWork = work.then(async (result) => {
        if (timedOut && result?.ok && typeof result.path === 'string' && result.path.length > 0) {
            await fs.promises.rm(result.path, { force: true }).catch(onLateCleanupFailure);
        }
        return result;
    });
    try {
        return await Promise.race([
            ownedWork,
            new Promise((_, reject) => {
                timer = setTimeout(() => {
                    timedOut = true;
                    reject(new CoverTimeoutError(tempoLimiteMs));
                }, tempoLimiteMs);
                timer.unref?.();
            }),
        ]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:548
function toProjectPath(relativePath) {
    return relativePath.split(path.sep).join('/').replace(/^\/+/, '');
}

// porta de apps/daemon/src/chat-artifacts/cover.ts:557
function resolveInsideProject(projectRoot, projectPath) {
    const cleaned = toProjectPath(projectPath);
    if (!cleaned) return null;
    const absolute = path.resolve(projectRoot, cleaned);
    const relative = path.relative(projectRoot, absolute);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`)) return null;
    if (path.isAbsolute(relative)) return null;
    return absolute;
}

function logCoverFailure(label, err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
        console.warn(`[chat-artifacts] cover failed for ${label}: ${message}`);
    } catch {
        // log é melhor esforço
    }
}
