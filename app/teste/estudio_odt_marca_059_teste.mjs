// OD059 · rebuildSystem (apps/daemon/src/brands/system.ts:124) e o que ele chama.
// O OD não tem teste que chame `rebuildSystem` (brand-extraction-engine.test.ts só o cita em comentário). Pela regra 5
// os casos abaixo cobrem cada ramo do fonte — cada nome cita o arquivo:linha do OD que exercita. Os casos do OD que
// exercitam as funções chamadas pelo rebuild foram portados como estão: qa-deck-layout.test.ts (9 casos, guard do
// deck) e brand-extraction-engine.test.ts:211/242/263/295 (motor: derive/build/theme.json, o 295 trava o caminho de
// override do rebuild).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  brandSystemDir,
  rebuildSystem,
  sanitizeSeedOverrides,
} from '../servidor/estudio/marca/rebuild-system.mjs';
import { buildBrandSystem } from '../servidor/estudio/marca/engine/build.mjs';
import { defaultSeed } from '../servidor/estudio/marca/engine/seed.mjs';
import { defaultThemeAlgorithm, deriveTokens } from '../servidor/estudio/marca/engine/derive.mjs';
import { tokensToJson, tokensToThemeJson } from '../servidor/estudio/marca/engine/export.mjs';
import { injectFontFaces, readFontManifest } from '../servidor/estudio/marca/engine/fonts.mjs';
import { analyseDeckLayout, assertDeckLayoutSafe } from '../servidor/estudio/marca/engine/deck-layout.mjs';
import { validateBrand } from '../servidor/estudio/marca/validate.mjs';

// VALID_BRAND de brand-extraction-engine.test.ts:105.
const VALID_BRAND = {
  name: 'Acme',
  tagline: 'We make things',
  description: 'Acme makes excellent things for everyone.',
  sourceUrl: 'https://acme.com/',
  logo: { primary: null, alternates: [], notes: '' },
  colors: [
    { role: 'background', hex: '#f5f4ed', oklch: 'oklch(96% 0.01 90)', name: 'Parchment', usage: 'page background' },
    { role: 'surface', hex: '#ffffff', oklch: 'oklch(100% 0 0)', name: 'Card', usage: 'cards' },
    { role: 'foreground', hex: '#141413', oklch: 'oklch(17% 0.005 90)', name: 'Ink', usage: 'text' },
    { role: 'muted', hex: '#87867f', oklch: 'oklch(60% 0.01 90)', name: 'Stone', usage: 'secondary text' },
    { role: 'border', hex: '#e8e6dc', oklch: 'oklch(92% 0.01 90)', name: 'Hairline', usage: 'borders' },
    { role: 'accent', hex: '#d97757', oklch: 'oklch(67% 0.13 40)', name: 'Terracotta', usage: 'CTAs' },
    { role: 'accent-secondary', hex: '#3d7a4f', oklch: 'oklch(50% 0.09 150)', name: 'Moss', usage: 'success' },
  ],
  typography: {
    display: { family: 'Tiempos', fallbacks: ['Georgia', 'serif'], weights: [400, 600] },
    body: { family: 'Inter', fallbacks: ['system-ui'], weights: [400, 700] },
  },
  voice: { adjectives: [], tone: '', messagingPillars: [], vocabulary: { use: [], avoid: [] } },
  imagery: { style: '', subjects: [], treatment: '', avoid: [], samples: [] },
  layout: { radius: '', borderWeight: '', spacing: '', postureRules: [] },
};

const FONT_FILE = {
  family: 'Inter', weight: '400', style: 'normal', file: 'inter-400.woff2', format: 'woff2', sourceUrl: 'x', bytes: 8,
};

function fixture(brand = VALID_BRAND, id = 'acme') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od059-'));
  const brandsRoot = path.join(root, 'brands');
  const brandDir = path.join(brandsRoot, id);
  fs.mkdirSync(brandDir, { recursive: true });
  if (brand !== null) fs.writeFileSync(path.join(brandDir, 'brand.json'), JSON.stringify(brand, null, 2));
  return { root, brandsRoot, brandDir, systemDir: path.join(brandDir, 'system') };
}

function cleanup(t, f) {
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
}

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

function readJson(file) {
  return JSON.parse(readText(file));
}

function writeManifest(brandDir, content) {
  fs.mkdirSync(path.join(brandDir, 'fonts'), { recursive: true });
  fs.writeFileSync(path.join(brandDir, 'fonts', 'manifest.json'), content);
}

describe('OD059 · rebuildSystem (system.ts:124, casos derivados do fonte)', () => {
  test('system.ts:129-130 · sem brand.json, id inválido ou JSON quebrado (store.ts:88 readJson → null) lança not found',
    async t => {
      const f = fixture(null);
      cleanup(t, f);
      await assert.rejects(rebuildSystem(f.brandsRoot, 'acme'), /^Error: brand\.json not found for brand "acme"$/);
      await assert.rejects(rebuildSystem(f.brandsRoot, '../escape'), /brand\.json not found for brand "\.\.\/escape"/);
      fs.writeFileSync(path.join(f.brandDir, 'brand.json'), '{broken');
      await assert.rejects(rebuildSystem(f.brandsRoot, 'acme'), /brand\.json not found for brand "acme"/);
      assert.equal(fs.existsSync(f.systemDir), false);
    });

  test('system.ts:38-41 · brandRoot/brandSystemDir recusa id inválido e resolve <brand>/system', () => {
    assert.throws(() => brandSystemDir('/tmp/brands', '../escape'), /^Error: invalid brand id: \.\.\/escape$/);
    assert.equal(brandSystemDir('/tmp/brands', 'acme'), path.resolve('/tmp/brands/acme/system'));
  });

  test('system.ts:132 (sem overrides) + :141 · não regrava brand.json e grava exatamente o buildBrandSystem do motor',
    async t => {
      const f = fixture();
      cleanup(t, f);
      const brandFile = path.join(f.brandDir, 'brand.json');
      const before = readText(brandFile);
      fs.utimesSync(brandFile, new Date(1000), new Date(1000));
      const result = await rebuildSystem(f.brandsRoot, 'acme');
      assert.equal(readText(brandFile), before);
      assert.equal(fs.statSync(brandFile).mtimeMs, 1000);
      const expected = buildBrandSystem(structuredClone(VALID_BRAND), { fontFiles: [] });
      assert.deepEqual(result.files, Object.keys(expected.files).sort());
      for (const [rel, content] of Object.entries(expected.files)) {
        assert.equal(readText(path.join(f.systemDir, rel)), content, rel);
      }
      assert.match(readText(path.join(f.systemDir, 'kit.html')), /Acme — component kit/);
    });

  test('system.ts:152-158 · limpa o system/ antigo, devolve os três temas e caminhos relativos ordenados', async t => {
    const f = fixture();
    cleanup(t, f);
    fs.mkdirSync(f.systemDir, { recursive: true });
    fs.writeFileSync(path.join(f.systemDir, 'obsolete.txt'), 'stale');
    const result = await rebuildSystem(f.brandsRoot, 'acme');
    assert.equal(fs.existsSync(path.join(f.systemDir, 'obsolete.txt')), false);
    assert.deepEqual(result.themes, ['default', 'dark', 'compact']);
    assert.deepEqual(result.files, [...result.files].sort());
    for (const rel of [
      'BRAND-SYSTEM.md', 'index.html', 'kit.dark.html', 'kit.html', 'scripts/apply-design-tokens.mjs', 'seed.json',
      'theme.json', 'tokens.compact.json', 'tokens.dark.json', 'tokens.default.json', 'variables.css',
      'variables.dark.css', 'artifacts/landing.html', 'artifacts/deck.html', 'artifacts/poster.html',
      'artifacts/email.html', 'artifacts/newsletter.html', 'artifacts/form.html',
    ]) {
      assert.ok(result.files.includes(rel), rel);
      assert.equal(fs.existsSync(path.join(f.systemDir, rel)), true, rel);
    }
    assert.equal(result.files.length, 18);
  });

  test('system.ts:133-134,136 · override válido é mesclado ao seed persistido, sanitizado e gravado em brand.json',
    async t => {
      const f = fixture({ ...VALID_BRAND, seed: { controlHeight: 40, motion: false, bogus: 1 } });
      cleanup(t, f);
      await rebuildSystem(f.brandsRoot, 'acme', {
        controlHeight: 48,
        fontSize: Infinity,
        unknownToken: 'ignored',
        motion: true,
      });
      assert.deepEqual(readJson(path.join(f.brandDir, 'brand.json')).seed, { controlHeight: 48, motion: true });
    });

  test('system.ts:135-136 · override que não sobra nada apaga brand.seed e regrava brand.json', async t => {
    const f = fixture({ ...VALID_BRAND, seed: { bogus: 1 } });
    cleanup(t, f);
    await rebuildSystem(f.brandsRoot, 'acme', { fontSize: 'large' });
    const brand = readJson(path.join(f.brandDir, 'brand.json'));
    assert.equal(Object.hasOwn(brand, 'seed'), false);
    const expected = buildBrandSystem(structuredClone(VALID_BRAND), { fontFiles: [] });
    assert.equal(readText(path.join(f.systemDir, 'seed.json')), expected.files['seed.json']);
  });

  test('system.ts:139,142-143 + :48-99 · seed persistido reaplica o seed sobre o do motor em todos os derivados',
    async t => {
      const overrides = { colorPrimary: '#0055ff', controlHeight: 40 };
      const f = fixture({ ...VALID_BRAND, seed: overrides });
      cleanup(t, f);
      await rebuildSystem(f.brandsRoot, 'acme');
      const base = buildBrandSystem(structuredClone({ ...VALID_BRAND, seed: overrides }), { fontFiles: [] });
      const seed = { ...base.seed, ...overrides };
      assert.deepEqual(readJson(path.join(f.systemDir, 'seed.json')), seed);
      assert.equal(readText(path.join(f.systemDir, 'tokens.compact.json')), tokensToJson(deriveTokens(seed, 'compact')));
      assert.equal(readText(path.join(f.systemDir, 'tokens.dark.json')), tokensToJson(deriveTokens(seed, 'dark')));
      assert.equal(readText(path.join(f.systemDir, 'theme.json')), tokensToThemeJson(seed, defaultThemeAlgorithm(seed)));
      assert.match(readText(path.join(f.systemDir, 'variables.css')), /--brand-color-primary: #0055ff;/);
      assert.match(readText(path.join(f.systemDir, 'variables.css')), /\n\.dark \{/);
      // reassembleWithSeed usa hífen no título do kit (system.ts:73), o motor usa travessão (build.ts:215).
      assert.match(readText(path.join(f.systemDir, 'kit.html')), /Acme - component kit</);
      assert.match(readText(path.join(f.systemDir, 'kit.dark.html')), /Acme - component kit \(dark\)/);
      assert.match(readText(path.join(f.systemDir, 'artifacts/landing.html')), /#0055ff|--brand-color-primary/);
      // Arquivos que o reassemble não reescreve continuam do motor (system.ts:61 `{ ...base.files }`).
      assert.equal(readText(path.join(f.systemDir, 'BRAND-SYSTEM.md')), base.files['BRAND-SYSTEM.md']);
    });

  test('brand-extraction-engine.test.ts:295 · theme.json segue o tema derivado sob override só de fundo (via rebuild)',
    async t => {
      const bgOnlyDark = { ...defaultSeed, colorBgBase: '#050505' };
      assert.equal(defaultThemeAlgorithm(bgOnlyDark), 'default');
      assert.equal(deriveTokens(bgOnlyDark, 'default').colorBgContainer, '#ffffff');
      assert.equal(JSON.parse(tokensToThemeJson(bgOnlyDark, defaultThemeAlgorithm(bgOnlyDark))).algorithm, 'default');
      const fullDark = { ...defaultSeed, colorBgBase: '#050505', colorTextBase: '#f4f4f4' };
      assert.equal(defaultThemeAlgorithm(fullDark), 'dark');
      assert.equal(deriveTokens(fullDark, 'default').colorBgContainer, '#050505');
      assert.equal(JSON.parse(tokensToThemeJson(fullDark, defaultThemeAlgorithm(fullDark))).algorithm, 'dark');

      // O mesmo contrato pelo caminho real do rebuild (sanitizeSeedOverrides → reassembleWithSeed → theme.json).
      const f = fixture();
      cleanup(t, f);
      await rebuildSystem(f.brandsRoot, 'acme', { colorBgBase: '#050505', colorTextBase: '#000000' });
      assert.equal(readJson(path.join(f.systemDir, 'theme.json')).algorithm, 'default');
      assert.equal(readJson(path.join(f.systemDir, 'tokens.default.json')).colorBgContainer, '#ffffff');
      await rebuildSystem(f.brandsRoot, 'acme', { colorTextBase: '#f4f4f4' });
      assert.equal(readJson(path.join(f.systemDir, 'theme.json')).algorithm, 'dark');
      assert.equal(readJson(path.join(f.systemDir, 'tokens.default.json')).colorBgContainer, '#050505');
    });

  test('system.ts:140 + fonts.ts:167,207 · manifest de fontes vira @font-face com url relativa (motor e reassemble)',
    async t => {
      for (const seed of [undefined, { controlHeight: 40 }]) {
        const f = fixture(seed ? { ...VALID_BRAND, seed } : VALID_BRAND);
        cleanup(t, f);
        writeManifest(f.brandDir, JSON.stringify({ format: 'brand-fonts/1', files: [FONT_FILE] }));
        await rebuildSystem(f.brandsRoot, 'acme');
        for (const rel of ['kit.html', 'kit.dark.html', 'index.html']) {
          const html = readText(path.join(f.systemDir, rel));
          assert.match(html, /<style data-brand-fonts>/, rel);
          assert.match(html, /url\("\.\.\/fonts\/inter-400\.woff2"\) format\("woff2"\)/, rel);
        }
        const deck = readText(path.join(f.systemDir, 'artifacts', 'deck.html'));
        assert.match(deck, /url\("\.\.\/\.\.\/fonts\/inter-400\.woff2"\)/);
        // O manifest fica no diretório da marca, fora do system/ (system.ts:140 só lê).
        assert.equal(fs.existsSync(path.join(f.systemDir, 'fonts')), false);
      }
    });

  test('fonts.ts:167-175 · manifest ausente, inválido ou sem `files` array não injeta fonte', async t => {
    for (const content of [null, '{broken', JSON.stringify({ files: 'nope' })]) {
      const f = fixture();
      cleanup(t, f);
      if (content !== null) writeManifest(f.brandDir, content);
      assert.deepEqual(readFontManifest(f.brandDir), []);
      await rebuildSystem(f.brandsRoot, 'acme');
      assert.doesNotMatch(readText(path.join(f.systemDir, 'kit.html')), /data-brand-fonts/);
    }
  });

  test('fonts.ts:208,214-216 · injectFontFaces: sem arquivos devolve igual; com <head> insere depois; sem <head> prefixa',
    () => {
      const html = '<html><head><title>x</title></head><body><header>h</header></body></html>';
      assert.equal(injectFontFaces(html, [], '../fonts/'), html);
      const withHead = injectFontFaces(html, [FONT_FILE], '../fonts/');
      assert.ok(withHead.startsWith('<html><head>\n<style data-brand-fonts>\n@font-face {'));
      const noHead = injectFontFaces('<body><header>h</header></body>', [{ ...FONT_FILE, unicodeRange: 'U+0000-00FF' }], './');
      assert.ok(noHead.startsWith('<style data-brand-fonts>\n@font-face {'));
      assert.match(noHead, /unicode-range: U\+0000-00FF;/);
      assert.ok(noHead.endsWith('</style><body><header>h</header></body>'));
    });

  test('system.ts:149-150 · deck reprovado no guard aborta antes de apagar ou gravar o system/', async t => {
    const f = fixture();
    cleanup(t, f);
    fs.mkdirSync(f.systemDir, { recursive: true });
    fs.writeFileSync(path.join(f.systemDir, 'keep.txt'), 'previous');
    const clipping = (brand, opts) => {
      const system = buildBrandSystem(brand, opts);
      system.files['artifacts/deck.html'] = '<main><p>not a deck</p></main>';
      return system;
    };
    await assert.rejects(
      rebuildSystem(f.brandsRoot, 'acme', undefined, { buildBrandSystem: clipping }),
      /Generated brand deck failed layout validation:\n {2}- \[no-slides\]/,
    );
    assert.deepEqual(fs.readdirSync(f.systemDir), ['keep.txt']);
  });

  test('system.ts:149-150 (sem deck) + build.ts:484-488 · pula o guard e decodifica arquivos .b64', async t => {
    const f = fixture();
    cleanup(t, f);
    const noDeck = (brand, opts) => {
      const system = buildBrandSystem(brand, opts);
      delete system.files['artifacts/deck.html'];
      system.files['logos/mark.png.b64'] = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
      return system;
    };
    const result = await rebuildSystem(f.brandsRoot, 'acme', undefined, { buildBrandSystem: noDeck });
    assert.equal(result.files.includes('artifacts/deck.html'), false);
    assert.ok(result.files.includes('logos/mark.png'));
    assert.deepEqual([...fs.readFileSync(path.join(f.systemDir, 'logos', 'mark.png'))], [0x89, 0x50, 0x4e, 0x47]);
  });

  test('schema.ts:37-47 · sanitizeSeedOverrides: não-objeto, tipo errado, número não finito e vazio', () => {
    for (const raw of [undefined, null, 'x', 7, [], [{ fontSize: 1 }]]) assert.equal(sanitizeSeedOverrides(raw), undefined);
    assert.equal(sanitizeSeedOverrides({}), undefined);
    assert.equal(sanitizeSeedOverrides({ unknown: 1, fontSize: undefined }), undefined);
    assert.equal(sanitizeSeedOverrides({ fontSize: NaN, borderRadius: -Infinity, wireframe: 'yes' }), undefined);
    assert.deepEqual(sanitizeSeedOverrides({
      colorPrimary: '#123456', fontSize: 15, motion: false, wireframe: true, controlHeight: '40', extra: 1,
    }), { colorPrimary: '#123456', fontSize: 15, wireframe: true, motion: false });
  });
});

// Porte de apps/daemon/tests/qa-deck-layout.test.ts (guard chamado em system.ts:150). cheerio → parser mínimo da Koema.
describe('OD059 · analyseDeckLayout (qa-deck-layout.test.ts)', () => {
  const DECK_BRAND = {
    name: 'OpenDesign',
    tagline: 'The open-source, local-first alternative to Claude Design.',
    description:
      'OpenDesign is the official open-source, local-first alternative to Claude Design — an agent-native design '
      + 'platform that turns the coding agent into a full design studio, generating on-brand artifacts from a single '
      + 'source of truth.',
    colors: [
      { role: 'background', hex: '#ffffff', oklch: '', name: 'White', usage: 'page' },
      { role: 'surface', hex: '#f6f6f6', oklch: '', name: 'Surface', usage: 'cards' },
      { role: 'foreground', hex: '#101010', oklch: '', name: 'Ink', usage: 'text' },
      { role: 'muted', hex: '#7a7a7a', oklch: '', name: 'Muted', usage: 'secondary text' },
      { role: 'border', hex: '#e6e6e6', oklch: '', name: 'Hairline', usage: 'borders' },
      { role: 'accent', hex: '#36ff14', oklch: '', name: 'Voltage', usage: 'CTAs' },
      { role: 'accent-secondary', hex: '#0a7d22', oklch: '', name: 'Pine', usage: 'success' },
    ],
  };

  function renderRealDeck() {
    const brand = validateBrand({ ...DECK_BRAND }, 'https://open-design.ai');
    const system = buildBrandSystem(brand);
    const deck = system.files['artifacts/deck.html'];
    if (!deck) throw new Error('expected a deck artifact in the brand system');
    return deck;
  }

  const codes = report => report.issues.map(issue => issue.code);

  test('passes the real generated brand deck with no issues', () => {
    const report = analyseDeckLayout(renderRealDeck());
    assert.deepEqual(report.issues, []);
    assert.ok(report.slideCount >= 10);
  });

  test('assertDeckLayoutSafe does not throw on the real generated deck', () => {
    assert.doesNotThrow(() => assertDeckLayoutSafe(renderRealDeck()));
  });

  test('flags a document with no slides', () => {
    assert.ok(codes(analyseDeckLayout('<main><p>not a deck</p></main>')).includes('no-slides'));
  });

  test('flags a frame that is not a size container', () => {
    const html = `
      <style>.frame { container-type: inline-size; } .f-fit {}</style>
      <section class="slide"><div class="frame"><div class="f-body"><div class="f-fit">hi</div></div></div></section>
      <script>/* od-deck-fit */ var x = 1;</script>
    `;
    assert.ok(codes(analyseDeckLayout(html)).includes('frame-not-size-container'));
  });

  test('flags a deck missing the shrink-to-fit runtime', () => {
    const html = `
      <style>.frame { container-type: size; }</style>
      <section class="slide"><div class="frame"><div class="f-body"><div class="f-fit">hi</div></div></div></section>
      <script>var x = 1;</script>
    `;
    assert.ok(codes(analyseDeckLayout(html)).includes('fit-runtime-missing'));
  });

  test('flags a slide body without a .f-fit layer', () => {
    const html = `
      <style>.frame { container-type: size; }</style>
      <section class="slide"><div class="frame"><div class="f-body">unprotected</div></div></section>
      <script>/* od-deck-fit */</script>
    `;
    assert.ok(codes(analyseDeckLayout(html)).includes('fit-layer-missing'));
  });

  test('flags a headline/lede slot that uses a line-clamp truncation class', () => {
    const html = `
      <style>.frame { container-type: size; }</style>
      <section class="slide"><div class="frame"><div class="f-body"><div class="f-fit">
        <h2 class="s-title clamp-2">A headline that will be cut</h2>
      </div></div></div></section>
      <script>/* od-deck-fit */</script>
    `;
    assert.ok(codes(analyseDeckLayout(html)).includes('headline-truncation'));
  });

  test('flags a funnel track that carries its value label inline', () => {
    const html = `
      <style>.frame { container-type: size; }</style>
      <section class="slide"><div class="frame"><div class="f-body"><div class="f-fit">
        <div class="s-bar"><span class="tag">SOM</span>
          <div class="track">$1.4B near-term wedge</div></div>
      </div></div></div></section>
      <script>/* od-deck-fit */</script>
    `;
    assert.ok(codes(analyseDeckLayout(html)).includes('funnel-label-clipped'));
  });

  test('assertDeckLayoutSafe throws a descriptive error listing each blocking issue', () => {
    assert.throws(() => assertDeckLayoutSafe('<main></main>'), /failed layout validation/i);
  });
});

// Porte dos casos de motor de brand-extraction-engine.test.ts que exercitam buildBrandSystem (chamado em system.ts:141).
describe('OD059 · motor de marca (brand-extraction-engine.test.ts)', () => {
  test('adopts the brand canvas for the default theme when the brand is explicitly dark-first', () => {
    const system = buildBrandSystem({
      ...VALID_BRAND,
      name: 'OpenDesign',
      colors: [
        { role: 'background', hex: '#050505', oklch: 'oklch(14% 0 0)', name: 'Black', usage: 'source hero background' },
        { role: 'surface', hex: '#0a0a0a', oklch: 'oklch(17% 0 0)', name: 'Panel', usage: 'source cards' },
        { role: 'foreground', hex: '#f4f4f4', oklch: 'oklch(96% 0 0)', name: 'White', usage: 'source text' },
        { role: 'accent', hex: '#56fe13', oklch: 'oklch(86% 0.29 142)', name: 'Signal Green', usage: 'primary actions' },
      ],
    });
    assert.equal(system.themes.default.colorBgContainer, '#050505');
    assert.equal(system.themes.dark.colorBgContainer, '#050505');
    assert.ok(parseInt(system.themes.default.colorText.slice(1, 3), 16) > 180);
    assert.ok(system.files['kit.html'].includes('--brand-color-bg-container: #050505;'));
    assert.ok(!system.files['kit.html'].includes('--brand-color-bg-container: #ffffff;'));
    assert.ok(system.files['kit.dark.html'].includes('--brand-color-bg-container: #050505;'));
    assert.equal(JSON.parse(system.files['theme.json'] ?? '').algorithm, 'dark');
  });

  test('still falls back to the light default theme when brand neutrals are ambiguous', () => {
    const system = buildBrandSystem({
      ...VALID_BRAND,
      name: 'OpenDesign',
      colors: [
        { role: 'background', hex: '#808080', oklch: 'oklch(60% 0 0)', name: 'Gray', usage: 'source background' },
        { role: 'foreground', hex: '#f4f4f4', oklch: 'oklch(96% 0 0)', name: 'White', usage: 'source text' },
        { role: 'accent', hex: '#56fe13', oklch: 'oklch(86% 0.29 142)', name: 'Signal Green', usage: 'primary actions' },
      ],
    });
    assert.equal(system.themes.default.colorBgContainer, '#ffffff');
    assert.equal(system.themes.dark.colorBgContainer, '#141414');
    assert.equal(JSON.parse(system.files['theme.json'] ?? '').algorithm, 'default');
  });

  test('drops scraped CSS source junk from font families instead of corrupting the token block', () => {
    const system = buildBrandSystem({
      ...VALID_BRAND,
      name: 'Junk Fonts',
      typography: {
        display: { family: '--theme(--default-font-family', fallbacks: ['system-ui'], weights: [400, 700] },
        body: { family: '--theme(--default-font-family', fallbacks: ['system-ui'], weights: [400, 700] },
      },
    });
    assert.ok(!system.seed.fontFamily.includes('--theme('));
    for (const file of ['kit.html', 'kit.dark.html', 'variables.css', 'artifacts/landing.html', 'index.html']) {
      assert.ok(!system.files[file].includes('--theme('), file);
    }
    const famLine = /--brand-font-family:([^\n]*)/.exec(system.files['kit.html'] ?? '')?.[1] ?? '';
    assert.notEqual(famLine, '');
    assert.equal((famLine.match(/\(/g) ?? []).length, (famLine.match(/\)/g) ?? []).length);
    assert.ok(system.seed.fontFamily.includes('system-ui'));
  });
});
