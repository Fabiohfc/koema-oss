import { randomUUID } from 'node:crypto';

import { ProgrammaticExtractionAbortError } from './start-extraction.mjs';

// Porta de apps/daemon/src/brands/index.ts:1716,1753
export function browserHarvestIsUnusable(material) {
  if (material.blocked) return true;
  const hasColor = material.colors.some(color => !color.extreme);
  const hasCopy = material.headings.length > 0 || Boolean(material.description) ||
    material.paragraphs.length > 0 || material.navLabels.length > 0;
  return !hasColor && !hasCopy;
}

function requireDependency(fn, name) {
  if (typeof fn !== 'function') throw new Error(`${name} indisponível na Koema`);
  return fn;
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

// Porta de apps/daemon/src/brands/index.ts:1753
export async function extractBrandFromHtml(opts, deps = {}) {
  const { id, meta, brandsRoot } = opts;
  const resolveBrandFile = requireDependency(deps.resolveBrandFile, 'resolveBrandFile');
  const patchMeta = requireDependency(deps.patchMeta, 'patchMeta');
  const prefetchFromHtml = requireDependency(deps.prefetchFromHtml, 'prefetchFromHtml');
  const brandFromMaterial = requireDependency(deps.brandFromMaterial, 'brandFromMaterial');
  const brandGuideMd = requireDependency(deps.brandGuideMd, 'brandGuideMd');
  const finalizeBrandCore = requireDependency(deps.finalizeBrandCore, 'finalizeBrandCore');
  const updateProject = requireDependency(deps.updateProject, 'updateProject');
  const brandExtractionPrompt = requireDependency(deps.brandExtractionPrompt, 'brandExtractionPrompt');
  const isAttemptCurrent = requireDependency(deps.isAttemptCurrent, 'isAttemptCurrent');

  const brandDir = resolveBrandFile(brandsRoot, id, []);
  if (!brandDir) return null;
  const projectId = opts.projectId ?? meta.projectId ?? `brand-${id}`;
  const baseUrl = opts.baseUrl?.trim() || meta.sourceUrl;
  const extractionAttemptId = opts.extractionAttemptId ?? randomUUID();
  const currentMeta = patchMeta(brandsRoot, id, {
    status: 'extracting',
    error: undefined,
    blocked: false,
    blockedReason: undefined,
    extractionTerminalRunId: undefined,
    extractionTerminalError: undefined,
    extractionAttemptId,
  }) ?? { ...meta, status: 'extracting', extractionAttemptId, updatedAt: Date.now() };

  const material = await prefetchFromHtml(opts.html, opts.css ?? '', baseUrl, brandDir);
  if (opts.abortSignal?.aborted || !isAttemptCurrent({ ...opts, extractionAttemptId })) {
    throw new ProgrammaticExtractionAbortError();
  }
  if (!material || browserHarvestIsUnusable(material)) return null;

  const brand = brandFromMaterial(material, currentMeta.sourceUrl);
  const guideMd = brandGuideMd(brand);
  const finalized = await finalizeBrandCore({
    ...opts,
    projectId,
    meta: currentMeta,
    brand,
    guideMd,
    extractionAttemptId,
  });
  if (opts.abortSignal?.aborted || !isAttemptCurrent({ ...opts, extractionAttemptId })) {
    throw new ProgrammaticExtractionAbortError();
  }
  updateProject(opts.db, projectId, {
    pendingPrompt: brandExtractionPrompt({
      url: currentMeta.sourceUrl,
      brandId: id,
      host: hostnameOf(currentMeta.sourceUrl),
      hasWebsiteSource: true,
      hasDesignMdSource: false,
    }),
  });
  return finalized;
}
