import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { inflateRawSync } from 'node:zlib';

const execFileAsync = promisify(execFile);
const MAX_COMPRESSED_PREVIEW_BYTES = 10 * 1024 * 1024;
const MAX_UNCOMPRESSED_PREVIEW_BYTES = 50 * 1024 * 1024;
const MAX_XML_ENTRY_BYTES = 5 * 1024 * 1024;
const MAX_PDF_PREVIEW_CONCURRENCY = 2;
const pdfPreviewQueue = createLimiter(MAX_PDF_PREVIEW_CONCURRENCY);

class PreviewHttpError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.name = 'PreviewHttpError';
        this.statusCode = statusCode;
    }
}

export async function buildDocumentPreview(file, dependencies = {}) {
    const kind = (dependencies.kindFor || kindForDefault)(file.name);
    if (!['pdf', 'document', 'presentation', 'spreadsheet'].includes(kind)) {
        throw new PreviewHttpError('unsupported preview type', 415);
    }
    const previewKind = kind;
    if (previewKind === 'pdf') {
        const sections = await pdfPreviewQueue(() => previewPdf(file.buffer, dependencies));
        return { kind: previewKind, title: path.basename(file.name), sections };
    }
    assertPreviewInputSize(file.buffer.length);
    const zip = loadZip(file.buffer);
    assertZipPreviewSize(zip);
    let sections;
    if (previewKind === 'document') sections = await previewDocx(zip);
    else if (previewKind === 'presentation') sections = await previewPptx(zip);
    else sections = await previewXlsx(zip);
    return { kind: previewKind, title: path.basename(file.name), sections };
}

function kindForDefault(name) {
    const ext = path.extname(name).toLowerCase();
    if (ext === '.pdf') return 'pdf';
    if (ext === '.docx') return 'document';
    if (ext === '.pptx') return 'presentation';
    if (ext === '.xlsx') return 'spreadsheet';
    return 'binary';
}

async function previewPdf(buffer, dependencies) {
    assertPreviewInputSize(buffer.length);
    const makeTempDir = dependencies.mkdtemp || mkdtemp;
    const remove = dependencies.rm || rm;
    const save = dependencies.writeFile || writeFile;
    const run = dependencies.execFile || execFileAsync;
    const tempRoot = dependencies.tmpdir || tmpdir();
    const dir = await makeTempDir(path.join(tempRoot, 'od-preview-'));
    const filePath = path.join(dir, 'input.pdf');
    await save(filePath, buffer, { flag: 'wx' });
    try {
        const result = await run('pdftotext', ['-layout', filePath, '-'], {
            timeout: 5000,
            maxBuffer: 2 * 1024 * 1024,
        });
        const lines = String(result.stdout || '').split(/\r?\n/)
            .map((line) => line.trimEnd())
            .filter((line) => line.trim().length > 0);
        return [{
            title: 'PDF',
            lines: lines.length > 0 ? lines : ['No readable text found.'],
        }];
    }
    catch {
        return [{
            title: 'PDF',
            lines: ['Text preview is unavailable. Use Open or Download to inspect the PDF.'],
        }];
    }
    finally {
        remove(dir, { recursive: true, force: true }).catch(() => {});
    }
}

async function previewDocx(zip) {
    const xml = await readZipText(zip, 'word/document.xml');
    const paragraphs = extractParagraphs(xml, /<w:p\b[\s\S]*?<\/w:p>/g);
    return [{ title: 'Document', lines: paragraphs.length ? paragraphs : ['No readable text found.'] }];
}

async function previewPptx(zip) {
    const names = Object.keys(zip)
        .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
        .sort(numericPathSort);
    const sections = [];
    for (let i = 0; i < names.length; i += 1) {
        const xml = await readZipText(zip, names[i] || '');
        const lines = extractTextRuns(xml);
        sections.push({
            title: `Slide ${i + 1}`,
            lines: lines.length ? lines : ['No readable text found.'],
        });
    }
    return sections.length ? sections : [{
        title: 'Presentation',
        lines: ['No readable slides found.'],
    }];
}

async function previewXlsx(zip) {
    const sharedStrings = await readSharedStrings(zip);
    const workbook = await readWorkbook(zip);
    const sections = [];
    for (const sheet of workbook) {
        const xml = await readZipText(zip, sheet.path).catch(() => '');
        const lines = extractWorksheetRows(xml, sharedStrings);
        sections.push({
            title: sheet.name,
            lines: lines.length ? lines : ['No readable cell values found.'],
        });
    }
    return sections.length ? sections : [{
        title: 'Spreadsheet',
        lines: ['No readable sheets found.'],
    }];
}

async function readSharedStrings(zip) {
    const xml = await readZipText(zip, 'xl/sharedStrings.xml').catch(() => '');
    if (!xml) return [];
    return Array.from(xml.matchAll(/<si\b[\s\S]*?<\/si>/g), (match) =>
        extractTextRuns(match[0]).join(''));
}

async function readWorkbook(zip) {
    const workbookXml = await readZipText(zip, 'xl/workbook.xml').catch(() => '');
    const relsXml = await readZipText(zip, 'xl/_rels/workbook.xml.rels').catch(() => '');
    const rels = new Map();
    for (const rel of relsXml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
        const attrs = parseAttrs(rel[1] || '');
        if (attrs.Id && attrs.Target) rels.set(attrs.Id, attrs.Target);
    }
    const sheets = [];
    for (const sheet of workbookXml.matchAll(/<sheet\b([^>]*)\/?>/g)) {
        const attrs = parseAttrs(sheet[1] || '');
        const target = attrs['r:id'] ? rels.get(attrs['r:id']) : null;
        if (!target) continue;
        sheets.push({
            name: attrs.name || `Sheet ${sheets.length + 1}`,
            path: `xl/${target.replace(/^\/?xl\//, '')}`,
        });
    }
    if (sheets.length) return sheets;
    return Object.keys(zip)
        .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
        .sort(numericPathSort)
        .map((name, index) => ({ name: `Sheet ${index + 1}`, path: name }));
}

function extractWorksheetRows(xml, sharedStrings) {
    const rows = [];
    for (const row of xml.matchAll(/<row\b[\s\S]*?<\/row>/g)) {
        const values = [];
        for (const cell of row[0].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
            const attrs = parseAttrs(cell[1] || '');
            const body = cell[2] || '';
            let value = '';
            if (attrs.t === 's') {
                const index = Number(extractFirst(body, /<v>([\s\S]*?)<\/v>/));
                value = Number.isInteger(index) ? sharedStrings[index] || '' : '';
            }
            else if (attrs.t === 'inlineStr') value = extractTextRuns(body).join('');
            else value = decodeXml(extractFirst(body, /<v>([\s\S]*?)<\/v>/));
            if (value.trim()) values.push(value.trim());
        }
        if (values.length) rows.push(values.join(' | '));
    }
    return rows;
}

function extractParagraphs(xml, pattern) {
    return Array.from(xml.matchAll(pattern), (match) =>
        extractTextRuns(match[0]).join(' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function extractTextRuns(xml) {
    const pattern = /<a:t[^>]*>([\s\S]*?)<\/a:t>|<w:t[^>]*>([\s\S]*?)<\/w:t>|<t[^>]*>([\s\S]*?)<\/t>/g;
    return Array.from(xml.matchAll(pattern), (match) =>
        decodeXml(match[1] || match[2] || match[3] || '').trim()).filter(Boolean);
}

async function readZipText(zip, name) {
    const entry = zip[name];
    if (!entry) throw new Error(`missing ${name}`);
    if (entry.uncompressedSize > MAX_XML_ENTRY_BYTES) {
        throw new PreviewHttpError('document section too large to preview', 413);
    }
    const xml = unzipEntry(entry).toString('utf8');
    assertSafeXml(xml);
    return xml;
}

function parseAttrs(raw) {
    const attrs = {};
    for (const match of raw.matchAll(/([\w:-]+)="([^"]*)"/g)) {
        const name = match[1];
        if (!name) throw new Error('XML attribute match invariant violated');
        attrs[name] = decodeXml(match[2] || '');
    }
    return attrs;
}

function extractFirst(raw, pattern) {
    const match = raw.match(pattern);
    return match ? match[1] || '' : '';
}

function decodeXml(raw) {
    return String(raw)
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&');
}

function assertPreviewInputSize(size) {
    if (size > MAX_COMPRESSED_PREVIEW_BYTES) {
        throw new PreviewHttpError('document too large to preview', 413);
    }
}

function assertZipPreviewSize(zip) {
    let total = 0;
    for (const entry of Object.values(zip)) {
        total += entry.uncompressedSize;
        if (total > MAX_UNCOMPRESSED_PREVIEW_BYTES) {
            throw new PreviewHttpError('document too large to preview', 413);
        }
    }
}

function assertSafeXml(xml) {
    if (/<!DOCTYPE\b|<!ENTITY\b/i.test(xml)) {
        throw new PreviewHttpError('unsupported XML entities', 415);
    }
}

function loadZip(buffer) {
    const end = findEndOfCentralDirectory(buffer);
    const count = buffer.readUInt16LE(end + 10);
    let cursor = buffer.readUInt32LE(end + 16);
    const files = {};
    for (let index = 0; index < count; index += 1) {
        if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('invalid ZIP directory');
        const flags = buffer.readUInt16LE(cursor + 8);
        const method = buffer.readUInt16LE(cursor + 10);
        const compressedSize = buffer.readUInt32LE(cursor + 20);
        const uncompressedSize = buffer.readUInt32LE(cursor + 24);
        const nameLength = buffer.readUInt16LE(cursor + 28);
        const extraLength = buffer.readUInt16LE(cursor + 30);
        const commentLength = buffer.readUInt16LE(cursor + 32);
        const localOffset = buffer.readUInt32LE(cursor + 42);
        const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);
        if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('invalid ZIP entry');
        const localNameLength = buffer.readUInt16LE(localOffset + 26);
        const localExtraLength = buffer.readUInt16LE(localOffset + 28);
        const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
        files[name] = {
            compressed: buffer.subarray(dataOffset, dataOffset + compressedSize),
            uncompressedSize,
            method,
            encrypted: (flags & 1) !== 0,
        };
        cursor += 46 + nameLength + extraLength + commentLength;
    }
    return files;
}

function unzipEntry(entry) {
    if (entry.encrypted) throw new Error('encrypted ZIP entries are unsupported');
    let bytes;
    if (entry.method === 0) bytes = Buffer.from(entry.compressed);
    else if (entry.method === 8) {
        bytes = inflateRawSync(entry.compressed, {
            maxOutputLength: MAX_XML_ENTRY_BYTES + 1,
        });
    }
    else throw new Error(`unsupported ZIP compression method: ${entry.method}`);
    if (bytes.length !== entry.uncompressedSize) throw new Error('invalid ZIP entry size');
    return bytes;
}

function findEndOfCentralDirectory(buffer) {
    const minOffset = Math.max(0, buffer.length - 65557);
    for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
        if (buffer.readUInt32LE(offset) === 0x06054b50) return offset;
    }
    throw new Error('invalid ZIP archive');
}

function createLimiter(limit) {
    let active = 0;
    const pending = [];
    const runNext = () => {
        if (active >= limit || pending.length === 0) return;
        active += 1;
        const next = pending.shift();
        if (!next) throw new Error('preview limiter queue invariant violated');
        Promise.resolve().then(next.task).then(next.resolve, next.reject).finally(() => {
            active -= 1;
            runNext();
        });
    };
    return (task) => new Promise((resolve, reject) => {
        pending.push({ task, resolve, reject });
        runNext();
    });
}

function numericPathSort(a, b) {
    const aNumber = Number(a.match(/(\d+)(?=\.xml$)/)?.[1] || 0);
    const bNumber = Number(b.match(/(\d+)(?=\.xml$)/)?.[1] || 0);
    return aNumber - bNumber || a.localeCompare(b);
}
