// OD205 · registro de skills do Open Design (Apache-2.0, nexu-io/open-design @ac476788b).
// porta de apps/daemon/src/skills.ts, design-systems/frontmatter.ts e cwd-aliases.ts.
// Toda skill lida aqui é conteúdo não confiável: só vira contexto de composição.
//
// Infraestrutura traduzida (único desvio de semântica):
// - listSkills lê o disco com fs síncrono porque o catálogo do Estúdio é consultado em
//   caminho síncrono (estudio.mjs:400); o resultado é o mesmo do OD e `await` continua valendo.
// - o escopo por workspace (options.db/workspaceId, tabela workspace_resources do SQLite)
//   não existe na Koema: o Estúdio roda num perfil único, equivalente ao caminho
//   `workspaceId === undefined` do OD (skills.ts:422), que devolve a listagem sem filtro.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { cp, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

// ---------------------------------------------------------------------------
// frontmatter — porta de apps/daemon/src/design-systems/frontmatter.ts
// ---------------------------------------------------------------------------

// porta de design-systems/frontmatter.ts:17
export function parseFrontmatter(src) {
  const text = String(src).replace(/^﻿/, '');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return { data: {}, body: text };
  const yaml = match[1] ?? '';
  const body = match[2] ?? '';
  return { data: parseYamlSubset(yaml), body };
}

// porta de design-systems/frontmatter.ts:26
function parseYamlSubset(src) {
  const lines = src.split(/\r?\n/);
  const root = {};
  const stack = [{ indent: -1, container: root, key: null }];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? '';
    if (/^\s*(#.*)?$/.test(raw)) {
      i++;
      continue;
    }
    const indent = raw.match(/^\s*/)?.[0].length ?? 0;
    const line = raw.slice(indent);

    // Item de sequência no mesmo recuo da chave pai pertence à chave pendente.
    const isSeqItem = line.startsWith('- ');
    while (stack.length > 1 && indent <= (stack[stack.length - 1]?.indent ?? -1)) {
      const entry = stack[stack.length - 1];
      if (
        entry &&
        isSeqItem &&
        indent === entry.indent &&
        entry.key !== null &&
        (Array.isArray(entry.container) || Object.keys(entry.container).length === 0)
      ) {
        break;
      }
      stack.pop();
    }
    const top = stack[stack.length - 1];
    if (!top) throw new Error('frontmatter parser stack invariant violated');

    if (line.startsWith('- ')) {
      const value = line.slice(2).trim();
      let container = top.container;
      if (!Array.isArray(container)) {
        const parent = stack[stack.length - 2];
        if (parent && top.key) {
          if (Array.isArray(parent.container)) {
            throw new Error('invalid frontmatter array nesting');
          }
          parent.container[top.key] = [];
          container = parent.container[top.key];
          top.container = container;
        } else {
          i++;
          continue;
        }
      }
      if (value.includes(':')) {
        const obj = {};
        const colonIdx = value.indexOf(':');
        const key = value.slice(0, colonIdx).trim();
        const valRaw = value.slice(colonIdx + 1).trim();
        if (valRaw) obj[key] = coerce(valRaw);
        container.push(obj);
        stack.push({ indent, container: obj, key: null });
      } else {
        container.push(coerce(value));
      }
      i++;
      continue;
    }

    const kv = /^([^:]+):\s*(.*)$/.exec(line);
    if (!kv) {
      i++;
      continue;
    }
    const key = (kv[1] ?? '').trim();
    const val = kv[2];

    if (val === '' || val === undefined) {
      if (Array.isArray(top.container)) throw new Error('frontmatter object container expected');
      top.container[key] = {};
      stack.push({ indent, container: top.container[key], key });
      i++;
      continue;
    }

    if (val === '|' || val === '|-' || val === '>' || val === '>-') {
      const collected = [];
      // O recuo do bloco vem da primeira linha não vazia, como no YAML.
      let blockIndent = -1;
      i++;
      while (i < lines.length) {
        const next = lines[i] ?? '';
        if (/^\s*$/.test(next)) {
          collected.push('');
          i++;
          continue;
        }
        const nIndent = next.match(/^\s*/)?.[0].length ?? 0;
        if (nIndent <= indent) break;
        if (blockIndent === -1) blockIndent = nIndent;
        if (nIndent < blockIndent) break;
        collected.push(next.slice(blockIndent));
        i++;
      }
      if (Array.isArray(top.container)) throw new Error('frontmatter object container expected');
      top.container[key] = collected.join('\n').trimEnd();
      continue;
    }

    if (val === '[]') {
      if (Array.isArray(top.container)) throw new Error('frontmatter object container expected');
      top.container[key] = [];
      i++;
      continue;
    }

    if (val.startsWith('[') && val.endsWith(']')) {
      if (Array.isArray(top.container)) throw new Error('frontmatter object container expected');
      top.container[key] = splitInlineArrayItems(val.slice(1, -1))
        .map((s) => coerce(s.trim()))
        .filter((v) => v !== '');
      i++;
      continue;
    }

    if (Array.isArray(top.container)) throw new Error('frontmatter object container expected');
    top.container[key] = coerce(val);
    i++;
  }

  return root;
}

// porta de design-systems/frontmatter.ts:174
function splitInlineArrayItems(inner) {
  const items = [];
  let buf = '';
  let quote = null;
  for (const ch of inner) {
    if (quote) {
      buf += ch;
      if (ch === quote) quote = null;
    } else if ((ch === '"' || ch === "'") && buf.trim() === '') {
      quote = ch;
      buf += ch;
    } else if (ch === ',') {
      items.push(buf);
      buf = '';
    } else {
      buf += ch;
    }
  }
  items.push(buf);
  return items;
}

// porta de design-systems/frontmatter.ts:196
function coerce(raw) {
  if (raw === undefined) return '';
  const v = raw.trim();
  if (
    v.length >= 2 &&
    ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
  ) {
    return v.slice(1, -1);
  }
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === 'null' || v === '~') return null;
  if (/^-?\d+$/.test(v)) return Number(v);
  if (/^-?\d*\.\d+$/.test(v)) return Number(v);
  return v;
}

// ---------------------------------------------------------------------------
// alias de cwd — porta de apps/daemon/src/cwd-aliases.ts
// ---------------------------------------------------------------------------

// porta de cwd-aliases.ts:37
export const SKILLS_CWD_ALIAS = '.od-skills';

// porta de cwd-aliases.ts:50
export function skillCwdAliasSegment(dir) {
  const folder = path.basename(dir) || 'skill';
  const normalizedDir = path.resolve(dir).replaceAll('\\', '/');
  const digest = createHash('sha256').update(normalizedDir).digest('hex').slice(0, 10);
  return `${folder}-${digest}`;
}

// ---------------------------------------------------------------------------
// registro — porta de apps/daemon/src/skills.ts
// ---------------------------------------------------------------------------

// porta de skills.ts:28
export const SKILL_ID_ALIASES = Object.freeze({
  'editorial-collage': 'open-design-landing',
  'editorial-collage-deck': 'open-design-landing-deck',
  'taste-skill': 'design-taste-frontend',
});

// porta de skills.ts:131
function isRecord(value) {
  return Boolean(value) && typeof value === 'object';
}

// porta de skills.ts:135
function asSkillFrontmatter(value) {
  return isRecord(value) ? value : {};
}

// porta de skills.ts:139
export function resolveSkillId(id) {
  if (typeof id !== 'string' || id.length === 0) return id;
  return SKILL_ID_ALIASES[id] ?? id;
}

// porta de skills.ts:148
export function findSkillById(skills, id) {
  if (!Array.isArray(skills) || typeof id !== 'string' || id.length === 0) {
    return undefined;
  }
  const canonical = resolveSkillId(id);
  return skills.find((s) => s.id === canonical);
}

// porta de skills.ts:232 — primeiro root = "user", demais = "built-in"; o primeiro vence no id.
export function listSkills(skillsRoots) {
  const roots = Array.isArray(skillsRoots) ? skillsRoots : [skillsRoots];
  const out = [];
  const seenIds = new Set();
  for (let rootIdx = 0; rootIdx < roots.length; rootIdx += 1) {
    const skillsRoot = roots[rootIdx];
    if (!skillsRoot) continue;
    const source = rootIdx === 0 ? 'user' : 'built-in';
    let entries = [];
    try {
      entries = fs.readdirSync(skillsRoot, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const dir = path.join(skillsRoot, entry.name);
      const skillPath = path.join(dir, 'SKILL.md');
      try {
        const stats = fs.statSync(skillPath);
        if (!stats.isFile()) continue;
        const raw = fs.readFileSync(skillPath, 'utf8');
        const { data: parsedData, body } = parseFrontmatter(raw);
        const data = asSkillFrontmatter(parsedData);
        const parentId = typeof data.name === 'string' && data.name ? data.name : entry.name;
        // skills.ts:268 (filtro de workspace) não se aplica: perfil único, ver cabeçalho.
        if (seenIds.has(parentId)) continue;
        seenIds.add(parentId);
        const mode = normalizeMode(data.od?.mode, body, data.description);
        const surface = normalizeSurface(data.od?.surface, mode);
        const platform = normalizePlatform(data.od?.platform, mode, body, data.description);
        const scenario = normalizeScenario(data.od?.scenario, body, data.description);
        const category = normalizeCategory(data.od?.category);
        const designSystemRequired =
          typeof data.od?.design_system?.requires === 'boolean'
            ? data.od.design_system.requires
            : true;
        const upstream = typeof data.od?.upstream === 'string' ? data.od.upstream : null;
        const previewType =
          typeof data.od?.preview?.type === 'string' ? data.od.preview.type : 'html';
        const description = typeof data.description === 'string' ? data.description : '';
        const displayName = localizedMapFromFields(data.en_name, data.zh_name);
        const descriptionI18n = localizedMapFromFields(data.en_description, data.zh_description);
        const examplePromptI18n = localizedMapFromRecord(data.od?.example_prompt_i18n);
        const parentBody = skillBodyWithRootPreamble(body, dir);
        const derivedExamples = collectDerivedExamples(dir);
        const aggregatesExamples = derivedExamples.length > 0;
        out.push({
          id: parentId,
          name: parentId,
          ...(displayName ? { displayName } : {}),
          description,
          ...(descriptionI18n ? { descriptionI18n } : {}),
          triggers: Array.isArray(data.triggers) ? data.triggers : [],
          mode,
          surface,
          source,
          craftRequires: normalizeCraftRequires(data.od?.craft?.requires),
          platform,
          scenario,
          category,
          previewType,
          designSystemRequired,
          defaultFor: normalizeDefaultFor(data.od?.default_for),
          upstream,
          featured: normalizeFeatured(data.od?.featured),
          fidelity: normalizeFidelity(data.od?.fidelity),
          speakerNotes: normalizeBoolHint(data.od?.speaker_notes),
          animations: normalizeBoolHint(data.od?.animations),
          examplePrompt: derivePrompt(data),
          ...(examplePromptI18n ? { examplePromptI18n } : {}),
          aggregatesExamples,
          critiquePolicy: normalizeCritiquePolicy(data.od?.critique?.policy),
          body: parentBody,
          dir,
        });

        // porta de skills.ts:370 — cada examples/<nome>.html vira um cartão derivado.
        for (const example of derivedExamples) {
          const derivedId = `${parentId}:${example.key}`;
          if (seenIds.has(derivedId)) continue;
          seenIds.add(derivedId);
          out.push({
            id: derivedId,
            name: humanizeExampleName(example.key),
            description,
            ...(descriptionI18n ? { descriptionI18n } : {}),
            triggers: Array.isArray(data.triggers) ? data.triggers : [],
            mode,
            surface,
            source,
            craftRequires: [],
            platform,
            scenario,
            category,
            previewType,
            designSystemRequired,
            defaultFor: [],
            upstream,
            featured: null,
            fidelity: normalizeFidelity(data.od?.fidelity),
            speakerNotes: normalizeBoolHint(data.od?.speaker_notes),
            animations: normalizeBoolHint(data.od?.animations),
            examplePrompt: derivePrompt(data),
            ...(examplePromptI18n ? { examplePromptI18n } : {}),
            aggregatesExamples: false,
            critiquePolicy: normalizeCritiquePolicy(data.od?.critique?.policy),
            body: parentBody,
            dir,
          });
        }
      } catch {
        // Entrada ilegível é pulada: isto é descoberta, não validação.
      }
    }
  }
  const featuredOrder = (s) => s.featured ?? Number.POSITIVE_INFINITY;
  out.sort((a, b) => featuredOrder(a) - featuredOrder(b));
  return out;
}

// porta de skills.ts:465
function collectDerivedExamples(dir) {
  const examplesDir = path.join(dir, 'examples');
  let entries = [];
  try {
    entries = fs.readdirSync(examplesDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.toLowerCase().endsWith('.html')) continue;
    const key = entry.name.replace(/\.html$/i, '');
    if (!isSafeExampleKey(key)) continue;
    out.push({ key });
  }
  out.sort((a, b) => a.key.localeCompare(b.key));
  return out;
}

// porta de skills.ts:489
function isSafeExampleKey(key) {
  if (!key || key.startsWith('.')) return false;
  if (key.includes(':')) return false;
  return /^[A-Za-z0-9._-]+$/.test(key);
}

// porta de skills.ts:498
function humanizeExampleName(key) {
  return key
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((word) =>
      word.length === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

// porta de skills.ts:515
export function resolveDerivedExamplePath(parentDir, childKey) {
  if (!isSafeExampleKey(childKey)) return null;
  return path.join(parentDir, 'examples', `${childKey}.html`);
}

// porta de skills.ts:523
export function splitDerivedSkillId(id) {
  if (typeof id !== 'string') return null;
  const idx = id.indexOf(':');
  if (idx <= 0 || idx === id.length - 1) return null;
  const parentId = id.slice(0, idx);
  const childKey = id.slice(idx + 1);
  if (!isSafeExampleKey(childKey)) return null;
  return { parentId, childKey };
}

// porta de skills.ts:554 — preâmbulo com raiz relativa (.od-skills/<pasta>-<hash>) e absoluta.
function withSkillRootPreamble(body, dir) {
  const referencedFiles = collectReferencedSideFiles(body);
  const folder = skillCwdAliasSegment(dir);
  const skillRootRel = `${SKILLS_CWD_ALIAS}/${folder}`;
  const exampleFile = referencedFiles[0];
  const relativeGuidance = exampleFile
    ? '> below references side files such as `' + exampleFile + '`, prefer the\n' +
      '> relative form rooted at the first path above — e.g. open `' +
      skillRootRel + '/' + exampleFile + '`.'
    : '> below references side files, prefer the relative form rooted at the\n' +
      '> first path above.';
  const absoluteGuidance = exampleFile
    ? '> back to the absolute path: `' + path.join(dir, exampleFile) + '`.'
    : '> back to the absolute skill root above.';
  const preamble = [
    '> **Skill root (relative to project):** `' + skillRootRel + '/`',
    '> **Skill root (absolute fallback):** `' + dir + '`',
    '>',
    '> This skill ships side files alongside `SKILL.md`. When the workflow',
    relativeGuidance,
    '> If that path is not reachable from your working directory, fall',
    absoluteGuidance,
    '> Either form resolves to the same file; the relative form keeps you',
    '> inside the project working directory, which is preferred.',
    ...(referencedFiles.length > 0
      ? [
          '>',
          '> Known side files in this skill: ' +
            referencedFiles.map((file) => '`' + file + '`').join(', ') +
            '.',
        ]
      : []),
    '',
    '',
  ].join('\n');
  return preamble + body;
}

// porta de skills.ts:600 (síncrona aqui, ver cabeçalho).
export function skillBodyWithRootPreamble(body, dir) {
  return dirHasAttachments(dir) ? withSkillRootPreamble(body, dir) : body;
}

// porta de skills.ts:604
function collectReferencedSideFiles(body) {
  const files = new Set();
  const matches = body.matchAll(/\b(?:assets|references)\/[A-Za-z0-9._-]+\b/g);
  for (const match of matches) files.add(match[0]);
  if (/\bexample\.html\b/.test(body)) files.add('example.html');
  return Array.from(files).sort();
}

// porta de skills.ts:612
function dirHasAttachments(dir) {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries.some(
      (e) =>
        e.name !== 'SKILL.md' &&
        (e.isDirectory() || /\.(md|html|css|js|json|txt)$/i.test(e.name)),
    );
  } catch {
    return false;
  }
}

// porta de skills.ts:631
function normalizeCraftRequires(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const v of value) {
    if (typeof v !== 'string') continue;
    const slug = v.trim().toLowerCase();
    if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) continue;
    if (seen.has(slug)) continue;
    seen.add(slug);
    out.push(slug);
  }
  return out;
}

// porta de skills.ts:646
function normalizeDefaultFor(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String);
  return [String(value)];
}

// porta de skills.ts:655
function normalizeFidelity(value) {
  if (value === 'wireframe' || value === 'high-fidelity') return value;
  return null;
}

// porta de skills.ts:663
function normalizeBoolHint(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'true' || v === 'yes' || v === '1') return true;
    if (v === 'false' || v === 'no' || v === '0') return false;
  }
  return null;
}

// porta de skills.ts:673
function localizedMapFromFields(enValue, zhValue) {
  const out = {};
  if (typeof enValue === 'string' && enValue.trim()) out.en = enValue.trim();
  if (typeof zhValue === 'string' && zhValue.trim()) out['zh-CN'] = zhValue.trim();
  return Object.keys(out).length > 0 ? out : undefined;
}

// porta de skills.ts:683
function localizedMapFromRecord(value) {
  if (!isRecord(value)) return undefined;
  const out = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    out[key] = raw.trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

// porta de skills.ts:707
export function normalizeCritiquePolicy(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (v === 'required' || v === 'opt-in' || v === 'opt-out') return v;
  return null;
}

// porta de skills.ts:718
function normalizeFeatured(value) {
  if (value === true) return 1;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

// porta de skills.ts:732
function derivePrompt(data) {
  const explicit = data.od?.example_prompt;
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  const desc = typeof data.description === 'string' ? data.description.trim() : '';
  if (!desc) return '';
  const collapsed = desc.replace(/\s+/g, ' ').trim();
  const firstSentence = collapsed.match(/^.+?[.!?。！？](?:\s|$)/)?.[0]?.trim();
  return (firstSentence || collapsed).slice(0, 320);
}

// porta de skills.ts:743
function inferMode(body, description) {
  const hay = `${description ?? ''}\n${body ?? ''}`.toLowerCase();
  if (/\bimage|poster|illustration|photography|图片|海报|插画/.test(hay)) return 'image';
  if (/\bvideo|motion|shortform|animation|视频|动效|短片/.test(hay)) return 'video';
  if (/\baudio|music|jingle|tts|sound|音频|音乐|配音|音效/.test(hay)) return 'audio';
  if (/\bppt|deck|slide|presentation|幻灯|投影/.test(hay)) return 'deck';
  if (/\bdesign[- ]system|\bdesign\.md|\bdesign tokens/.test(hay)) return 'design-system';
  if (/\btemplate\b/.test(hay)) return 'template';
  return 'prototype';
}

const KNOWN_MODES = new Set([
  'image', 'video', 'audio', 'deck', 'design-system', 'template', 'prototype', 'utility',
]);

// porta de skills.ts:755
function normalizeMode(value, body, description) {
  if (KNOWN_MODES.has(value)) return value;
  return inferMode(body, description);
}

// porta de skills.ts:763
const KNOWN_SURFACES = new Set(['web', 'image', 'video', 'audio']);
function normalizeSurface(value, mode) {
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (KNOWN_SURFACES.has(v)) return v;
  }
  if (mode === 'image' || mode === 'video' || mode === 'audio') return mode;
  return 'web';
}

// porta de skills.ts:776
function normalizePlatform(value, mode, body, description) {
  if (value === 'desktop' || value === 'mobile') return value;
  if (mode !== 'prototype') return null;
  const hay = `${description ?? ''}\n${body ?? ''}`.toLowerCase();
  if (/mobile|phone|ios|android|手机|移动端/.test(hay)) return 'mobile';
  return 'desktop';
}

// porta de skills.ts:809
function normalizeCategory(value) {
  if (typeof value !== 'string') return null;
  const slug = value.trim().toLowerCase();
  if (!slug) return null;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) return null;
  return slug.slice(0, 64);
}

// porta de skills.ts:817
function normalizeScenario(value, body, description) {
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v) return v;
  }
  const hay = `${description ?? ''}\n${body ?? ''}`.toLowerCase();
  if (/finance|invoice|expense|budget|p&l|revenue/.test(hay)) return 'finance';
  if (/\bhr\b|onboarding|payroll|employee|人事/.test(hay)) return 'hr';
  if (/marketing|campaign|brand|landing/.test(hay)) return 'marketing';
  if (/runbook|incident|deploy|engineering|sre|api/.test(hay)) return 'engineering';
  if (/spec|prd|roadmap|product manager|product team/.test(hay)) return 'product';
  if (/design system|moodboard|mockup|ui kit/.test(hay)) return 'design';
  if (/sales|quote|proposal|lead/.test(hay)) return 'sales';
  if (/operations|ops|logistics|inventory/.test(hay)) return 'operations';
  return 'general';
}

// ---------------------------------------------------------------------------
// skills do usuário: importar / editar / apagar / listar arquivos
// ---------------------------------------------------------------------------

// porta de skills.ts:856
export class SkillImportError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = 'SkillImportError';
  }
}

// porta de skills.ts:865
const RESERVED_SLUGS = new Set(['', '.', '..']);

// porta de skills.ts:867
export function slugifySkillName(name) {
  if (typeof name !== 'string') return '';
  const lowered = name.trim().toLowerCase();
  const cleaned = lowered
    .replace(/[^a-z0-9\-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-');
  if (!cleaned || RESERVED_SLUGS.has(cleaned)) return '';
  return cleaned.slice(0, 64);
}

// porta de skills.ts:878
function escapeYamlString(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

// porta de skills.ts:889 — `name` sempre entre aspas para o YAML não virar número/bool/null.
function buildSkillMarkdown({ name, description, body, triggers }) {
  const lines = ['---', `name: "${escapeYamlString(name)}"`];
  if (description && description.trim().length > 0) {
    lines.push('description: |');
    for (const ln of description.trim().split(/\r?\n/)) {
      lines.push(`  ${ln}`);
    }
  }
  if (triggers.length > 0) {
    lines.push('triggers:');
    for (const t of triggers) {
      const trimmed = typeof t === 'string' ? t.trim() : '';
      if (!trimmed) continue;
      lines.push(`  - "${escapeYamlString(trimmed)}"`);
    }
  }
  lines.push('---', '', body.trim(), '');
  return lines.join('\n');
}

// porta de skills.ts:932
function isErrnoException(err) {
  return Boolean(err) && typeof err === 'object' && 'code' in err;
}

// porta de skills.ts:936
export async function importUserSkill(userSkillsRoot, input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const description = typeof input?.description === 'string' ? input.description : '';
  const body = typeof input?.body === 'string' ? input.body : '';
  if (!name) {
    throw new SkillImportError('BAD_REQUEST', 'skill name required');
  }
  if (!body || body.trim().length === 0) {
    throw new SkillImportError('BAD_REQUEST', 'skill body required');
  }
  const slug = slugifySkillName(name);
  if (!slug) {
    throw new SkillImportError(
      'BAD_REQUEST',
      'skill name must produce a valid slug (a-z, 0-9, dash)',
    );
  }
  const triggersRaw = Array.isArray(input?.triggers) ? input.triggers : [];
  const triggers = triggersRaw
    .map((t) => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean);

  await mkdir(userSkillsRoot, { recursive: true });
  const dir = path.join(userSkillsRoot, slug);
  // Não sobrescreve pasta existente; quem quer trocar apaga antes.
  try {
    const existing = await stat(dir);
    if (existing) {
      throw new SkillImportError('CONFLICT', `a user skill with slug "${slug}" already exists`);
    }
  } catch (err) {
    if (err instanceof SkillImportError) throw err;
    if (isErrnoException(err) && err.code !== 'ENOENT') {
      throw new SkillImportError(
        'INTERNAL_ERROR',
        `could not check skill dir: ${err.message ?? err}`,
      );
    }
  }
  await mkdir(dir, { recursive: true });
  const md = buildSkillMarkdown({ name, description, body, triggers });
  await writeFile(path.join(dir, 'SKILL.md'), md, 'utf8');
  return { id: name, slug, dir };
}

// porta de skills.ts:1019 — sombra de skill built-in; na 1ª edição clona os arquivos laterais.
export async function updateUserSkill(userSkillsRoot, input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  if (!name) {
    throw new SkillImportError('BAD_REQUEST', 'skill name required');
  }
  const description = typeof input?.description === 'string' ? input.description : '';
  const body = typeof input?.body === 'string' ? input.body : '';
  if (!body || body.trim().length === 0) {
    throw new SkillImportError('BAD_REQUEST', 'skill body required');
  }
  const slug = slugifySkillName(name);
  if (!slug) {
    throw new SkillImportError(
      'BAD_REQUEST',
      'skill name must produce a valid slug (a-z, 0-9, dash)',
    );
  }
  const triggersRaw = Array.isArray(input?.triggers) ? input.triggers : [];
  const triggers = triggersRaw
    .map((t) => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean);
  await mkdir(userSkillsRoot, { recursive: true });
  const dir = path.join(userSkillsRoot, slug);
  const dirExisted = await stat(dir)
    .then(() => true)
    .catch(() => false);
  const shouldCloneSideFiles =
    !dirExisted &&
    typeof input.sourceDir === 'string' &&
    input.sourceDir.length > 0 &&
    path.resolve(input.sourceDir) !== path.resolve(dir);
  if (shouldCloneSideFiles) {
    try {
      await cloneSkillSideFiles(input.sourceDir, dir);
    } catch {
      // Não fatal: o SKILL.md ainda é gravado abaixo.
      await mkdir(dir, { recursive: true });
    }
  } else {
    await mkdir(dir, { recursive: true });
  }
  const md = buildSkillMarkdown({ name, description, body, triggers });
  await writeFile(path.join(dir, 'SKILL.md'), md, 'utf8');
  return { id: name, slug, dir };
}

// porta de skills.ts:1081
async function cloneSkillSideFiles(sourceDir, destDir) {
  await mkdir(destDir, { recursive: true });
  let entries = [];
  try {
    entries = await readdir(sourceDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name === 'SKILL.md') continue;
    if (entry.name.startsWith('.')) continue;
    const src = path.join(sourceDir, entry.name);
    const dst = path.join(destDir, entry.name);
    await cp(src, dst, { recursive: true, dereference: true, preserveTimestamps: true });
  }
}

// porta de skills.ts:1114
const SKILL_FILES_MAX_ENTRIES = 500;
const SKILL_FILES_MAX_DEPTH = 6;

// porta de skills.ts:1122
export async function listSkillFiles(skillDir) {
  const out = [];
  const seen = new Set();
  async function walk(dir, depth) {
    if (depth > SKILL_FILES_MAX_DEPTH) return;
    if (out.length >= SKILL_FILES_MAX_ENTRIES) return;
    let entries = [];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (out.length >= SKILL_FILES_MAX_ENTRIES) return;
      if (entry.name.startsWith('.')) continue;
      if (entry.isSymbolicLink()) continue;
      const abs = path.join(dir, entry.name);
      const rel = path.relative(skillDir, abs).split(path.sep).join('/');
      if (seen.has(rel)) continue;
      seen.add(rel);
      if (entry.isDirectory()) {
        out.push({ path: rel, kind: 'directory', size: null });
        await walk(abs, depth + 1);
      } else if (entry.isFile()) {
        let size = null;
        try {
          const s = await stat(abs);
          size = s.size;
        } catch {
          size = null;
        }
        out.push({ path: rel, kind: 'file', size });
      }
    }
  }
  await walk(skillDir, 0);
  return out;
}

// porta de skills.ts:1165
export async function deleteUserSkill(userSkillsRoot, id) {
  const slug = slugifySkillName(id);
  if (!slug) {
    throw new SkillImportError('BAD_REQUEST', 'invalid skill id');
  }
  const dir = path.join(userSkillsRoot, slug);
  const root = path.resolve(userSkillsRoot);
  const target = path.resolve(dir);
  if (target !== dir || !target.startsWith(root + path.sep)) {
    // Defesa em profundidade: nunca apagar fora da raiz de skills do usuário.
    throw new SkillImportError('BAD_REQUEST', 'invalid skill path');
  }
  try {
    await stat(target);
  } catch (err) {
    if (isErrnoException(err) && err.code === 'ENOENT') {
      throw new SkillImportError('NOT_FOUND', 'user skill not found');
    }
    throw err;
  }
  await rm(target, { recursive: true, force: true });
}
