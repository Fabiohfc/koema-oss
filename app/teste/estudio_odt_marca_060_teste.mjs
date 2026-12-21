import assert from 'node:assert/strict';
import test from 'node:test';

import { validateBrand } from '../servidor/estudio/marca/validate.mjs';

const VALID_BRAND = {
  name: 'OpenDesign',
  tagline: 'The open-source, local-first alternative to Claude Design.',
  description: 'OpenDesign is the official open-source, local-first alternative to Claude Design — '
    + 'an agent-native design platform that turns the coding agent into a full design studio, '
    + 'generating on-brand artifacts from a single source of truth.',
  colors: [
    { role: 'background', hex: '#ffffff', oklch: '', name: 'White', usage: 'page' },
    { role: 'surface', hex: '#f6f6f6', name: 'Surface', usage: 'cards' },
    { role: 'foreground', hex: '#101010', oklch: '', name: 'Ink', usage: 'text' },
    { role: 'muted', hex: '#7a7a7a', oklch: '', name: 'Muted', usage: 'secondary text' },
    { role: 'border', hex: '#e6e6e6', oklch: '', name: 'Hairline', usage: 'borders' },
    { role: 'accent', hex: '#36ff14', oklch: '', name: 'Voltage', usage: 'CTAs' },
    { role: 'accent-secondary', hex: '#0a7d22', oklch: '', name: 'Pine', usage: 'success' },
  ],
};

test('OD060 · validateBrand', async t => {
  await t.test('normalizes the valid brand used by the OD deck layout test', () => {
    const brand = validateBrand({ ...VALID_BRAND }, 'https://open-design.ai');

    assert.equal(brand.name, 'OpenDesign');
    assert.equal(brand.sourceUrl, 'https://open-design.ai');
    assert.equal(brand.colors[0].hex, '#ffffff');
    assert.equal(brand.colors[0].oklch, '');
    assert.equal(brand.typography.display.family, 'Inter');
    assert.deepEqual(brand.typography.display.weights, [400, 700]);
  });

  await t.test('rejects null, primitives and JSON text as non-object input', () => {
    for (const value of [null, undefined, 4, 'null', '{"name":"x"}']) {
      assert.throws(
        () => validateBrand(value, ''),
        { message: 'brand is not a JSON object' },
      );
    }
  });

  await t.test('rejects a missing or blank name', () => {
    for (const name of [undefined, '', '  ']) {
      assert.throws(
        () => validateBrand({ ...VALID_BRAND, name }, ''),
        { message: 'brand: missing required `name`' },
      );
    }
  });

  await t.test('drops malformed colors and requires the three essential roles', () => {
    assert.throws(
      () => validateBrand({ name: 'Brand', colors: [] }, ''),
      { message: 'brand: `colors` must include at least the background, foreground and accent roles, each with a #rrggbb hex' },
    );
    const brand = validateBrand({
      name: 'Brand',
      colors: [
        null,
        { role: 'unknown', hex: '#abcdef' },
        { role: 'background', hex: 'red' },
        { role: 'background', hex: '#ABCDEF' },
        { role: 'foreground', hex: '#000000' },
        { role: 'accent', hex: '#123456' },
      ],
    }, '');
    assert.deepEqual(brand.colors.map(color => color.hex), [
      '#abcdef',
      '#000000',
      '#123456',
    ]);
  });

  await t.test('normalizes optional brand fields and font defaults', () => {
    const brand = validateBrand({
      ...VALID_BRAND,
      name: ' Brand ',
      logo: { primary: '', alternates: ['alt.svg', 2], notes: 'wordmark' },
      typography: {
        display: {
          family: '',
          fallbacks: ['Arial', false],
          weights: [400, '700'],
          googleFontsUrl: 'https://fonts.example/css',
          notes: 'Display face',
        },
        mono: { family: 'Mono' },
      },
      voice: {
        adjectives: ['clear', 1],
        tone: 'direct',
        messagingPillars: ['craft'],
        vocabulary: { use: ['simple'], avoid: ['synergy'] },
      },
      imagery: {
        style: 'editorial',
        subjects: ['people'],
        treatment: 'natural light',
        avoid: ['stock'],
        samples: [
          null,
          { file: '  ' },
          { file: '  photo.jpg  ', kind: 'photo', caption: 'Team' },
          { file: 'mark.svg', kind: '', caption: 4 },
        ],
      },
      layout: { radius: '12px', borderWeight: '2px', postureRules: ['calm'] },
    }, 'source');

    assert.equal(brand.name, 'Brand');
    assert.equal(brand.logo.primary, null);
    assert.deepEqual(brand.logo.alternates, ['alt.svg']);
    assert.equal(brand.typography.display.family, 'Inter');
    assert.deepEqual(brand.typography.display.fallbacks, ['Arial']);
    assert.deepEqual(brand.typography.display.weights, [400]);
    assert.equal(brand.typography.display.googleFontsUrl, 'https://fonts.example/css');
    assert.equal(brand.typography.mono.family, 'Mono');
    assert.deepEqual(brand.voice.adjectives, ['clear']);
    assert.deepEqual(brand.voice.vocabulary.avoid, ['synergy']);
    assert.deepEqual(brand.imagery.samples, [
      { file: 'photo.jpg', kind: 'photo', caption: 'Team' },
      { file: 'mark.svg' },
    ]);
    assert.equal(brand.layout.radius, '12px');
    assert.equal(brand.layout.borderWeight, '2px');
  });

  await t.test('filters seed overrides by schema and omits empty or invalid seed', () => {
    const withSeed = validateBrand({
      ...VALID_BRAND,
      seed: {
        colorPrimary: '#123456',
        fontSize: 16,
        motion: false,
        unknown: 'drop',
        sizeStep: Infinity,
      },
    }, '');
    assert.deepEqual(withSeed.seed, {
      colorPrimary: '#123456',
      fontSize: 16,
      motion: false,
    });
    assert.equal('seed' in validateBrand({ ...VALID_BRAND, seed: { fontSize: NaN } }, ''), false);
    assert.equal('seed' in validateBrand({ ...VALID_BRAND, seed: [] }, ''), false);
  });

  await t.test('uses optional typography, imagery and layout defaults', () => {
    const brand = validateBrand({ ...VALID_BRAND }, '');

    assert.equal(brand.typography.body.family, 'Inter');
    assert.equal('mono' in brand.typography, false);
    assert.deepEqual(brand.imagery, {
      style: '',
      subjects: [],
      treatment: '',
      avoid: [],
    });
    assert.deepEqual(brand.layout, {
      radius: '8px',
      borderWeight: '1px',
      spacing: '8px baseline grid',
      postureRules: [],
    });
  });
});
