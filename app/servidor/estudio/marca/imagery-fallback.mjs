import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { safeFetch } from './safe-fetch.mjs';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const HTML_TIMEOUT_MS = 7_000;
const ASSET_TIMEOUT_MS = 7_000;
const MIN_ASSET_BYTES = 3 * 1024;
const MAX_ASSET_BYTES = 6 * 1024 * 1024;
const MIN_LONG_EDGE = 320;
const MIN_SHORT_EDGE = 160;
const TARGET_SAVED = 8;
const MIN_SAMPLES = 4;
const MAX_FETCH_CANDIDATES = 28;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif)(?:[?#]|$)/i;
const IMAGE_FILE_RE = /\.(png|jpe?g|webp|gif|avif)$/i;
const JUNK_URL_RE = new RegExp([
  'sprite', 'favicon', '\\bicons?\\b', '\\blogo\\b', 'wordmark', 'avatar',
  '\\bpixel\\b', 'tracking', 'beacon', 'analytics', 'spacer', '1x1',
  '\\bloader\\b', 'loading', 'placeholder', '\\bbadge\\b', 'emoji',
  '\\bflag\\b', '\\bqr\\b',
].join('|'), 'i');

function decodeEntities(value) {
  return value.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/')
    .replace(/&#47;/g, '/').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function metaContent(html, nameOrProp) {
  const escaped = nameOrProp.replace(/[:.]/g, '\\$&');
  const tag = new RegExp(`<meta[^>]+(?:name|property)=["']${escaped}["'][^>]*>`, 'i')
    .exec(html)?.[0];
  if (!tag) return '';
  return decodeEntities(/content=["']([^"']*)["']/i.exec(tag)?.[1] ?? '');
}

// porta de apps/daemon/src/brands/imagery-fallback.ts:95
function pickFromSrcset(srcset) {
  const entries = srcset.split(',').map(part => part.trim()).filter(Boolean).map(part => {
    const [url = '', descriptor] = part.split(/\s+/);
    let weight = 1;
    const width = /^(\d+)w$/.exec(descriptor ?? '');
    const density = /^([\d.]+)x$/.exec(descriptor ?? '');
    if (width) weight = Number(width[1]);
    else if (density) weight = Number(density[1]) * 1000;
    return { url, weight };
  }).filter(entry => entry.url && !entry.url.startsWith('data:'));
  entries.sort((a, b) => b.weight - a.weight);
  return entries[0]?.url ?? null;
}

// porta de apps/daemon/src/brands/imagery-fallback.ts:116
function numAttr(tag, name) {
  const match = new RegExp(`${name}=["']?(\\d{1,5})`, 'i').exec(tag);
  return match ? Number(match[1]) : null;
}

// porta de apps/daemon/src/brands/imagery-fallback.ts:133
export function findImageRefs(html, baseUrl) {
  const refs = [];
  const seen = new Set();
  const push = (href, rank, kind) => {
    if (!href) return;
    const raw = href.trim();
    if (!raw || raw.startsWith('data:')) return;
    let absolute;
    try { absolute = new URL(decodeEntities(raw), baseUrl).href; } catch { return; }
    if (seen.has(absolute) || !IMAGE_EXT_RE.test(absolute) || JUNK_URL_RE.test(absolute)) return;
    seen.add(absolute);
    refs.push({ url: absolute, rank, kind });
  };
  push(metaContent(html, 'og:image:secure_url') || metaContent(html, 'og:image:url') ||
    metaContent(html, 'og:image'), 0, 'cover');
  push(metaContent(html, 'twitter:image:src') || metaContent(html, 'twitter:image'), 0, 'cover');
  for (const match of html.matchAll(/<link[^>]+rel=["']preload["'][^>]*>/gi)) {
    if (!/as=["']image["']/i.test(match[0])) continue;
    const href = /href=["']([^"']+)["']/i.exec(match[0])?.[1];
    const srcset = /imagesrcset=["']([^"']+)["']/i.exec(match[0])?.[1];
    push(srcset ? pickFromSrcset(srcset) : href, 1, 'hero');
  }
  for (const match of html.matchAll(/<source[^>]+srcset=["']([^"']+)["'][^>]*>/gi)) {
    push(pickFromSrcset(match[1] ?? ''), 1, 'hero');
  }
  for (const match of html.matchAll(/<img[^>]+>/gi)) {
    const tag = match[0];
    const srcset = /srcset=["']([^"']+)["']/i.exec(tag)?.[1] ??
      /data-srcset=["']([^"']+)["']/i.exec(tag)?.[1];
    const src = /\bsrc=["']([^"']+)["']/i.exec(tag)?.[1] ??
      /data-src=["']([^"']+)["']/i.exec(tag)?.[1];
    const chosen = (srcset && pickFromSrcset(srcset)) || src;
    const width = numAttr(tag, 'width');
    const height = numAttr(tag, 'height');
    if ((width !== null && width < 100) || (height !== null && height < 100)) continue;
    const large = (width !== null && width >= 480) || (height !== null && height >= 360);
    push(chosen, large ? 2 : 4, large ? 'hero' : 'image');
  }
  for (const match of html.matchAll(/background(?:-image)?\s*:[^;"']*url\(\s*['"]?([^"')]+)['"]?\s*\)/gi)) {
    push(match[1], 3, 'hero');
  }
  return refs.sort((a, b) => a.rank - b.rank);
}

function read24LE(buffer, offset) { return buffer.readUIntLE(offset, 3); }

// porta de apps/daemon/src/brands/imagery-fallback.ts:219
export function imageSize(buffer) {
  if (buffer.length < 24) return null;
  if (buffer.readUInt32BE(0) === 0x89504e47) {
    return { w: buffer.readUInt32BE(16), h: buffer.readUInt32BE(20) };
  }
  if (buffer.toString('ascii', 0, 4) === 'GIF8') {
    return { w: buffer.readUInt16LE(6), h: buffer.readUInt16LE(8) };
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const format = buffer.toString('ascii', 12, 16);
    if (format === 'VP8 ' && buffer.length >= 30) {
      return { w: buffer.readUInt16LE(26) & 0x3fff, h: buffer.readUInt16LE(28) & 0x3fff };
    }
    if (format === 'VP8L' && buffer.length >= 25) {
      const bits = buffer.readUInt32LE(21);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (format === 'VP8X' && buffer.length >= 30) {
      return { w: read24LE(buffer, 24) + 1, h: read24LE(buffer, 27) + 1 };
    }
    return null;
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) { offset++; continue; }
      const marker = buffer[offset + 1];
      if (marker === undefined) break;
      if (marker === 0xd8 || marker === 0xd9 ||
        (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        offset += 2;
        continue;
      }
      const length = buffer.readUInt16BE(offset + 2);
      const sof = marker >= 0xc0 && marker <= 0xcf &&
        ![0xc4, 0xc8, 0xcc].includes(marker);
      if (sof) return { h: buffer.readUInt16BE(offset + 5), w: buffer.readUInt16BE(offset + 7) };
      if (length <= 0) break;
      offset += 2 + length;
    }
  }
  return null;
}

function isRepresentative(buffer) {
  if (buffer.length < MIN_ASSET_BYTES) return { ok: false, area: 0 };
  const size = imageSize(buffer);
  if (!size) return buffer.length > 20 * 1024
    ? { ok: true, area: buffer.length } : { ok: false, area: 0 };
  const longEdge = Math.max(size.w, size.h);
  const shortEdge = Math.min(size.w, size.h);
  return { ok: longEdge >= MIN_LONG_EDGE && shortEdge >= MIN_SHORT_EDGE,
    area: size.w * size.h };
}

function makeFetch(deps, timeoutMs, maxBytes) {
  return async (url, headers) => {
    const result = await safeFetch(url, {
      fetchImpl: (target, init) => (deps.fetchImpl || globalThis.fetch)(target, {
        ...init, headers,
      }),
      lookup: deps.lookup,
      timeoutMs,
      maxBytes,
    });
    return new Response(result.bytes, {
      status: result.response.status,
      headers: result.response.headers,
    });
  };
}

async function fetchText(url, deps) {
  try {
    const response = await makeFetch(deps, HTML_TIMEOUT_MS, MAX_ASSET_BYTES)(url, {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
    });
    return response.ok ? await response.text() : null;
  } catch { return null; }
}

async function fetchBinary(url, referer, deps) {
  try {
    const response = await makeFetch(deps, ASSET_TIMEOUT_MS, MAX_ASSET_BYTES)(url, {
      'User-Agent': UA,
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      'Sec-Fetch-Dest': 'image',
      'Sec-Fetch-Mode': 'no-cors',
      'Sec-Fetch-Site': 'cross-site',
      Referer: referer,
    });
    if (!response.ok) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length || buffer.length > MAX_ASSET_BYTES) return null;
    return { buf: buffer, contentType: response.headers.get('content-type') ?? '' };
  } catch { return null; }
}

function extFor(contentType, url) {
  const type = contentType.toLowerCase();
  if (type.includes('png')) return '.png';
  if (type.includes('jpeg') || type.includes('jpg')) return '.jpg';
  if (type.includes('webp')) return '.webp';
  if (type.includes('gif')) return '.gif';
  if (type.includes('avif')) return '.avif';
  const extension = IMAGE_EXT_RE.exec(url)?.[1];
  return extension ? `.${extension.toLowerCase().replace('jpeg', 'jpg')}` : '.jpg';
}

function fileSlug(kind, index, extension) {
  const base = kind.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'image';
  return `${base}-${index}${extension}`;
}

// porta de apps/daemon/src/brands/imagery-fallback.ts:349
export async function harvestSiteImagery(siteUrl, imageryDir, alreadySaved = 0, deps = {}) {
  try { new URL(siteUrl); } catch { return []; }
  const html = await fetchText(siteUrl, deps);
  const refs = html ? findImageRefs(html, siteUrl) : [];
  if (!refs.length) return [];
  const saved = [];
  const hashes = new Set();
  fs.mkdirSync(imageryDir, { recursive: true });
  for (const ref of refs) {
    if (saved.length + alreadySaved >= TARGET_SAVED || saved.length >= MAX_FETCH_CANDIDATES) break;
    const binary = await fetchBinary(ref.url, siteUrl, deps);
    if (!binary) continue;
    const verdict = isRepresentative(binary.buf);
    if (!verdict.ok) continue;
    const hash = createHash('sha1').update(binary.buf).digest('hex');
    if (hashes.has(hash)) continue;
    hashes.add(hash);
    const extension = extFor(binary.contentType, ref.url);
    let file = fileSlug(ref.kind, alreadySaved + saved.length, extension);
    while (fs.existsSync(path.join(imageryDir, file))) {
      file = fileSlug(ref.kind, alreadySaved + saved.length + saved.length + 1, extension);
    }
    fs.writeFileSync(path.join(imageryDir, file), binary.buf);
    saved.push({ rel: `imagery/${file}`, file, kind: ref.kind,
      sourceUrl: ref.url, area: verdict.area });
  }
  return saved;
}

function normalizeSamples(imagery) {
  const raw = Array.isArray(imagery.samples) ? imagery.samples : [];
  const output = [];
  const seen = new Set();
  for (const sample of raw) {
    if (!sample || typeof sample.file !== 'string' || !sample.file.trim()) continue;
    const file = sample.file.trim();
    if (seen.has(file)) continue;
    seen.add(file);
    output.push({ file, ...(sample.kind ? { kind: sample.kind } : {}),
      ...(sample.caption ? { caption: sample.caption } : {}) });
  }
  return output;
}

function decodedArea(file) {
  try {
    const size = imageSize(fs.readFileSync(file));
    return size ? size.w * size.h : 0;
  } catch { return 0; }
}

function isFileIn(directory, name) {
  try { return fs.statSync(path.join(directory, name)).isFile(); } catch { return false; }
}

// porta de apps/daemon/src/brands/imagery-fallback.ts:402
export function adoptExistingImagery(imageryDir, imagery) {
  let names;
  try { names = fs.readdirSync(imageryDir); } catch { return { changed: false }; }
  const existing = normalizeSamples(imagery);
  const referenced = new Set(existing.map(sample => sample.file));
  const files = names.filter(name => IMAGE_FILE_RE.test(name) && isFileIn(imageryDir, name))
    .map(name => ({ name, area: decodedArea(path.join(imageryDir, name)) }))
    .filter(file => !referenced.has(`imagery/${file.name}`))
    .sort((a, b) => b.area - a.area);
  const added = files.slice(0, TARGET_SAVED - existing.length)
    .map(file => ({ file: `imagery/${file.name}`, kind: 'image' }));
  if (!added.length) return { changed: false };
  imagery.samples = [...existing, ...added];
  return { changed: true };
}

function captionFor(kind, index) {
  if (kind === 'cover') return 'Social cover image';
  if (kind === 'hero') return index === 0 ? 'Hero image' : `Hero image ${index + 1}`;
  return `Site image ${index + 1}`;
}

// porta de apps/daemon/src/brands/imagery-fallback.ts:429
export async function ensureImageryFallback(siteUrl, imageryDir, imagery, deps = {}) {
  const initial = normalizeSamples(imagery);
  imagery.samples = initial;
  if (initial.length >= MIN_SAMPLES) return { changed: false };
  let changed = false;
  if (adoptExistingImagery(imageryDir, imagery).changed) changed = true;
  if (normalizeSamples(imagery).length >= MIN_SAMPLES) return { changed };
  let harvested = [];
  try { harvested = await harvestSiteImagery(siteUrl, imageryDir, normalizeSamples(imagery).length, deps); }
  catch { harvested = []; }
  if (!harvested.length) return { changed };
  const current = normalizeSamples(imagery);
  const referenced = new Set(current.map(sample => sample.file));
  const added = [];
  const perKind = new Map();
  for (const image of harvested) {
    if (referenced.has(image.rel)) continue;
    referenced.add(image.rel);
    const ordinal = perKind.get(image.kind) ?? 0;
    perKind.set(image.kind, ordinal + 1);
    added.push({ file: image.rel, kind: image.kind, caption: captionFor(image.kind, ordinal) });
  }
  if (!added.length) return { changed };
  imagery.samples = [...current, ...added];
  return { changed: true };
}
