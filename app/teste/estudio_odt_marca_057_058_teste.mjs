import assert from 'node:assert/strict';
import test from 'node:test';
import {
  brandFromDesignMd,
} from '../servidor/estudio/marca/design-md-input.mjs';
import {
  brandToDesignMd,
} from '../servidor/estudio/marca/design-md.mjs';

test('OD057 · brandToDesignMd serializa campos, paleta e seções do guia', () => {
  const brand = {
    name: 'North "Studio"',
    tagline: 'Make useful things.',
    description: 'A calm design company.',
    colors: [
      { role: 'background', name: 'Paper', hex: '#FAFAFA', usage: 'canvas' },
      { role: 'accent', name: 'Brand Color', hex: '#ff3366', usage: 'actions' },
      { role: 'border', name: 'Invalid', hex: 'red', usage: '' },
      { role: 'muted', name: 'Brand Color', hex: '#333333', usage: '' },
    ],
    typography: {
      display: { family: 'North Display', fallbacks: ['serif'], weights: [500, 700] },
      body: { family: 'North Sans', fallbacks: [], weights: [400, 700] },
      mono: { family: 'North Mono', fallbacks: [], weights: [] },
    },
    voice: {
      adjectives: ['calm', 'clear'],
      tone: 'Direct and warm',
      messagingPillars: ['Useful by default'],
      vocabulary: { use: ['build'], avoid: ['disrupt'] },
    },
    imagery: {
      style: 'Natural light',
      subjects: ['People at work'],
      treatment: 'Soft contrast',
      avoid: ['stock clichés'],
    },
    layout: {
      radius: '10px',
      borderWeight: '1px',
      spacing: '8px',
      postureRules: ['Leave room to breathe'],
    },
  };

  const markdown = brandToDesignMd(brand);
  assert.match(markdown, /^---\nname: "North \\\"Studio\\\""/);
  assert.match(markdown, /paper: "#fafafa"/);
  assert.match(markdown, /brand-color: "#ff3366"/);
  assert.match(markdown, /brand-color-2: "#333333"/);
  assert.match(markdown, /Invalid/);
  for (const section of [
    '## Color Palette', '## Typography', '## Voice & Tone', '## Imagery', '## Layout',
  ]) {
    assert.ok(markdown.includes(section), `missing ${section}`);
  }
  assert.match(markdown, /North Mono — weights 400, 700/);
  assert.match(markdown, /Leave room to breathe/);
});

test('OD057 · brandToDesignMd respeita campos opcionais ausentes e paleta inválida', () => {
  const markdown = brandToDesignMd({
    name: 'Minimal',
    colors: [{ role: 'accent', name: 'Broken', hex: 'blue', usage: '' }],
    typography: { display: null, body: null },
    voice: {
      adjectives: [],
      tone: '',
      messagingPillars: [],
      vocabulary: { use: [], avoid: [] },
    },
    imagery: { style: '', subjects: [], treatment: '', avoid: [] },
    layout: { radius: '8px', borderWeight: '1px', spacing: '8px', postureRules: [] },
  });
  assert.doesNotMatch(markdown, /^colors:/m);
  assert.doesNotMatch(markdown, /\*undefined\*/);
  assert.match(markdown, /- \(none\)/);
  assert.match(markdown, /\(none yet\)/);
  assert.match(markdown, /# Minimal/);
});

test('OD058 · brandFromDesignMd retorna null para entrada vazia e aplica defaults', () => {
  assert.equal(brandFromDesignMd({ markdown: '  ' }), null);
  const brand = brandFromDesignMd({
    markdown: '# Plain System\n\nA useful, calm toolkit.\n',
    sourceUrl: 'designmd://plain-system',
  });
  assert.equal(brand.name, 'Plain System');
  assert.equal(brand.sourceUrl, 'designmd://plain-system');
  assert.equal(brand.tagline, 'A useful, calm toolkit.');
  assert.deepEqual(
    brand.colors.slice(0, 3).map(color => [color.role, color.hex]),
    [
      ['background', '#ffffff'],
      ['foreground', '#111111'],
      ['accent', '#1677ff'],
    ],
  );
  assert.equal(brand.typography.display.family, 'Inter');
  assert.equal(brand.typography.body.family, 'Inter');
});

test('OD058 · brandFromDesignMd lê frontmatter, papéis, fontes e dimensões', () => {
  const brand = brandFromDesignMd({
    markdown: [
      '---',
      'name: "North"',
      'description: "From metadata"',
      'radius: 12px',
      'spacing: 6px',
      'typography:',
      '  display: North Display',
      '  body: North Sans',
      '  mono: North Mono',
      'colors:',
      '  background: "#fafafa"',
      '  foreground: "#111111"',
      '  accent: "#ff3366"',
      '---',
      '',
      '# Ignored heading',
      '',
      '## Typography',
      '- **Display:** North Display — weights 500, 700 — fallbacks: serif',
      '- **Body:** North Sans — weights 400, 700',
      '- **Mono:** North Mono — weights 400',
      '',
      '## Components',
      '- Button, Card, Input',
    ].join('\n'),
    sourceUrl: 'https://north.example',
    fallbackName: 'Fallback',
  });
  assert.equal(brand.name, 'North');
  assert.equal(brand.description, 'From metadata');
  assert.deepEqual(
    brand.colors.slice(0, 3).map(color => [color.role, color.hex]),
    [
      ['background', '#fafafa'],
      ['foreground', '#111111'],
      ['accent', '#ff3366'],
    ],
  );
  assert.equal(brand.typography.display.family, 'North Display');
  assert.equal(brand.typography.body.family, 'North Sans');
  assert.equal(brand.typography.mono.family, 'North Mono');
  assert.equal(brand.layout.radius, '12px');
  assert.equal(brand.layout.spacing, '6px');
  assert.match(brand.layout.postureRules[0], /Button/);
});

test('OD058 · mantém paleta e dimensões e usa campos de voz/imagem padrão', () => {
  const brand = brandFromDesignMd({
    markdown: [
      '---',
      'name: North',
      'colors:',
      '  background: "#ffffff"',
      '  foreground: "#111111"',
      '  brand: "#ff3366"',
      '  success: "#16804a"',
      'rounded: 12',
      'spacing:',
      '  base: 6px',
      '---',
      '',
      '# North',
      '',
      '## Voice & Tone',
      '- **Adjectives:** calm, clear',
      '- **Tone:** Direct and warm',
      '',
      '### Messaging pillars',
      '- Useful by default',
      '',
      '### Vocabulary',
      '- **Use:** build, explain',
      '- **Avoid:** disrupt',
      '',
      '## Imagery',
      '- **Style:** Natural light',
      '- **Subjects:** People at work, tools',
      '- **Treatment:** Soft contrast',
      '- **Avoid:** stock clichés',
    ].join('\n'),
  });
  assert.deepEqual(brand.colors.map(color => color.hex), [
    '#ffffff', '#111111', '#ff3366', '#f5f5f5', '#949494', '#dedede', '#16804a',
  ]);
  assert.deepEqual(brand.voice.adjectives, []);
  assert.equal(brand.voice.tone, '- **Adjectives:** calm, clear - **Tone:** Direct and warm');
  assert.deepEqual(brand.voice.messagingPillars, [brand.voice.tone]);
  assert.deepEqual(brand.voice.vocabulary, {
    use: [],
    avoid: [],
  });
  assert.deepEqual(brand.imagery, {
    style: '',
    subjects: [],
    treatment: '',
    avoid: [],
  });
  assert.equal(brand.layout.radius, '12');
  assert.equal(brand.layout.spacing, '6px');
});

test('OD058 · escolhe cores por luminosidade e saturação e deduplica hexadecimal', () => {
  const brand = brandFromDesignMd({
    markdown: [
      '---',
      'name: "Palette"',
      'colors:',
      '  neutral: "#fafafa"',
      '  dark-ink: "#101010"',
      '  vivid: "#cc2244"',
      '  duplicate: "#CC2244"',
      '---',
      '',
      'Palette generated from measured values.',
    ].join('\n'),
    sourceUrl: 'https://palette.example',
  });
  assert.deepEqual(
    brand.colors.slice(0, 3).map(({ role, hex }) => [role, hex]),
    [
      ['background', '#fafafa'],
      ['foreground', '#101010'],
      ['accent', '#cc2244'],
    ],
  );
  assert.equal(brand.colors.filter(color => color.hex === '#cc2244').length, 1);
  assert.equal(brand.colors[0].name, 'Neutral');
});

test('OD058 · usa fallbackName, description explícita, fontes e arrays no frontmatter', () => {
  const brand = brandFromDesignMd({
    markdown: [
      '---',
      'description: "Metadata description"',
      'radius:',
      '  large: 14',
      'spacing: [6px, 12px]',
      'fonts:',
      '  display: "Display Face, serif"',
      '  body: "Text Face"',
      '  mono: "Code Face"',
      '---',
      '',
      '## Overview',
      'An overview sentence. More context follows.',
    ].join('\n'),
    sourceUrl: 'https://fallback.example',
    fallbackName: 'Fallback Brand',
    description: 'Explicit description. Extra detail.',
  });
  assert.equal(brand.name, 'Fallback Brand');
  assert.equal(brand.description, 'Explicit description. Extra detail.');
  assert.equal(brand.tagline, 'An overview sentence.');
  assert.equal(brand.typography.display.family, 'Display Face');
  assert.equal(brand.typography.body.family, 'Text Face');
  assert.equal(brand.typography.mono.family, 'Code Face');
  assert.equal(brand.layout.radius, '14');
  assert.equal(brand.layout.spacing, '6px');
  assert.deepEqual(brand.voice.messagingPillars, [
    'Explicit description. Extra detail.', 'An overview sentence. More context follows.',
  ]);
});

test('OD058 · ignora frontmatter incompleto e usa fallback de nome e dimensões', () => {
  const brand = brandFromDesignMd({
    markdown: '---\nname: Broken\n# Missing close\n\n# Heading Name\n\nPlain overview.',
    sourceUrl: 'https://heading.example',
  });
  assert.equal(brand.name, 'Missing close');
  assert.equal(brand.description, '--- name: Broken');
  assert.equal(brand.layout.radius, '8px');
  assert.equal(brand.layout.spacing, '8px baseline grid');
  assert.deepEqual(
    brand.colors.slice(0, 3).map(({ role, hex }) => [role, hex]),
    [
      ['background', '#ffffff'],
      ['foreground', '#111111'],
      ['accent', '#1677ff'],
    ],
  );
});

test('OD058 · recupera famílias tipográficas no DESIGN.md emitido pelo serializador', () => {
  const markdown = brandToDesignMd({
    name: 'North',
    colors: [],
    typography: {
      display: { family: 'North Display', fallbacks: [], weights: [400, 700] },
      body: { family: 'North Sans', fallbacks: [], weights: [400, 700] },
      mono: { family: 'North Mono', fallbacks: [], weights: [400] },
    },
    voice: {
      adjectives: [],
      tone: '',
      messagingPillars: [],
      vocabulary: { use: [], avoid: [] },
    },
    imagery: { style: '', subjects: [], treatment: '', avoid: [] },
    layout: {
      radius: '8px',
      borderWeight: '1px',
      spacing: '8px',
      postureRules: [],
    },
  });

  const brand = brandFromDesignMd({ markdown, sourceUrl: 'designmd://north' });

  assert.equal(brand.typography.display.family, 'North Display');
  assert.equal(brand.typography.body.family, 'North Sans');
  assert.equal(brand.typography.mono.family, 'North Mono');
});
