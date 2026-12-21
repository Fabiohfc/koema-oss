import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const ID_SEGURO = /^[a-z0-9][a-z0-9._-]*$/;

// porta de apps/daemon/src/plugins/bundled.ts:64
export async function registerBundledPlugins({
  bundledRoot,
  registry,
  now = Date.now,
  marketplaceProvenance,
}) {
  const registered = [];
  const warnings = [];
  const seen = new Set();
  let tiers;
  try {
    tiers = await fs.readdir(bundledRoot, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return { registered, pruned: [], warnings };
    throw error;
  }

  for (const tier of tiers) {
    if (!tier.isDirectory()) continue;
    const tierPath = path.join(bundledRoot, tier.name);
    if (await exists(path.join(tierPath, 'open-design.json'))) {
      await registerOne(tierPath, tier.name);
      continue;
    }
    let children;
    try {
      children = await fs.readdir(tierPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const child of children) {
      if (!child.isDirectory()) continue;
      const folder = path.join(tierPath, child.name);
      if (await exists(path.join(folder, 'open-design.json'))) {
        await registerOne(folder, child.name);
      }
    }
  }

  const pruned = [];
  for (const record of registry.list()) {
    if (record.sourceKind !== 'bundled' || seen.has(record.id)) continue;
    registry.delete(record.id);
    pruned.push(record.id);
  }
  return { registered, pruned, warnings };

  async function registerOne(folder, rawId) {
    const id = rawId.toLowerCase();
    if (!ID_SEGURO.test(id)) {
      warnings.push(`bundled folder name ${rawId} is not a safe id; skipped`);
      return;
    }
    seen.add(id);
    let manifest;
    try {
      manifest = JSON.parse(await fs.readFile(path.join(folder, 'open-design.json'), 'utf8'));
      if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
        throw new Error('manifest must be an object');
      }
    } catch (error) {
      warnings.push(`bundled plugin ${rawId} failed to parse: ${error.message}`);
      return;
    }
    const strategy = manifest.od?.strategy;
    if (strategy !== undefined) {
      const validStrategy = strategy && typeof strategy === 'object'
        && strategy.schema === 'open-design.bundled-strategy/v2'
        && typeof strategy.id === 'string'
        && typeof strategy.promptRecipe === 'string'
        && strategy.assets && typeof strategy.assets === 'object';
      if (!validStrategy) {
        warnings.push(`bundled strategy ${rawId} failed to parse: invalid strategy declaration`);
      }
      seen.delete(id);
      return;
    }
    const timestamp = now();
    const previous = registry.get(id);
    const digest = await digestFolder(folder);
    const record = {
      id: String(manifest.name || id).toLowerCase(),
      title: manifest.title || manifest.name || id,
      version: manifest.version || '0.0.0',
      sourceKind: 'bundled',
      source: folder,
      trust: 'bundled',
      capabilitiesGranted: manifest.od?.capabilities || [],
      manifest,
      fsPath: folder,
      installedAt: timestamp,
      updatedAt: timestamp,
    };
    if (previous) {
      record.installedAt = previous.installedAt;
      if (registry.getDigest(id) === digest) record.updatedAt = previous.updatedAt;
    }
    const provenance = marketplaceProvenance;
    if (provenance) {
      record.sourceMarketplaceId = provenance.sourceMarketplaceId;
      record.sourceMarketplaceEntryName = `${provenance.entryNamePrefix}/${record.id}`;
      record.sourceMarketplaceEntryVersion = record.version;
      record.marketplaceTrust = provenance.marketplaceTrust;
      record.resolvedSource = folder;
    }
    registry.upsert(record);
    registry.setDigest(id, digest);
    seen.add(record.id);
    registered.push(record);
  }
}

async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

async function digestFolder(folder) {
  const files = await listFiles(folder);
  const hash = createHash('sha256');
  for (const relative of files.sort()) {
    const content = await fs.readFile(path.join(folder, relative));
    hash.update(relative).update('\0').update(content).update('\0');
  }
  return hash.digest('hex');
}

async function listFiles(root, current = root) {
  let entries;
  try {
    entries = await fs.readdir(current, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const absolute = path.join(current, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(root, absolute));
    else if (entry.isFile()) files.push(path.relative(root, absolute).split(path.sep).join('/'));
  }
  return files;
}
