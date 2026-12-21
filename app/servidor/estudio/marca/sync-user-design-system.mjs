import fs from 'node:fs';
import path from 'node:path';
import { resolveBrandFile } from './store.mjs';
import { brandSystemDir } from './rebuild-system.mjs';
import { syncUserDesignSystemAssetsFromFiles } from '../sistemas/usuario.mjs';

// Porta de apps/daemon/src/brands/index.ts:2158
export function syncBrandSystemToUserDesignSystem(
  userDesignSystemsRoot,
  designSystemId,
  brandsRoot,
  brandId,
  designMd,
) {
  const dir = userDesignSystemDir(userDesignSystemsRoot, designSystemId);
  if (!dir) throw new Error(`invalid design system id: ${designSystemId}`);
  const brandRoot = resolveBrandFile(brandsRoot, brandId, []);
  if (!brandRoot) throw new Error(`invalid brand id: ${brandId}`);

  fs.writeFileSync(path.join(dir, 'DESIGN.md'), designMd, 'utf8');
  copyDirectorySync(brandSystemDir(brandsRoot, brandId), path.join(dir, 'system'));
  for (const slot of ['logos', 'fonts', 'imagery', 'prefetch']) {
    copyOptionalDirectorySync(path.join(brandRoot, slot), path.join(dir, slot));
  }
  const assetFiles = collectBrandAssetFiles(brandsRoot, brandId);
  syncUserDesignSystemAssetsFromFiles({
    root: userDesignSystemsRoot,
    id: designSystemId.slice('user:'.length),
    files: assetFiles,
  });
}

// porta de apps/daemon/src/design-systems/server-services.ts:912
function collectBrandAssetFiles(brandsRoot, brandId) {
  const root = resolveBrandFile(brandsRoot, brandId, []);
  if (!root) return [];
  const files = [];
  const brandJson = resolveBrandFile(brandsRoot, brandId, ['brand.json']);
  if (brandJson && isFile(brandJson)) {
    files.push({ path: 'brand.json', content: fs.readFileSync(brandJson) });
  }
  const assetsRoot = path.join(root, 'assets');
  for (const file of collectFiles(assetsRoot)) {
    files.push({
      path: `assets/${file.rel.split(path.sep).join('/')}`,
      content: fs.readFileSync(file.abs),
    });
  }
  return files;
}

// Porta de apps/daemon/src/brands/index.ts:2180
function userDesignSystemDir(root, id) {
  if (!id.startsWith('user:')) return null;
  const dirId = id.slice('user:'.length);
  if (!/^[a-z0-9][a-z0-9-]*$/u.test(dirId)) return null;
  const base = path.resolve(root);
  const target = path.resolve(base, dirId);
  if (target !== base && target.startsWith(`${base}${path.sep}`)) return target;
  return null;
}

// Porta de apps/daemon/src/brands/index.ts:2189
function copyOptionalDirectorySync(sourceDir, targetDir) {
  if (!isDirectory(sourceDir)) return;
  copyDirectorySync(sourceDir, targetDir);
}

// Porta de apps/daemon/src/brands/index.ts:2194
function copyDirectorySync(sourceDir, targetDir) {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });
  for (const file of collectFiles(sourceDir)) {
    const target = path.join(targetDir, file.rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(file.abs, target);
  }
}

// Porta de apps/daemon/src/brands/index.ts:2204
function collectFiles(root) {
  const out = [];
  const walk = (dir, prefix) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      const rel = prefix ? path.join(prefix, entry.name) : entry.name;
      if (entry.isDirectory()) walk(abs, rel);
      else if (entry.isFile()) out.push({ abs, rel });
    }
  };
  walk(root, '');
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

// Porta de apps/daemon/src/brands/index.ts:2225
function isDirectory(file) {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false;
  }
}

// Porta de apps/daemon/src/brands/index.ts:2232
function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}
