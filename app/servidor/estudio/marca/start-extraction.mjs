// Porta de apps/daemon/src/brands/index.ts — a partida da extração de marca (OD053) e o que ela dispara:
// reserva marca + rascunho `user:<id>` + projeto/conversa/abas no store do Estúdio, transcrição programática,
// passada programática em background (abort, tentativa corrente, give-up) e a reconciliação da linha sintética.
// O DB SQLite do OD vira o estado do Estúdio (projetos-db.mjs); o resto é a mesma semântica do OD.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  createUserDesignSystem as criarSistemaUsuario,
  deleteUserDesignSystem as apagarSistemaUsuario,
} from '../sistemas/usuario.mjs';
import { parseFrontmatter } from '../sistemas/frontmatter.mjs';
import { brandFromDesignMd } from './design-md-input.mjs';
import { brandGuideMd } from './design-md.mjs';
import { adoptExistingLogos } from './logo-fallback.mjs';
import {
  deleteProject as deleteDbProject,
  getProject,
  insertConversation,
  insertProject,
  listConversations,
  listMessages,
  setTabs,
  updateProject,
  upsertMessage,
} from './projetos-db.mjs';
import {
  createBrandDir,
  deleteBrandDir,
  newBrandId,
  patchMeta,
  readBrandDetail,
  readMeta,
  resolveBrandFile,
} from './store.mjs';

const BRAND_BROWSER_TAB_ID = '__browser__:1';
const BRAND_KIT_FILE = 'brand.html';
const MAX_DESIGN_MD_INPUT_CHARS = 240_000;
const PROGRAMMATIC_STALL_CHECKPOINT_MS = 30_000;
const PROGRAMMATIC_EXTRACT_TIMEOUT_MS = 180_000;
const FECHADO = 'database connection is not open';

// porta de apps/daemon/src/brands/kit-i18n.ts:181
export function normalizeBrandKitLocale(locale) {
  const normalized = typeof locale === 'string' ? locale.trim() : '';
  if (!normalized) return 'en';
  const lower = normalized.toLowerCase();
  if (['zh-tw', 'zh-hant', 'zh-hk', 'zh-mo'].includes(lower)) return 'zh-TW';
  if (['zh-cn', 'zh-hans', 'zh'].includes(lower)) return 'zh-CN';
  return 'en';
}

// porta de apps/daemon/src/brands/design-md-input.ts:381
function slugifyDesignMd(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

// porta de apps/daemon/src/brands/design-md-input.ts:33
export function sourceUrlForDesignMd(markdown, fallbackName = 'Design System') {
  const { data, body } = parseFrontmatter(String(markdown).replace(/\r\n/g, '\n'));
  const nome = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : null;
  const h1 = /^#\s+(.+)$/m.exec(body)?.[1]?.trim() || null;
  const slug = slugifyDesignMd(nome ?? h1 ?? fallbackName) || 'design-md';
  return `designmd://${slug}`;
}

// porta de apps/daemon/src/brands/index.ts:190
function normalizeUrl(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  return parsed.href;
}

// porta de apps/daemon/src/brands/index.ts:206
function normalizeDesignMdInput(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  return trimmed.slice(0, MAX_DESIGN_MD_INPUT_CHARS);
}

function readDesignMdInput(brandsRoot, id) {
  const file = resolveBrandFile(brandsRoot, id, ['context', 'input-DESIGN.md']);
  if (!file) return '';
  try {
    return normalizeDesignMdInput(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

// porta de apps/daemon/src/brands/index.ts:212
function writeDesignMdInput(brandsRoot, id, designMd) {
  const dir = resolveBrandFile(brandsRoot, id, ['context']);
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'input-DESIGN.md'), designMd, 'utf8');
}

// porta de apps/daemon/src/brands/index.ts:2033
function brandProjectId(brandId) {
  return `brand-${brandId}`;
}

// porta de apps/daemon/src/projects.ts (resolveProjectDir): projeto da marca mora em `<projectsRoot>/<projectId>`.
function resolveProjectDir(projectsRoot, projectId) {
  const base = path.resolve(projectsRoot);
  const dir = path.resolve(base, projectId);
  if (path.dirname(dir) !== base) throw new Error(`invalid project id: ${projectId}`);
  return dir;
}

// porta de apps/daemon/src/projects.ts (writeProjectFile com overwrite)
function writeProjectFile(projectsRoot, projectId, relativo, conteudo) {
  const destino = path.join(resolveProjectDir(projectsRoot, projectId), ...relativo.split('/'));
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, conteudo, 'utf8');
}

// porta de apps/daemon/src/brands/kit-render.ts:166 — o render do kit é o OD065 (`writeBrandKitPreview` injetado);
// aqui só se grava o resultado em `brand.html` do projeto. Sem renderizador, devolve false como o OD sem template.
async function writeBrandKitPreview(deps, { projectsRoot, projectId, brand, status, host, locale }) {
  if (typeof deps.writeBrandKitPreview !== 'function') return false;
  const html = await deps.writeBrandKitPreview(brand, {
    projectsRoot,
    projectId,
    status,
    host,
    locale,
  });
  writeProjectFile(projectsRoot, projectId, BRAND_KIT_FILE, html);
  return true;
}

// porta de apps/daemon/src/brands/index.ts:270
function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

// porta de apps/daemon/src/brands/index.ts:1201
function isClosedDatabaseError(err) {
  return err instanceof Error && err.message.includes(FECHADO);
}

// porta de apps/daemon/src/design-systems/index.ts:3329
function slugifyTitle(raw) {
  const ascii = raw
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return ascii || 'design-system';
}

// porta de apps/daemon/src/design-systems/index.ts:1282 — contrato OD `(root, input) → { id: 'user:<slug>' }`
// sobre o CRUD de usuário já portado (sistemas/usuario.mjs): slug único como reserveUniqueSlugDirectory
// (index.ts:3292) e status/superfície/proveniência/workspace no manifest.json do sistema.
export async function createDraftUserDesignSystem(root, input) {
  const title = String(input.title ?? '').trim().replace(/\s+/g, ' ') || 'Untitled Design System';
  const base = slugifyTitle(title);
  let dirId = base;
  for (let index = 2; fs.existsSync(path.join(root, dirId)); index += 1) dirId = `${base}-${index}`;
  const status = input.status ?? 'draft';
  criarSistemaUsuario({
    root,
    id: dirId,
    name: title,
    category: String(input.category ?? '').trim() || 'Custom',
    files: {
      manifest: {
        title,
        surface: input.surface ?? 'web',
        status,
        ...(input.artifactMode ? { artifactMode: input.artifactMode } : {}),
        ...(input.provenance ? { provenance: input.provenance } : {}),
        ...(input.workspaceId?.trim() ? { workspaceId: input.workspaceId.trim() } : {}),
      },
    },
  });
  return { id: `user:${dirId}`, title, status };
}

// porta de apps/daemon/src/design-systems/index.ts:1604 — a Koema move para a lixeira em vez de `rm` (ONDA_2).
export async function deleteDraftUserDesignSystem(root, id) {
  const dirId = String(id ?? '').replace(/^user:/, '');
  try {
    apagarSistemaUsuario({ root, id: dirId });
    return true;
  } catch {
    return false;
  }
}

// porta de apps/daemon/src/design-systems/index.ts:1468
async function linkUserDesignSystemProject(root, id, projectId) {
  const dirId = String(id ?? '').replace(/^user:/, '');
  const arquivo = path.join(root, dirId, 'manifest.json');
  if (!dirId || !fs.existsSync(path.join(root, dirId, 'DESIGN.md'))) return null;
  const manifest = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  fs.writeFileSync(arquivo, JSON.stringify({ ...manifest, projectId }, null, 2), { mode: 0o600 });
  return { id, projectId };
}

// porta de apps/daemon/src/brands/index.ts:229
async function rollbackBrandExtractionStartup(input) {
  try {
    deleteDbProject(input.db, input.projectId);
  } catch (err) {
    if (!isClosedDatabaseError(err)) {
      console.warn(`[brand] failed to roll back project row for ${input.brandId}`, err);
    }
  }
  try {
    fs.rmSync(resolveProjectDir(input.projectsRoot, input.projectId), { recursive: true, force: true });
  } catch (err) {
    console.warn(`[brand] failed to roll back project directory for ${input.brandId}`, err);
  }
  if (input.draftDesignSystemId && input.userDesignSystemsRoot) {
    try {
      await (input.deleteDraftDesignSystem ?? deleteDraftUserDesignSystem)(
        input.userDesignSystemsRoot,
        input.draftDesignSystemId,
      );
    } catch (rollbackErr) {
      console.warn(`[brand] failed to roll back draft design system for ${input.brandId}`, rollbackErr);
    }
  }
  try {
    deleteBrandDir(input.brandsRoot, input.brandId);
  } catch (err) {
    console.warn(`[brand] failed to roll back brand directory for ${input.brandId}`, err);
  }
}

// porta de apps/daemon/src/brands/index.ts:283
export async function startBrandExtraction(opts, deps = {}) {
  const designMd = normalizeDesignMdInput(opts.designMd);
  const rawUrl = String(opts.url ?? '').trim();
  const url = rawUrl ? normalizeUrl(rawUrl) : designMd ? sourceUrlForDesignMd(designMd, opts.description) : null;
  if (rawUrl && !url) throw new Error('Enter a valid http(s) website URL.');
  if (!url) throw new Error('Enter a valid http(s) website URL or paste a DESIGN.md.');
  const hasWebsiteSource = /^https?:\/\//i.test(url);
  const hasDesignMdSource = Boolean(designMd);

  const { brandsRoot, projectsRoot, db } = opts;
  const randomId = opts.randomId ?? crypto.randomUUID;
  // shortcut: sem harvester injetado o seed não colhe nada; os fallbacks de rede do OD são OD062/OD063 e o
  // seed-fallback, ainda sem porte com a assinatura `(url, dir, slot)` — trocar o padrão quando existirem.
  const logoFallback = opts.logoFallback;
  const seedFallback = opts.seedFallback;
  const imageryFallback = opts.imageryFallback;
  const id = newBrandId(url);
  const projectId = brandProjectId(id);
  const conversationId = randomId();
  const host = hostnameOf(url);
  const now = Date.now();
  const locale = normalizeBrandKitLocale(opts.locale);
  const extractionAttemptId = crypto.randomUUID();

  const meta = {
    id,
    sourceUrl: url,
    createdAt: now,
    updatedAt: now,
    status: 'extracting',
    projectId,
    extractionConversationId: conversationId,
    locale,
    extractionAttemptId,
  };
  const metadata = {
    kind: 'brand',
    importedFrom: 'brand-extraction',
    sourceFileName: host,
    nameSource: 'generated',
    skipDiscoveryBrief: true,
    brandId: id,
    brandSourceUrl: url,
  };
  const name = `${host} Design System`;
  const runProgrammatic = Boolean(opts.userDesignSystemsRoot);
  const promptInput = { url, brandId: id, host, hasWebsiteSource, hasDesignMdSource };
  const fallbackPrompt = brandExtractionFallbackPrompt(promptInput);
  const pendingPrompt = runProgrammatic ? null : brandExtractionPrompt(promptInput);

  // Entidade primeiro (OD index.ts:363): o rascunho `user:<id>` existe desde a partida, para aparecer e ficar
  // editável mesmo se a extração falhar; sem rascunho registrado, não há projeto.
  let draftDesignSystemId = null;
  try {
    createBrandDir(brandsRoot, id, meta);
    if (designMd) writeDesignMdInput(brandsRoot, id, designMd);

    if (runProgrammatic) {
      const workspaceId = opts.designSystemWorkspaceId?.trim();
      const draft = await (opts.createUserDesignSystem ?? createDraftUserDesignSystem)(opts.userDesignSystemsRoot, {
        title: host,
        category: 'Brands',
        surface: 'web',
        status: 'draft',
        artifactMode: 'agent-managed',
        provenance: {
          sourceUrls: [url],
          sourceNotes: `Extracting from ${url}`,
        },
        ...(workspaceId ? { workspaceId } : {}),
      });
      draftDesignSystemId = draft.id;
      meta.designSystemId = draft.id;
      patchMeta(brandsRoot, id, { designSystemId: draft.id });
      metadata.brandDesignSystemId = draft.id;
    }

    insertProject(db, {
      id: projectId,
      name,
      skillId: null,
      designSystemId: draftDesignSystemId,
      pendingPrompt,
      metadata,
      customInstructions: null,
      createdAt: now,
      updatedAt: now,
    });
    if (draftDesignSystemId) {
      try {
        await linkUserDesignSystemProject(opts.userDesignSystemsRoot, draftDesignSystemId, projectId);
      } catch (err) {
        console.warn(`[brand] failed to link draft design system to project for ${id}`, err);
      }
    }
    insertConversation(db, {
      id: conversationId,
      projectId,
      title: null,
      sessionMode: 'design',
      createdAt: now,
      updatedAt: now,
    });

    // Sem passada programática (legado/testes), o seed colhe logo/paleta/imagens em paralelo antes da 1ª pintura.
    const seedBrand = { name: host, sourceUrl: url, colors: [], typography: {} };
    if (!runProgrammatic) {
      try {
        const projectDir = resolveProjectDir(projectsRoot, projectId);
        const logo = { primary: null, alternates: [], notes: '' };
        const seedSlot = {};
        const imagery = { samples: [] };
        const noChange = () => ({ changed: false });
        const colher = (fn, ...args) => (fn ? Promise.resolve().then(() => fn(...args)).catch(noChange) : noChange());
        const [logoRes] = await Promise.all([
          colher(logoFallback, url, path.join(projectDir, 'logos'), logo),
          colher(seedFallback, url, seedSlot),
          colher(imageryFallback, url, path.join(projectDir, 'imagery'), imagery),
        ]);
        if (logoRes.changed) seedBrand.logo = logo;
        if (seedSlot.colors && seedSlot.colors.length) seedBrand.colors = seedSlot.colors;
        if (seedSlot.typography) seedBrand.typography = seedSlot.typography;
        if (imagery.samples && imagery.samples.length) seedBrand.imagery = { samples: imagery.samples };
      } catch {
        // Só best-effort: o seed nunca bloqueia a criação do projeto.
      }
    }
    await writeBrandKitPreview(deps, { projectsRoot, projectId, brand: seedBrand, status: 'extracting', host, locale });
    if (designMd) writeProjectFile(projectsRoot, projectId, 'context/input-DESIGN.md', designMd);

    setTabs(db, projectId, {
      tabs: [BRAND_KIT_FILE],
      active: BRAND_KIT_FILE,
      ...(hasWebsiteSource
        ? { browserTabs: [{ id: BRAND_BROWSER_TAB_ID, label: 'Browser', url, title: host }] }
        : {}),
    });

    // Última cerca síncrona da criação: se o vínculo de workspace falhar, desfaz tudo acima.
    opts.bindCreatedProject?.(projectId);

    const programmaticStartedAt = Date.now();
    const programmaticTranscript = runProgrammatic
      ? seedProgrammaticExtractionStartTranscript({
          db,
          conversationId,
          randomId,
          sourceUrl: url,
          locale,
          startedAt: programmaticStartedAt,
          transcriptAgent: opts.transcriptAgent,
        })
      : null;
    if (programmaticTranscript) {
      patchMeta(brandsRoot, id, {
        conversationId,
        extractionTranscriptMessageId: programmaticTranscript.assistantMessageId,
        extractionTranscriptUserMessageId: programmaticTranscript.userMessageId,
        extractionStartedAt: programmaticStartedAt,
      });
    }
    if (runProgrammatic) {
      const programmaticOptions = {
        id,
        meta,
        projectId,
        brandsRoot,
        userDesignSystemsRoot: opts.userDesignSystemsRoot,
        projectsRoot,
        db,
        logoFallback,
        imageryFallback,
        hasWebsiteSource,
        locale,
        extractionAttemptId,
        prefetch: opts.prefetch,
        brandFromMaterial: opts.brandFromMaterial,
        finalizeBrandCore: opts.finalizeBrandCore,
      };
      if (opts.dataDir) programmaticOptions.dataDir = opts.dataDir;
      if (opts.description) programmaticOptions.description = opts.description;
      if (designMd) programmaticOptions.designMd = designMd;

      launchProgrammaticBackgroundExtraction({
        programmaticOptions,
        programmaticAbortSignal: opts.programmaticAbortSignal,
        fallbackPrompt,
        onBackgroundExtraction: opts.onBackgroundExtraction,
        locale,
        deps,
      });
    }

    return {
      id,
      projectId,
      conversationId,
      sourceUrl: url,
      status: meta.status,
      ...(draftDesignSystemId ? { designSystemId: draftDesignSystemId } : {}),
    };
  } catch (err) {
    await rollbackBrandExtractionStartup({
      db,
      brandsRoot,
      projectsRoot,
      brandId: id,
      projectId,
      userDesignSystemsRoot: opts.userDesignSystemsRoot,
      draftDesignSystemId,
      ...(opts.deleteUserDesignSystem ? { deleteDraftDesignSystem: opts.deleteUserDesignSystem } : {}),
    });
    throw err;
  }
}

// porta de apps/daemon/src/brands/index.ts:685
export async function continueBrandExtraction(opts, deps = {}) {
  const detail = readBrandDetail(opts.brandsRoot, opts.id);
  if (!detail) throw new Error(`brand not found: ${opts.id}`);
  const { meta } = detail;
  const sourceUrl = meta.sourceUrl;
  const projectId = meta.projectId ?? `brand-${opts.id}`;
  const project = getProject(opts.db, projectId);
  if (!project) throw new Error(`brand backing project not found: ${projectId}`);

  const randomId = opts.randomId ?? crypto.randomUUID;
  const locale = normalizeBrandKitLocale(opts.locale ?? meta.locale);
  const hasWebsiteSource = /^https?:\/\//i.test(sourceUrl);
  const designMd = readDesignMdInput(opts.brandsRoot, opts.id);
  const hasDesignMdSource = Boolean(designMd) || sourceUrl.startsWith('designmd://');
  const host = hostnameOf(sourceUrl);
  const now = Date.now();
  const extractionAttemptId = crypto.randomUUID();
  const conversationId = resolveBrandRetryConversationId({
    db: opts.db,
    projectId,
    preferredConversationId: meta.conversationId ?? null,
    randomId,
    now,
  });
  let nextMeta = patchMeta(opts.brandsRoot, opts.id, {
    status: 'extracting',
    error: undefined,
    blocked: false,
    blockedReason: undefined,
    extractionTerminalRunId: undefined,
    extractionTerminalError: undefined,
    conversationId,
    extractionConversationId: conversationId,
    extractionRunId: undefined,
    extractionAttemptId,
  }) ?? { ...meta, status: 'extracting', conversationId, extractionAttemptId, updatedAt: now };

  updateProject(opts.db, projectId, {
    pendingPrompt: null,
    designSystemId: nextMeta.designSystemId ?? project.designSystemId ?? null,
    metadata: {
      ...(project.metadata ?? {}),
      kind: 'brand',
      importedFrom: 'brand-extraction',
      entryFile: BRAND_KIT_FILE,
      brandId: opts.id,
      brandSourceUrl: sourceUrl,
      ...(nextMeta.designSystemId ? { brandDesignSystemId: nextMeta.designSystemId } : {}),
    },
    updatedAt: now,
  });

  await renderBrandPreviewIntoProject({
    id: opts.id,
    brandsRoot: opts.brandsRoot,
    skillsRoot: opts.skillsRoot,
    projectsRoot: opts.projectsRoot,
    projectId,
    locale,
  }, deps).catch(err => {
    console.warn(`[brand] failed to render continuing preview for ${opts.id}`, err);
  });

  const transcript = seedProgrammaticExtractionStartTranscript({
    db: opts.db,
    conversationId,
    randomId,
    sourceUrl,
    sourceLabel: host,
    locale,
    startedAt: now,
    transcriptAgent: opts.transcriptAgent,
  });
  nextMeta = patchMeta(opts.brandsRoot, opts.id, {
    conversationId,
    extractionTranscriptMessageId: transcript.assistantMessageId,
    extractionTranscriptUserMessageId: transcript.userMessageId,
    extractionStartedAt: now,
  }) ?? nextMeta;

  const fallbackPrompt = brandExtractionFallbackPrompt({
    url: sourceUrl,
    brandId: opts.id,
    host,
    hasWebsiteSource,
    hasDesignMdSource,
  });
  const programmaticOptions = {
    id: opts.id,
    meta: nextMeta,
    projectId,
    brandsRoot: opts.brandsRoot,
    userDesignSystemsRoot: opts.userDesignSystemsRoot,
    projectsRoot: opts.projectsRoot,
    skillsRoot: opts.skillsRoot,
    db: opts.db,
    hasWebsiteSource,
    locale,
    extractionAttemptId,
    logoFallback: opts.logoFallback,
    imageryFallback: opts.imageryFallback,
    prefetch: opts.prefetch,
    brandFromMaterial: opts.brandFromMaterial,
    finalizeBrandCore: opts.finalizeBrandCore,
    description: opts.description,
    ...(opts.dataDir ? { dataDir: opts.dataDir } : {}),
    ...(designMd ? { designMd } : {}),
  };
  launchProgrammaticBackgroundExtraction({
    programmaticOptions,
    programmaticAbortSignal: opts.programmaticAbortSignal,
    fallbackPrompt,
    onBackgroundExtraction: opts.onBackgroundExtraction,
    locale,
    deps,
  });

  return {
    id: opts.id,
    projectId,
    conversationId,
    sourceUrl,
    status: 'extracting',
    ...(nextMeta.designSystemId ? { designSystemId: nextMeta.designSystemId } : {}),
    ...(detail.brand?.name ? { brandName: detail.brand.name } : {}),
  };
}

function resolveBrandRetryConversationId(input) {
  const conversations = listConversations(input.db, input.projectId);
  const preferredStillExists = input.preferredConversationId
    && conversations.some(conversation => conversation.id === input.preferredConversationId);
  const existingConversationId = preferredStillExists
    ? input.preferredConversationId
    : conversations[0]?.id;
  if (existingConversationId) return existingConversationId;

  const conversationId = input.randomId();
  insertConversation(input.db, {
    id: conversationId,
    projectId: input.projectId,
    title: null,
    sessionMode: 'design',
    createdAt: input.now,
    updatedAt: input.now,
  });
  return conversationId;
}

// porta de apps/daemon/src/brands/index.ts:558
function launchProgrammaticBackgroundExtraction(input) {
  const { programmaticOptions, programmaticAbortSignal, fallbackPrompt, locale, deps } = input;
  const { db, brandsRoot, projectsRoot, id, projectId, extractionAttemptId } = programmaticOptions;
  const attemptIsCurrent = () => programmaticExtractionAttemptIsCurrent({ brandsRoot, id, extractionAttemptId });

  // Dois relógios: checkpoint suave de 30 s (vira a linha para "precisa de ajuda" sem abortar) e teto duro.
  const hardCap = new AbortController();
  const hardCapTimer = setTimeout(
    () => hardCap.abort(new ProgrammaticExtractionAbortError()),
    PROGRAMMATIC_EXTRACT_TIMEOUT_MS,
  );
  hardCapTimer.unref?.();
  const abortSignal = programmaticAbortSignal
    ? AbortSignal.any([programmaticAbortSignal, hardCap.signal])
    : hardCap.signal;

  let extractionSettled = false;
  const stallTimer = setTimeout(() => {
    if (extractionSettled) return;
    if (!attemptIsCurrent()) return;
    void reconcileProgrammaticExtractionTranscript({
      db,
      brandsRoot,
      projectsRoot,
      brandId: id,
      outcome: 'needs_attention',
      ...(locale ? { locale } : {}),
    }).catch(() => {});
  }, PROGRAMMATIC_STALL_CHECKPOINT_MS);
  stallTimer.unref?.();

  // Adiado: a rota devolve os ids antes de qualquer trabalho síncrono da extração.
  const harvest = new Promise(resolve => {
    setTimeout(() => {
      runProgrammaticExtraction({ ...programmaticOptions, abortSignal }).then(resolve, err => {
        if (!isProgrammaticExtractionAbortError(err) && !programmaticAbortSignal?.aborted) {
          console.warn(`[brand] programmatic extraction failed for ${id} — falling back to agent`, err);
        }
        resolve(null);
      });
    }, 0);
  });

  const settled = harvest
    .then(async result => {
      if (programmaticAbortSignal?.aborted) return result;
      if (!attemptIsCurrent()) return null;
      if (result) return result;
      const latest = readMeta(brandsRoot, id);
      const recoverable = latest?.blocked === true;
      const error = latest?.blockedReason
        ? `Programmatic extraction blocked by ${latest.blockedReason}.`
        : 'Programmatic extraction needs user assistance.';
      patchMeta(brandsRoot, id, {
        status: recoverable ? 'needs_input' : 'failed',
        error,
        extractionTerminalRunId: undefined,
        extractionTerminalError: recoverable ? undefined : error,
      });
      await renderBrandPreviewIntoProject({
        id,
        brandsRoot,
        projectsRoot,
        projectId,
        ...(locale ? { locale } : {}),
      }, deps).catch(err => {
        console.warn(`[brand] failed to render failed draft preview for ${id}`, err);
      });
      if (!attemptIsCurrent()) return null;
      updateProject(db, projectId, { pendingPrompt: fallbackPrompt });
      return reconcileProgrammaticExtractionTranscript({
        db,
        brandsRoot,
        projectsRoot,
        brandId: id,
        outcome: 'needs_attention',
        ...(locale ? { locale } : {}),
      }).then(() => null);
    })
    .catch(err => {
      if (isClosedDatabaseError(err)) return null;
      console.warn(`[brand] failed to reconcile programmatic extraction transcript for ${id}`, err);
      return null;
    })
    .finally(() => {
      extractionSettled = true;
      clearTimeout(stallTimer);
      clearTimeout(hardCapTimer);
    });
  input.onBackgroundExtraction?.(settled);

  return settled;
}

// porta de apps/daemon/src/brands/index.ts:920
export async function reconcileProgrammaticExtractionTranscript(input) {
  const meta = readMeta(input.brandsRoot, input.brandId);
  const conversationId = meta?.conversationId;
  const assistantMessageId = meta?.extractionTranscriptMessageId;
  if (!meta || !conversationId || !assistantMessageId) return;

  const current = listMessages(input.db, conversationId).find(m => m.id === assistantMessageId);
  if (!current) return;
  // Sucesso registrado nunca é rebaixado; um Stop deliberado ainda supera uma linha anterior de "precisa de ajuda".
  if (current.runStatus === 'succeeded') return;
  if (input.outcome === 'needs_attention' && current.runStatus && current.runStatus !== 'running') return;

  const locale = input.locale ?? meta.locale ?? undefined;
  const copy = brandExtractionTranscriptCopy(locale);
  const sourceLine = meta.sourceUrl.startsWith('designmd://') ? copy.sourceDesignMd : meta.sourceUrl;
  const startedAt = current.startedAt ?? meta.extractionStartedAt ?? current.createdAt ?? Date.now();
  const createdAt = current.createdAt ?? startedAt;
  const now = Date.now();
  const agentFields = {
    ...(current.agentId ? { agentId: current.agentId } : {}),
    ...(current.agentName ? { agentName: current.agentName } : {}),
  };

  if (input.outcome === 'succeeded') {
    const detail = readBrandDetail(input.brandsRoot, input.brandId);
    const designSystemId = meta.designSystemId ?? detail?.meta.designSystemId;
    if (!designSystemId) return;
    const brandName = detail?.brand?.name?.trim() || hostnameOf(meta.sourceUrl);
    const title = copy.doneTitle(brandName);
    const body = copy.doneBody(designSystemId, sourceLine);
    const next = copy.next;
    const projectId = meta.projectId ?? brandProjectId(input.brandId);
    const producedFiles = brandExtractionProducedFiles(input.projectsRoot, projectId);
    upsertMessage(input.db, conversationId, {
      id: assistantMessageId,
      role: 'assistant',
      content: [title, '', body, '', next].join('\n'),
      ...agentFields,
      events: [
        { kind: 'text', text: `${title}\n\n` },
        { kind: 'text', text: `${body}\n\n${next}` },
      ],
      producedFiles,
      runStatus: 'succeeded',
      createdAt,
      startedAt,
      endedAt: now,
    });
    return;
  }

  const stopped = input.outcome === 'stopped';
  const title = stopped ? copy.stoppedTitle : copy.stalledTitle;
  const body = stopped
    ? copy.stoppedBody(sourceLine)
    : copy.stalledBody(sourceLine, meta.blockedReason ?? null);
  const browserAssistCard = !stopped && /^https?:\/\//i.test(meta.sourceUrl)
    ? brandBrowserAssistOdCard({
        brandId: input.brandId,
        sourceUrl: meta.sourceUrl,
        ...(meta.blockedReason ? { reason: meta.blockedReason } : {}),
      })
    : null;
  const content = browserAssistCard
    ? [title, '', body, '', browserAssistCard].join('\n')
    : [title, '', body].join('\n');
  upsertMessage(input.db, conversationId, {
    id: assistantMessageId,
    role: 'assistant',
    content,
    ...agentFields,
    events: [{ kind: 'text', text: content }],
    runStatus: stopped ? 'canceled' : 'failed',
    createdAt,
    startedAt,
    endedAt: now,
  });
}

// porta de apps/daemon/src/brands/index.ts:1019
function brandBrowserAssistOdCard(input) {
  const payload = JSON.stringify({
    brandId: input.brandId,
    browserTabId: BRAND_BROWSER_TAB_ID,
    ...(input.sourceUrl ? { url: input.sourceUrl } : {}),
    ...(input.reason ? { reason: input.reason } : {}),
  });
  return `<od-card type="brand-browser-assist">${payload}</od-card>`;
}

// porta de apps/daemon/src/brands/index.ts:1095
function seedProgrammaticExtractionStartTranscript(input) {
  const copy = brandExtractionTranscriptCopy(input.locale);
  const sourceLine = input.sourceUrl.startsWith('designmd://') ? copy.sourceDesignMd : input.sourceUrl;
  const userMessageId = input.randomId();
  const assistantMessageId = input.randomId();
  const startedText = copy.started(sourceLine);
  upsertMessage(input.db, input.conversationId, {
    id: userMessageId,
    role: 'user',
    content: copy.user(sourceLine),
    createdAt: input.startedAt,
  });
  upsertMessage(input.db, input.conversationId, {
    id: assistantMessageId,
    role: 'assistant',
    content: startedText,
    ...(input.transcriptAgent?.agentId ? { agentId: input.transcriptAgent.agentId } : {}),
    ...(input.transcriptAgent?.agentName ? { agentName: input.transcriptAgent.agentName } : {}),
    events: [{ kind: 'text', text: startedText }],
    runStatus: 'running',
    createdAt: input.startedAt,
    startedAt: input.startedAt,
  });
  return { userMessageId, assistantMessageId };
}

// porta de apps/daemon/src/brands/index.ts:1148
function brandExtractionTranscriptCopy(locale) {
  switch (normalizeBrandKitLocale(locale)) {
    case 'zh-CN':
      return {
        sourceDesignMd: '粘贴的 DESIGN.md',
        user: source => `从 ${source} 抽取一个设计系统。`,
        started: source => `正在从 ${source} 进行程序化设计系统抽取。`,
        doneTitle: name => `${name} 的程序化抽取已完成。`,
        doneBody: (designSystemId, source) =>
          `我已经从 ${source} 创建并注册了 ${designSystemId} 设计系统。现在可以预览，也可以直接用于新设计。`,
        next: '接下来，你可以运行 AI 优化做更深一轮抽取，或者用这个系统新建设计。',
        stalledTitle: '程序化抽取需要你帮一把。',
        stalledBody: (source, reason) => [
          `我没能自动从 ${source} 抽取完成${reason ? `（${reason}）` : ''}。`,
          '请使用下方浏览器辅助卡片打开 Browser，必要时清掉人机验证，然后点击 More > 下载页面，等待页面快照保存成功，',
          '再回到左侧“下一步”卡片点击“继续提取”继续程序化抽取。如果下方卡片没有出现，也可以手动打开右侧 Browser tab，',
          '按同样的 More > 下载页面 > 继续提取路径操作；也可以直接用 AI 继续。',
        ].join(''),
        stoppedTitle: '抽取已停止。',
        stoppedBody: source =>
          `你停止了从 ${source} 的抽取。已经抽到的内容会保留成一个可编辑的设计系统，你可以从这里继续编辑或重试。`,
      };
    case 'zh-TW':
      return {
        sourceDesignMd: '貼上的 DESIGN.md',
        user: source => `從 ${source} 抽取一個設計系統。`,
        started: source => `正在從 ${source} 進行程式化設計系統抽取。`,
        doneTitle: name => `${name} 的程式化抽取已完成。`,
        doneBody: (designSystemId, source) =>
          `我已經從 ${source} 建立並註冊了 ${designSystemId} 設計系統。現在可以預覽，也可以直接用於新設計。`,
        next: '接下來，你可以執行 AI 優化做更深一輪抽取，或者用這個系統建立新設計。',
        stalledTitle: '程式化抽取需要你幫一把。',
        stalledBody: (source, reason) => [
          `我沒能自動從 ${source} 抽取完成${reason ? `（${reason}）` : ''}。`,
          '請使用下方瀏覽器輔助卡片開啟 Browser，必要時清掉人機驗證，然後點擊 More > 下載頁面，等待頁面快照儲存成功，',
          '再回到左側「下一步」卡片點擊「繼續擷取」繼續程式化擷取。如果下方卡片沒有出現，也可以手動開啟右側 Browser tab，',
          '按同樣的 More > 下載頁面 > 繼續擷取路徑操作；也可以直接用 AI 繼續。',
        ].join(''),
        stoppedTitle: '抽取已停止。',
        stoppedBody: source =>
          `你停止了從 ${source} 的抽取。已經抽到的內容會保留成一個可編輯的設計系統，你可以從這裡繼續編輯或重試。`,
      };
    default:
      return {
        sourceDesignMd: 'pasted DESIGN.md',
        user: source => `Extract a design system from ${source}.`,
        started: source => `Programmatic design-system extraction started from ${source}.`,
        doneTitle: name => `Programmatic extraction finished for ${name}.`,
        doneBody: (designSystemId, source) => [
          `I created and registered the ${designSystemId} design system from ${source}.`,
          ' It is ready to preview and can be used in new designs now.',
        ].join(''),
        next: 'Next, you can run AI Optimize for a deeper extraction pass, or create a new design with this system.',
        stalledTitle: 'The automatic pass needs a hand.',
        stalledBody: (source, reason) => [
          `I couldn't finish extracting ${source} automatically${reason ? ` (${reason})` : ''}.`,
          ' Use the browser assist card below to open Browser, clear any human check, click More > Download Page,',
          ' wait for the saved snapshot success message, then use the left Next Step card and click Continue extraction',
          ' to continue the programmatic extraction. If the card is not visible, manually open the Browser tab on the',
          ' right and follow the same More > Download Page > Continue extraction path — or keep going with AI.',
        ].join(''),
        stoppedTitle: 'Extraction stopped.',
        stoppedBody: source => [
          `You stopped extracting ${source}.`,
          ' Whatever was gathered is kept as an editable design system — pick up from there or retry.',
        ].join(''),
      };
  }
}

const MIME = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
  md: 'text/markdown', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

// porta de apps/daemon/src/projects.ts (listFiles): arquivos do projeto com caminho posix relativo.
function listProjectFiles(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      listProjectFiles(abs, base, out);
      continue;
    }
    const stat = fs.statSync(abs);
    const name = path.relative(base, abs).split(path.sep).join('/');
    const ext = path.extname(name).slice(1).toLowerCase();
    out.push({ name, path: name, size: stat.size, mtime: stat.mtimeMs, kind: ext || 'file', mime: MIME[ext] || null });
  }
  return out;
}

// porta de apps/daemon/src/brands/index.ts:1205
function brandExtractionProducedFiles(projectsRoot, projectId) {
  let files = [];
  try {
    files = listProjectFiles(resolveProjectDir(projectsRoot, projectId));
  } catch {
    files = [];
  }
  const visible = files.filter(file => {
    const name = String(file.name ?? file.path ?? '');
    if (!name || name.startsWith('.') || name.includes('/.')) return false;
    return !name.toLowerCase().endsWith('.sketch.json');
  });
  if (visible.length > 0) return visible;
  let size = 0;
  let mtime = Date.now();
  try {
    const stat = fs.statSync(path.join(resolveProjectDir(projectsRoot, projectId), BRAND_KIT_FILE));
    size = stat.size;
    mtime = stat.mtimeMs;
  } catch {
    // Mantém a transcrição usável mesmo sem o arquivo; a listagem viva traz os detalhes.
  }
  return [{ name: BRAND_KIT_FILE, path: BRAND_KIT_FILE, size, mtime, kind: 'html', mime: 'text/html' }];
}

// porta de apps/daemon/src/brands/index.ts:1248
export class ProgrammaticExtractionAbortError extends Error {
  constructor() {
    super('programmatic brand extraction aborted');
    this.name = 'ProgrammaticExtractionAbortError';
  }
}

// porta de apps/daemon/src/brands/index.ts:1259
function throwIfProgrammaticExtractionAborted(signal) {
  if (signal?.aborted) throw new ProgrammaticExtractionAbortError();
}

// porta de apps/daemon/src/brands/index.ts:1267
export function programmaticExtractionAttemptIsCurrent(input) {
  if (!input.extractionAttemptId) return true;
  return readMeta(input.brandsRoot, input.id)?.extractionAttemptId === input.extractionAttemptId;
}

// porta de apps/daemon/src/brands/index.ts:1276
export function throwIfProgrammaticExtractionNotCurrent(input) {
  throwIfProgrammaticExtractionAborted(input.abortSignal);
  if (!programmaticExtractionAttemptIsCurrent(input)) throw new ProgrammaticExtractionAbortError();
}

// porta de apps/daemon/src/brands/index.ts:1286
export function isProgrammaticExtractionAbortError(err) {
  return err instanceof ProgrammaticExtractionAbortError;
}

function exigir(fn, nome) {
  if (typeof fn === 'function') return fn;
  throw new Error(`${nome} indisponível na Koema (porte pendente); a extração segue pelo agente a partir do rascunho`);
}

// porta de apps/daemon/src/brands/index.ts:1631 — `finalizeBrandCore` (OD054), `brandFromMaterial` (provisional.ts)
// e `prefetch` (OD061) entram injetados; sem eles a passada lança e o launcher cai no caminho de give-up do OD.
export async function runProgrammaticExtraction(opts) {
  const { id, meta, brandsRoot } = opts;
  throwIfProgrammaticExtractionNotCurrent(opts);
  const brandDir = resolveBrandFile(brandsRoot, id, []);
  if (!brandDir) return null;

  if (opts.designMd?.trim()) {
    throwIfProgrammaticExtractionNotCurrent(opts);
    const brand = brandFromDesignMd({
      markdown: opts.designMd,
      sourceUrl: meta.sourceUrl,
      description: opts.description,
      fallbackName: hostnameOf(meta.sourceUrl),
    });
    if (brand) {
      const guideMd = brandGuideMd(brand);
      throwIfProgrammaticExtractionNotCurrent(opts);
      const finalized = await exigir(opts.finalizeBrandCore, 'finalizeBrandCore (OD054)')({ ...opts, brand, guideMd });
      throwIfProgrammaticExtractionNotCurrent(opts);
      updateProject(opts.db, opts.projectId, {
        pendingPrompt: brandExtractionPrompt({
          url: meta.sourceUrl,
          brandId: id,
          host: hostnameOf(meta.sourceUrl),
          hasWebsiteSource: opts.hasWebsiteSource === true,
          hasDesignMdSource: true,
        }),
      });
      return finalized;
    }
  }

  if (opts.hasWebsiteSource === false) return null;

  throwIfProgrammaticExtractionNotCurrent(opts);
  const material = await exigir(opts.prefetch, 'prefetch (OD061)')(
    meta.sourceUrl,
    brandDir,
    opts.abortSignal ? { signal: opts.abortSignal } : undefined,
  );
  throwIfProgrammaticExtractionNotCurrent(opts);
  if (!material) return null;
  if (material.blocked) {
    patchMeta(brandsRoot, id, { blocked: true, blockedReason: 'Cloudflare' });
    return null;
  }
  if (material.thin) return null;

  const brand = exigir(opts.brandFromMaterial, 'brandFromMaterial (provisional.ts)')(material, meta.sourceUrl);
  const guideMd = brandGuideMd(brand);
  throwIfProgrammaticExtractionNotCurrent(opts);
  const finalized = await exigir(opts.finalizeBrandCore, 'finalizeBrandCore (OD054)')({ ...opts, brand, guideMd });
  throwIfProgrammaticExtractionNotCurrent(opts);
  updateProject(opts.db, opts.projectId, {
    pendingPrompt: brandExtractionPrompt({
      url: meta.sourceUrl,
      brandId: id,
      host: hostnameOf(meta.sourceUrl),
      hasWebsiteSource: true,
      hasDesignMdSource: false,
    }),
  });
  return finalized;
}

// porta de apps/daemon/src/brands/index.ts:1839
export async function renderBrandPreviewIntoProject(opts, deps = {}) {
  const { id, brandsRoot, projectsRoot } = opts;
  const meta = readMeta(brandsRoot, id);
  if (!meta) throw new Error(`brand not found: ${id}`);
  const projectId = opts.projectId ?? meta.projectId ?? brandProjectId(id);
  const status = opts.previewStatus ?? (meta.status === 'ready'
    ? 'ready'
    : meta.status === 'failed'
      ? 'failed'
      : meta.status === 'extracting' || meta.status === 'needs_input'
        ? 'extracting'
        : 'draft');

  let raw = null;
  try {
    raw = fs.readFileSync(path.join(resolveProjectDir(projectsRoot, projectId), 'brand.json'), 'utf8');
  } catch {
    raw = null;
  }
  let brand = { sourceUrl: meta.sourceUrl, colors: [], typography: {} };
  let rendered = false;
  if (raw !== null) {
    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    if (parsed && typeof parsed === 'object') {
      brand = parsed;
      if (typeof brand.sourceUrl !== 'string' || !brand.sourceUrl) brand.sourceUrl = meta.sourceUrl;
      rendered = true;
    }
  }
  try {
    const logoSlot = brandLogoSlot(brand.logo);
    if (!logoSlot.primary) {
      const adopted = adoptExistingLogos(
        path.join(resolveProjectDir(projectsRoot, projectId), 'logos'), logoSlot,
      );
      if (adopted.changed) {
        brand.logo = logoSlot;
        rendered = true;
      }
    }
  } catch {
    // Preview enrichment is best-effort; rendering remains available.
  }
  await writeBrandKitPreview(deps, {
    projectsRoot,
    projectId,
    brand,
    status,
    host: hostnameOf(meta.sourceUrl),
    locale: normalizeBrandKitLocale(opts.locale ?? meta.locale),
  });
  return { id, projectId, file: BRAND_KIT_FILE, rendered };
}

// Porta de apps/daemon/src/brands/index.ts:2024
function brandLogoSlot(raw) {
  const value = raw ?? {};
  return {
    primary: typeof value.primary === 'string' && value.primary ? value.primary : null,
    alternates: Array.isArray(value.alternates)
      ? value.alternates.filter(item => typeof item === 'string')
      : [],
    notes: typeof value.notes === 'string' ? value.notes : '',
  };
}

// porta de apps/daemon/src/brands/index.ts:1914
const SEED_AUTHORING_GUIDANCE = 'Persist engine-level overrides such as control height in `brand.json.seed` '
  + '(for example, `{ "controlHeight": 44 }`). Do not edit `system/seed.json` or other generated `system/` files '
  + 'directly; `od brand finalize` replaces them.';

// porta de apps/daemon/src/brands/index.ts:1917
export function brandExtractionPrompt(input) {
  const id = input.brandId;
  if (input.hasDesignMdSource && !input.hasWebsiteSource) {
    return [
      `This is a DESIGN SYSTEM ENRICHMENT task for ${input.host}.`,
      `Source: pasted DESIGN.md (${input.url})`,
      `Brand id: ${id}`,
      '',
      'A usable design system has ALREADY been parsed from `context/input-DESIGN.md`, finalized programmatically, '
        + 'and registered. The design-system page (`brand.html`) is open as the active tab, already in the `ready` '
        + 'state and applyable everywhere RIGHT NOW. Your job is to ENRICH that provisional system in place: inspect '
        + '`context/input-DESIGN.md`, `DESIGN.md`, `brand.json`, `system/variables.css`, `system/theme.json`, and the '
        + 'component kit pages; then replace weak guesses with clearer token roles, component guidance, voice, and '
        + 'implementation notes.',
      '',
      'Do not create a duplicate design system. Keep the same registered user design-system id. Update `brand.json` '
        + `and \`BRAND.md\` incrementally, run \`od brand preview ${id}\` after field groups, then run `
        + `\`od brand finalize ${id}\` when ready.`,
      SEED_AUTHORING_GUIDANCE,
      '',
      'Focus areas:',
      '- Normalize color roles from the pasted DESIGN.md into background, surface, foreground, muted, border, accent, '
        + 'and accent-secondary.',
      '- Strengthen typography guidance, spacing/radius/layout posture, component kit coverage, and do/don\'t rules '
        + 'from the source prose.',
      '- Keep `DESIGN.md`, `brand.json`, `system/kit.html`, `system/kit.dark.html`, token JSON/CSS files, and artifact '
        + 'previews coherent.',
      '',
      'Finish by summarizing which tokens and component-kit files changed.',
    ].join('\n');
  }

  const designMdNote = input.hasDesignMdSource
    ? ' The user also pasted `context/input-DESIGN.md`; treat its machine-readable tokens and prose as source evidence '
      + 'and authoritative overrides when they conflict with rough website guesses.'
    : '';
  return [
    `This is a DESIGN SYSTEM ENRICHMENT task for ${input.host}.`,
    `Source URL: ${input.url}`,
    `Brand id: ${id}`,
    '',
    'A usable design system has ALREADY been extracted programmatically and registered — the daemon harvested the '
      + 'site deterministically (logo, palette, typography, a one-line description, cover imagery, source URL) and the '
      + 'design-system page (`brand.html`) is open as the active tab, already in the `ready` state and applyable '
      + 'everywhere RIGHT NOW. Your job is to ENRICH that provisional design system into the full, precise version: '
      + 're-measure anything the deterministic pass got approximately, add what it could not infer (voice & tone, '
      + 'imagery direction, layout posture, accent-secondary), and replace any weak guesses with measured truth.'
      + designMdNote
      + ' The target site is also open in a secondary in-app Browser tab. This task already contains the full '
      + 'brand-extract workflow inline (the numbered steps below) — follow it directly. Do NOT try to load or invoke a '
      + '`brand-extract` skill, `Skill`, or any slash command: none is registered here and the call will fail. Drive '
      + 'and observe the site with the `agent-browser` tool. Do not guess — measure.',
    '',
    'Work the branding-agent chain, optimizing for PROGRESSIVE fill-in (never batch everything to the end). The page '
      + 'is already populated from the programmatic pass — refine it module by module so the user watches it sharpen:',
    '',
    '1. MEASURE — drive the site with agent-browser. Snapshot it, then harvest the real design language: '
      + 'frequency-ranked color literals (background / surface / foreground / muted / border / accent / '
      + 'accent-secondary), the @font-face + font-family declarations, and representative headings + copy for voice.',
    '   - LOGO (extract MULTIPLE candidates): save every logo you can find as a file under `logos/` — the inline '
      + 'header/nav SVG (write the literal `<svg>…</svg>` markup verbatim to `logos/header.svg`, do NOT just reference '
      + 'it), any `<img>` logo, the `apple-touch-icon`, the `favicon`, and the `og:image`. Set `logo.primary` to the '
      + 'best vector/transparent lockup and list the rest in `logo.alternates` (the kit page shows them as switchable '
      + 'thumbnails). NEVER leave `logo.primary` empty when the site has any mark — fetch the asset URLs directly and '
      + 'save real files. (The daemon also auto-fetches a favicon/og:image fallback so the page is never logo-less, '
      + 'but that is a safety net, not a substitute for the real wordmark.)',
    '   - FONTS: record each real family in `typography` with its `fallbacks` and `weights`. When the family is on '
      + 'Google Fonts, set `googleFontsUrl` so finalize self-hosts it and specimens render for real; otherwise note it '
      + 'is proprietary. The kit page renders a big "Ag" specimen tile per family, so a correct `family` + '
      + '`googleFontsUrl` makes them show in the real typeface.',
    '   - IMAGERY (save 6–8 of the site’s LARGE / COVER / HERO images): this is the Images module. Harvest the site’s '
      + 'actual big representative pictures — the `og:image`/`twitter:image` social card, the hero/banner art, the '
      + 'largest `<img>` (use the highest-res `srcset`/`<picture>` source), CSS `background-image` hero blocks, '
      + 'product/app screenshots, and illustration/photography samples. Filter by RENDERED size: keep only big images '
      + '(roughly ≥320px on the long edge) and DROP icons, sprites, logos, avatars, and tracking pixels. Save each as '
      + 'a file under `imagery/` and list them in `brand.json` as `imagery.samples: [{ "file": "imagery/<file>", '
      + '"kind": "cover|hero|product|illustration|photo", "caption": "short label" }]`. The kit page renders these as '
      + 'a clean labeled Images gallery (a thumbnail grid). Fetch the asset URLs directly; pick 6–8 varied, on-brand '
      + 'images — never UI chrome or icons. (The daemon also runs a deterministic cover/hero-image fallback at '
      + 'finalize so the gallery is rarely empty, but that safety net is no substitute for picking the real hero '
      + 'images yourself.)',
    '   - ANTI-BOT WALL: if the page is a Cloudflare / DataDome / "Just a moment…" / "Verify you are human" '
      + 'interstitial instead of the real site, STOP and emit a `<question-form>` asking the user to complete the '
      + 'verification in the browser, then Continue. Do NOT try to bypass it yourself. When the user submits the form, '
      + 're-snapshot and resume.',
    '',
    '2. SYNTHESIZE INCREMENTALLY — write `brand.json` AS SOON AS you have the name, a couple of colors, and a logo '
      + `candidate (do not wait for everything), then run \`od brand preview ${id}\` and tell the user it is filling `
      + 'in. It must parse as JSON and use exactly the seven color roles (background, surface, foreground, muted, '
      + 'border, accent, accent-secondary), each with `hex` (#rrggbb), `oklch`, `name`, `usage`; plus `name`, '
      + '`tagline`, `description`, `sourceUrl`, `logo` ({ primary, alternates, notes } with `logos/<file>` paths), '
      + '`typography` ({ display, body, mono? } each { family, fallbacks[], weights[], googleFontsUrl? }), `voice`, '
      + '`imagery` (incl. `samples` — the `imagery/<file>` images you saved), and `layout`. Never invent colors from '
      + 'memory — pick them from what you measured.',
    '   - PREVIEW AFTER EACH FIELD GROUP, do not batch to the end. The kit fills in live, so after you measure and add '
      + 'each group — (a) colors, (b) typography/fonts, (c) logo candidates, (d) cover/hero imagery samples, (e) voice '
      + `& tone, (f) imagery/layout posture — update \`brand.json\` and re-run \`od brand preview ${id}\`. Partial `
      + 'data renders the filled modules and keeps skeletons for the rest, which is exactly the progressive "filling '
      + 'in" the user should watch. Also write `BRAND.md`, a prose brand guide an autonomous design agent can follow.',
    SEED_AUTHORING_GUIDANCE,
    '',
    `3. REBUILD & RE-REGISTER — when \`brand.json\` is enriched, run \`od brand finalize ${id}\` (add \`--json\` for `
      + 'machine output). That re-validates it, re-derives the light/dark/compact design tokens and the six '
      + 'design-system artifacts (landing, deck, poster, email, newsletter, form), and UPDATES the already-registered '
      + 'design system in place (same id — never a duplicate), so every template that already uses it picks up the '
      + 'sharper result. Fix `brand.json` and re-run if it reports a validation error.',
    '',
    'Finish by pointing the user at the enriched brand.html (logo, palette, typography, voice) and the design-system '
      + 'assets they can now preview, and confirm the design system was updated.',
  ].join('\n');
}

// porta de apps/daemon/src/brands/index.ts:1975
function brandExtractionFallbackPrompt(input) {
  const id = input.brandId;
  if (input.hasDesignMdSource && !input.hasWebsiteSource) {
    return [
      `This is a DESIGN SYSTEM EXTRACTION task for ${input.host}.`,
      `Source: pasted DESIGN.md (${input.url})`,
      `Brand id: ${id}`,
      '',
      'The daemon created a live design-system scaffold and saved the pasted source at `context/input-DESIGN.md`. A '
        + 'ready design system may already be registered from the programmatic parser; if not, use the pasted file as '
        + 'the canonical source and complete it.',
      '',
      'Read `context/input-DESIGN.md`, then update `brand.json`, `BRAND.md`, and `DESIGN.md` progressively. Run '
        + `\`od brand preview ${id}\` after meaningful field groups, then \`od brand finalize ${id}\` to register or `
        + 'update the same design system in place.',
      SEED_AUTHORING_GUIDANCE,
      '',
      'Finish by pointing the user at the completed brand.html and reusable design-system assets.',
    ].join('\n');
  }

  const designMdNote = input.hasDesignMdSource
    ? ' The user also pasted `context/input-DESIGN.md`; read it before drafting and let its tokens/prose override '
      + 'weaker URL-derived guesses.'
    : '';
  return [
    `This is a DESIGN SYSTEM EXTRACTION task for ${input.host}.`,
    `Source URL: ${input.url}`,
    `Brand id: ${id}`,
    '',
    'The daemon opened a live extraction scaffold (`brand.html`) in the project, but a ready design system is NOT '
      + 'guaranteed yet. Treat the page as an empty/in-progress workspace until you have measured the target site and '
      + 'written `brand.json`; do not assume a registered `brand.json` or design system already exists.' + designMdNote,
    '',
    'This task already contains the full brand-extract workflow inline — follow it directly. Do NOT try to load or '
      + 'invoke a `brand-extract` skill, `Skill`, or any slash command: none is registered here and the call will '
      + 'fail. Drive and observe the target site with the `agent-browser` tool. Measure before you synthesize: capture '
      + 'the real colors, fonts, logo candidates, representative imagery, voice, and layout posture. If the page is an '
      + 'anti-bot verification interstitial, emit a `<question-form>` asking the user to complete verification in the '
      + 'browser, then continue after they respond.',
    '',
    'Write `brand.json` as soon as you have the name, a couple of measured colors, and a logo candidate, then run '
      + `\`od brand preview ${id}\` so the scaffold fills in progressively. Keep updating \`brand.json\`, \`BRAND.md\`, `
      + 'saved `logos/`, fonts, and `imagery/` samples as you measure each field group.',
    SEED_AUTHORING_GUIDANCE,
    '',
    `When the kit is complete and validates, run \`od brand finalize ${id}\` (add \`--json\` for machine output). `
      + 'Fix validation errors and re-run finalize until the brand is registered and the design-system assets are ready.',
    '',
    'Finish by pointing the user at the completed brand.html and the reusable design-system assets.',
  ].join('\n');
}

