// porta de apps/daemon/src/brands/memory.ts:38
function brandSlug(name) {
  const cleaned = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return cleaned || 'brand';
}

// porta de apps/daemon/src/brands/memory.ts:46
function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

// porta de apps/daemon/src/brands/memory.ts:51
function describeColors(brand) {
  return (brand.colors || [])
    .map(color => `${color.name || color.role} ${color.hex} (${color.role})`)
    .join(', ');
}

// porta de apps/daemon/src/brands/memory.ts:57
function describeFont(spec) {
  if (!spec || !nonEmpty(spec.family)) return '';
  const fallbacks = Array.isArray(spec.fallbacks)
    ? spec.fallbacks.filter(nonEmpty)
    : [];
  return fallbacks.length
    ? `${spec.family} (fallbacks: ${fallbacks.join(', ')})`
    : spec.family;
}

// porta de apps/daemon/src/brands/memory.ts:73
export function brandToMemoryEntries(brand) {
  const name = brand.name?.trim() || 'Brand';
  const slug = brandSlug(name);
  const colors = Array.isArray(brand.colors) ? brand.colors : [];
  const entries = [];
  const visualLines = [`- Brand: ${name}`];
  if (colors.length) visualLines.push(`- Palette: ${describeColors(brand)}`);
  const displayFont = describeFont(brand.typography?.display);
  const bodyFont = describeFont(brand.typography?.body);
  const monoFont = describeFont(brand.typography?.mono);
  if (displayFont) visualLines.push(`- Display type: ${displayFont}`);
  if (bodyFont) visualLines.push(`- Body type: ${bodyFont}`);
  if (monoFont) visualLines.push(`- Mono type: ${monoFont}`);
  const layoutBits = [];
  if (nonEmpty(brand.layout?.radius)) {
    layoutBits.push(`${brand.layout.radius} corner radius`);
  }
  if (nonEmpty(brand.layout?.borderWeight)) {
    layoutBits.push(`${brand.layout.borderWeight} borders`);
  }
  if (nonEmpty(brand.layout?.spacing)) layoutBits.push(brand.layout.spacing);
  if (layoutBits.length) visualLines.push(`- Layout: ${layoutBits.join('; ')}`);
  visualLines.push(
    `- When to apply: design work for ${name} — use these tokens as the default visual language unless the user asks otherwise.`,
  );
  entries.push({
    id: `user_brand_${slug}_visual`,
    name: `${name} visual direction`,
    description: `Default palette, type and layout for ${name}.`,
    type: 'user',
    body: visualLines.join('\n'),
  });

  const voice = brand.voice;
  const voiceLines = [];
  if (voice?.adjectives?.length) {
    voiceLines.push(`- Adjectives: ${voice.adjectives.join(', ')}`);
  }
  if (nonEmpty(voice?.tone)) voiceLines.push(`- Tone: ${voice.tone}`);
  if (voice?.messagingPillars?.length) {
    voiceLines.push(`- Pillars: ${voice.messagingPillars.join('; ')}`);
  }
  if (voice?.vocabulary?.use?.length) {
    voiceLines.push(`- Prefer wording: ${voice.vocabulary.use.join(', ')}`);
  }
  if (voice?.vocabulary?.avoid?.length) {
    voiceLines.push(`- Avoid wording: ${voice.vocabulary.avoid.join(', ')}`);
  }
  if (nonEmpty(brand.imagery?.style)) {
    voiceLines.push(`- Imagery style: ${brand.imagery.style}`);
  }
  if (brand.imagery?.avoid?.length) {
    voiceLines.push(`- Imagery to avoid: ${brand.imagery.avoid.join(', ')}`);
  }
  if (voiceLines.length) {
    entries.push({
      id: `reference_brand_${slug}_voice`,
      name: `${name} voice`,
      description: `Tone, vocabulary and imagery for ${name}.`,
      type: 'reference',
      body: voiceLines.join('\n'),
    });
  }

  if (colors.length) {
    const allowed = colors.map(color => color.hex).join(', ');
    const accent = colors.find(color => color.role === 'accent');
    const accentNote = accent
      ? ` The accent ${accent.name || accent.hex} (${accent.hex}) is a high-signal color — use it sparingly, not as a large wash.`
      : '';
    entries.push({
      id: `rule_brand_${slug}_palette`,
      name: `${name} palette only`,
      description: `Only ${name}'s registered palette is used for color.`,
      type: 'rule',
      body: `Assertion: Only ${name}'s registered brand palette is used for color.\n` +
        `Check: every CSS color literal is one of {${allowed}}.${accentNote}`,
    });
  }

  if (displayFont || bodyFont) {
    const parts = [];
    if (displayFont) parts.push(`headlines/display use ${displayFont}`);
    if (bodyFont) parts.push(`body/UI use ${bodyFont}`);
    entries.push({
      id: `rule_brand_${slug}_type`,
      name: `${name} typography`,
      description: `Type uses ${name}'s font families with correct fallbacks.`,
      type: 'rule',
      body: `Assertion: Type uses ${name}'s font stack.\n` +
        `Check: ${parts.join('; ')}. Ship the declared fallback stack when a face is not web-loadable.`,
    });
  }

  const postureRules = Array.isArray(brand.layout?.postureRules)
    ? brand.layout.postureRules.filter(nonEmpty)
    : [];
  if (postureRules.length || nonEmpty(brand.layout?.radius)) {
    const checkBits = [];
    if (nonEmpty(brand.layout?.radius)) {
      checkBits.push(`border-radius is ${brand.layout.radius}`);
    }
    for (const rule of postureRules) checkBits.push(rule);
    entries.push({
      id: `rule_brand_${slug}_layout`,
      name: `${name} layout posture`,
      description: `Layout follows ${name}'s posture.`,
      type: 'rule',
      body: `Assertion: Layout follows ${name}'s layout posture.\n` +
        `Check: ${checkBits.join('; ')}.`,
    });
  }

  if (nonEmpty(brand.logo?.notes)) {
    entries.push({
      id: `rule_brand_${slug}_logo`,
      name: `${name} logo usage`,
      description: `${name} logo usage follows brand guidance.`,
      type: 'rule',
      body: `Assertion: ${name} logo usage follows brand guidance.\n` +
        `Check: ${brand.logo.notes}`,
    });
  }
  return entries;
}

// porta de apps/daemon/src/brands/memory.ts:211
export async function reflowBrandToMemory(dataDir, brand, dependencies = {}) {
  const readConfig = dependencies.readMemoryConfig;
  const upsert = dependencies.upsertMemoryEntry;
  if (typeof readConfig !== 'function' || typeof upsert !== 'function') {
    throw new TypeError('reflowBrandToMemory exige o store de memória do perfil');
  }
  const config = await readConfig(dataDir);
  if (!config.enabled) return { written: [], skipped: 'memory-disabled' };
  const written = [];
  for (const entry of brandToMemoryEntries(brand)) {
    try {
      const saved = await upsert(dataDir, entry, { source: 'brand' });
      written.push(saved.id);
    } catch (error) {
      (dependencies.warn || console.warn)(
        `[memory] brand reflow failed for ${entry.id}`,
        error,
      );
    }
  }
  return { written };
}
