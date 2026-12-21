// Porta de apps/daemon/src/brands/store.ts (só o que a extração de marca usa): CRUD de `<brandsRoot>/<id>/`
// em fs puro, sem rede. Id validado por slug estrito e todo caminho relativo protegido contra travessia.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
// Campos que o patch apaga quando vêm explicitamente como undefined (store.ts:144-186).
const APAGAVEIS = ['error', 'extractionTerminalRunId', 'extractionTerminalError', 'extractionRunId', 'blockedReason'];

// porta de apps/daemon/src/brands/store.ts:27
export function isValidBrandId(id) {
  return typeof id === 'string' && ID_RE.test(id) && !id.includes('..');
}

// porta de apps/daemon/src/brands/store.ts:32
function hostSlug(sourceUrl) {
  let host = '';
  try {
    host = new URL(sourceUrl).hostname;
  } catch {
    host = sourceUrl;
  }
  const core = host
    .replace(/^www\./i, '')
    .split('.')[0]
    ?.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') ?? '';
  return core || 'brand';
}

// porta de apps/daemon/src/brands/store.ts:54
export function newBrandId(sourceUrl) {
  const slug = hostSlug(sourceUrl);
  const suffix = crypto.randomBytes(4).toString('hex').slice(0, 6);
  return `${slug}-${suffix}`;
}

function brandDir(brandsRoot, id) {
  return path.join(brandsRoot, id);
}

// porta de apps/daemon/src/brands/store.ts:69
export function resolveBrandFile(brandsRoot, id, relParts) {
  if (!isValidBrandId(id)) return null;
  const base = path.resolve(brandDir(brandsRoot, id));
  const target = path.resolve(base, ...relParts);
  if (target !== base && !target.startsWith(`${base}${path.sep}`)) return null;
  return target;
}

// porta de apps/daemon/src/brands/store.ts:82
export function createBrandDir(brandsRoot, id, meta) {
  if (!isValidBrandId(id)) throw new Error(`invalid brand id: ${id}`);
  fs.mkdirSync(brandDir(brandsRoot, id), { recursive: true });
  writeMeta(brandsRoot, id, meta);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
}

// porta de apps/daemon/src/brands/store.ts:103
export function readMeta(brandsRoot, id) {
  const file = resolveBrandFile(brandsRoot, id, ['meta.json']);
  if (!file) return null;
  return readJson(file);
}

// porta de apps/daemon/src/brands/store.ts:109
export function writeMeta(brandsRoot, id, meta) {
  const file = resolveBrandFile(brandsRoot, id, ['meta.json']);
  if (!file) throw new Error(`invalid brand id: ${id}`);
  writeJson(file, meta);
}

// porta de apps/daemon/src/brands/store.ts:117
export function patchMeta(brandsRoot, id, patch) {
  const current = readMeta(brandsRoot, id);
  if (!current) return null;
  const rest = Object.fromEntries(Object.entries(patch).filter(([key]) => !APAGAVEIS.includes(key)));
  const next = { ...current, ...rest, updatedAt: Date.now() };
  for (const key of APAGAVEIS) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
    if (patch[key] === undefined) delete next[key];
    else next[key] = patch[key];
  }
  writeMeta(brandsRoot, id, next);
  return next;
}

// porta de apps/daemon/src/brands/store.ts:166
export function readBrand(brandsRoot, id) {
  const file = resolveBrandFile(brandsRoot, id, ['brand.json']);
  if (!file) return null;
  return readJson(file);
}

// porta de apps/daemon/src/brands/store.ts:176
export function writeBrand(brandsRoot, id, brand) {
  const file = resolveBrandFile(brandsRoot, id, ['brand.json']);
  if (!file) throw new Error(`invalid brand id: ${id}`);
  writeJson(file, brand);
}

// porta de apps/daemon/src/brands/store.ts:178
export function readBrandGuide(brandsRoot, id) {
  const file = resolveBrandFile(brandsRoot, id, ['guide.md']);
  if (!file) return null;
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

// porta de apps/daemon/src/brands/store.ts:224
export function deleteBrandDir(brandsRoot, id) {
  if (!isValidBrandId(id)) return false;
  try {
    fs.rmSync(brandDir(brandsRoot, id), { recursive: true, force: false });
    return true;
  } catch {
    return false;
  }
}

// porta de apps/daemon/src/brands/index.ts:2246
export function readBrandDetail(brandsRoot, id) {
  const meta = readMeta(brandsRoot, id);
  if (!meta) return null;
  return {
    meta,
    brand: readBrand(brandsRoot, id),
    guide: readBrandGuide(brandsRoot, id),
  };
}
