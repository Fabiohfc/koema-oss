// Porta de apps/daemon/src/live-artifacts/{store,render,refresh}.ts.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { git as gitSeguro } from '../../git/git.mjs';
const ID = /^[a-z0-9][a-z0-9-]{1,63}$/;
const OD_ID = /^la-[a-z0-9]+(?:-[a-z0-9]+)*-[a-f0-9]{12}$/;
const STORAGE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const LIVE_REFRESH_RUNS = new Map();
const OWNED_FIELDS = new Set([
  'id', 'projectId', 'run', 'runId', 'createdAt', 'updatedAt', 'createdByRunId',
  'schemaVersion', 'refreshStatus', 'lastRefreshedAt',
]);
const atomic = (file, data) => {
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, data, { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
};

// porta de apps/daemon/src/live-artifacts/store.ts:675.
export async function createLiveArtifact(options) {
    const issues = [];
    const input = options?.input;
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        issues.push({ path: 'input', message: 'input must be an object' });
    }
    else {
        for (const key of Object.keys(input)) {
            if (OWNED_FIELDS.has(key)) {
                issues.push({ path: key, message: `${key} is daemon-owned and cannot be supplied` });
            }
        }
        if (typeof input.title !== 'string' || !input.title || input.title.length > 200)
            issues.push({ path: 'input.title', message: 'input.title must be a non-empty string of at most 200 characters' });
        if (input.slug !== undefined && typeof input.slug !== 'string')
            issues.push({ path: 'input.slug', message: 'input.slug must be a string' });
        if (input.pinned !== undefined && typeof input.pinned !== 'boolean')
            issues.push({ path: 'input.pinned', message: 'input.pinned must be a boolean' });
        if (input.status !== undefined && !['active', 'archived', 'error'].includes(input.status))
            issues.push({ path: 'input.status', message: 'input.status is not allowed' });
        if (!input.preview || typeof input.preview !== 'object' || Array.isArray(input.preview))
            issues.push({ path: 'input.preview', message: 'input.preview must be an object' });
        if (!input.document || typeof input.document !== 'object' || Array.isArray(input.document))
            issues.push({ path: 'input.document', message: 'input.document must be an object' });
    }
    if (issues.length) {
        const error = new Error('invalid live artifact input');
        error.name = 'LiveArtifactStoreValidationError';
        error.issues = issues;
        throw error;
    }

    const projectId = String(options.projectId ?? '');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(projectId))
        throw new Error('invalid project id');
    const projectsRoot = path.resolve(options.projectsRoot);
    const projectDir = path.join(projectsRoot, projectId);
    const slug = String(input.slug ?? input.title)
        .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '').slice(0, 128).replace(/-+$/g, '') || 'live-artifact';
    const suffix = crypto.randomBytes(6).toString('hex');
    const id = `la-${slug.slice(0, 111)}-${suffix}`;
    if (!OD_ID.test(id)) throw new Error('invalid live artifact id');
    const nowIso = (options.now ?? new Date()).toISOString();
    const rootDir = path.join(projectDir, '.live-artifacts');
    const artifactDir = path.join(rootDir, id);
    const tempDir = path.join(rootDir, `tmp-${crypto.randomBytes(12).toString('hex')}`);
    const data = input.document.dataJson ?? {};
    const artifact = {
        schemaVersion: 1,
        id,
        projectId,
        title: input.title,
        slug,
        status: input.status ?? 'active',
        pinned: input.pinned ?? false,
        preview: input.preview,
        refreshStatus: 'idle',
        createdAt: nowIso,
        updatedAt: nowIso,
        document: input.document,
    };
    if (input.sessionId !== undefined) artifact.sessionId = input.sessionId;
    if (options.createdByRunId !== undefined) artifact.createdByRunId = options.createdByRunId;
    if (input.document.format === 'html_template_v1') {
        artifact.document = { ...input.document, dataJson: data };
    }
    const paths = {
        projectDir,
        rootDir,
        artifactDir,
        artifactJsonPath: path.join(artifactDir, 'artifact.json'),
        templateHtmlPath: path.join(artifactDir, 'template.html'),
        generatedPreviewHtmlPath: path.join(artifactDir, 'index.html'),
        dataJsonPath: path.join(artifactDir, 'data.json'),
        provenanceJsonPath: path.join(artifactDir, 'provenance.json'),
        refreshesJsonlPath: path.join(artifactDir, 'refreshes.jsonl'),
        snapshotsDir: path.join(artifactDir, 'snapshots'),
    };
    const templateHtml = options.templateHtml ?? [
        '<!doctype html>',
        '<html lang="en">',
        '  <head>',
        '    <meta charset="utf-8" />',
        '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
        '    <title>{{data.title}}</title>',
        '  </head>',
        '  <body>',
        '    <main>',
        '      <h1>{{data.title}}</h1>',
        `      <p>${input.title}</p>`,
        '    </main>',
        '  </body>',
        '</html>',
        '',
    ].join('\n');
    const provenance = options.provenanceJson ?? {
        generatedAt: nowIso,
        generatedBy: 'agent',
        notes: 'Created through the live artifact registration service.',
        sources: [{ label: 'Agent-authored live artifact input', type: 'user_input' }],
    };
    // porta de apps/daemon/src/live-artifacts/render.ts:265.
    const previewHtml = input.document.format === 'html_template_v1'
        ? renderHtmlTemplateV1({ templateHtml, dataJson: data }).html
        : templateHtml;
    fs.mkdirSync(rootDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(tempDir, { recursive: false, mode: 0o700 });
    try {
        fs.mkdirSync(path.join(tempDir, 'snapshots'), { recursive: true, mode: 0o700 });
        fs.writeFileSync(path.join(tempDir, 'artifact.json'), `${JSON.stringify(artifact, null, 2)}\n`);
        fs.writeFileSync(path.join(tempDir, 'template.html'), templateHtml);
        fs.writeFileSync(path.join(tempDir, 'index.html'), previewHtml);
        fs.writeFileSync(path.join(tempDir, 'data.json'), `${JSON.stringify(data, null, 2)}\n`);
        fs.writeFileSync(path.join(tempDir, 'provenance.json'), `${JSON.stringify(provenance, null, 2)}\n`);
        fs.writeFileSync(path.join(tempDir, 'refreshes.jsonl'), '');
        fs.renameSync(tempDir, artifactDir);
    }
    catch (error) {
        fs.rmSync(tempDir, { recursive: true, force: true });
        throw error;
    }
    return { artifact, paths };
}

function validateLiveArtifactStorageId(artifactId) {
    if (typeof artifactId !== 'string' || !STORAGE_ID.test(artifactId)
        || artifactId === '.' || artifactId === '..') {
        throw new Error('invalid live artifact id');
    }
    return artifactId;
}

function liveArtifactProjectDir(options) {
    const projectId = options.projectId;
    if (typeof projectId !== 'string' || projectId.length < 1 || projectId.length > 128
        || /^\.+$/.test(projectId) || !/^[A-Za-z0-9._-]+$/.test(projectId)) {
        throw new Error('invalid project id');
    }
    return path.resolve(options.projectsRoot, projectId);
}

function liveArtifactPaths(options, artifactId) {
    const safeId = validateLiveArtifactStorageId(artifactId);
    const projectDir = liveArtifactProjectDir(options);
    const rootDir = path.join(projectDir, '.live-artifacts');
    const artifactDir = path.join(rootDir, safeId);
    return {
        projectDir,
        rootDir,
        artifactDir,
        artifactJsonPath: path.join(artifactDir, 'artifact.json'),
        templateHtmlPath: path.join(artifactDir, 'template.html'),
        generatedPreviewHtmlPath: path.join(artifactDir, 'index.html'),
        dataJsonPath: path.join(artifactDir, 'data.json'),
        provenanceJsonPath: path.join(artifactDir, 'provenance.json'),
        refreshesJsonlPath: path.join(artifactDir, 'refreshes.jsonl'),
        snapshotsDir: path.join(artifactDir, 'snapshots'),
    };
}

async function readPersistedLiveArtifact(paths) {
    let artifact;
    try {
        artifact = JSON.parse(await fs.promises.readFile(paths.artifactJsonPath, 'utf8'));
    }
    catch (error) {
        if (error instanceof SyntaxError) {
            error.name = 'LiveArtifactStoreValidationError';
            error.issues = [{ path: 'artifact.json', message: 'live artifact file contains invalid JSON' }];
        }
        throw error;
    }
    const issues = [];
    const issue = (field, message) => issues.push({ path: field, message });
    const stringField = (value, field, max = 1024) => {
        if (typeof value !== 'string') issue(field, `${field} must be a string`);
        else if (!value) issue(field, `${field} is required`);
        else if (value.length > max) issue(field, `${field} exceeds max length (${max})`);
        return typeof value === 'string' ? value : undefined;
    };
    if (!artifact || typeof artifact !== 'object' || Array.isArray(artifact)) {
        issue('liveArtifact', 'liveArtifact must be an object');
    }
    else {
        if (artifact.schemaVersion !== 1) {
            issue('liveArtifact.schemaVersion', 'liveArtifact.schemaVersion must be 1');
        }
        for (const [field, max] of [
            ['id', 128], ['projectId', 128], ['title', 200], ['slug', 128],
        ]) stringField(artifact[field], `liveArtifact.${field}`, max);
        for (const field of ['sessionId', 'createdByRunId']) {
            if (artifact[field] !== undefined) {
                stringField(artifact[field], `liveArtifact.${field}`, 128);
            }
        }
        if (!['active', 'archived', 'error'].includes(artifact.status)) {
            issue('liveArtifact.status', 'liveArtifact.status is not allowed');
        }
        if (typeof artifact.pinned !== 'boolean') {
            issue('liveArtifact.pinned', 'liveArtifact.pinned must be a boolean');
        }
        if (!['never', 'idle', 'running', 'succeeded', 'failed']
            .includes(artifact.refreshStatus)) {
            issue('liveArtifact.refreshStatus', 'liveArtifact.refreshStatus is not allowed');
        }
        for (const field of ['createdAt', 'updatedAt', 'lastRefreshedAt']) {
            if (artifact[field] === undefined && field === 'lastRefreshedAt') continue;
            const value = stringField(artifact[field], `liveArtifact.${field}`);
            if (value && (!Number.isFinite(Date.parse(value))
                || new Date(Date.parse(value)).toISOString() !== value)) {
                issue(`liveArtifact.${field}`, `liveArtifact.${field} must be an ISO-8601 timestamp`);
            }
        }
        const preview = artifact.preview;
        if (!preview || typeof preview !== 'object' || Array.isArray(preview)) {
            issue('liveArtifact.preview', 'liveArtifact.preview must be an object');
        }
        else {
            if (!['html', 'jsx', 'markdown'].includes(preview.type)) {
                issue('liveArtifact.preview.type', 'liveArtifact.preview.type is not allowed');
            }
            stringField(preview.entry, 'liveArtifact.preview.entry', 260);
        }
        const document = artifact.document;
        if (!document || typeof document !== 'object' || Array.isArray(document)) {
            issue('liveArtifact.document', 'liveArtifact.document must be an object');
        }
        else {
            const expectedPaths = {
                format: 'html_template_v1',
                templatePath: 'template.html',
                generatedPreviewPath: 'index.html',
                dataPath: 'data.json',
            };
            for (const [field, expected] of Object.entries(expectedPaths)) {
                if (document[field] !== expected) {
                    issue(`liveArtifact.document.${field}`,
                        `liveArtifact.document.${field} must be ${expected}`);
                }
            }
            if (!document.dataJson || typeof document.dataJson !== 'object'
                || Array.isArray(document.dataJson)) {
                issue('liveArtifact.document.dataJson',
                    'liveArtifact.document.dataJson must be a JSON object');
            }
        }
    }
    if (issues.length) {
        const error = new Error('invalid persisted live artifact');
        error.name = 'LiveArtifactStoreValidationError';
        error.issues = issues;
        throw error;
    }
    return artifact;
}

function assertArtifactMatchesStorage(artifact, projectId, artifactId) {
    if (artifact.id !== artifactId) {
        const error = new Error('live artifact id does not match storage directory');
        error.name = 'LiveArtifactStoreValidationError';
        error.issues = [{ path: 'id', message: error.message }];
        throw error;
    }
    if (artifact.projectId !== projectId) {
        const error = new Error('live artifact projectId does not match requested project');
        error.name = 'LiveArtifactStoreValidationError';
        error.issues = [{ path: 'projectId', message: error.message }];
        throw error;
    }
}

async function readLiveArtifactWithDataJsonCache(paths) {
    const artifact = await readPersistedLiveArtifact(paths);
    if (artifact.document?.format !== 'html_template_v1') return artifact;
    let dataJson;
    try {
        dataJson = JSON.parse(await fs.promises.readFile(paths.dataJsonPath, 'utf8'));
    }
    catch (error) {
        if (error instanceof SyntaxError) {
            error.name = 'LiveArtifactStoreValidationError';
            error.issues = [{ path: 'data.json', message: 'live artifact data file contains invalid JSON' }];
        }
        throw error;
    }
    if (!dataJson || typeof dataJson !== 'object' || Array.isArray(dataJson)) {
        const error = new Error('live artifact data must be an object');
        error.name = 'LiveArtifactStoreValidationError';
        error.issues = [{ path: 'data.json', message: error.message }];
        throw error;
    }
    return { ...artifact, document: { ...artifact.document, dataJson } };
}

// porta de apps/daemon/src/live-artifacts/store.ts:1186.
export async function regenerateLiveArtifactPreview(options) {
    const artifactId = validateLiveArtifactStorageId(options.artifactId);
    const paths = liveArtifactPaths(options, artifactId);
    const artifact = await readLiveArtifactWithDataJsonCache(paths);
    assertArtifactMatchesStorage(artifact, options.projectId, artifactId);
    const templateHtml = await fs.promises.readFile(paths.templateHtmlPath, 'utf8');
    const html = artifact.document?.format === 'html_template_v1'
        ? renderHtmlTemplateV1(templateHtml, artifact.document.dataJson).html
        : templateHtml;
    await fs.promises.writeFile(paths.generatedPreviewHtmlPath, html, 'utf8');
    return { artifact, paths, html };
}

// porta de apps/daemon/src/live-artifacts/store.ts:754.
export async function getLiveArtifact(options) {
    const paths = liveArtifactPaths(options, options.artifactId);
    const artifact = await readLiveArtifactWithDataJsonCache(paths);
    assertArtifactMatchesStorage(artifact, options.projectId, options.artifactId);
    return { artifact, paths };
}

// porta de apps/daemon/src/live-artifacts/store.ts:724.
export async function listLiveArtifacts(options) {
    const rootDir = path.join(liveArtifactProjectDir(options), '.live-artifacts');
    let entries;
    try {
        entries = await fs.promises.readdir(rootDir, { withFileTypes: true });
    }
    catch (error) {
        if (error?.code === 'ENOENT') return [];
        throw error;
    }
    const summaries = [];
    for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('tmp-')) continue;
        const paths = liveArtifactPaths(options, entry.name);
        const artifact = await readPersistedLiveArtifact(paths);
        assertArtifactMatchesStorage(artifact, options.projectId, entry.name);
        const { document, ...summary } = artifact;
        summaries.push({ ...summary, hasDocument: document !== undefined });
    }
    summaries.sort((a, b) => {
        const updatedDelta = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
        if (updatedDelta !== 0) return updatedDelta;
        return a.id.localeCompare(b.id);
    });
    return summaries;
}

const TEMPLATE_INTERPOLATION = /{{\s*([^{}]+?)\s*}}/g;
const RAW_TEMPLATE_INTERPOLATION = /{{{[^{}]*}}}|{{\s*&[^{}]*}}/;
const TEMPLATE_PATH = /^(?:data|[A-Za-z_][A-Za-z0-9_]*)(?:\.(?:[A-Za-z_][A-Za-z0-9_-]*|\d+))*$/;
const REPEAT_DIRECTIVE = /\s*\bdata-od-repeat\s*=\s*"([^"]*)"/i;
const REPEAT_DIRECTIVE_SPEC = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(data(?:\.(?:[A-Za-z_][A-Za-z0-9_-]*|\d+))*)\s*$/;
const EXECUTABLE_TEMPLATE_PATTERNS = [
    [/<\s*script\b/i, 'script elements are not supported in live artifact previews'],
    [/<\s*iframe\b/i, 'iframe elements are not supported in live artifact previews'],
    [/\bsrcdoc\s*=/i, 'srcdoc attributes are not supported in live artifact previews'],
    [/\son[a-z][a-z0-9_-]*\s*=/i, 'event handler attributes are not supported in live artifact previews'],
    [/(?:href|src|action|formaction)\s*=\s*['"]?\s*javascript\s*:/i,
        'javascript: URLs are not supported in live artifact previews'],
    [/\bdata-od-(?:html|raw|bind-html)\b/i, 'raw HTML insertion directives are not supported'],
];

export function validateHtmlTemplateV1Security(template) {
    for (const [pattern, message] of EXECUTABLE_TEMPLATE_PATTERNS) {
        if (pattern.test(template)) throw new Error(message);
    }
}

export function escapeHtmlTemplateValue(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function walkTemplatePath(root, segments, rawPath) {
    let current = root;
    for (const segment of segments) {
        if (current === null || current === undefined) return '';
        if (Array.isArray(current)) {
            if (!/^\d+$/.test(segment)) {
                throw new Error(`invalid array segment in template binding path: ${rawPath}`);
            }
            current = current[Number(segment)];
            continue;
        }
        if (typeof current !== 'object') return '';
        current = current[segment];
    }
    return current ?? '';
}

function readTemplatePath(data, rawPath) {
    const segments = rawPath.split('.');
    if (segments.shift() !== 'data') {
        throw new Error(`unsupported template binding path: ${rawPath}`);
    }
    return walkTemplatePath(data, segments, rawPath);
}

function scalarTemplateValue(value, binding) {
    if (Array.isArray(value) || (value !== null && typeof value === 'object')) {
        throw new Error(`template binding must resolve to a scalar: ${binding}`);
    }
    return escapeHtmlTemplateValue(value);
}

function rootTemplateResolver(data) {
    return (binding) => {
        if (!TEMPLATE_PATH.test(binding) || !binding.startsWith('data')) {
            throw new Error(`invalid template binding path: ${binding}`);
        }
        return scalarTemplateValue(readTemplatePath(data, binding), binding);
    };
}

function childTemplateResolver(parent, variable, item) {
    return (binding) => {
        if (!TEMPLATE_PATH.test(binding)) {
            throw new Error(`invalid template binding path: ${binding}`);
        }
        const segments = binding.split('.');
        if (segments[0] !== variable) return parent(binding);
        return scalarTemplateValue(walkTemplatePath(item, segments.slice(1), binding), binding);
    };
}

function interpolateTemplateScalars(fragment, resolve) {
    return fragment.replace(TEMPLATE_INTERPOLATION, (_match, binding) => resolve(binding.trim()));
}

function findTemplateTagEnd(html, start) {
    let quote = null;
    for (let index = start; index < html.length; index += 1) {
        const character = html[index];
        if (quote) {
            if (character === quote) quote = null;
            continue;
        }
        if (character === '"' || character === "'") quote = character;
        else if (character === '>') return index;
    }
    throw new Error('unterminated tag in live artifact template');
}

function templateCommentAt(html, index) {
    const start = html.lastIndexOf('<!--', index);
    if (start === -1) return null;
    const end = html.indexOf('-->', start);
    if (end !== -1 && end < index) return null;
    return { resumeAt: end === -1 ? html.length : end + 3 };
}

function findTemplateElementEnd(html, tagName, openTagEnd) {
    const expression = new RegExp(`<(/?)${tagName}(?=[\\s/>])`, 'gi');
    expression.lastIndex = openTagEnd;
    let depth = 1;
    let match;
    while ((match = expression.exec(html))) {
        const comment = templateCommentAt(html, match.index);
        if (comment) {
            expression.lastIndex = comment.resumeAt;
            continue;
        }
        const tagEnd = findTemplateTagEnd(html, match.index);
        if (match[1] === '/') {
            depth -= 1;
            if (depth === 0) return tagEnd + 1;
        }
        else if (html[tagEnd - 1] !== '/') depth += 1;
        expression.lastIndex = tagEnd + 1;
    }
    throw new Error(`unbalanced data-od-repeat element <${tagName}>`);
}

function findTemplateRepeatDirective(html, from = 0) {
    let cursor = from;
    while (cursor < html.length) {
        const match = REPEAT_DIRECTIVE.exec(html.slice(cursor));
        if (!match) return null;
        const directiveIndex = cursor + match.index;
        const matchEnd = directiveIndex + match[0].length;
        const openTagStart = html.lastIndexOf('<', directiveIndex);
        const nameMatch = openTagStart >= 0
            ? /^<([A-Za-z][A-Za-z0-9_-]*)/.exec(html.slice(openTagStart))
            : null;
        const tagName = nameMatch?.[1];
        const inComment = templateCommentAt(html, directiveIndex) !== null;
        const inQuotedValue = tagName !== undefined && (() => {
            let quote = null;
            for (let index = openTagStart; index < directiveIndex; index += 1) {
                const character = html[index];
                if (quote) {
                    if (character === quote) quote = null;
                }
                else if (character === '"' || character === "'") quote = character;
            }
            return quote !== null;
        })();
        if (tagName && !inComment && !inQuotedValue
            && !html.slice(openTagStart, directiveIndex).includes('>')) {
            return { openTagStart, tagName, spec: match[1] ?? '', matchEnd };
        }
        cursor = matchEnd;
    }
    return null;
}

function renderTemplateFragment(html, resolve, readArray) {
    let output = '';
    let cursor = 0;
    while (cursor < html.length) {
        const directive = findTemplateRepeatDirective(html, cursor);
        if (!directive) {
            output += interpolateTemplateScalars(html.slice(cursor), resolve);
            break;
        }
        const { openTagStart, tagName } = directive;
        const spec = REPEAT_DIRECTIVE_SPEC.exec(directive.spec);
        if (!spec?.[1] || !spec[2]) {
            throw new Error(`invalid data-od-repeat directive: "${directive.spec}" (expected "item in data.path")`);
        }
        const variable = spec[1];
        const arrayPath = spec[2];
        const openTagEnd = findTemplateTagEnd(html, openTagStart);
        const selfClosed = html[openTagEnd - 1] === '/';
        const elementEnd = selfClosed
            ? openTagEnd + 1
            : findTemplateElementEnd(html, tagName, openTagEnd + 1);
        const itemTemplate = html.slice(openTagStart, elementEnd).replace(REPEAT_DIRECTIVE, '');
        if (findTemplateRepeatDirective(itemTemplate)) {
            throw new Error('nested data-od-repeat is not supported');
        }
        output += interpolateTemplateScalars(html.slice(cursor, openTagStart), resolve);
        for (const item of readArray(arrayPath)) {
            output += renderTemplateFragment(
                itemTemplate,
                childTemplateResolver(resolve, variable, item),
                readArray,
            );
        }
        cursor = elementEnd;
    }
    return output;
}

// porta de apps/daemon/src/live-artifacts/render.ts:265.
export function renderHtmlTemplateV1(template, data) {
    if (arguments.length === 1 && template && typeof template === 'object') {
        data = template.dataJson;
        template = template.templateHtml;
    }
    if (typeof template !== 'string') throw new Error('template inválido');
    validateHtmlTemplateV1Security(template);
    if (RAW_TEMPLATE_INTERPOLATION.test(template)) {
        throw new Error('raw template interpolation is not supported');
    }
    const resolve = rootTemplateResolver(data);
    const readArray = (arrayPath) => {
        const value = readTemplatePath(data, arrayPath);
        if (!Array.isArray(value)) {
            throw new Error(`data-od-repeat source is not an array: ${arrayPath}`);
        }
        return value;
    };
    return { html: renderTemplateFragment(template, resolve, readArray) };
}
// Porta de apps/daemon/src/live-artifacts/refresh.ts:267-449.
const SAFE_MAPPING_SEGMENT = /^[A-Za-z_][A-Za-z0-9_-]*$|^(?:0|[1-9][0-9]*)$/;
const UNSAFE_MAPPING_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);

function parseOutputMappingPath(value, field) {
    const normalized = value.startsWith('$.') ? value.slice(2) : value;
    if (!normalized || normalized.startsWith('.') || normalized.endsWith('.') || normalized.includes('..')) {
        throw new Error(`${field} must be a dot-separated JSON path`);
    }
    const segments = normalized.split('.');
    for (const segment of segments) {
        if (!SAFE_MAPPING_SEGMENT.test(segment) || UNSAFE_MAPPING_SEGMENTS.has(segment)) {
            throw new Error(`${field} contains unsupported JSON path segment: ${segment}`);
        }
    }
    return segments;
}

function readMappedOutputValue(root, pathValue) {
    let current = root;
    for (const segment of parseOutputMappingPath(pathValue, 'outputMapping.dataPaths.from')) {
        if (Array.isArray(current)) {
            const index = Number(segment);
            if (!Number.isSafeInteger(index) || index < 0) {
                throw new Error(`outputMapping.dataPaths.from array segment is invalid: ${segment}`);
            }
            current = current[index];
        }
        else if (current && typeof current === 'object') current = current[segment];
        else return undefined;
        if (current === undefined) return undefined;
    }
    return current;
}

function mappingContainer(nextSegment) {
    return /^(?:0|[1-9][0-9]*)$/.test(nextSegment) ? [] : {};
}

function writeMappedOutputValue(root, pathValue, value) {
    const segments = parseOutputMappingPath(pathValue, 'outputMapping.dataPaths.to');
    let current = root;
    for (let index = 0; index < segments.length; index += 1) {
        const segment = segments[index];
        const isLast = index === segments.length - 1;
        if (Array.isArray(current)) {
            const arrayIndex = Number(segment);
            if (!Number.isSafeInteger(arrayIndex) || arrayIndex < 0) {
                throw new Error('outputMapping.dataPaths.to array segments must be non-negative integers');
            }
            if (isLast) {
                current[arrayIndex] = value;
                return;
            }
            if (!current[arrayIndex] || typeof current[arrayIndex] !== 'object') {
                current[arrayIndex] = mappingContainer(segments[index + 1]);
            }
            current = current[arrayIndex];
            continue;
        }
        if (isLast) {
            current[segment] = value;
            return;
        }
        if (!current[segment] || typeof current[segment] !== 'object') {
            current[segment] = mappingContainer(segments[index + 1]);
        }
        current = current[segment];
    }
}

function applyOutputDataPaths(output, dataPaths) {
    if (dataPaths === undefined || dataPaths.length === 0) return output;
    const mapped = {};
    for (const dataPath of dataPaths) {
        const value = readMappedOutputValue(output, dataPath.from);
        if (value !== undefined) writeMappedOutputValue(mapped, dataPath.to, value);
    }
    return mapped;
}

function isMappingObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function outputRows(value) {
    if (Array.isArray(value)) return value.filter(isMappingObject).slice(0, 500);
    if (!isMappingObject(value)) return undefined;
    for (const key of ['rows', 'items', 'matches', 'results', 'data']) {
        if (Array.isArray(value[key])) return value[key].filter(isMappingObject).slice(0, 500);
    }
    for (const child of Object.values(value)) {
        const nested = outputRows(child);
        if (nested !== undefined) return nested;
    }
    return undefined;
}

function primitiveOutput(value) {
    return value === null || typeof value !== 'object';
}

function humanizeOutputKey(key) {
    const spaced = key.replace(/[_-]+/g, ' ')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim();
    return spaced ? spaced.replace(/^./, (char) => char.toUpperCase()) : key;
}

function compactMappedOutput(value) {
    const rows = outputRows(value) ?? [value];
    const keys = [];
    for (const row of rows) {
        for (const [key, child] of Object.entries(row)) {
            if (keys.length >= 20) break;
            if (!keys.includes(key) && primitiveOutput(child)) keys.push(key);
        }
    }
    const compactRows = rows.slice(0, 100).map((row) => Object.fromEntries(
        keys.map((key) => [key, primitiveOutput(row[key] ?? null) ? (row[key] ?? null) : JSON.stringify(row[key])]),
    ));
    return {
        columns: keys.map((key) => ({ key, label: humanizeOutputKey(key) })),
        rows: compactRows,
        count: rows.length,
        truncated: rows.length > compactRows.length,
    };
}

function findMappedMetricValue(value) {
    if (primitiveOutput(value) && typeof value !== 'boolean' && value !== null) return value;
    if (Array.isArray(value)) return value.length;
    if (!isMappingObject(value)) return undefined;
    for (const key of ['value', 'count', 'total', 'score', 'amount']) {
        const child = value[key];
        if ((typeof child === 'number' || typeof child === 'string') && child !== '') return child;
    }
    for (const child of Object.values(value)) {
        const found = findMappedMetricValue(child);
        if (found !== undefined) return found;
    }
    return undefined;
}

function optionalOutputString(value) {
    return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

function metricSummaryOutput(value) {
    const entries = Object.entries(value);
    if (entries.length === 1 && isMappingObject(entries[0][1])) {
        return metricSummaryOutput(entries[0][1]);
    }
    const metricValue = findMappedMetricValue(value) ?? '';
    const unit = optionalOutputString(value.unit);
    const delta = optionalOutputString(value.delta);
    return {
        label: optionalOutputString(value.label) ?? optionalOutputString(value.name)
            ?? optionalOutputString(value.title) ?? 'Metric',
        value: typeof metricValue === 'number' || typeof metricValue === 'string'
            ? metricValue : String(metricValue),
        ...(unit === undefined ? {} : { unit }),
        ...(delta === undefined ? {} : { delta }),
        source: value,
    };
}

const FORBIDDEN_OUTPUT_KEYS = new Set([
    'raw', 'rawresponse', 'payload', 'body', 'headers', 'cookie',
    'authorization', 'token', 'secret', 'credential', 'password',
]);

function validateMappedOutputValue(value, field, depth = 1) {
    if (value === null || typeof value === 'boolean') return;
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw new Error(`${field} must be a finite number`);
        return;
    }
    if (typeof value === 'string') {
        if (value.length > 16 * 1024) {
            throw new Error(`${field} exceeds max string length (16384)`);
        }
        return;
    }
    if (Array.isArray(value)) {
        if (depth > 8) throw new Error(`${field} exceeds max JSON depth (8)`);
        if (value.length > 500) throw new Error(`${field} exceeds max array length (500)`);
        value.forEach((item, index) => {
            validateMappedOutputValue(item, `${field}.${index}`, depth + 1);
        });
        return;
    }
    if (!value || typeof value !== 'object'
        || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
        throw new Error(`${field} must be JSON-serializable`);
    }
    if (depth > 8) throw new Error(`${field} exceeds max JSON depth (8)`);
    const entries = Object.entries(value);
    if (entries.length > 100) throw new Error(`${field} exceeds max object keys (100)`);
    for (const [key, child] of entries) {
        if (FORBIDDEN_OUTPUT_KEYS.has(key.toLowerCase())) {
            throw new Error(`${field}.${key} uses a forbidden key`);
        }
        validateMappedOutputValue(child, `${field}.${key}`, depth + 1);
    }
}

function boundedMappedOutput(value) {
    validateMappedOutputValue(value, 'localRefreshOutput');
    const json = JSON.stringify(value);
    if (Buffer.byteLength(json, 'utf8') > 256 * 1024) {
        throw new Error('localRefreshOutput exceeds max serialized size (262144 bytes)');
    }
    return JSON.parse(json);
}

export function applyLiveArtifactOutputMapping({ source, output }) {
    const mapping = source.outputMapping;
    const selected = applyOutputDataPaths(output, mapping?.dataPaths);
    if (mapping?.dataPaths?.length && Object.keys(selected).length === 0) return {};
    const transform = mapping?.transform ?? 'identity';
    const transformed = transform === 'identity'
        ? selected
        : transform === 'compact_table'
            ? compactMappedOutput(selected)
            : metricSummaryOutput(selected);
    return boundedMappedOutput(transformed);
}
const LOCAL_REFRESH_TOOLS = new Set([
    'project_files.search',
    'project_files.read_json',
    'git.summary',
    'public_github_repository_metric',
]);
const RESERVED_REFRESH_PATHS = new Set(['.live-artifacts', '.versions']);

function validateLocalRefreshPath(raw) {
    if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0')) {
        throw new Error('invalid file name');
    }
    const normalized = raw.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
        throw new Error('invalid file name');
    }
    const parts = normalized.split('/').filter(Boolean);
    if (!parts.length || parts.some((part) => part === '.' || part === '..')) {
        throw new Error('invalid file name');
    }
    if (parts.some((part) => RESERVED_REFRESH_PATHS.has(part))) {
        throw new Error('reserved project path');
    }
    return parts.join('/');
}

function refreshProjectDir(options) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(String(options.projectId ?? ''))) {
        throw new Error('invalid project id');
    }
    return path.resolve(options.projectsRoot, String(options.projectId));
}

function boundedRefreshOutput(value) {
    const json = JSON.stringify(value);
    if (Buffer.byteLength(json, 'utf8') > 256 * 1024) {
        throw new Error('local refresh output exceeds 256KB');
    }
    return JSON.parse(json);
}

async function listLocalRefreshFiles(root, relative = '') {
    let entries;
    try {
        entries = await fs.promises.readdir(path.join(root, relative), {
            withFileTypes: true,
        });
    }
    catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
    }
    const files = [];
    for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const rel = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
            files.push(...await listLocalRefreshFiles(root, rel));
        }
        else if (entry.isFile() && !entry.name.endsWith('.artifact.json')) {
            const full = path.join(root, rel);
            const stat = await fs.promises.stat(full);
            files.push({
                name: rel,
                path: rel,
                type: 'file',
                size: stat.size,
                mtime: stat.mtimeMs,
                kind: refreshFileKind(rel),
                mime: REFRESH_FILE_MIME[path.extname(rel).toLowerCase()]
                    ?? 'application/octet-stream',
            });
        }
    }
    return files.sort((a, b) => b.mtime - a.mtime);
}

const REFRESH_FILE_MIME = {
    '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.bin': 'application/octet-stream',
};

function refreshFileKind(name) {
    const ext = path.extname(name).toLowerCase();
    if (['.html', '.htm'].includes(ext)) return 'html';
    if (['.md', '.txt'].includes(ext)) return 'text';
    if (['.js', '.mjs', '.cjs', '.ts', '.tsx', '.json', '.css', '.py'].includes(ext)) return 'code';
    if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif'].includes(ext)) return 'image';
    if (ext === '.pdf') return 'pdf';
    return 'binary';
}

async function executeProjectFilesSearch(options) {
    const input = options.source.input ?? {};
    if (input.query !== undefined && typeof input.query !== 'string') {
        throw new Error('input.query must be a string');
    }
    if (input.maxResults !== undefined
        && (!Number.isSafeInteger(input.maxResults) || input.maxResults < 1)) {
        throw new Error('input.maxResults must be a positive integer');
    }
    const query = input.query?.trim() ?? '';
    const maxResults = Math.min(input.maxResults ?? 25, 100);
    const files = await listLocalRefreshFiles(refreshProjectDir(options));
    const matches = [];
    for (const file of files) {
        if (options.signal?.aborted) throw options.signal.reason;
        if (matches.length >= maxResults) break;
        const queryLower = query.toLowerCase();
        let matched = !query || file.path.toLowerCase().includes(queryLower)
            || file.name.toLowerCase().includes(queryLower);
        let preview;
        if (!matched && file.size <= 128 * 1024
            && (file.kind === 'code' || file.kind === 'text' || file.kind === 'html'
                || file.mime?.startsWith('text/') || file.name.endsWith('.json'))) {
            try {
                const text = await fs.promises.readFile(
                    path.join(refreshProjectDir(options), file.path),
                    'utf8',
                );
                matched = text.toLowerCase().includes(queryLower);
                if (matched) {
                    const compact = text.replace(/\s+/g, ' ').trim();
                    if (compact.length > 240) {
                        const matchAt = compact.toLowerCase().indexOf(queryLower);
                        const start = query && matchAt >= 0 ? Math.max(0, matchAt - 80) : 0;
                        preview = `${start > 0 ? '…' : ''}${compact.slice(start, start + 240)}…`;
                    }
                    else preview = compact;
                }
            }
            catch {
                matched = false;
            }
        }
        if (matched) matches.push({
            path: file.path,
            name: file.name,
            size: file.size,
            mtime: file.mtime,
            kind: file.kind ?? 'file',
            mime: file.mime ?? 'application/octet-stream',
            ...(preview !== undefined ? { preview } : {}),
        });
    }
    return boundedRefreshOutput({
        toolName: 'project_files.search',
        query,
        count: matches.length,
        truncated: files.length > matches.length && matches.length >= maxResults,
        matches,
    });
}

async function executeProjectFilesReadJson(options) {
    const input = options.source.input ?? {};
    const raw = input.path ?? input.file ?? input.name;
    if (raw === undefined) throw new Error('project_files.read_json requires input.path');
    const filePath = validateLocalRefreshPath(raw);
    if (!filePath.endsWith('.json')) {
        throw new Error('project_files.read_json only supports .json files');
    }
    const root = refreshProjectDir(options);
    const target = path.resolve(root, filePath);
    const [rootReal, linkStat] = await Promise.all([
        fs.promises.realpath(root),
        fs.promises.lstat(target),
    ]);
    if (linkStat.isSymbolicLink()) {
        throw new Error('project_files.read_json does not follow symlinks');
    }
    const targetReal = await fs.promises.realpath(target);
    if (!targetReal.startsWith(`${rootReal}${path.sep}`) && targetReal !== rootReal) {
        throw new Error('project_files.read_json path escapes project dir');
    }
    const stat = await fs.promises.stat(targetReal);
    if (!stat.isFile()) throw new Error('project_files.read_json path must be a file');
    if (stat.size > 256 * 1024) {
        throw new Error('project_files.read_json file exceeds 256KB');
    }
    if (options.signal?.aborted) throw options.signal.reason;
    let json;
    try {
        json = JSON.parse(await fs.promises.readFile(targetReal, 'utf8'));
    }
    catch {
        throw new Error(`project_files.read_json could not parse JSON at ${filePath}`);
    }
    return boundedRefreshOutput({
        toolName: 'project_files.read_json',
        path: filePath,
        size: stat.size,
        json,
    });
}

async function runLocalGit(projectPath, args, signal) {
    try {
        const result = await gitSeguro(projectPath, args, {
            timeout: 10_000,
            vigiar: signal ? () => !signal.aborted : null,
            somenteLocal: true,
        });
        if (result.code === 128) return '';
        if (result.code !== 0) throw new Error(result.err?.trim() || 'git command failed');
        return result.out;
    }
    catch (error) {
        throw new Error(error.stderr?.toString().trim() || error.message || 'git command failed');
    }
}

async function executeGitSummary(options) {
    const input = options.source.input ?? {};
    if (input.maxCommits !== undefined
        && (!Number.isSafeInteger(input.maxCommits) || input.maxCommits < 1)) {
        throw new Error('input.maxCommits must be a positive integer');
    }
    const maxCommits = Math.min(input.maxCommits ?? 10, 50);
    const dir = refreshProjectDir(options);
    const isRepository = (await runLocalGit(
        dir,
        ['rev-parse', '--is-inside-work-tree'],
        options.signal,
    )).trim() === 'true';
    if (!isRepository) {
        return boundedRefreshOutput({
            toolName: 'git.summary',
            isRepository: false,
            branch: '',
            status: [],
            recentCommits: [],
            diffStat: [],
        });
    }
    const [branch, status, recentCommits, diffStat] = await Promise.all([
        runLocalGit(dir, ['branch', '--show-current'], options.signal),
        runLocalGit(dir, ['status', '--short'], options.signal),
        runLocalGit(dir, [
            'log', `--max-count=${maxCommits}`, '--pretty=format:%h %s',
        ], options.signal),
        runLocalGit(dir, ['diff', '--stat', '--', '.'], options.signal),
    ]);
    const lines = (value) => value.split('\n')
        .map((line) => line.trimEnd()).filter(Boolean).slice(0, 100);
    return boundedRefreshOutput({
        toolName: 'git.summary',
        isRepository: true,
        branch: branch.trim(),
        status: lines(status),
        recentCommits: lines(recentCommits),
        diffStat: lines(diffStat),
    });
}

function githubRepositoryUrl(input) {
    if (input.url === undefined) {
        throw new Error('public_github_repository_metric requires input.url');
    }
    let url;
    try {
        url = new URL(input.url);
    }
    catch {
        throw new Error('public_github_repository_metric input.url must be a valid URL');
    }
    if (url.protocol !== 'https:' || url.hostname !== 'api.github.com') {
        throw new Error('public_github_repository_metric only supports https://api.github.com repository URLs');
    }
    if (!/^\/repos\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(url.pathname)) {
        throw new Error('public_github_repository_metric only supports /repos/{owner}/{repo} URLs');
    }
    url.search = '';
    url.hash = '';
    url.username = '';
    url.password = '';
    return url;
}

// porta de apps/daemon/src/live-artifacts/refresh.ts:706.
export async function executeLocalDaemonRefreshSource(options, legacyOptions = {}) {
    if (!options?.source && options?.command !== undefined) {
        const allowedCommands = legacyOptions.allowedCommands ?? {};
        const args = legacyOptions.args ?? [];
        if (!Object.hasOwn(allowedCommands, options.command)) {
            throw new Error('comando local fora da allowlist');
        }
        const entry = allowedCommands[options.command];
        if (typeof entry !== 'function') throw new Error('executor não configurado');
        if (args.some((value) => typeof value !== 'string' || value.length > 500)) {
            throw new Error('argumento inválido');
        }
        const output = await entry(args);
        const dataPaths = Object.entries(options.mapping ?? {}).map(([to, from]) => ({
            from: typeof from === 'string' ? from : from?.from,
            to,
        }));
        return applyLiveArtifactOutputMapping({
            source: { outputMapping: { dataPaths } },
            output,
        });
    }
    if (options.source.type === 'local_file') {
        const toolName = options.source.toolName ?? 'project_files.read_json';
        if (toolName !== 'project_files.read_json') {
            throw new Error(`unsupported local_file refresh tool: ${toolName}`);
        }
        return executeProjectFilesReadJson({
            ...options,
            source: { ...options.source, type: 'daemon_tool', toolName },
        });
    }
    if (options.source.type !== 'daemon_tool') {
        throw new Error('local daemon refresh sources require source.type daemon_tool or local_file');
    }
    if (!LOCAL_REFRESH_TOOLS.has(options.source.toolName)) {
        throw new Error(`unsupported local daemon refresh tool: ${options.source.toolName ?? '<missing>'}`);
    }
    switch (options.source.toolName) {
        case 'project_files.search':
            return executeProjectFilesSearch(options);
        case 'project_files.read_json':
            return executeProjectFilesReadJson(options);
        case 'git.summary':
            return executeGitSummary(options);
        case 'public_github_repository_metric': {
            const input = options.source.input ?? {};
            const url = githubRepositoryUrl(input);
            const fields = input.fields ?? [
                'stargazers_count', 'full_name', 'html_url', 'updated_at',
            ];
            if (!Array.isArray(fields) || fields.some((field) => typeof field !== 'string')) {
                throw new Error('input.fields must be an array of strings');
            }
            const response = await fetch(url, {
                headers: {
                    Accept: 'application/vnd.github+json',
                    'User-Agent': 'open-design-live-artifact-refresh',
                },
                ...(options.signal ? { signal: options.signal } : {}),
            });
            if (!response.ok) {
                throw new Error(`public_github_repository_metric request failed with ${response.status}`);
            }
            const parsed = await response.json();
            const output = { toolName: 'public_github_repository_metric' };
            for (const field of fields.slice(0, 20)) {
                const value = parsed[field];
                if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
                    output[field] = value;
                }
            }
            return boundedRefreshOutput(output);
        }
    }
}

// Porta de apps/daemon/src/live-artifacts/store.ts:925.
export async function commitLiveArtifactRefreshCandidate(options) {
    const paths = liveArtifactPaths(options, options.artifactId);
    const artifact = await readPersistedLiveArtifact(paths);
    assertArtifactMatchesStorage(artifact, options.projectId, options.artifactId);
    const statePath = path.join(paths.artifactDir, 'refresh-state.json');
    const rawState = fs.existsSync(statePath)
        ? JSON.parse(await fs.promises.readFile(statePath, 'utf8'))
        : { schemaVersion: 1, projectId: options.projectId,
            artifactId: options.artifactId, nextRefreshOrdinal: 1 };
    const stateIssues = [];
    if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
        stateIssues.push({ path: 'refresh-state.json',
            message: 'live artifact refresh state must be an object' });
    }
    else {
        if (rawState.schemaVersion !== 1) stateIssues.push({
            path: 'refresh-state.json.schemaVersion',
            message: 'live artifact refresh state schemaVersion must be 1',
        });
        if (rawState.projectId !== options.projectId) stateIssues.push({
            path: 'refresh-state.json.projectId',
            message: 'live artifact refresh state projectId does not match requested project',
        });
        if (rawState.artifactId !== options.artifactId) stateIssues.push({
            path: 'refresh-state.json.artifactId',
            message: 'live artifact refresh state artifactId does not match storage directory',
        });
        if (!Number.isSafeInteger(rawState.nextRefreshOrdinal)
            || rawState.nextRefreshOrdinal < 1) stateIssues.push({
            path: 'refresh-state.json.nextRefreshOrdinal',
            message: 'live artifact refresh state nextRefreshOrdinal must be a positive safe integer',
        });
        if (rawState.lastCommittedRefreshId !== undefined
            && typeof rawState.lastCommittedRefreshId !== 'string') stateIssues.push({
            path: 'refresh-state.json.lastCommittedRefreshId',
            message: 'live artifact refresh state lastCommittedRefreshId must be a string',
        });
        if (rawState.lastCommittedRefreshOrdinal !== undefined
            && (!Number.isSafeInteger(rawState.lastCommittedRefreshOrdinal)
                || rawState.lastCommittedRefreshOrdinal < 1)) stateIssues.push({
            path: 'refresh-state.json.lastCommittedRefreshOrdinal',
            message: 'live artifact refresh state lastCommittedRefreshOrdinal must be a positive safe integer',
        });
    }
    if (stateIssues.length) {
        const error = new Error('invalid live artifact refresh state');
        error.name = 'LiveArtifactStoreValidationError';
        error.issues = stateIssues;
        throw error;
    }
    const state = rawState;
    const match = /^refresh-(\d+)$/.exec(options.refreshId ?? '');
    if (!match) throw new Error('invalid live artifact refresh id');
    const ordinal = Number(match[1]);
    if (!Number.isSafeInteger(ordinal) || ordinal < 1) {
        throw new Error('invalid live artifact refresh id');
    }
    if (!Number.isSafeInteger(state.nextRefreshOrdinal)
        || ordinal >= state.nextRefreshOrdinal) {
        throw new Error('live artifact refresh id has not been allocated');
    }
    if ((state.lastCommittedRefreshOrdinal ?? 0) >= ordinal) {
        const error = new Error('live artifact refresh is older than the latest committed refresh');
        error.name = 'LiveArtifactStaleRefreshError';
        error.projectId = options.projectId;
        error.artifactId = options.artifactId;
        error.refreshId = options.refreshId;
        if (state.lastCommittedRefreshId !== undefined) {
            error.lastCommittedRefreshId = state.lastCommittedRefreshId;
        }
        throw error;
    }
    const data = options.dataJson;
    const issues = [];
    const forbiddenKeys = new Set([
        'raw', 'rawresponse', 'payload', 'body', 'headers', 'cookie',
        'authorization', 'token', 'secret', 'credential', 'password',
    ]);
    const validateValue = (value, field, depth) => {
        if (value === null || typeof value === 'boolean') return;
        if (typeof value === 'number') {
            if (!Number.isFinite(value)) issues.push({
                path: field, message: `${field} must be a finite number`,
            });
            return;
        }
        if (typeof value === 'string') {
            if (value.length > 16 * 1024) issues.push({
                path: field, message: `${field} exceeds max string length (16384)`,
            });
            return;
        }
        if (Array.isArray(value)) {
            if (depth > 8) issues.push({
                path: field, message: `${field} exceeds max JSON depth (8)`,
            });
            if (value.length > 500) issues.push({
                path: field, message: `${field} exceeds max array length (500)`,
            });
            value.forEach((item, index) => validateValue(item, `${field}.${index}`, depth + 1));
            return;
        }
        if (value && typeof value === 'object'
            && (Object.getPrototypeOf(value) === Object.prototype
                || Object.getPrototypeOf(value) === null)) {
            if (depth > 8) issues.push({
                path: field, message: `${field} exceeds max JSON depth (8)`,
            });
            const entries = Object.entries(value);
            if (entries.length > 100) issues.push({
                path: field, message: `${field} exceeds max object keys (100)`,
            });
            for (const [key, child] of entries) {
                if (forbiddenKeys.has(key.toLowerCase())) issues.push({
                    path: `${field}.${key}`, message: `${field}.${key} uses a forbidden key`,
                });
                validateValue(child, `${field}.${key}`, depth + 1);
            }
            return;
        }
        issues.push({ path: field, message: `${field} must be JSON-serializable` });
    };
    validateValue(data, 'data.json', 1);
    if (!data || typeof data !== 'object' || Array.isArray(data)) issues.push({
        path: 'data.json', message: 'data.json must be a JSON object',
    });
    let serializedData = '';
    try {
        serializedData = JSON.stringify(data);
    }
    catch {
        issues.push({ path: 'data.json', message: 'data.json must be JSON-serializable' });
    }
    if (Buffer.byteLength(serializedData, 'utf8') > 256 * 1024) issues.push({
        path: 'data.json', message: 'data.json exceeds max serialized size (262144 bytes)',
    });
    if (issues.length) {
        const error = new Error('invalid live artifact data');
        error.name = 'LiveArtifactStoreValidationError';
        error.issues = issues;
        throw error;
    }

    const nowIso = (options.now ?? new Date()).toISOString();
    const persistedArtifact = {
        ...artifact,
        refreshStatus: 'succeeded',
        updatedAt: nowIso,
        lastRefreshedAt: nowIso,
    };
    if (persistedArtifact.document?.format === 'html_template_v1') {
        persistedArtifact.document = { ...persistedArtifact.document, dataJson: data };
    }
    const templateHtml = await fs.promises.readFile(paths.templateHtmlPath, 'utf8');
    const previewHtml = persistedArtifact.document?.format === 'html_template_v1'
        ? renderHtmlTemplateV1(templateHtml, data).html
        : templateHtml;
    const provenance = options.provenanceJson
        ?? JSON.parse(await fs.promises.readFile(paths.provenanceJsonPath, 'utf8'));
    const snapshotDir = path.join(paths.snapshotsDir, options.refreshId);
    const tempSnapshotDir = path.join(paths.snapshotsDir,
        `.tmp-${options.refreshId}-${crypto.randomBytes(6).toString('hex')}`);
    await fs.promises.mkdir(paths.snapshotsDir, { recursive: true });
    await fs.promises.mkdir(tempSnapshotDir);
    try {
        const snapshotFiles = [
            ['artifact.json', `${JSON.stringify(persistedArtifact, null, 2)}\n`],
            ['data.json', `${JSON.stringify(data, null, 2)}\n`],
            ['template.html', templateHtml],
            ['index.html', previewHtml],
            ['provenance.json', `${JSON.stringify(provenance, null, 2)}\n`],
        ];
        for (const [name, content] of snapshotFiles) {
            await fs.promises.writeFile(path.join(tempSnapshotDir, name), content, 'utf8');
        }
        await fs.promises.rename(tempSnapshotDir, snapshotDir);
    }
    catch (error) {
        await fs.promises.rm(tempSnapshotDir, { recursive: true, force: true });
        throw error;
    }
    const nextState = {
        ...state,
        nextRefreshOrdinal: Math.max(state.nextRefreshOrdinal, ordinal + 1),
        lastCommittedRefreshId: options.refreshId,
        lastCommittedRefreshOrdinal: ordinal,
    };
    atomic(paths.artifactJsonPath, `${JSON.stringify(persistedArtifact, null, 2)}\n`);
    atomic(paths.dataJsonPath, `${JSON.stringify(data, null, 2)}\n`);
    atomic(paths.generatedPreviewHtmlPath, previewHtml);
    atomic(paths.provenanceJsonPath, `${JSON.stringify(provenance, null, 2)}\n`);
    atomic(statePath, JSON.stringify(nextState));
    return { artifact: persistedArtifact, paths };
}

function mergeRefreshData(current, next) {
    const merged = { ...current };
    for (const [key, value] of Object.entries(next)) {
        const prior = merged[key];
        merged[key] = value && typeof value === 'object' && !Array.isArray(value)
            && prior && typeof prior === 'object' && !Array.isArray(prior)
            ? mergeRefreshData(prior, value)
            : value;
    }
    return merged;
}

// porta de apps/daemon/src/live-artifacts/refresh.ts:467-487.
function applyLegacyGithubRepositoryMetricCompat(dataJson, output) {
    const repository = dataJson.repository;
    if (!repository || typeof repository !== 'object' || Array.isArray(repository)) return;
    const stars = output.stargazers_count;
    if (typeof stars === 'number') {
        repository.starCount = stars;
        if (typeof repository.starCountFormatted === 'string') {
            repository.starCountFormatted = new Intl.NumberFormat('en-US').format(stars);
        }
    }
    if (typeof output.full_name === 'string') repository.fullName = output.full_name;
    if (typeof output.html_url === 'string') repository.url = output.html_url;
    if (typeof output.updated_at === 'string') {
        repository.fetchedAt = output.updated_at;
        const date = new Date(output.updated_at);
        if (!Number.isNaN(date.getTime()) && typeof repository.fetchedDate === 'string') {
            repository.fetchedDate = date.toLocaleDateString('en-US', {
                month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
            });
        }
    }
}

async function recoverStaleRefreshLock(record, options, now = new Date()) {
    const lockPath = path.join(record.paths.artifactDir, 'refresh.lock');
    let stale;
    try {
        stale = JSON.parse(await fs.promises.readFile(lockPath, 'utf8'));
    }
    catch (error) {
        if (error.code === 'ENOENT') return;
        throw error;
    }
    const acquiredAt = Date.parse(stale.acquiredAt);
    const staleAfterMs = 120_000;
    if (stale.projectId !== options.projectId || stale.artifactId !== options.artifactId
        || !Number.isFinite(acquiredAt) || now.getTime() - acquiredAt < staleAfterMs) return;
    let latest;
    try {
        latest = JSON.parse(await fs.promises.readFile(lockPath, 'utf8'));
    }
    catch (error) {
        if (error.code === 'ENOENT') return;
        throw error;
    }
    if (latest.lockId !== stale.lockId) return;
    let sequence = 0;
    try {
        const rows = await fs.promises.readFile(record.paths.refreshesJsonlPath, 'utf8');
        for (const line of rows.split('\n').filter(Boolean)) {
            const entry = JSON.parse(line);
            if (entry.refreshId === stale.refreshId) sequence = Math.max(sequence, entry.sequence + 1);
        }
    }
    catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }
    const finishedAt = now.toISOString();
    await fs.promises.appendFile(record.paths.refreshesJsonlPath, `${JSON.stringify({
        projectId: options.projectId,
        artifactId: options.artifactId,
        refreshId: stale.refreshId,
        sequence,
        step: 'refresh:crash_recovery',
        status: 'failed',
        startedAt: stale.acquiredAt,
        finishedAt,
        durationMs: Math.max(0, now.getTime() - acquiredAt),
        error: {
            code: 'REFRESH_CRASH_RECOVERY_TIMEOUT',
            message: 'Refresh was still running when the daemon started and exceeded the total refresh timeout.',
        },
        metadata: { staleAfterMs },
    })}\n`, 'utf8');
    const artifact = await getLiveArtifact(options);
    atomic(artifact.paths.artifactJsonPath,
        `${JSON.stringify({ ...artifact.artifact, refreshStatus: 'failed', updatedAt: finishedAt }, null, 2)}\n`);
    const current = JSON.parse(await fs.promises.readFile(lockPath, 'utf8'));
    if (current.lockId === stale.lockId) await fs.promises.rm(lockPath, { force: true });
}

// porta de apps/daemon/src/live-artifacts/refresh-service.ts:108.
export async function refreshLiveArtifact(options) {
    const record = await getLiveArtifact(options);
    const artifact = record.artifact;
    const source = artifact.document?.sourceJson;
    const lockPath = path.join(record.paths.artifactDir, 'refresh.lock');
    await recoverStaleRefreshLock(record, options);
    const statePath = path.join(record.paths.artifactDir, 'refresh-state.json');
    let state = { schemaVersion: 1, projectId: options.projectId,
        artifactId: options.artifactId, nextRefreshOrdinal: 1 };
    try {
        state = JSON.parse(await fs.promises.readFile(statePath, 'utf8'));
    }
    catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }
    const ordinal = state.nextRefreshOrdinal;
    if (!Number.isSafeInteger(ordinal) || ordinal < 1
        || state.projectId !== options.projectId || state.artifactId !== options.artifactId) {
        throw new Error('invalid live artifact refresh state');
    }
    const refreshId = `refresh-${String(ordinal).padStart(6, '0')}`;
    const metadata = { schemaVersion: 1, projectId: options.projectId,
        artifactId: options.artifactId, refreshId, refreshOrdinal: ordinal,
        acquiredAt: new Date().toISOString(), lockId: crypto.randomBytes(12).toString('hex') };
    let fd;
    try {
        fd = fs.openSync(lockPath, 'wx', 0o600);
        fs.writeFileSync(fd, JSON.stringify(metadata));
    }
    catch (error) {
        const conflict = error.code === 'EEXIST'
            ? Object.assign(new Error('live artifact refresh already active'), {
                name: 'LiveArtifactRefreshLockError', status: 409,
            }) : error;
        throw conflict;
    }
    finally {
        if (fd !== undefined) fs.closeSync(fd);
    }
    const startedAt = new Date().toISOString();
    const runKey = `${options.projectId}:${options.artifactId}`;
    const runController = new AbortController();
    LIVE_REFRESH_RUNS.set(runKey, runController);
    const sourceTimeout = setTimeout(() => runController.abort(
        new Error('live artifact refresh source timed out'),
    ), 30_000);
    const totalTimeout = setTimeout(() => runController.abort(
        new Error('live artifact refresh timed out'),
    ), 120_000);
    const signal = options.signal
        ? AbortSignal.any([options.signal, runController.signal])
        : runController.signal;
    let sequence = 0;
    const appendLog = async (entry) => {
        const finishedAt = entry.finishedAt;
        const logEntry = {
            projectId: options.projectId,
            artifactId: options.artifactId,
            refreshId,
            sequence: sequence++,
            ...entry,
            ...(finishedAt ? { durationMs: Math.max(0, Date.parse(finishedAt) - Date.parse(entry.startedAt)) } : {}),
        };
        await fs.promises.appendFile(record.paths.refreshesJsonlPath,
            `${JSON.stringify(logEntry)}\n`, 'utf8');
    };
    const writeState = async (next) => atomic(statePath, JSON.stringify(next));
    const writeArtifact = async (next) => atomic(record.paths.artifactJsonPath,
        `${JSON.stringify(next, null, 2)}\n`);
    await writeState({ ...state, nextRefreshOrdinal: ordinal + 1 });
    await writeArtifact({ ...artifact, refreshStatus: 'running', updatedAt: startedAt });
    await appendLog({ step: 'refresh:start', status: 'running', startedAt });
    try {
        if (!source || !['local_file', 'daemon_tool'].includes(source.type)) {
            const error = new Error('No refresh source is available yet.');
            error.name = 'LiveArtifactRefreshUnavailableError';
            error.status = 400;
            throw error;
        }
        if (source.refreshPermission !== 'manual_refresh_granted_for_read_only') {
            const error = new Error('Refresh is disabled for this artifact source.');
            error.name = 'LiveArtifactRefreshUnavailableError';
            error.status = 400;
            throw error;
        }
        const sourceMetadata = {
            sourceType: 'document',
            ...(source.toolName ? { toolName: source.toolName } : {}),
        };
        const documentStartedAt = new Date().toISOString();
        await appendLog({ step: 'document', status: 'running', startedAt: documentStartedAt,
            source: sourceMetadata });
        let output;
        try {
            output = await executeLocalDaemonRefreshSource({
            projectsRoot: options.projectsRoot,
            projectId: options.projectId,
            source,
            signal,
            });
        }
        catch (error) {
            const documentFinishedAt = new Date().toISOString();
            await appendLog({ step: 'document', status: 'failed', startedAt: documentStartedAt,
                finishedAt: documentFinishedAt, source: sourceMetadata,
                error: { code: error.name === 'Error' ? undefined : error.name, message: error.message } });
            throw error;
        }
        const documentFinishedAt = new Date().toISOString();
        await appendLog({ step: 'document', status: 'succeeded', startedAt: documentStartedAt,
            finishedAt: documentFinishedAt, source: sourceMetadata });
        const mapped = source.toolName === 'public_github_repository_metric'
            && source.outputMapping?.dataPaths !== undefined
            ? boundedMappedOutput(applyOutputDataPaths(output, source.outputMapping.dataPaths))
            : applyLiveArtifactOutputMapping({ source, output });
        const dataJson = mergeRefreshData(artifact.document?.dataJson || {}, mapped);
        if (source.toolName === 'public_github_repository_metric') {
            applyLegacyGithubRepositoryMetricCompat(dataJson, output);
        }
        const committed = await commitLiveArtifactRefreshCandidate({
            ...options, refreshId, dataJson,
        });
        const finishedAt = new Date().toISOString();
        await appendLog({ step: 'refresh:commit', status: 'succeeded', startedAt,
            finishedAt, metadata: { refreshedSourceCount: 1 } });
        return { artifact: committed.artifact,
            refresh: { id: refreshId, status: 'succeeded', refreshedSourceCount: 1 } };
    }
    catch (error) {
        const failedAt = new Date().toISOString();
        const latest = await getLiveArtifact(options).catch(() => null);
        if (latest) await writeArtifact({ ...latest.artifact, refreshStatus: 'failed', updatedAt: failedAt });
        await appendLog({ step: 'refresh:failed', status: 'failed', startedAt, finishedAt: failedAt,
            error: { code: error.name === 'Error' ? undefined : error.name, message: error.message } });
        throw error;
    }
    finally {
        clearTimeout(sourceTimeout);
        clearTimeout(totalTimeout);
        if (LIVE_REFRESH_RUNS.get(runKey) === runController) LIVE_REFRESH_RUNS.delete(runKey);
        try {
            const current = JSON.parse(await fs.promises.readFile(lockPath, 'utf8'));
            if (current.lockId === metadata.lockId) await fs.promises.rm(lockPath, { force: true });
        }
        catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
    }
}

export function createLiveArtifactStore(root, { now = () => new Date().toISOString(), lockTimeoutMs = 120000 } = {}) {
    const ensureRoot = () => fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const dirFor = (id) => { if (!ID.test(String(id)))
        throw new Error('id inválido'); return path.join(root, id); };
    const read = (id) => JSON.parse(fs.readFileSync(path.join(dirFor(id), 'live.json'), 'utf8'));
    function createLiveArtifact({ id, name, template, source = {}, mapping = {} }) {
        ensureRoot();
        const dir = dirFor(id);
        fs.mkdirSync(dir, { recursive: false, mode: 0o700 });
        const item = { id, name: String(name || id).slice(0, 120), template: String(template), source, mapping, version: 0, createdAt: now(), updatedAt: now() };
        atomic(path.join(dir, 'live.json'), JSON.stringify(item));
        return item;
    }
    function getLiveArtifact(id) { return read(id); }
    function listLiveArtifacts() {
        ensureRoot();
        return fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && ID.test(d.name)).map((d) => { try {
            const x = read(d.name);
            return { id: x.id, name: x.name, version: x.version, updatedAt: x.updatedAt };
        }
        catch {
            return null;
        } }).filter(Boolean);
    }
    // Porta de apps/daemon/src/live-artifacts/store.ts:493.
    function readRefreshState(dir, id) {
        const statePath = path.join(dir, 'refresh-state.json');
        if (!fs.existsSync(statePath)) {
            return { schemaVersion: 1, projectId: 'local', artifactId: id,
                nextRefreshOrdinal: 1 };
        }
        const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        if (!state || state.schemaVersion !== 1 || state.projectId !== 'local'
            || state.artifactId !== id || !Number.isSafeInteger(state.nextRefreshOrdinal)
            || state.nextRefreshOrdinal < 1) {
            throw new Error('estado de refresh inválido');
        }
        return state;
    }
    // Porta de apps/daemon/src/live-artifacts/store.ts:507.
    function writeRefreshState(dir, state) {
        atomic(path.join(dir, 'refresh-state.json'), JSON.stringify(state));
    }
    // porta de apps/daemon/src/live-artifacts/store.ts:778.
    function acquireLiveArtifactRefreshLock(id) {
        const dir = dirFor(id);
        const lockPath = path.join(dir, 'refresh.lock');
        const state = readRefreshState(dir, id);
        const refreshOrdinal = state.nextRefreshOrdinal;
        if (!Number.isSafeInteger(refreshOrdinal) || refreshOrdinal < 1) {
            throw new Error('ordinal de refresh inválido');
        }
        const metadata = {
            schemaVersion: 1,
            projectId: 'local',
            artifactId: id,
            refreshId: `refresh-${String(refreshOrdinal).padStart(6, '0')}`,
            refreshOrdinal,
            acquiredAt: now(),
            lockId: crypto.randomBytes(12).toString('hex'),
        };
        let fd;
        try {
            fd = fs.openSync(lockPath, 'wx', 0o600);
            fs.writeFileSync(fd, JSON.stringify(metadata));
        }
        catch (error) {
            if (fd !== undefined) {
                fs.rmSync(lockPath, { force: true });
            }
            if (error?.code === 'EEXIST') {
                const conflict = new Error('live artifact refresh already active');
                conflict.name = 'LiveArtifactRefreshLockError';
                conflict.projectId = 'local';
                conflict.artifactId = id;
                conflict.lockPath = lockPath;
                throw conflict;
            }
            throw error;
        }
        finally {
            if (fd !== undefined) fs.closeSync(fd);
        }
        try {
            writeRefreshState(dir, {
                ...state,
                nextRefreshOrdinal: refreshOrdinal + 1,
            });
        }
        catch (error) {
            fs.rmSync(lockPath, { force: true });
            throw error;
        }
        let released = false;
        return {
            artifactId: id,
            lockPath,
            metadata,
            release() {
                if (released) return;
                let current;
                try {
                    current = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
                }
                catch (error) {
                    if (error?.code === 'ENOENT') {
                        released = true;
                        return;
                    }
                    throw error;
                }
                if (current.projectId !== metadata.projectId
                    || current.artifactId !== metadata.artifactId
                    || current.lockId !== metadata.lockId) {
                    const mismatch = new Error('live artifact refresh lock ownership mismatch');
                    mismatch.name = 'LiveArtifactRefreshLockError';
                    mismatch.projectId = metadata.projectId;
                    mismatch.artifactId = metadata.artifactId;
                    mismatch.lockPath = lockPath;
                    throw mismatch;
                }
                fs.rmSync(lockPath, { force: true });
                released = true;
            },
        };
    }
    function commitLiveArtifactRefreshCandidate(id, { data, html, sourceAt = now() }) {
        const dir = dirFor(id), current = read(id), version = current.version + 1;
        const candidate = { version, sourceAt, data, html, sha256: crypto.createHash('sha256').update(html).digest('hex') };
        const staged = path.join(dir, `.candidate-${version}.json`);
        atomic(staged, JSON.stringify(candidate));
        fs.mkdirSync(path.join(dir, 'versions'), { recursive: true, mode: 0o700 });
        fs.renameSync(staged, path.join(dir, 'versions', `${String(version).padStart(6, '0')}.json`));
        current.version = version;
        current.updatedAt = now();
        current.data = data;
        current.preview = `versions/${String(version).padStart(6, '0')}.html`;
        atomic(path.join(dir, current.preview), html);
        atomic(path.join(dir, 'live.json'), JSON.stringify(current));
        return candidate;
    }
    function regenerateLiveArtifactPreview(id, data = read(id).data || {}) {
        const item = read(id), html = renderHtmlTemplateV1(item.template, data).html;
        return commitLiveArtifactRefreshCandidate(id, { data, html });
    }
    async function refresh(id, { allowedCommands = {}, args = [] } = {}) {
        const lock = acquireLiveArtifactRefreshLock(id);
        if (!lock)
            throw new Error('refresh já está em execução');
        try {
            const item = read(id);
            const data = await executeLocalDaemonRefreshSource({ ...item.source, mapping: item.source.mapping || item.mapping }, { allowedCommands, args });
            return regenerateLiveArtifactPreview(id, data);
        }
        finally {
            lock.release();
        }
    }
    return { createLiveArtifact, getLiveArtifact, listLiveArtifacts, acquireLiveArtifactRefreshLock, commitLiveArtifactRefreshCandidate, regenerateLiveArtifactPreview, refresh };
}
