import fs from 'node:fs';
import path from 'node:path';
import { safeFetch } from './safe-fetch.mjs';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const HTML_TIMEOUT_MS = 7_000;
const ASSET_TIMEOUT_MS = 7_000;
const MAX_ASSET_BYTES = 2 * 1024 * 1024;
const MAX_SAVED = 6;
const LOGO_EXT_PRIORITY = ['.svg', '.png', '.webp', '.jpg', '.jpeg', '.gif', '.ico'];
const LOGO_FILE_RE = /\.(svg|png|webp|jpe?g|gif|ico)$/i;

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

// porta de apps/daemon/src/brands/logo-fallback.ts:70
export function findLogoRefs(html, baseUrl) {
  const refs = [];
  const seen = new Set();
  const push = (href, rank, kind) => {
    if (!href || href.startsWith('data:')) return;
    let absolute;
    try {
      absolute = new URL(decodeEntities(href), baseUrl).href;
    } catch {
      return;
    }
    if (seen.has(absolute)) return;
    seen.add(absolute);
    refs.push({ url: absolute, rank, kind });
  };
  for (const match of html.matchAll(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*>/gi)) {
    const href = /href=["']([^"']+)["']/i.exec(match[0])?.[1];
    push(href, /apple-touch/i.test(match[0]) ? 0 : 2,
      /apple-touch/i.test(match[0]) ? 'apple-touch-icon' : 'favicon');
  }
  push(metaContent(html, 'og:image') || metaContent(html, 'twitter:image'), 4, 'og-image');
  return refs.sort((a, b) => a.rank - b.rank);
}

function extFor(contentType, url) {
  const type = contentType.toLowerCase();
  if (type.includes('svg')) return '.svg';
  if (type.includes('png')) return '.png';
  if (type.includes('jpeg') || type.includes('jpg')) return '.jpg';
  if (type.includes('webp')) return '.webp';
  if (type.includes('gif')) return '.gif';
  if (type.includes('icon') || type.includes('ico')) return '.ico';
  return `.${/\.(svg|png|jpe?g|webp|gif|ico)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase() || 'png'}`;
}

function pngSize(buffer) {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: buffer.readUInt32BE(16), h: buffer.readUInt32BE(20) };
}

function isUsableImage(buffer, contentType, url) {
  if (extFor(contentType, url) === '.svg') return buffer.length > 80;
  const size = pngSize(buffer);
  return size ? size.w >= 32 && size.h >= 32 : buffer.length > 700;
}

function fileSlug(kind, index, ext) {
  const base = kind.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'logo';
  return index === 0 ? `${base}${ext}` : `${base}-${index}${ext}`;
}

function makeFetch(deps, timeoutMs, maxBytes) {
  return async (url, headers) => {
    const result = await safeFetch(url, {
      fetchImpl: (target, init) => (deps.fetchImpl || globalThis.fetch)(target, {
        ...init,
        headers,
      }),
      lookup: deps.lookup,
      timeoutMs,
      maxBytes,
    });
    const response = new Response(result.bytes, {
      status: result.response.status,
      headers: result.response.headers,
    });
    return response;
  };
}

async function fetchText(url, deps) {
  try {
    const response = await makeFetch(deps, HTML_TIMEOUT_MS, MAX_ASSET_BYTES)(url, {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
    });
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
}

async function fetchBinary(url, deps) {
  try {
    const response = await makeFetch(deps, ASSET_TIMEOUT_MS, MAX_ASSET_BYTES)(url, {
      'User-Agent': UA,
      Accept: 'image/*,*/*;q=0.8',
    });
    if (!response.ok) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length || buffer.length > MAX_ASSET_BYTES) return null;
    return { buf: buffer, contentType: response.headers.get('content-type') ?? '' };
  } catch {
    return null;
  }
}

// porta de apps/daemon/src/brands/logo-fallback.ts:177
export async function harvestFallbackLogos(siteUrl, logosDir, deps = {}) {
  let origin;
  let host;
  try {
    const url = new URL(siteUrl);
    origin = url.origin;
    host = url.hostname;
  } catch {
    return [];
  }
  const refs = [];
  const html = await fetchText(siteUrl, deps);
  if (html) refs.push(...findLogoRefs(html, siteUrl));
  if (!refs.some(ref => ref.url === `${origin}/favicon.ico`)) {
    refs.push({ url: `${origin}/favicon.ico`, rank: 3, kind: 'favicon' });
  }
  refs.sort((a, b) => a.rank - b.rank);
  const saved = [];
  const writeAsset = (buffer, contentType, url, kind) => {
    const ext = extFor(contentType, url);
    fs.mkdirSync(logosDir, { recursive: true, mode: 0o700 });
    let file = fileSlug(kind, saved.length, ext);
    if (fs.existsSync(path.join(logosDir, file))) {
      file = fileSlug(kind, saved.length + 1, ext);
    }
    fs.writeFileSync(path.join(logosDir, file), buffer, { mode: 0o600 });
    saved.push({ rel: `logos/${file}`, file, kind, sourceUrl: url });
  };
  for (const ref of refs) {
    if (saved.length >= MAX_SAVED) break;
    const asset = await fetchBinary(ref.url, deps);
    if (asset && isUsableImage(asset.buf, asset.contentType, ref.url)) {
      writeAsset(asset.buf, asset.contentType, ref.url, ref.kind);
    }
  }
  if (!saved.length) {
    const services = [
      {
        url: `https://www.google.com/s2/favicons?domain=${host}&sz=256`,
        accept: buffer => {
          const size = pngSize(buffer);
          return size !== null && size.w >= 64 && size.h >= 64;
        },
      },
      {
        url: `https://icons.duckduckgo.com/ip3/${host}.ico`,
        accept: buffer => buffer.length > 1_000,
      },
    ];
    for (const service of services) {
      const asset = await fetchBinary(service.url, deps);
      if (!asset || !service.accept(asset.buf)) continue;
      writeAsset(asset.buf, asset.contentType, service.url, 'favicon');
      break;
    }
  }
  return saved;
}

function isFileIn(directory, name) {
  try {
    return fs.statSync(path.join(directory, name)).isFile();
  } catch {
    return false;
  }
}

function hasAnyFile(directory) {
  try {
    return fs.readdirSync(directory).some(name => isFileIn(directory, name));
  } catch {
    return false;
  }
}

function logoExtRank(name) {
  const index = LOGO_EXT_PRIORITY.indexOf(path.extname(name).toLowerCase());
  return index === -1 ? LOGO_EXT_PRIORITY.length : index;
}

// porta de apps/daemon/src/brands/logo-fallback.ts:295
export function adoptExistingLogos(logosDir, logo) {
  if (logo.primary) return { changed: false };
  let names;
  try {
    names = fs.readdirSync(logosDir);
  } catch {
    return { changed: false };
  }
  const ranked = names.filter(name => LOGO_FILE_RE.test(name) && isFileIn(logosDir, name))
    .sort((a, b) => logoExtRank(a) - logoExtRank(b) || a.localeCompare(b));
  if (!ranked.length) return { changed: false };
  const paths = ranked.map(name => `logos/${name}`);
  logo.primary = paths[0] ?? null;
  logo.alternates = [...new Set([...logo.alternates, ...paths.slice(1)])]
    .filter(item => item !== logo.primary);
  if (!logo.notes) logo.notes = 'Logo files saved during extraction.';
  return { changed: true };
}

// porta de apps/daemon/src/brands/logo-fallback.ts:249
export async function ensureLogoFallback(siteUrl, logosDir, logo, deps = {}) {
  if (logo.primary) return { changed: false };
  if (hasAnyFile(logosDir)) {
    const adopted = adoptExistingLogos(logosDir, logo);
    if (adopted.changed) return adopted;
  }
  let harvested = [];
  try {
    harvested = await harvestFallbackLogos(siteUrl, logosDir, deps);
  } catch {
    harvested = [];
  }
  const primary = harvested[0];
  if (!primary) return { changed: false };
  logo.primary = primary.rel;
  logo.alternates = harvested.slice(1).map(item => item.rel);
  if (!logo.notes) logo.notes = 'Auto-fetched site icon (no logo markup was saved during extraction).';
  return { changed: true };
}
