import fs from 'node:fs';
import path from 'node:path';
import { safeFetch } from './safe-fetch.mjs';

const HTML_CAP = 6_000_000;
const CSS_CAP = 400_000;
const MAX_CSS_FILES = 6;
const MAX_LOGOS = 6;
const MAX_IMAGES = 12;
const MAX_FONT_FILES = 16;
const MAX_FONT_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_FONT_BYTES = 12 * 1024 * 1024;

// porta de apps/daemon/src/brands/prefetch.ts:772
export async function prefetchBrand(url, opts = {}) {
  if (opts.signal?.aborted) throw abortError(opts.signal);
  const options = {
    fetchImpl: opts.fetchImpl,
    lookup: opts.lookup,
    timeoutMs: opts.timeoutMs ?? 8_000,
    maxBytes: opts.maxBytes ?? HTML_CAP,
    signal: opts.signal,
  };
  const page = await safeFetch(url, options);
  if (opts.signal?.aborted) throw abortError(opts.signal);
  const html = page.bytes.toString('utf8').slice(0, HTML_CAP);
  const finalUrl = page.url || url;
  return harvestFromHtml(html, finalUrl, opts.brandDir, { ...options, url, cssSeed: '' });
}

// porta de apps/daemon/src/brands/prefetch.ts:1044 — o DOM/CSS lido da aba do navegador depois da barreira anti-bot
// passa pela MESMA colheita da página baixada (OD067 · `POST /marcas/:id/extract-from-html`).
export async function prefetchFromHtml(html, css, baseUrl, brandDir, opts = {}) {
  if (!html || !html.trim()) return null;
  let resolvedBase = baseUrl;
  try {
    resolvedBase = new URL(baseUrl).href;
  } catch {
    // Keep the raw string; downstream `new URL(..., baseUrl)` calls guard themselves.
  }
  return harvestFromHtml(html.slice(0, HTML_CAP), resolvedBase, brandDir, {
    fetchImpl: opts.fetchImpl,
    lookup: opts.lookup,
    timeoutMs: opts.timeoutMs ?? 8_000,
    maxBytes: HTML_CAP,
    url: baseUrl,
    cssSeed: css ?? '',
  });
}

// porta de apps/daemon/src/brands/prefetch.ts:823
async function harvestFromHtml(html, finalUrl, dir, options) {
  const { url } = options;
  if (dir) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const blocked = isChallengePage(html);
  const css = blocked ? '' : await collectCss(html, finalUrl, options);
  const title = textOf(match(html, /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i));
  const description = metaContent(html, 'description') || metaContent(html, 'og:description');
  const siteName = metaContent(html, 'og:site_name') || metaContent(html, 'og:title');
  const colors = collectColors(css);
  const fonts = collectFonts(css);
  const fontFiles = await collectFontFiles(css, finalUrl, dir, options);
  const headings = collectText(html, /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/gi);
  const paragraphs = collectText(html, /<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)
    .filter(value => value.length > 40).slice(0, 12);
  const navLabels = collectText(html, /<nav\b[^>]*>([\s\S]*?)<\/nav\s*>/gis)
    .flatMap(nav => collectText(nav, /<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi));
  const logos = blocked ? [] : await collectImages(html, finalUrl, dir, 'logo', MAX_LOGOS, options);
  const images = blocked ? [] : await collectImages(html, finalUrl, dir, 'image', MAX_IMAGES, options);
  const fontFaceFamilies = [...new Set([...css.matchAll(/@font-face\s*\{([^}]+)\}/gi)]
    .map(entry => /font-family\s*:\s*["']?([^;"'}]+)["']?/i.exec(entry[1])?.[1]?.trim())
    .filter(Boolean))];
  const googleFontsUrls = [...new Set([...html.matchAll(/<link\b[^>]*>/gi)]
    .map(entry => attr(entry[0], 'href'))
    .filter(href => href && /fonts\.googleapis\.com/i.test(href))
    .map(href => absoluteUrl(href, finalUrl)).filter(Boolean))].slice(0, 2);
  const extraPages = blocked ? [] : await collectExtraPages(html, finalUrl, options);
  const brand = {
    name: blocked ? new URL(finalUrl).hostname : title || new URL(finalUrl).hostname,
    title,
    siteName,
    description,
    colors,
    fonts,
    fontFiles,
    fontFaceFamilies,
    googleFontsUrls,
    headings: blocked ? [] : headings,
    paragraphs: blocked ? [] : paragraphs,
    navLabels: blocked ? [] : navLabels,
    logos: blocked ? [] : logos,
    images: blocked ? [] : images,
    extraPages,
    blocked,
  };
  if (blocked) {
    brand.title = '';
    brand.siteName = '';
    brand.description = '';
    brand.colors = [];
    brand.fonts = [];
  }
  const materialMd = buildMaterial(brand, finalUrl);
  if (dir) {
    const materialDir = path.join(dir, 'prefetch');
    fs.mkdirSync(materialDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(materialDir, 'material.md'), materialMd, { mode: 0o600 });
    fs.writeFileSync(path.join(materialDir, 'page.html'), html, { mode: 0o600 });
    fs.writeFileSync(path.join(materialDir, 'styles.css'), css.slice(0, 2_000_000),
      { mode: 0o600 });
  }
  return {
    url, finalUrl, html, brand, title: brand.title,
    description: brand.description, colors: brand.colors, fonts: brand.fonts,
    headings: brand.headings, paragraphs: brand.paragraphs, navLabels: brand.navLabels,
    fontFiles: brand.fontFiles,
    fontFaceFamilies: brand.fontFaceFamilies, googleFontsUrls: brand.googleFontsUrls,
    extraPages: brand.extraPages, screenshot: null,
    logos: brand.logos, images: brand.images, blocked,
    thin: blocked || colors.length < 3 || (!headings.length && !description), materialMd,
  };
}

function abortError(signal) {
  if (typeof signal.throwIfAborted === 'function') signal.throwIfAborted();
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Aborted', 'AbortError');
}

async function collectCss(html, baseUrl, options) {
  const chunks = options.cssSeed?.trim() ? [options.cssSeed] : [];
  chunks.push(...[...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map(entry => entry[1]));
  const urls = [];
  for (const tag of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attr(tag[0], 'rel');
    const href = attr(tag[0], 'href');
    if (href && rel?.toLowerCase().split(/\s+/).includes('stylesheet')) {
      urls.push(absoluteUrl(href, baseUrl));
    }
  }
  for (const url of urls.filter(Boolean).slice(0, MAX_CSS_FILES)) {
    try {
      const fetched = await safeFetch(url, { ...options, maxBytes: CSS_CAP });
      chunks.push(fetched.bytes.toString('utf8'));
    } catch {
      // CSS is best-effort; unsafe or unavailable origins are omitted.
    }
  }
  return chunks.join('\n').slice(0, 2_000_000);
}

async function collectExtraPages(html, baseUrl, options) {
  const pages = [];
  const host = new URL(baseUrl).host;
  const candidates = [];
  for (const nav of html.matchAll(/<nav\b[^>]*>([\s\S]*?)<\/nav\s*>/gi)) {
    for (const link of nav[1].matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
      const href = attr(link[1], 'href');
      const target = href && absoluteUrl(href, baseUrl);
      if (!target || new URL(target).host !== host ||
          !/\/(about|company|pricing|product|features|story|mission)\b/i.test(target)) continue;
      candidates.push({ url: target, label: textOf(link[2]) });
    }
  }
  for (const candidate of candidates.slice(0, 2)) {
    try {
      const fetched = await safeFetch(candidate.url, { ...options, maxBytes: HTML_CAP });
      const source = fetched.bytes.toString('utf8');
      const title = textOf(match(source, /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i));
      const text = [
        ...collectText(source, /<h[12]\b[^>]*>([\s\S]*?)<\/h[12]\s*>/gi),
        ...collectText(source, /<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)
          .filter(value => value.length > 40),
      ].join('\n').slice(0, 2_000);
      if (text) pages.push({ url: candidate.url, title, text });
    } catch {
      // Supplemental voice pages are best-effort.
    }
  }
  return pages;
}

function collectColors(css) {
  const counts = new Map();
  for (const match of css.matchAll(/(?:^|[;:{\s])(?:--[\w-]+\s*:\s*)?(#[\da-f]{3,8})\b/gi)) {
    const hex = match[1].toLowerCase();
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  return [...counts].map(([hex, count]) => ({ hex, count, extreme: isExtreme(hex) }))
    .sort((a, b) => b.count - a.count).slice(0, 32);
}

function collectFonts(css) {
  const counts = new Map();
  for (const match of css.matchAll(/font-family\s*:\s*([^;}]+)/gi)) {
    const family = match[1].replace(/!important/gi, '').split(',')[0]
      .trim().replace(/^['"]|['"]$/g, '');
    if (family && family.length < 160 && !/icon|awesome|glyph|symbols|emoji/i.test(family)) {
      counts.set(family, (counts.get(family) ?? 0) + 1);
    }
  }
  return [...counts].map(([family, count]) => ({ family, count }))
    .sort((a, b) => b.count - a.count).slice(0, 20);
}

async function collectImages(html, baseUrl, dir, kind, limit, options) {
  const folder = path.join(dir ?? '.', kind === 'logo' ? 'logos' : 'imagery');
  const results = [];
  for (const image of html.matchAll(/<(?:img|source)\b([^>]*)>/gi)) {
    const attrs = image[1];
    const src = attr(attrs, 'src') || attr(attrs, 'data-src') || attr(attrs, 'srcset')?.split(',')[0]?.trim().split(/\s+/)[0];
    if (!src || /^(?:data:|javascript:)/i.test(src)) continue;
    const isLogo = /logo|brand|wordmark/i.test(`${attr(attrs, 'alt') ?? ''} ${attrs}`);
    if ((kind === 'logo') !== isLogo) continue;
    const resolved = absoluteUrl(src, baseUrl);
    if (!resolved) continue;
    try {
      const fetched = await safeFetch(resolved, { ...options, maxBytes: 2_000_000 });
      const bytes = fetched.bytes;
      const ext = extension(fetched.response.headers?.get?.('content-type'), resolved);
      const file = `${kind}-${results.length + 1}${ext}`;
      if (dir) {
        fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
        fs.writeFileSync(path.join(folder, file), bytes, { mode: 0o600 });
      }
      results.push({ file, sourceUrl: resolved, kind, bytes: bytes.length,
        contentType: fetched.response.headers?.get?.('content-type') ?? '' });
      if (results.length >= limit) break;
    } catch {
      // Unsafe, oversized, or unavailable assets are excluded from the harvest.
    }
  }
  return results;
}

async function collectFontFiles(css, baseUrl, dir, options) {
  const faces = [];
  for (const block of css.matchAll(/@font-face\s*\{([^}]+)\}/gi)) {
    const body = block[1];
    const family = /font-family\s*:\s*["']?([^;"'}]+)["']?/i.exec(body)?.[1]?.trim();
    const weight = /font-weight\s*:\s*([^;}]+)/i.exec(body)?.[1]?.trim() || '400';
    const style = /font-style\s*:\s*([^;}]+)/i.exec(body)?.[1]?.trim() || 'normal';
    if (!family || /icon|awesome|glyph|symbols|emoji|icomoon|fontello/i.test(family)) continue;
    for (const entry of body.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)(?:\s*format\(\s*["']?([^"')]+)["']?\s*\))?/gi)) {
      const format = (entry[2] || fontFormat(entry[1])).toLowerCase();
      if (!['woff2', 'woff', 'opentype', 'truetype'].includes(format)) continue;
      const url = absoluteUrl(entry[1], baseUrl);
      if (url) faces.push({ family, weight, style, format, url });
      if (format === 'woff2') break;
    }
  }
  const seen = new Set();
  const files = [];
  let total = 0;
  for (const face of faces) {
    if (files.length >= MAX_FONT_FILES || total >= MAX_TOTAL_FONT_BYTES) break;
    const key = `${face.family.toLowerCase()}|${face.weight}|${face.style}`;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const fetched = await safeFetch(face.url, { ...options, maxBytes: MAX_FONT_BYTES });
      const bytes = fetched.bytes;
      if (!validFont(bytes, face.format) || total + bytes.length > MAX_TOTAL_FONT_BYTES) continue;
      const file = `${slug(face.family)}-${slug(face.weight)}${face.style === 'normal'
        ? '' : `-${slug(face.style)}`}.${fontExtension(face.format)}`;
      if (dir) {
        const folder = path.join(dir, 'fonts');
        fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
        fs.writeFileSync(path.join(folder, file), bytes, { mode: 0o600 });
      }
      total += bytes.length;
      files.push({ ...face, file, bytes: bytes.length });
    } catch {
      // Font downloads are best-effort; unsafe or invalid faces are omitted.
    }
  }
  if (dir && files.length) {
    const folder = path.join(dir, 'fonts');
    fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({
      format: 'brand-fonts/1', files,
    }, null, 2), { mode: 0o600 });
  }
  return files;
}

function fontFormat(url) {
  const extension = /\.(woff2|woff|otf|ttf)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase();
  return extension === 'otf' ? 'opentype' : extension === 'ttf' ? 'truetype' : extension || '';
}

function fontExtension(format) {
  return { woff2: 'woff2', woff: 'woff', opentype: 'otf', truetype: 'ttf' }[format];
}

function validFont(bytes, format) {
  if (bytes.length < 8) return false;
  const magic = bytes.toString('latin1', 0, 4);
  if (format === 'woff2') return magic === 'wOF2';
  if (format === 'woff') return magic === 'wOFF';
  if (format === 'opentype') return magic === 'OTTO';
  return format === 'truetype' && (bytes.readUInt32BE(0) === 0x00010000 || magic === 'true');
}

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'font';
}

function buildMaterial(brand, url) {
  return [
    `# Brand material: ${brand.name}`,
    '', `Source: ${url}`, '',
    `Description: ${brand.description || '(none)'}`,
    `Colors: ${brand.colors.map(color => color.hex).join(', ') || '(none)'}`,
    `Fonts: ${brand.fonts.map(font => font.family).join(', ') || '(none)'}`,
    `Logos: ${brand.logos.map(item => item.file).join(', ') || '(none)'}`,
    `Images: ${brand.images.map(item => item.file).join(', ') || '(none)'}`,
    '', '## Headings', ...brand.headings.map(value => `- ${value}`),
    '', '## Body copy', ...brand.paragraphs.map(value => `- ${value}`),
  ].join('\n');
}

function isChallengePage(html) {
  const source = html.toLowerCase();
  return /just a moment|checking your browser|verify you are human|security verification/.test(source) ||
    /window\._cf_chl_opt|cf-turnstile/.test(source) &&
      collectText(html, /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/gi).length < 3;
}

function collectText(html, pattern) {
  return [...html.matchAll(pattern)].map(entry => textOf(entry[1])).filter(Boolean);
}

function textOf(value = '') {
  return decodeEntities(String(value).replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}

function metaContent(html, name) {
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = attr(tag[0], 'name') || attr(tag[0], 'property');
    if (key?.toLowerCase() === name.toLowerCase()) return decodeEntities(attr(tag[0], 'content') ?? '');
  }
  return '';
}

function attr(tag, name) {
  const match = new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, 'i').exec(tag);
  return match?.[2];
}

function match(value, pattern) {
  return pattern.exec(value)?.[1] ?? '';
}

function absoluteUrl(value, base) {
  try { return new URL(decodeEntities(value), base).href; } catch { return null; }
}

function decodeEntities(value) {
  return value.replace(/&amp;/gi, '&').replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
}

function isExtreme(hex) {
  const full = hex.length === 4 ? `#${[...hex.slice(1)].map(c => c + c).join('')}` : hex;
  if (full.length !== 7) return false;
  const value = full.slice(1).match(/.{2}/g).map(part => parseInt(part, 16));
  return value.every(channel => channel >= 245) || value.every(channel => channel <= 16);
}

function extension(contentType = '', url = '') {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  const byMime = { 'image/svg+xml': '.svg', 'image/png': '.png', 'image/jpeg': '.jpg',
    'image/webp': '.webp', 'image/gif': '.gif', 'image/x-icon': '.ico' }[mime];
  return byMime || /\.(svg|png|jpe?g|webp|gif|ico)(?:[?#]|$)/i.exec(url)?.[0]
    ?.replace(/[?#].*$/, '').replace(/^.*(\.[^.]+)$/, '$1') || '.bin';
}

