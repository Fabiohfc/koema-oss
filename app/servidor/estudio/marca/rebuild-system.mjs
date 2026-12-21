// Porta de apps/daemon/src/brands/system.ts: regenera `<brandsRoot>/<id>/system/` a partir de brand.json
// (+ overrides persistidos em brand.json.seed) com o motor de marca do OD portado em ./engine/.
import fs from 'node:fs';
import path from 'node:path';

import { assertDeckLayoutSafe } from './engine/deck-layout.mjs';
import { injectFontFaces, readFontManifest } from './engine/fonts.mjs';
import { readBrand, resolveBrandFile, writeBrand } from './store.mjs';
import { buildBrandSystem, writeBrandSystem } from './engine/build.mjs';
import { deriveTokens, defaultThemeAlgorithm } from './engine/derive.mjs';
import { tokensToCssVars, tokensToJson, tokensToThemeJson } from './engine/export.mjs';
import { renderKitPage } from './engine/kit.mjs';
import { brandFontAssets, renderArtifact, renderArtifactGallery } from './engine/artifacts/index.mjs';

// porta de apps/daemon/src/brands/system.ts:27
export const BRAND_ARTIFACT_KINDS = [
  'landing',
  'deck',
  'poster',
  'email',
  'newsletter',
  'form',
];

// porta de apps/daemon/src/brands/schema.ts:14
const SEED_FIELD_TYPES = {
  colorPrimary: 'string',
  colorSuccess: 'string',
  colorWarning: 'string',
  colorError: 'string',
  colorInfo: 'string',
  colorLink: 'string',
  colorTextBase: 'string',
  colorBgBase: 'string',
  fontFamily: 'string',
  fontFamilyCode: 'string',
  fontSize: 'number',
  borderRadius: 'number',
  sizeUnit: 'number',
  sizeStep: 'number',
  controlHeight: 'number',
  lineWidth: 'number',
  motionUnit: 'number',
  motionBase: 'number',
  wireframe: 'boolean',
  motion: 'boolean',
};

// porta de apps/daemon/src/brands/schema.ts:37
export function sanitizeSeedOverrides(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const input = raw;
  const out = {};
  for (const [key, expected] of Object.entries(SEED_FIELD_TYPES)) {
    const value = input[key];
    if (value === undefined || typeof value !== expected) continue;
    if (expected === 'number' && !Number.isFinite(value)) continue;
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

// porta de apps/daemon/src/brands/system.ts:38
function brandRoot(brandsRoot, id) {
  const dir = resolveBrandFile(brandsRoot, id, []);
  if (!dir) throw new Error(`invalid brand id: ${id}`);
  return dir;
}

// porta de apps/daemon/src/brands/system.ts:44
export function brandSystemDir(brandsRoot, id) {
  return path.join(brandRoot(brandsRoot, id), 'system');
}

// porta de apps/daemon/src/brands/system.ts:48
function reassembleWithSeed(base, brand, seed, fontFiles) {
  const themes = {
    default: deriveTokens(seed, 'default'),
    dark: deriveTokens(seed, 'dark'),
    compact: deriveTokens(seed, 'compact'),
  };
  const withFonts = (html, depth) =>
    injectFontFaces(html, fontFiles, depth === 1 ? '../fonts/' : '../../fonts/');

  const files = { ...base.files };
  files['seed.json'] = JSON.stringify(seed, null, 2);
  files['tokens.default.json'] = tokensToJson(themes.default);
  files['tokens.dark.json'] = tokensToJson(themes.dark);
  files['tokens.compact.json'] = tokensToJson(themes.compact);
  files['variables.css'] =
    tokensToCssVars(themes.default, ':root') + '\n' + tokensToCssVars(themes.dark, '.dark');
  files['variables.dark.css'] = tokensToCssVars(themes.dark, ':root');
  files['scripts/apply-design-tokens.mjs'] = applyDesignTokensScript();
  files['theme.json'] = tokensToThemeJson(seed, defaultThemeAlgorithm(seed));
  const fonts = brandFontAssets(brand);
  files['kit.html'] = withFonts(
    renderKitPage(themes.default, {
      title: `${brand.name} - component kit`,
      brandName: brand.name,
      fontLinks: fonts.links,
      displayFamily: fonts.displayFamily,
    }),
    1,
  );
  files['kit.dark.html'] = withFonts(
    renderKitPage(themes.dark, {
      title: `${brand.name} - component kit (dark)`,
      brandName: brand.name,
      fontLinks: fonts.links,
      displayFamily: fonts.displayFamily,
    }),
    1,
  );
  for (const kind of BRAND_ARTIFACT_KINDS) {
    files[`artifacts/${kind}.html`] = withFonts(renderArtifact(kind, brand, themes.default), 2);
  }
  files['index.html'] = withFonts(
    renderArtifactGallery(brand, themes.default, {
      decorate: (html) => injectFontFaces(html, fontFiles, '../fonts/'),
    }),
    1,
  );
  return { slug: base.slug, seed, themes, files };
}

// porta de apps/daemon/src/brands/system.ts:101
function applyDesignTokensScript() {
  return `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const target = process.argv[2];
if (!target) {
  console.error('Usage: node scripts/apply-design-tokens.mjs <target-css-path>');
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(here, '..', 'variables.css');
const destination = path.resolve(process.cwd(), target);
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.copyFileSync(source, destination);
console.log(\`Copied design tokens to \${destination}\`);
`;
}

// porta de apps/daemon/src/brands/system.ts:124
// `deps.buildBrandSystem` existe só para teste: o motor real sempre gera um deck válido, então os ramos do guard
// (system.ts:149-150: deck reprovado / sem deck) só são exercitáveis trocando o motor.
export async function rebuildSystem(brandsRoot, id, seedOverrides, deps = {}) {
  const build = deps.buildBrandSystem ?? buildBrandSystem;
  const brand = readBrand(brandsRoot, id);
  if (!brand) throw new Error(`brand.json not found for brand "${id}"`);

  if (seedOverrides !== undefined) {
    const merged = sanitizeSeedOverrides({ ...brand.seed, ...seedOverrides });
    if (merged) brand.seed = merged;
    else delete brand.seed;
    writeBrand(brandsRoot, id, brand);
  }

  const overrides = sanitizeSeedOverrides(brand.seed);
  const fontFiles = readFontManifest(brandRoot(brandsRoot, id));
  let system = build(brand, { fontFiles });
  if (overrides) {
    system = reassembleWithSeed(system, brand, { ...system.seed, ...overrides }, fontFiles);
  }

  // Layout-validation guard: the deck lays content on fixed-size 16:9 slides,
  // so a regressed template can clip / truncate / overflow brand copy. Block
  // the rebuild before anything is written when the no-clip invariants fail.
  const deckHtml = system.files['artifacts/deck.html'];
  if (deckHtml) assertDeckLayoutSafe(deckHtml);

  const outDir = brandSystemDir(brandsRoot, id);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const written = writeBrandSystem(system, outDir);
  return {
    themes: Object.keys(system.themes),
    files: written.map((abs) => path.relative(outDir, abs)).sort(),
  };
}
