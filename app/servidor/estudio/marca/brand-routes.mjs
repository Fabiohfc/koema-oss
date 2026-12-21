// Porta de apps/daemon/src/brand-routes.ts (OD067) — a superfície HTTP das marcas: listar / extrair / continuar /
// cancelar / preview / finalizar / extrair de HTML / detalhe / apagar / logo. Casca fina sobre o motor já portado
// (marca/start-extraction.mjs + adaptadores de sistemas-od.mjs); nenhuma regra de marca mora aqui.
// Rota do OD `/api/brands...` → `<base>...`, base nativa `/api/k/estudio/marcas`. `app` é o app HTTP mínimo de
// marca/rotas-http.mjs (equivale ao express). Ganchos de Workspace são opcionais como no OD: o Estúdio de perfil
// único não os passa (comportamento OD sem cabeçalho de Workspace); os testes os injetam.
import { randomUUID } from 'node:crypto';

import {
  bindLocalBrandWorkspace,
  continueBrandExtraction,
  extractBrandFromHtml,
  finalizeBrand,
  renderBrandPreviewIntoProject,
  startBrandExtraction,
} from '../sistemas-od.mjs';
import {
  createBrandStatusContext,
  listBrandSummaries,
  reconcileBrandDetailStatus,
  reconcileBrandSummaryStatus,
  removeBrand,
  resolveBackingProjectLogoPath,
  resolveBrandLogoPath,
} from './brand-status.mjs';
import { isProgrammaticExtractionAbortError, reconcileProgrammaticExtractionTranscript } from './start-extraction.mjs';
import { patchMeta, readBrandDetail } from './store.mjs';

const PROGRAMMATIC_CANCEL_ERROR = 'Programmatic extraction stopped by the user.';
const BROWSER_HTML_EXTRACTION_ERROR = 'Could not extract a design system from the provided page.';
const PROGRAMMATIC_ABORT_SETTLE_GRACE_MS = 250;
const EXTRACT_FROM_HTML_BODY_LIMIT = 32 * 1024 * 1024;

const bodyString = (req, key) => (typeof req.body?.[key] === 'string' ? req.body[key] : '');
const trimmedOrUndefined = (req, key) => (bodyString(req, key).trim() ? bodyString(req, key) : undefined);
const errorMessage = err => (err instanceof Error ? err.message : String(err));

// porta de apps/daemon/src/brand-routes.ts:142
export function registerBrandRoutes(app, deps, { base = '/api/k/estudio/marcas' } = {}) {
  const { brandsRoot, userDesignSystemsRoot, projectsRoot, skillsRoot, dataDir, db, randomId, memory } = deps;
  const activeProgrammaticBrandExtractions = new Map();

  // porta de apps/daemon/src/brand-routes.ts:145
  const sendWorkspaceScopeError = (res, error) => {
    if (
      !error
      || typeof error !== 'object'
      || !('status' in error)
      || (error.status !== 400 && error.status !== 403 && error.status !== 503)
      || !('code' in error)
      || typeof error.code !== 'string'
    ) {
      return false;
    }
    res.status(error.status).json({
      error: error.code,
      message: error instanceof Error ? error.message : String(error.code),
      ...('retryable' in error && error.retryable === true ? { retryable: true } : {}),
    });
    return true;
  };

  // porta de apps/daemon/src/brand-routes.ts:191 — só membro ATIVO vincula; pedido sem Workspace fica sem vínculo.
  // O vínculo do Estúdio é `metadata.workspaceProject` do projeto (OD068), no lugar de `ensureWorkspaceProject`.
  function bindBrandProjectIntoRequestWorkspace(ctx, projectId, now) {
    if (!ctx || ctx.memberStatus !== 'active') return;
    bindLocalBrandWorkspace(db, ctx, projectId, now);
  }

  // porta de apps/daemon/src/brand-routes.ts:212
  function trackProgrammaticBrandExtraction(brandId, controller, backgroundExtraction) {
    if (!backgroundExtraction) return;
    const active = { controller, settled: backgroundExtraction };
    activeProgrammaticBrandExtractions.set(brandId, active);
    void backgroundExtraction
      .finally(() => {
        if (activeProgrammaticBrandExtractions.get(brandId) === active) {
          activeProgrammaticBrandExtractions.delete(brandId);
        }
      })
      .catch(() => undefined);
  }

  // porta de apps/daemon/src/brand-routes.ts:232
  async function abortActiveProgrammaticBrandExtraction(brandId, options = {}) {
    const active = activeProgrammaticBrandExtractions.get(brandId);
    if (!active) return 'none';
    active.controller.abort();
    return waitForProgrammaticExtractionSettlement(active, options.settleTimeoutMs);
  }

  // porta de apps/daemon/src/brand-routes.ts:242
  async function waitForProgrammaticExtractionSettlement(active, settleTimeoutMs) {
    const settled = active.settled.then(() => 'settled', () => 'settled');
    if (settleTimeoutMs === undefined) return settled;
    let timer;
    try {
      return await Promise.race([
        settled,
        new Promise(resolve => {
          timer = setTimeout(() => resolve('timeout'), settleTimeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const abortWithGrace = id => abortActiveProgrammaticBrandExtraction(id, {
    settleTimeoutMs: PROGRAMMATIC_ABORT_SETTLE_GRACE_MS,
  });

  // porta de apps/daemon/src/brand-routes.ts:274 — retry pelo navegador que não sintetizou é RECUPERÁVEL:
  // needs_input calmo + kit em "extracting"; a rota ainda responde 422 para a tela mostrar o aviso de nova tentativa.
  async function markBrowserHtmlExtractionUnresolved(brandId, previousMeta) {
    const nextMeta = patchMeta(brandsRoot, brandId, {
      status: 'needs_input',
      error: BROWSER_HTML_EXTRACTION_ERROR,
      blocked: Boolean(previousMeta.blocked),
      blockedReason: previousMeta.blockedReason,
      extractionTerminalRunId: undefined,
      extractionTerminalError: undefined,
    }) ?? {
      ...previousMeta,
      status: 'needs_input',
      error: BROWSER_HTML_EXTRACTION_ERROR,
      blocked: Boolean(previousMeta.blocked),
      extractionTerminalError: undefined,
      updatedAt: Date.now(),
    };
    await renderBrandPreviewIntoProject({
      id: brandId,
      brandsRoot,
      skillsRoot,
      projectsRoot,
      previewStatus: 'extracting',
      ...(nextMeta.projectId ? { projectId: nextMeta.projectId } : {}),
      ...(nextMeta.locale ? { locale: nextMeta.locale } : {}),
    }).catch(err => {
      console.warn(`[brand] failed to render unresolved browser HTML preview for ${brandId}`, err);
    });
    await reconcileProgrammaticExtractionTranscript({
      db,
      brandsRoot,
      projectsRoot,
      brandId,
      outcome: 'needs_attention',
      ...(nextMeta.locale ? { locale: nextMeta.locale } : {}),
    }).catch(err => {
      console.warn(`[brand] failed to reconcile browser HTML retry transcript for ${brandId}`, err);
    });
  }

  // porta de apps/daemon/src/brand-routes.ts:314 — GET /api/brands
  app.get(base, (_req, res) => {
    try {
      const statusContext = createBrandStatusContext(deps);
      res.json({
        brands: listBrandSummaries(brandsRoot).map(summary =>
          reconcileBrandSummaryStatus(brandsRoot, summary, statusContext)),
      });
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  // porta de apps/daemon/src/brand-routes.ts:330 — POST /api/brands { url?, description?, designMd?, locale? }
  app.post(base, async (req, res) => {
    const url = bodyString(req, 'url');
    const description = bodyString(req, 'description');
    const designMd = bodyString(req, 'designMd');
    const locale = bodyString(req, 'locale');
    if (!url.trim() && !designMd.trim()) {
      res.status(400).json({ error: 'url or designMd is required' });
      return;
    }
    try {
      // Resolve antes de reservar marca/projeto: pedido com escopo explícito nunca vira artefato sem vínculo.
      const createHome = deps.resolveCreatedProjectHome ? await deps.resolveCreatedProjectHome(req) : null;
      const programmaticAbortController = new AbortController();
      const backgroundExtractionRef = { current: null };
      const startOptions = {
        brandsRoot,
        projectsRoot,
        skillsRoot,
        db,
        userDesignSystemsRoot,
        designSystemWorkspaceId: (await deps.resolveDesignSystemWorkspaceId?.(req)) ?? null,
        dataDir,
        memory,
        programmaticAbortSignal: programmaticAbortController.signal,
        onBackgroundExtraction: settled => {
          backgroundExtractionRef.current = settled;
        },
      };
      if (deps.createWorkspaceOwnedDesignSystem) {
        startOptions.createUserDesignSystem = (root, input) =>
          deps.createWorkspaceOwnedDesignSystem(root, input, createHome);
      }
      if (deps.deleteWorkspaceOwnedDesignSystem) {
        startOptions.deleteUserDesignSystem = deps.deleteWorkspaceOwnedDesignSystem;
      }
      startOptions.bindCreatedProject = projectId =>
        bindBrandProjectIntoRequestWorkspace(createHome, projectId, Date.now());
      if (url.trim()) startOptions.url = url;
      if (description.trim()) startOptions.description = description;
      if (designMd.trim()) startOptions.designMd = designMd;
      if (locale.trim()) startOptions.locale = locale;
      if (randomId) startOptions.randomId = randomId;
      if (deps.prefetch) startOptions.prefetch = deps.prefetch;
      if (deps.logoFallback) startOptions.logoFallback = deps.logoFallback;
      if (deps.imageryFallback) startOptions.imageryFallback = deps.imageryFallback;
      const transcriptAgent = await deps.resolveTranscriptAgent?.().catch(() => null);
      if (transcriptAgent) startOptions.transcriptAgent = transcriptAgent;
      const result = await startBrandExtraction(startOptions);
      trackProgrammaticBrandExtraction(result.id, programmaticAbortController, backgroundExtractionRef.current);
      res.json(result);
    } catch (err) {
      if (sendWorkspaceScopeError(res, err)) return;
      const message = errorMessage(err);
      // URL ruim é o único erro esperado; o resto é 500.
      res.status(/valid http/i.test(message) ? 400 : 500).json({ error: message });
    }
  });

  // porta de apps/daemon/src/brand-routes.ts:399 — POST /api/brands/:id/continue-extraction (sem duplicar sistema)
  app.post(`${base}/:id/continue-extraction`, async (req, res) => {
    const id = String(req.params.id);
    try {
      await abortWithGrace(id);
      const programmaticAbortController = new AbortController();
      const backgroundExtractionRef = { current: null };
      const transcriptAgent = await deps.resolveTranscriptAgent?.().catch(() => null);
      const result = await continueBrandExtraction({
        id,
        brandsRoot,
        projectsRoot,
        skillsRoot,
        db,
        userDesignSystemsRoot,
        dataDir,
        memory,
        ...(randomId ? { randomId } : {}),
        ...(transcriptAgent ? { transcriptAgent } : {}),
        programmaticAbortSignal: programmaticAbortController.signal,
        onBackgroundExtraction: settled => {
          backgroundExtractionRef.current = settled;
        },
        ...(deps.prefetch ? { prefetch: deps.prefetch } : {}),
        ...(deps.logoFallback ? { logoFallback: deps.logoFallback } : {}),
        ...(deps.imageryFallback ? { imageryFallback: deps.imageryFallback } : {}),
      });
      trackProgrammaticBrandExtraction(id, programmaticAbortController, backgroundExtractionRef.current);
      res.json(result);
    } catch (err) {
      const message = errorMessage(err);
      res.status(/not found/i.test(message) ? 404 : 500).json({ error: message });
    }
  });

  registerBrandRunControlRoutes();
  registerBrandReadAndDeleteRoutes();

  function registerBrandRunControlRoutes() {
    // porta de apps/daemon/src/brand-routes.ts:438 — POST /api/brands/:id/cancel-extraction
    app.post(`${base}/:id/cancel-extraction`, async (req, res) => {
      const id = String(req.params.id);
      try {
        const detail = readBrandDetail(brandsRoot, id);
        if (!detail) {
          res.status(404).json({ error: 'brand not found' });
          return;
        }
        await abortWithGrace(id);
        const currentMeta = readBrandDetail(brandsRoot, id)?.meta ?? detail.meta;
        if (currentMeta.status !== 'ready') {
          patchMeta(brandsRoot, id, {
            status: 'failed',
            error: PROGRAMMATIC_CANCEL_ERROR,
            blocked: false,
            blockedReason: undefined,
            extractionAttemptId: randomUUID(),
            extractionTerminalRunId: undefined,
            extractionTerminalError: PROGRAMMATIC_CANCEL_ERROR,
          });
          await renderBrandPreviewIntoProject({
            id,
            brandsRoot,
            skillsRoot,
            projectsRoot,
            previewStatus: 'draft',
            ...(currentMeta.projectId ? { projectId: currentMeta.projectId } : {}),
            ...(currentMeta.locale ? { locale: currentMeta.locale } : {}),
          }).catch(err => {
            console.warn(`[brand] failed to render stopped draft preview for ${id}`, err);
          });
          // Aposenta a linha sintética "Working" já no Stop; não rebaixa marca finalizada. Melhor esforço.
          await reconcileProgrammaticExtractionTranscript({
            db,
            brandsRoot,
            projectsRoot,
            brandId: id,
            outcome: 'stopped',
          }).catch(err => {
            console.warn(`[brand] failed to reconcile stopped transcript for ${id}`, err);
          });
        }
        const next = readBrandDetail(brandsRoot, id)?.meta ?? currentMeta;
        res.json({ ok: true, status: next.status });
      } catch (err) {
        res.status(500).json({ error: String(err) });
      }
    });

    // porta de apps/daemon/src/brand-routes.ts:495 — POST /api/brands/:id/preview
    app.post(`${base}/:id/preview`, async (req, res) => {
      const id = String(req.params.id);
      const projectId = trimmedOrUndefined(req, 'projectId');
      const locale = trimmedOrUndefined(req, 'locale');
      try {
        const renderOptions = { id, brandsRoot, skillsRoot, projectsRoot };
        if (projectId) renderOptions.projectId = projectId;
        if (locale) renderOptions.locale = locale;
        res.json(await renderBrandPreviewIntoProject(renderOptions));
      } catch (err) {
        const message = errorMessage(err);
        res.status(/not found/i.test(message) ? 404 : 500).json({ error: message });
      }
    });

    // porta de apps/daemon/src/brand-routes.ts:526 — POST /api/brands/:id/finalize
    app.post(`${base}/:id/finalize`, async (req, res) => {
      const id = String(req.params.id);
      const projectId = trimmedOrUndefined(req, 'projectId');
      const locale = trimmedOrUndefined(req, 'locale');
      try {
        const finalizeOptions = {
          id,
          brandsRoot,
          userDesignSystemsRoot,
          designSystemWorkspaceId: (await deps.resolveDesignSystemWorkspaceId?.(req)) ?? null,
          projectsRoot,
          skillsRoot,
          dataDir,
          memory,
          db,
        };
        if (projectId) finalizeOptions.projectId = projectId;
        if (locale) finalizeOptions.locale = locale;
        if (randomId) finalizeOptions.randomId = randomId;
        res.json(await finalizeBrand(finalizeOptions));
      } catch (err) {
        if (sendWorkspaceScopeError(res, err)) return;
        const message = errorMessage(err);
        res.status(/not found/i.test(message) ? 404 : 422).json({ error: message });
      }
    });

    // porta de apps/daemon/src/brand-routes.ts:564 — POST /api/brands/:id/extract-from-html { html, css?, baseUrl? }
    app.post(`${base}/:id/extract-from-html`, async (req, res) => {
      const id = String(req.params.id);
      const html = bodyString(req, 'html');
      const css = bodyString(req, 'css');
      const baseUrl = bodyString(req, 'baseUrl');
      if (!html.trim()) {
        res.status(400).json({ error: 'html is required' });
        return;
      }
      try {
        const meta = readBrandDetail(brandsRoot, id)?.meta;
        if (!meta) {
          res.status(404).json({ error: 'brand not found' });
          return;
        }
        await abortWithGrace(id);
        const result = await extractBrandFromHtml({
          id,
          meta,
          brandsRoot,
          userDesignSystemsRoot,
          projectsRoot,
          skillsRoot,
          dataDir,
          memory,
          db,
          hasWebsiteSource: true,
          html,
          ...(css.trim() ? { css } : {}),
          ...(baseUrl.trim() ? { baseUrl } : {}),
          ...(deps.logoFallback ? { logoFallback: deps.logoFallback } : {}),
          ...(deps.imageryFallback ? { imageryFallback: deps.imageryFallback } : {}),
        });
        if (!result) {
          await markBrowserHtmlExtractionUnresolved(id, meta);
          res.status(422).json({ error: BROWSER_HTML_EXTRACTION_ERROR });
          return;
        }
        res.json(result);
      } catch (err) {
        if (isProgrammaticExtractionAbortError(err)) {
          res.status(409).json({ error: PROGRAMMATIC_CANCEL_ERROR });
          return;
        }
        const message = errorMessage(err);
        res.status(/not found/i.test(message) ? 404 : 500).json({ error: message });
      }
    }, { limiteCorpo: EXTRACT_FROM_HTML_BODY_LIMIT });
  }

  function registerBrandReadAndDeleteRoutes() {
    // porta de apps/daemon/src/brand-routes.ts:615 — GET /api/brands/:id
    app.get(`${base}/:id`, (req, res) => {
      try {
        const detail = readBrandDetail(brandsRoot, String(req.params.id));
        if (!detail) {
          res.status(404).json({ error: 'brand not found' });
          return;
        }
        res.json(reconcileBrandDetailStatus(brandsRoot, detail, createBrandStatusContext(deps)));
      } catch (err) {
        res.status(500).json({ error: String(err) });
      }
    });

    // porta de apps/daemon/src/brand-routes.ts:629 — DELETE /api/brands/:id
    app.delete(`${base}/:id`, async (req, res) => {
      try {
        const id = String(req.params.id);
        const detail = readBrandDetail(brandsRoot, id);
        const canonicalDelete = Boolean(detail?.meta.designSystemId && deps.deleteDesignSystemForRequest);
        if (canonicalDelete) {
          const beforeDelete = async () => {
            const abortResult = await abortWithGrace(id);
            if (abortResult !== 'timeout') return true;
            res.status(409).json({
              error: 'BRAND_EXTRACTION_STILL_STOPPING',
              message: 'brand extraction is still stopping; retry deletion',
              retryable: true,
            });
            return false;
          };
          const allowed = await deps.deleteDesignSystemForRequest(req, res, detail.meta.designSystemId, { beforeDelete });
          if (!allowed) return;
        }
        await removeBrand(
          brandsRoot,
          userDesignSystemsRoot,
          id,
          canonicalDelete ? async () => true : deps.deleteWorkspaceOwnedDesignSystem,
        );
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: String(err) });
      }
    });

    // porta de apps/daemon/src/brand-routes.ts:669 — GET /api/brands/:id/logo
    app.get(`${base}/:id/logo`, async (req, res) => {
      try {
        const id = String(req.params.id);
        const detail = readBrandDetail(brandsRoot, id);
        const brandLogoPath = resolveBrandLogoPath(brandsRoot, id);
        let logoPath = brandLogoPath;
        const designSystemId = detail?.meta.designSystemId;
        const designSystemBound = designSystemId ? (deps.isDesignSystemWorkspaceBound?.(designSystemId) ?? true) : false;
        const projectRead = { mode: 'read', allowNavigationQuery: true };
        if (brandLogoPath && designSystemId && designSystemBound && deps.authorizeDesignSystemRead) {
          if (!(await deps.authorizeDesignSystemRead(req, res, designSystemId, true))) return;
        } else if (brandLogoPath && detail?.meta.projectId && deps.authorizeProjectRequest) {
          if (!(await deps.authorizeProjectRequest(req, res, detail.meta.projectId, projectRead))) return;
        }
        if (!logoPath) {
          logoPath = resolveBackingProjectLogoPath({ brandsRoot, projectsRoot, db }, id);
          if (logoPath && detail?.meta.projectId && deps.authorizeProjectRequest) {
            if (!(await deps.authorizeProjectRequest(req, res, detail.meta.projectId, { ...projectRead }))) return;
          }
        }
        if (!logoPath) {
          res.status(404).json({ error: 'logo not found' });
          return;
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(logoPath, { dotfiles: 'allow' }, err => {
          if (err && !res.headersSent) res.status(404).json({ error: 'logo not found' });
        });
      } catch (err) {
        res.status(500).json({ error: String(err) });
      }
    });
  }
}
