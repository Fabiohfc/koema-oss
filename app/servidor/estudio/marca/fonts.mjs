import fs from 'node:fs';
import path from 'node:path';
import { safeFetch } from './safe-fetch.mjs';

const MAX_FILES = 16;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const FORMAT_EXT = { woff2: '.woff2', woff: '.woff', opentype: '.otf', truetype: '.ttf' };
const FORMAT_RANK = { woff2: 0, woff: 1, opentype: 2, truetype: 3 };
const FETCH_TIMEOUT_MS = 8000;
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const ICON_FAMILY = /icon|awesome|glyph|symbols|emoji|icomoon|fontello|pictogram/i;
const GOOGLE_FONTS_CSS = /^https:\/\/fonts\.googleapis\.com\//i;

// porta de apps/daemon/src/brands/fonts.ts:305
export async function selfHostGoogleFonts(brand, brandDir, options = {}) {
  const specs = [brand?.typography?.display, brand?.typography?.body, brand?.typography?.mono];
  const urls = [...new Set(specs.map(spec => spec?.googleFontsUrl)
    .filter(url => typeof url === 'string' && GOOGLE_FONTS_CSS.test(url)))];
  if (urls.length === 0) return readManifest(path.join(brandDir, 'fonts', 'manifest.json'));

  const chunks = [];
  for (const url of urls) {
    try {
      const result = await fetchWithHeaders(url, options, {
        'User-Agent': USER_AGENT,
        Accept: 'text/css,*/*;q=0.1',
      }, { maxBytes: options.cssMaxBytes ?? 2_000_000, timeoutMs: FETCH_TIMEOUT_MS });
      chunks.push(result.bytes.toString('utf8'));
    } catch {
      // A stylesheet that cannot be fetched is skipped, as in the OD.
    }
  }
  if (chunks.length === 0) return readManifest(path.join(brandDir, 'fonts', 'manifest.json'));

  const preferredFamilies = specs.flatMap(spec => (
    spec ? [spec.family, ...(spec.fallbacks ?? [])] : []
  )).filter(family => typeof family === 'string').map(family => family.toLowerCase());
  return harvestFonts(chunks.join('\n'), brandDir, preferredFamilies, options);
}

function readManifest(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed.files) ? parsed.files : [];
  } catch {
    return [];
  }
}

function parseFontFaces(css, baseUrl) {
  const result = [];
  for (const block of css.matchAll(/@font-face\s*\{([^}]+)\}/gi)) {
    const body = block[1];
    const family = /font-family\s*:\s*["']?([^;"'}]+?)["']?\s*(?:;|$)/i.exec(body)?.[1]?.trim();
    if (!family || ICON_FAMILY.test(family) || !/src\s*:/i.test(body)) continue;
    const weight = /font-weight\s*:\s*([^;}]+)/i.exec(body)?.[1]?.trim() ?? '400';
    const style = /font-style\s*:\s*([^;}]+)/i.exec(body)?.[1]?.trim() ?? 'normal';
    const unicodeRange = /unicode-range\s*:\s*([^;}]+)/i.exec(body)?.[1]?.trim();
    let best = null;
    for (const match of body.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)(?:\s*format\(\s*["']?([^"')]+)["']?\s*\))?/gi)) {
      const rawUrl = match[1].trim();
      const format = (match[2]?.trim().toLowerCase() || extensionFormat(rawUrl));
      if (!(format in FORMAT_RANK)) continue;
      const rank = FORMAT_RANK[format];
      if (best && best.rank <= rank) continue;
      if (rawUrl.startsWith('data:')) {
        best = { url: rawUrl, format, rank };
        continue;
      }
      try {
        best = { url: new URL(rawUrl, baseUrl).href, format, rank };
      } catch {
        // Ignore malformed font URLs and keep looking for a usable source.
      }
    }
    if (best) result.push({ family, weight, style, url: best.url, format: best.format, unicodeRange });
  }
  return result;
}

function extensionFormat(url) {
  const extension = /\.(woff2|woff|otf|ttf)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase();
  return extension === 'otf' ? 'opentype' : extension === 'ttf' ? 'truetype' : extension || '';
}

function validFont(bytes, format) {
  if (bytes.length < 8) return false;
  const magic = bytes.toString('latin1', 0, 4);
  if (format === 'woff2') return magic === 'wOF2';
  if (format === 'woff') return magic === 'wOFF';
  if (format === 'opentype') return magic === 'OTTO';
  return format === 'truetype' && (bytes.readUInt32BE(0) === 0x00010000 || magic === 'true');
}

function formatFromUrl(url) {
  const extension = /\.(woff2|woff|otf|ttf)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase();
  return extension === 'otf' ? 'opentype' : extension === 'ttf' ? 'truetype' : extension || '';
}

function coversLatin(range) {
  return !range || /u\+0(?:0|1)?[0-9a-f]{2}\b|u\+0000/i.test(range);
}

function faceKey(face) {
  return `${face.family.toLowerCase()}|${face.weight}|${face.style}`;
}

function fileSlug(family, weight, style) {
  const name = family.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'font';
  const normalizedWeight = weight.replace(/\s+/g, '-');
  const normalizedStyle = style === 'normal' ? '' : `-${style.replace(/[^a-z]/gi, '')}`;
  return `${name}-${normalizedWeight}${normalizedStyle}`;
}

async function fetchWithHeaders(url, options, headers, limits = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return safeFetch(url, {
    ...options,
    ...limits,
    fetchImpl: (input, init) => fetchImpl(input, { ...init, headers }),
  });
}

async function fetchFont(face, options) {
  if (face.url.startsWith('data:')) {
    const match = /^data:[^,;]*(;base64)?,([\s\S]*)$/.exec(face.url);
    if (!match) return null;
    try {
      return match[1] ? Buffer.from(match[2], 'base64') : Buffer.from(decodeURIComponent(match[2]), 'utf8');
    } catch {
      return null;
    }
  }
  try {
    const result = await fetchWithHeaders(face.url, options, {
      'User-Agent': USER_AGENT,
      Accept: '*/*',
      'Sec-Fetch-Dest': 'font',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Site': 'cross-site',
      ...(face.referer ? { Referer: face.referer } : {}),
    }, { maxBytes: MAX_FILE_BYTES, timeoutMs: FETCH_TIMEOUT_MS });
    return result.bytes.length ? result.bytes : null;
  } catch {
    return null;
  }
}

async function harvestFonts(css, brandDir, preferredFamilies, options) {
  const existing = readManifest(path.join(brandDir, 'fonts', 'manifest.json'));
  const seen = new Set(existing.map(faceKey));
  const byKey = new Map();
  for (const ref of parseFontFaces(css, 'https://fonts.gstatic.com/')) {
    const key = faceKey(ref);
    if (seen.has(key)) continue;
    const current = byKey.get(key);
    if (!current || (!coversLatin(current.unicodeRange) && coversLatin(ref.unicodeRange))) {
      byKey.set(key, ref);
    }
  }

  const rank = face => {
    const index = preferredFamilies.indexOf(face.family.toLowerCase());
    return index === -1 ? preferredFamilies.length : index;
  };
  const queue = [...byKey.values()].sort((left, right) => rank(left) - rank(right));
  let total = existing.reduce((sum, face) => sum + face.bytes, 0);
  const added = [];
  const fontsDir = path.join(brandDir, 'fonts');
  for (const face of queue) {
    if (existing.length + added.length >= MAX_FILES || total >= MAX_TOTAL_BYTES) break;
    const bytes = await fetchFont({
      ...face,
      referer: face.url.startsWith('data:') ? undefined : 'https://fonts.gstatic.com/',
    }, options);
    if (!bytes || !validFont(bytes, face.format) || total + bytes.length > MAX_TOTAL_BYTES) continue;
    const extension = FORMAT_EXT[face.format] ?? '.woff2';
    let file = `${fileSlug(face.family, face.weight, face.style)}${extension}`;
    if (fs.existsSync(path.join(fontsDir, file))) {
      file = `${fileSlug(face.family, face.weight, face.style)}-${existing.length + added.length}${extension}`;
    }
    fs.mkdirSync(fontsDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(fontsDir, file), bytes, { mode: 0o600 });
    total += bytes.length;
    added.push({
      family: face.family,
      weight: face.weight,
      style: face.style,
      file,
      format: face.format,
      sourceUrl: face.url.startsWith('data:') ? 'data:(inlined in site CSS)' : face.url,
      bytes: bytes.length,
      ...(face.unicodeRange ? { unicodeRange: face.unicodeRange } : {}),
    });
  }
  if (added.length === 0) return existing;

  const all = [...existing, ...added];
  fs.mkdirSync(fontsDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(fontsDir, 'manifest.json'), JSON.stringify({ format: 'brand-fonts/1', files: all }, null, 2));
  fs.writeFileSync(path.join(fontsDir, 'fonts.css'), `${renderFontCss(all)}\n`);
  return all;
}

function renderFontCss(files) {
  return files.map(face => [
    '@font-face {',
    `  font-family: "${face.family.replace(/"/g, '')}";`,
    `  src: url("./${face.file}") format("${face.format}");`,
    `  font-weight: ${face.weight};`,
    `  font-style: ${face.style};`,
    ...(face.unicodeRange ? [`  unicode-range: ${face.unicodeRange};`] : []),
    '  font-display: swap;',
    '}',
  ].join('\n')).join('\n');
}
