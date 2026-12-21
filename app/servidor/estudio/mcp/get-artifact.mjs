// Porta de apps/daemon/src/mcp.ts:3246-3556.
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_MAX_BYTES = 1_500_000;
const MAX_FILES = 200;
const MAX_DEPTH = 3;
const INCLUDE_MODES = new Set(['auto', 'all', 'shallow']);

const TEXT_EXTENSIONS = new Set([
  '.css', '.csv', '.html', '.htm', '.js', '.jsx', '.json', '.md', '.mjs',
  '.cjs', '.ts', '.tsx', '.txt', '.svg', '.xml', '.yaml', '.yml',
]);

const MIME_BY_EXTENSION = new Map([
  ['.css', 'text/css'], ['.html', 'text/html'], ['.htm', 'text/html'],
  ['.js', 'text/javascript'], ['.jsx', 'text/javascript'],
  ['.mjs', 'text/javascript'], ['.cjs', 'text/javascript'],
  ['.ts', 'text/typescript'], ['.tsx', 'text/typescript'],
  ['.json', 'application/json'], ['.md', 'text/markdown'],
  ['.txt', 'text/plain'], ['.svg', 'image/svg+xml'],
  ['.xml', 'application/xml'], ['.yaml', 'text/yaml'],
  ['.yml', 'text/yaml'], ['.csv', 'text/csv'],
]);

const HTML_REFS = [
  /<script\b[^>]*\bsrc=["']([^"']+)["']/gi,
  /<link\b[^>]*\bhref=["']([^"']+)["']/gi,
  /<img\b[^>]*\bsrc=["']([^"']+)["']/gi,
  /<source\b[^>]*\bsrc=["']([^"']+)["']/gi,
  /<video\b[^>]*\bsrc=["']([^"']+)["']/gi,
  /<audio\b[^>]*\bsrc=["']([^"']+)["']/gi,
  /<iframe\b[^>]*\bsrc=["']([^"']+)["']/gi,
];
const CSS_REFS = [
  /\burl\(\s*["']?([^"')]+)["']?\s*\)/gi,
  /@import\s+(?:url\()?\s*["']([^"')]+)["']/gi,
];
const JS_REFS = [
  /\bimport\s+[^'"]*?['"]([^'"]+)['"]/g,
  /\bfrom\s+['"]([^'"]+)['"]/g,
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
];
const SRCSET_REF = /\bsrcset=["']([^"']+)["']/gi;

export async function getArtifact({
  root,
  project,
  active = null,
  entry: entryArg,
  include: includeArg,
  maxBytes: maxBytesArg,
  readFile = (file) => fs.readFileSync(file, 'utf8'),
  stat = (file) => fs.statSync(file),
}) {
  const include = includeArg == null || includeArg === '' ? 'auto' : includeArg;
  if (typeof include !== 'string' || !INCLUDE_MODES.has(include)) {
    throw new Error(`invalid include "${includeArg}"; expected one of: auto, all, shallow`);
  }
  const maxBytes = Number.isFinite(maxBytesArg) && maxBytesArg > 0
    ? maxBytesArg
    : DEFAULT_MAX_BYTES;
  const explicitEntry = typeof entryArg === 'string' && entryArg.length > 0;
  const metadataEntry = typeof project?.metadata?.entryFile === 'string'
    ? project.metadata.entryFile
    : undefined;
  const entry = explicitEntry
    ? entryArg
    : (active?.fileName || metadataEntry);
  if (!entry) {
    throw new Error('no entry file: pass entry="..." or set the project metadata.entryFile');
  }

  const files = include === 'shallow'
    ? [await fetchArtifactFile(root, entry, Infinity, { readFile, stat })]
    : include === 'all'
      ? await readAllFiles(root, maxBytes, readFile, stat)
      : await readReferencedFiles(root, entry, maxBytes, readFile, stat);

  const payload = {
    entryFile: entry,
    projectId: project?.id,
    projectName: project?.name ?? project?.nome,
    truncated: files.truncated === true,
    skippedFileCount: files.skippedFileCount ?? 0,
    files: Array.isArray(files) ? files : files.files,
    manifest: project?.metadata ?? null,
  };
  if (active) {
    payload.usedActiveContext = {
      projectId: active.projectId,
      projectName: active.projectName,
      fileName: active.fileName ?? null,
    };
  }
  return payload;
}

export async function fetchArtifactFile(root, relativePath, remainingBytes = Infinity, io = {}) {
  const { readFile = (file) => fs.readFileSync(file, 'utf8'),
    stat = (file) => fs.statSync(file) } = io;
  const file = resolveProjectFile(root, relativePath);
  const info = stat(file);
  if (!info.isFile()) throw new Error(`not a regular file: ${relativePath}`);
  const extension = path.extname(relativePath).toLowerCase();
  const mime = MIME_BY_EXTENSION.get(extension) || 'application/octet-stream';
  const textual = TEXT_EXTENSIONS.has(extension);
  const size = info.size;
  if (!textual) {
    return { name: relativePath, mime, size, content: null, binary: true };
  }
  if (size > remainingBytes) {
    throw new limitExceededError(
      `file ${relativePath} (${size} bytes) exceeds remaining limit`,
    );
  }
  const content = await readFile(file, 'utf8');
  const contentBytes = Buffer.byteLength(content, 'utf8');
  if (contentBytes > remainingBytes) {
    throw new limitExceededError(
      `file ${relativePath} (${contentBytes} bytes) exceeds remaining limit`,
    );
  }
  return { name: relativePath, mime, size, content, binary: false };
}

class limitExceededError extends Error {}

function resolveProjectFile(root, relativePath) {
  const base = path.resolve(root);
  const target = path.resolve(base, String(relativePath));
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error('caminho fora do projeto');
  }
  const realRoot = fs.realpathSync(base);
  const realTarget = fs.realpathSync(target);
  if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
    throw new Error('caminho fora do projeto');
  }
  return realTarget;
}

function listFiles(root) {
  const files = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) files.push(path.relative(root, file));
    }
  };
  walk(root);
  return files;
}

async function readAllFiles(root, maxBytes, readFile, stat) {
  const fetched = [];
  let truncated = false;
  let skippedFileCount = 0;
  for (const name of listFiles(root)) {
    if (fetched.length >= MAX_FILES || totalTextBytes(fetched) >= maxBytes) {
      truncated = true;
      break;
    }
    try {
      const remaining = maxBytes - totalTextBytes(fetched);
      fetched.push(await fetchArtifactFile(root, name, remaining, { readFile, stat }));
    } catch (error) {
      if (error instanceof limitExceededError) truncated = true;
      else skippedFileCount += 1;
    }
  }
  fetched.truncated = truncated;
  fetched.skippedFileCount = skippedFileCount;
  return fetched;
}

async function readReferencedFiles(root, entry, maxBytes, readFile, stat) {
  const entryFile = await fetchArtifactFile(root, entry, Infinity, { readFile, stat });
  const fetched = [entryFile];
  const visited = new Set([entry]);
  let skippedFileCount = 0;
  let truncated = false;
  let frontier = isTextualMime(entryFile.mime)
    ? extractRelativeRefs(entryFile.content || '', entry, entryFile.mime)
    : [];
  outer: for (let depth = 1; depth < MAX_DEPTH && frontier.length > 0; depth += 1) {
    const next = [];
    for (const relativePath of frontier) {
      if (visited.has(relativePath)) continue;
      visited.add(relativePath);
      if (fetched.length >= MAX_FILES || totalTextBytes(fetched) >= maxBytes) {
        truncated = true;
        break outer;
      }
      try {
        const remaining = maxBytes - totalTextBytes(fetched);
        const file = await fetchArtifactFile(root, relativePath, remaining, {
          readFile,
          stat,
        });
        fetched.push(file);
        if (!isTextualMime(file.mime)) continue;
        next.push(...extractRelativeRefs(file.content || '', relativePath, file.mime));
      } catch (error) {
        if (error instanceof limitExceededError) truncated = true;
        else skippedFileCount += 1;
      }
    }
    frontier = next;
  }
  fetched.truncated = truncated;
  fetched.skippedFileCount = skippedFileCount;
  return fetched;
}

function totalTextBytes(files) {
  return files.reduce((total, file) => {
    if (file.binary || typeof file.content !== 'string') return total;
    return total + Buffer.byteLength(file.content, 'utf8');
  }, 0);
}

function isTextualMime(mime) {
  return mime.startsWith('text/') || /(?:json|javascript|typescript|xml|svg)/i.test(mime);
}

function extractRelativeRefs(text, fromPath, mime) {
  const extension = path.extname(fromPath).toLowerCase();
  const patterns = [];
  if (mime.startsWith('text/html') || ['.html', '.htm'].includes(extension)) {
    patterns.push(...HTML_REFS, ...CSS_REFS);
  }
  if (mime === 'text/css' || extension === '.css') patterns.push(...CSS_REFS);
  if (/javascript|typescript/i.test(mime) || /\.(?:m?jsx?|tsx?|cjs)$/i.test(fromPath)) {
    patterns.push(...JS_REFS);
  }
  if (patterns.length === 0) patterns.push(...CSS_REFS);

  const candidates = [];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      if (match[1]?.trim()) candidates.push(match[1].trim());
    }
  }
  if (mime.startsWith('text/html') || ['.html', '.htm'].includes(extension)) {
    for (const match of text.matchAll(SRCSET_REF)) {
      for (const item of match[1].split(',')) {
        const candidate = item.trim().split(/\s+/)[0];
        if (candidate) candidates.push(candidate);
      }
    }
  }

  const refs = new Set();
  for (const raw of candidates) {
    if (/^(?:https?:|\/\/|data:|mailto:|tel:|#)/i.test(raw)) continue;
    const directory = fromPath.includes('/')
      ? fromPath.slice(0, fromPath.lastIndexOf('/') + 1)
      : '';
    const resolved = raw.startsWith('/') ? raw.slice(1) : directory + raw;
    const segments = resolved.replace(/[?#].*$/, '').split('/').filter(Boolean);
    const normalized = [];
    let escaped = false;
    for (const segment of segments) {
      if (segment === '.') continue;
      if (segment === '..') {
        if (normalized.length === 0) {
          escaped = true;
          break;
        }
        normalized.pop();
      } else {
        normalized.push(segment);
      }
    }
    if (!escaped && normalized.length > 0) refs.add(normalized.join('/'));
  }
  return [...refs];
}
