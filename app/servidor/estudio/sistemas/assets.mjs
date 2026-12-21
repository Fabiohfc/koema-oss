import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const cache = new Map();
const cacheLimit = 128;

// porta de apps/daemon/src/design-systems/index.ts:746
export async function resolveDesignSystemAssets(
  designSystemId,
  builtInRoot,
  userInstalledRoot,
  env = process.env,
) {
  if (env.OD_DESIGN_TOKEN_CHANNEL === '0') {
    return emptyAssets();
  }

  const roots = designSystemId.startsWith('user:')
    ? [userInstalledRoot]
    : [builtInRoot, userInstalledRoot];
  const fingerprints = await Promise.all(roots.map(root => fingerprint(root, designSystemId)));
  const key = [designSystemId, ...roots, env.OD_DESIGN_TOKEN_CHANNEL ?? '',
    ...fingerprints].join('\0');
  if (cache.has(key)) return cache.get(key);

  const pending = resolveUncached(designSystemId, builtInRoot, userInstalledRoot);
  cache.set(key, pending);
  while (cache.size > cacheLimit) cache.delete(cache.keys().next().value);
  try {
    const result = await pending;
    cache.set(key, result);
    return result;
  } catch (error) {
    cache.delete(key);
    throw error;
  }
}

// porta de apps/daemon/src/design-systems/index.ts:800
async function resolveUncached(id, builtInRoot, userRoot) {
  if (id.startsWith('user:')) return readAssets(userRoot, id);
  const builtIn = await readAssets(builtInRoot, id);
  if (builtIn.tokensCss !== undefined && builtIn.fixtureHtml !== undefined) {
    return builtIn;
  }
  const installed = await readAssets(userRoot, id);
  const merged = {};
  for (const field of ['usageMd', 'tokensCss', 'fixtureHtml', 'componentsManifest',
    'pullIndex', 'importMode', 'craftApplies', 'craftExemptions']) {
    merged[field] = builtIn[field] ?? installed[field];
  }
  return merged;
}

// porta de apps/daemon/src/design-systems/index.ts:592
async function readAssets(root, id) {
  const dirId = safeId(id);
  if (!dirId) return emptyAssets();
  const dir = path.join(root, dirId);
  const manifest = await readManifest(dir, dirId);
  const files = manifest?.files ?? {};
  const usageMd = await readOptional(dir, manifest?.usage ?? 'USAGE.md');
  const tokensCss = await readOptional(dir, files.tokens ?? 'tokens.css');
  const fixtureHtml = manifest && files.components === undefined
    ? undefined
    : await readOptional(dir, files.components ?? 'components.html');
  const componentsJson = await readOptional(
    dir,
    manifest?.componentsManifest ?? 'components.manifest.json',
  );
  const componentsManifest = summarizeComponents(componentsJson, id, fixtureHtml);
  return {
    usageMd,
    tokensCss,
    fixtureHtml,
    componentsManifest,
    pullIndex: buildPullIndex(manifest),
    importMode: manifest?.importMode,
    craftApplies: manifest?.craft?.applies,
    craftExemptions: manifest?.craft?.exemptions,
  };
}

function emptyAssets() {
  return {
    usageMd: undefined,
    tokensCss: undefined,
    fixtureHtml: undefined,
    componentsManifest: undefined,
    pullIndex: undefined,
    importMode: undefined,
    craftApplies: undefined,
    craftExemptions: undefined,
  };
}

function safeId(id) {
  if (typeof id !== 'string') return null;
  const prefix = id.startsWith('user:') ? 'user:' : '';
  const value = prefix ? id.slice(prefix.length) : id;
  return /^[a-zA-Z0-9._-]+$/.test(value) && value !== '.' && value !== '..'
    ? value
    : null;
}

async function readManifest(dir, id) {
  try {
    const raw = await readOptional(dir, 'manifest.json');
    if (raw === undefined) return null;
    const manifest = JSON.parse(raw);
    if (manifest?.schemaVersion !== 'od-design-system-project/v1'
      || manifest.id !== id
      || typeof manifest.name !== 'string'
      || !manifest.name.trim()
      || typeof manifest.category !== 'string'
      || !manifest.category.trim()
      || manifest.files?.design !== 'DESIGN.md'
      || manifest.files?.tokens !== 'tokens.css') return null;
    return manifest;
  } catch {
    return null;
  }
}

async function readOptional(root, relativePath) {
  if (!safeRelative(relativePath)) return undefined;
  try {
    const file = path.join(root, relativePath);
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) return undefined;
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined;
    throw error;
  }
}

function safeRelative(value) {
  return typeof value === 'string' && value.length > 0
    && !path.isAbsolute(value) && !value.includes('\\') && !value.includes('\0')
    && !value.split('/').some(part => !part || part === '.' || part === '..');
}

function summarizeComponents(raw, id, fixtureHtml) {
  if (raw?.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return JSON.stringify(parsed, null, 2);
      }
    } catch {}
  }
  if (!fixtureHtml?.trim()) return undefined;
  const tags = [...new Set([...fixtureHtml.matchAll(/<([a-z][\w-]*)\b/gi)]
    .map(match => match[1].toLowerCase()))];
  const labels = [];
  if (tags.some(tag => ['button', 'input', 'textarea', 'select'].includes(tag))) {
    labels.push('Buttons and calls to action');
  }
  if (tags.some(tag => ['input', 'textarea', 'select', 'form', 'label'].includes(tag))) {
    labels.push('Form fields and controls');
  }
  return [`components.manifest schema v1 for ${id}`,
    `Components: ${labels.join(', ') || tags.join(', ') || 'unclassified'}`].join('\n');
}

function buildPullIndex(manifest) {
  if (!manifest) return undefined;
  const entries = [];
  const add = (file, label) => {
    if (safeRelative(file)) entries.push(`- ${file}: ${label}`);
  };
  for (const page of manifest.preview?.pages ?? []) {
    if (safeRelative(page.path)) {
      const labels = [page.title, page.role].filter(value => value?.trim());
      entries.push(`- ${page.path}: ${labels.join('; ') || 'preview page'}`);
    }
  }
  if (manifest.previewDir === 'preview') entries.push('- preview/: preview pages');
  if (manifest.assetsDir === 'assets') entries.push('- assets/: brand assets');
  for (const font of manifest.fonts ?? []) {
    add(font.file, `font: ${font.family}${font.weight ? ` ${font.weight}` : ''}`);
  }
  if (entries.length === 0) return undefined;
  return ['Additional design-system files declared by manifest.json:', ...entries].join('\n');
}

async function fingerprint(root, id) {
  const dirId = safeId(id);
  if (!dirId) return 'invalid';
  const dir = path.join(root, dirId);
  const details = [];
  for (const file of ['manifest.json', 'USAGE.md', 'tokens.css',
    'components.html', 'components.manifest.json']) {
    try {
      const stat = await fs.stat(path.join(dir, file));
      details.push([file, stat.size, stat.mtimeMs, stat.isFile()]);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        details.push([file, null]);
      } else throw error;
    }
  }
  return crypto.createHash('sha256').update(JSON.stringify(details)).digest('hex');
}

// porta de apps/daemon/src/design-systems/index.ts:574
export function clearDesignSystemAssetsCacheForTests() {
  cache.clear();
}
