import { readFile } from 'node:fs/promises';
import path from 'node:path';

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

// porta de apps/daemon/src/craft.ts:22
function normalizeCraftSlugs(values) {
  if (!values) return [];
  const seen = new Set();
  const normalized = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const slug = value.trim().toLowerCase();
    if (!SLUG.test(slug) || seen.has(slug)) continue;
    seen.add(slug);
    normalized.push(slug);
  }
  return normalized;
}

// porta de apps/daemon/src/craft.ts:45
export function resolveCraftRequirements({
  isWebCloneRun = false,
  metadataKind,
  skillModes,
  freeformDeckSignal = false,
  skillRequires = [],
  designSystemApplies = [],
  designSystemExemptions = [],
} = {}) {
  if (isWebCloneRun) return [];
  const modes = new Set(normalizeCraftSlugs(skillModes));
  const isDeck = metadataKind === 'deck' || modes.has('deck');
  const hasFreeformKind = !metadataKind || metadataKind === 'other';
  const isFreeformDeck = modes.size === 0 && hasFreeformKind && freeformDeckSignal;
  const requested = normalizeCraftSlugs([
    ...skillRequires,
    ...designSystemApplies,
    ...(isDeck || isFreeformDeck ? ['typography'] : []),
  ]);
  const excluded = new Set(normalizeCraftSlugs(designSystemExemptions));
  return requested.filter(slug => !excluded.has(slug));
}

// porta de apps/daemon/src/craft.ts:78
export async function loadCraftSections(craftDir, requested) {
  if (!craftDir || !Array.isArray(requested) || requested.length === 0) {
    return { body: '', sections: [] };
  }
  const seen = new Set();
  const parts = [];
  const sections = [];
  for (const raw of requested) {
    if (typeof raw !== 'string') continue;
    const slug = raw.trim().toLowerCase();
    if (!SLUG.test(slug) || seen.has(slug)) continue;
    seen.add(slug);
    try {
      const text = await readFile(path.join(craftDir, `${slug}.md`), 'utf8');
      const trimmed = text.trim();
      if (!trimmed) continue;
      parts.push(`### ${slug}\n\n${trimmed}`);
      sections.push(slug);
    } catch {
      // Missing or unreadable craft references are intentionally ignored.
    }
  }
  return { body: parts.join('\n\n---\n\n'), sections };
}
