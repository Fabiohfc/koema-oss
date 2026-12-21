const BRAND_COLOR_ROLES = [
  'background',
  'surface',
  'foreground',
  'muted',
  'border',
  'accent',
  'accent-secondary',
];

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

// porta de apps/daemon/src/brands/schema.ts:36
function sanitizeSeedOverrides(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out = {};
  for (const [key, expected] of Object.entries(SEED_FIELD_TYPES)) {
    const value = raw[key];
    if (value === undefined || typeof value !== expected) continue;
    if (expected === 'number' && !Number.isFinite(value)) continue;
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

// porta de apps/daemon/src/brands/validate.ts:51
export function validateBrand(raw, sourceUrl) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('brand is not a JSON object');
  }
  const input = raw;

  if (typeof input.name !== 'string' || !input.name.trim()) {
    throw new Error('brand: missing required `name`');
  }

  const rawColors = Array.isArray(input.colors) ? input.colors : [];
  const colors = [];
  for (const color of rawColors) {
    if (!color || typeof color !== 'object') continue;
    const role = BRAND_COLOR_ROLES.includes(color.role) ? color.role : null;
    const hex = typeof color.hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.hex)
      ? color.hex.toLowerCase()
      : null;
    if (!role || !hex) continue;
    colors.push({
      role,
      hex,
      oklch: typeof color.oklch === 'string' ? color.oklch : '',
      name: typeof color.name === 'string' ? color.name : role,
      usage: typeof color.usage === 'string' ? color.usage : '',
    });
  }

  const roles = new Set(colors.map(color => color.role));
  if (!roles.has('accent') || !roles.has('background') || !roles.has('foreground')) {
    throw new Error(
      'brand: `colors` must include at least the background, foreground and accent roles, each with a #rrggbb hex',
    );
  }

  const strings = value => Array.isArray(value)
    ? value.filter(item => typeof item === 'string')
    : [];
  const font = (value, fallback) => {
    const spec = value ?? {};
    return {
      family: typeof spec.family === 'string' && spec.family ? spec.family : fallback,
      fallbacks: strings(spec.fallbacks),
      weights: Array.isArray(spec.weights)
        ? spec.weights.filter(item => typeof item === 'number')
        : [400, 700],
      ...(typeof spec.googleFontsUrl === 'string' && spec.googleFontsUrl
        ? { googleFontsUrl: spec.googleFontsUrl }
        : {}),
      ...(typeof spec.notes === 'string' && spec.notes ? { notes: spec.notes } : {}),
    };
  };

  const logo = input.logo ?? {};
  const voice = input.voice ?? {};
  const vocabulary = voice.vocabulary ?? {};
  const imagery = input.imagery ?? {};
  const layout = input.layout ?? {};
  const typography = input.typography ?? {};
  const samples = [];
  if (Array.isArray(imagery.samples)) {
    for (const sample of imagery.samples) {
      if (!sample || typeof sample !== 'object') continue;
      if (typeof sample.file !== 'string' || !sample.file.trim()) continue;
      samples.push({
        file: sample.file.trim(),
        ...(typeof sample.kind === 'string' && sample.kind ? { kind: sample.kind } : {}),
        ...(typeof sample.caption === 'string' && sample.caption
          ? { caption: sample.caption }
          : {}),
      });
    }
  }
  const seed = sanitizeSeedOverrides(input.seed);

  return {
    name: input.name.trim(),
    tagline: typeof input.tagline === 'string' ? input.tagline : '',
    description: typeof input.description === 'string' ? input.description : '',
    sourceUrl,
    ...(seed ? { seed } : {}),
    logo: {
      primary: typeof logo.primary === 'string' && logo.primary ? logo.primary : null,
      alternates: strings(logo.alternates),
      notes: typeof logo.notes === 'string' ? logo.notes : '',
    },
    colors,
    typography: {
      display: font(typography.display, 'Inter'),
      body: font(typography.body, 'Inter'),
      ...(typography.mono ? { mono: font(typography.mono, 'JetBrains Mono') } : {}),
    },
    voice: {
      adjectives: strings(voice.adjectives),
      tone: typeof voice.tone === 'string' ? voice.tone : '',
      messagingPillars: strings(voice.messagingPillars),
      vocabulary: { use: strings(vocabulary.use), avoid: strings(vocabulary.avoid) },
    },
    imagery: {
      style: typeof imagery.style === 'string' ? imagery.style : '',
      subjects: strings(imagery.subjects),
      treatment: typeof imagery.treatment === 'string' ? imagery.treatment : '',
      avoid: strings(imagery.avoid),
      ...(samples.length ? { samples } : {}),
    },
    layout: {
      radius: typeof layout.radius === 'string' ? layout.radius : '8px',
      borderWeight: typeof layout.borderWeight === 'string' ? layout.borderWeight : '1px',
      spacing: typeof layout.spacing === 'string' ? layout.spacing : '8px baseline grid',
      postureRules: strings(layout.postureRules),
    },
  };
}
