// Porta do lado de LEITURA de apps/daemon/src/brands/fonts.ts: o que o motor de marca usa para inlinar as
// fontes auto-hospedadas (manifest em <brandDir>/fonts/) nos documentos do sistema. O download
// (harvestFonts/selfHostGoogleFonts) é OD064 e mora em ../fonts.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { findRealTagEnd, HTML_TAG_PATTERNS } from './html-injection-points.mjs';

// porta de apps/daemon/src/brands/fonts.ts:163
function fontsDir(brandDir) {
  return path.join(brandDir, 'fonts');
}

// porta de apps/daemon/src/brands/fonts.ts:167
export function readFontManifest(brandDir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(fontsDir(brandDir), 'manifest.json'), 'utf8'));
    return Array.isArray(m.files) ? m.files : [];
  } catch {
    return [];
  }
}

/** Re-emit @font-face rules for the manifest, urls prefixed by `urlPrefix`. */
// porta de apps/daemon/src/brands/fonts.ts:189
export function fontFaceCss(files, urlPrefix) {
  return files
    .map((f) =>
      [
        '@font-face {',
        `  font-family: "${f.family.replace(/"/g, '')}";`,
        `  src: url("${urlPrefix}${f.file}") format("${f.format}");`,
        `  font-weight: ${f.weight};`,
        `  font-style: ${f.style};`,
        ...(f.unicodeRange ? [`  unicode-range: ${f.unicodeRange};`] : []),
        '  font-display: swap;',
        '}',
      ].join('\n'),
    )
    .join('\n');
}

/** Inline self-hosted @font-face rules into a rendered HTML document. */
// porta de apps/daemon/src/brands/fonts.ts:207
export function injectFontFaces(html, files, urlPrefix) {
  if (files.length === 0) return html;
  const css = fontFaceCss(files, urlPrefix);
  const tag = `<style data-brand-fonts>\n${css}\n</style>`;
  // Structural lookup, not a text match: a `<head>` an author wrote into a
  // script string is not this document's head, and a bare `/<head[^>]*>/` also
  // matches `<header>` (nexu-io/open-design#7410).
  const headEnd = findRealTagEnd(html, HTML_TAG_PATTERNS.headOpen);
  if (headEnd >= 0) return `${html.slice(0, headEnd)}\n${tag}${html.slice(headEnd)}`;
  return tag + html;
}
