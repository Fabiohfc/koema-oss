import fs from 'node:fs';
import path from 'node:path';
import { validateBrand } from './validate.mjs';
import { brandToDesignMd } from './design-md.mjs';
import { createUserDesignSystem, updateUserDesignSystem } from '../sistemas/usuario.mjs';
import { getProject, updateProject } from './projetos-db.mjs';
import { rebuildSystem } from './rebuild-system.mjs';
import { ensureLogoFallback } from './logo-fallback.mjs';
import { ensureImageryFallback } from './imagery-fallback.mjs';
import { selfHostGoogleFonts } from './fonts.mjs';
import { isProgrammaticExtractionAbortError, throwIfProgrammaticExtractionNotCurrent } from './start-extraction.mjs';
import { syncBrandSystemToUserDesignSystem } from './sync-user-design-system.mjs';
import { writeBrandKitPreview } from './kit-render.mjs';

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

function jsonRead(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function jsonWrite(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

function copyDirectory(source, destination) {
  if (fs.existsSync(source)) fs.cpSync(source, destination, { recursive: true, force: true });
}

function adoptFiles(directory, slot, brand) {
  const folder = path.join(directory, slot);
  if (!fs.existsSync(folder)) return false;
  const files = fs.readdirSync(folder, { withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => `${slot}/${entry.name}`)
    .sort((a, b) => Number(b.endsWith('.svg')) - Number(a.endsWith('.svg')) || a.localeCompare(b));
  if (!files.length) return false;

  if (slot === 'logos' && !brand.logo.primary) {
    brand.logo.primary = files.find(file => /logo|mark|wordmark/i.test(file)) || files[0];
    brand.logo.alternates = files.filter(file => file !== brand.logo.primary);
    return true;
  }
  if (slot === 'imagery') {
    const samples = brand.imagery.samples || [];
    const seen = new Set(samples.map(sample => sample.file));
    const added = files.filter(file => !seen.has(file));
    brand.imagery.samples = [...samples, ...added.map(file => ({ file, kind: 'sample', caption: '' }))];
    return added.length > 0;
  }
  return false;
}

// porta de apps/daemon/src/brands/index.ts:270 (hostnameOf)
function brandHostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

function readProjectBrand(projectDir) {
  try {
    return fs.readFileSync(path.join(projectDir, 'brand.json'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// porta de apps/daemon/src/brands/index.ts:1328
export async function finalizeBrand(opts) {
  const { id, brandsRoot, projectsRoot, userDesignSystemsRoot } = opts;
  if (!ID.test(id || '')) throw new Error('id de marca inválido');
  const metaFile = path.join(brandsRoot, id, 'meta.json');
  const meta = jsonRead(metaFile);
  if (!meta) throw new Error(`brand not found: ${id}`);
  const projectId = opts.projectId || meta.projectId || `brand-${id}`;
  if (!ID.test(projectId)) throw new Error('id de projeto inválido');
  const projectDir = path.join(projectsRoot, projectId);
  const rawText = readProjectBrand(projectDir);
  if (rawText === null) {
    throw new Error('brand.json not found in the extraction project — the agent has not written the design system yet.');
  }

  let raw;
  try {
    raw = JSON.parse(rawText);
  } catch {
    throw new Error('brand.json is not valid JSON.');
  }
  let brand;
  try {
    brand = validateBrand(raw, meta.sourceUrl);
  } catch (error) {
    throw new Error(`brand.json failed validation: ${error.message}`);
  }
  if (raw.seed && typeof raw.seed === 'object' && !Array.isArray(raw.seed)) brand.seed = raw.seed;
  // porta de apps/daemon/src/brands/index.ts:1393 (finalizeBrandCore, cercas 1408-1471): passada abortada ou superada pára
  // antes de cada escrita, para uma finalização velha nunca sobrescrever o estado de uma tentativa nova.
  throwIfProgrammaticExtractionNotCurrent(opts);

  const brandDir = path.join(brandsRoot, id);
  for (const slot of ['logos', 'fonts', 'imagery']) {
    copyDirectory(path.join(projectDir, slot), path.join(brandDir, slot));
  }
  adoptFiles(brandDir, 'logos', brand);
  const logoFallback = opts.logoFallback || ensureLogoFallback;
  if (!brand.logo.primary) {
    try {
      const result = await logoFallback(meta.sourceUrl, path.join(brandDir, 'logos'), brand.logo);
      throwIfProgrammaticExtractionNotCurrent(opts);
      if (result?.changed) brand.logo = result.logo || brand.logo;
    } catch (error) {
      if (isProgrammaticExtractionAbortError(error)) throw error;
    }
  }
  throwIfProgrammaticExtractionNotCurrent(opts);

  const imageryFallback = opts.imageryFallback || ensureImageryFallback;
  try {
    const result = await imageryFallback(meta.sourceUrl, path.join(brandDir, 'imagery'),
      brand.imagery, opts.imageryDeps);
    throwIfProgrammaticExtractionNotCurrent(opts);
    if (result?.samples) brand.imagery.samples = result.samples;
  } catch (error) {
    if (isProgrammaticExtractionAbortError(error)) throw error;
  }
  throwIfProgrammaticExtractionNotCurrent(opts);

  // porta de apps/daemon/src/brands/index.ts:1456
  try {
    const fontSelfHost = opts.fontSelfHost || selfHostGoogleFonts;
    await fontSelfHost(brand, brandDir, opts.fontDeps);
  } catch (error) {
    if (isProgrammaticExtractionAbortError(error)) throw error;
  }
  throwIfProgrammaticExtractionNotCurrent(opts);

  adoptFiles(brandDir, 'imagery', brand);
  jsonWrite(path.join(brandDir, 'brand.json'), brand);

  const rebuilt = await rebuildSystem(brandsRoot, id);
  throwIfProgrammaticExtractionNotCurrent(opts);
  const designMd = brandToDesignMd(brand);
  // porta de apps/daemon/src/brands/index.ts:2049 (registerBrandDesignSystem): reusa o rascunho `user:<slug>` da partida.
  const draftDirId = String(meta.designSystemId || '').replace(/^user:/, '');
  const systemDirId = draftDirId && fs.existsSync(path.join(userDesignSystemsRoot, draftDirId, 'DESIGN.md'))
    ? draftDirId
    : id;
  const designSystemId = `user:${systemDirId}`;
  const generated = {};
  const collectGenerated = (directory, prefix = '') => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) collectGenerated(absolute, relative);
      else if (entry.isFile() && (relative === 'brand.json' || relative.startsWith('system/'))) {
        generated[relative] = fs.readFileSync(absolute, 'utf8');
      }
    }
  };
  collectGenerated(brandDir);
  const registration = {
    root: userDesignSystemsRoot,
    id: systemDirId,
    name: brand.name,
    category: 'Brands',
    designMd,
    files: {
      manifest: {
        title: brand.name,
        surface: 'web',
        status: 'published',
        artifactMode: 'agent-managed',
        provenance: { sourceNotes: `Extracted from ${meta.sourceUrl}` },
      },
      generated,
    },
  };
  const manifestFile = path.join(userDesignSystemsRoot, systemDirId, 'manifest.json');
  const existing = fs.existsSync(path.join(userDesignSystemsRoot, systemDirId, 'DESIGN.md'));
  // OD updateUserDesignSystem grava título/status/proveniência novos; o CRUD da Koema só toca DESIGN.md e gerados.
  if (existing) jsonWrite(manifestFile, { ...jsonRead(manifestFile), ...registration.files.manifest, name: brand.name });
  const registered = existing
    ? updateUserDesignSystem(registration).system
    : createUserDesignSystem(registration);
  syncBrandSystemToUserDesignSystem(
    userDesignSystemsRoot,
    designSystemId,
    brandsRoot,
    id,
    designMd,
  );

  const metadata = {
    ...(jsonRead(path.join(projectDir, 'metadata.json')) || {}),
    kind: 'brand',
    importedFrom: 'brand-extraction',
    entryFile: 'system/index.html',
    sourceFileName: brand.name,
    nameSource: 'generated',
    skipDiscoveryBrief: true,
    brandId: id,
    brandSourceUrl: meta.sourceUrl,
    brandDesignSystemId: designSystemId,
  };
  jsonWrite(path.join(brandDir, 'metadata.json'), metadata);
  jsonWrite(path.join(projectDir, 'metadata.json'), metadata);
  jsonWrite(path.join(projectDir, 'brand.json'), brand);
  fs.writeFileSync(path.join(projectDir, 'DESIGN.md'), designMd, { mode: 0o600 });
  for (const slot of ['logos', 'fonts', 'imagery']) {
    copyDirectory(path.join(brandDir, slot), path.join(projectDir, slot));
  }
  copyDirectory(path.join(brandDir, 'system'), path.join(projectDir, 'system'));
  // porta de apps/daemon/src/brands/index.ts:1507-1517 — re-render do kit pelo MESMO template do OD (kit-render), em
  // 'ready', com o system/ e os artefatos já no projeto para as peças acenderem.
  const kit = writeBrandKitPreview({ ...brand, status: 'ready' }, {
    projectsRoot,
    projectId,
    host: brandHostOf(meta.sourceUrl),
    locale: opts.locale ?? meta.locale,
  });
  fs.writeFileSync(path.join(projectDir, 'brand.html'), kit, { mode: 0o600 });
  if (opts.db) {
    const project = getProject(opts.db, projectId);
    if (project) {
      updateProject(opts.db, projectId, {
        name: `${brand.name || meta.sourceUrl} Design System`,
        skillId: project.skillId,
        designSystemId,
        pendingPrompt: project.pendingPrompt,
        metadata: { ...(project.metadata || {}), ...metadata },
        customInstructions: project.customInstructions,
        updatedAt: Date.now(),
      });
    }
  }

  meta.status = 'ready';
  delete meta.error;
  delete meta.extractionTerminalRunId;
  delete meta.extractionTerminalError;
  meta.designSystemId = designSystemId;
  meta.systemFiles = rebuilt.files;
  meta.projectId = projectId;
  meta.blocked = false;
  delete meta.blockedReason;
  jsonWrite(metaFile, meta);
  return { id, brand, designSystemId, projectId, files: rebuilt.files, system: registered };
}
