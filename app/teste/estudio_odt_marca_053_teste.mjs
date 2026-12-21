// Porte para node:test dos casos de ~/src/open-design/apps/daemon/tests/brand-extraction-engine.test.ts que exercitam
// `startBrandExtraction` (OD053) e o que a partida dispara (passada programática em background, transcrição e
// reconciliação). Infraestrutura traduzida: SQLite (openDatabase/closeDatabase) → estado do Estúdio
// (marca/projetos-db.mjs); listDesignSystems(user:) → leitura dos manifest.json do CRUD de usuário (sistemas/usuario.mjs);
// skillsRoot/template do kit → renderizador do OD065 injetado pelo adapter de sistemas-od.mjs; vi.fn/vi.spyOn → contadores
// e troca de fs.mkdirSync. Casos marcados `todo` rodam, mas dependem de linha ainda FALTA (o motivo está no próprio caso).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import * as od from '../servidor/estudio/sistemas-od.mjs';
import {
  closeEstudioProjectDb,
  deleteConversation,
  getProject,
  listConversations,
  listMessages,
  listProjects,
  listTabs,
  openEstudioProjectDb,
  updateProject,
  upsertMessage,
} from '../servidor/estudio/marca/projetos-db.mjs';
import {
  deleteDraftUserDesignSystem,
  reconcileProgrammaticExtractionTranscript,
  renderBrandPreviewIntoProject,
} from '../servidor/estudio/marca/start-extraction.mjs';
import { patchMeta, readBrandDetail } from '../servidor/estudio/marca/store.mjs';

const NO_LOGO_FALLBACK = async () => ({ changed: false });
const NO_IMAGERY_FALLBACK = async () => ({ changed: false });
const NO_SEED_FALLBACK = async () => ({ changed: false });

function startOfflineBrandExtraction(opts) {
  return od.startBrandExtraction({
    seedFallback: NO_SEED_FALLBACK,
    imageryFallback: NO_IMAGERY_FALLBACK,
    ...opts,
  });
}

// Mesmo renderizador que o adapter de sistemas-od.mjs injeta na partida.
const kit = {
  writeBrandKitPreview: (brand, state = {}) => od.writeBrandKitPreview(
    { ...brand, status: state.status },
    state,
  ),
};

function expectNoPhantomSkillCall(prompt) {
  assert.doesNotMatch(prompt, /use the `?brand-extract`? skill/i);
  assert.doesNotMatch(prompt, /\buse the `[^`]+` skill\b/i);
  assert.doesNotMatch(prompt, /\bload the `?brand-extract`? skill\b/i);
}

// listDesignSystems(root, { idPrefix: 'user:', defaultStatus: 'draft' }) sobre o CRUD de usuário da Koema.
function listUserDesignSystems(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && fs.existsSync(path.join(root, entry.name, 'DESIGN.md')))
    .map(entry => {
      const manifest = JSON.parse(fs.readFileSync(path.join(root, entry.name, 'manifest.json'), 'utf8'));
      return { id: `user:${entry.name}`, title: manifest.title ?? manifest.name, status: manifest.status ?? 'draft' };
    });
}

const DESIGN_MD_INPUT = `---
name: Heritage
colors:
  primary: "#1A1C1E"
  secondary: "#6C7278"
  tertiary: "#B8422E"
  neutral: "#F7F5F2"
typography:
  h1:
    fontFamily: Public Sans
    fontSize: 3rem
  body-md:
    fontFamily: Public Sans
    fontSize: 1rem
rounded:
  sm: 4px
  md: 8px
components:
  button-primary:
    backgroundColor: "{colors.tertiary}"
---

# Heritage

## Overview
Architectural Minimalism meets Journalistic Gravitas.

## Colors
- **Tertiary (#B8422E):** Boston Clay for interaction.
`;

function programmaticPrefetchResult(url) {
  return {
    url,
    finalUrl: url,
    siteName: 'Acme',
    title: 'Acme',
    description: 'Acme makes excellent things for everyone.',
    colors: [
      { hex: '#f5f4ed', count: 12 },
      { hex: '#141413', count: 9 },
      { hex: '#b8422e', count: 8 },
      { hex: '#3d7a4f', count: 3 },
    ],
    fonts: [{ family: 'Inter', count: 10 }],
    fontFaceFamilies: [],
    googleFontsUrls: [],
    fontFiles: [],
    logos: [],
    headings: ['Excellent things'],
    paragraphs: ['Acme makes useful products for careful teams.'],
    navLabels: ['Product', 'Pricing'],
    extraPages: [],
    screenshot: null,
    thin: false,
    blocked: false,
    materialMd: '# Acme\n\nExcellent things',
  };
}

function brandFromMaterial(material, sourceUrl) {
  return {
    name: material.siteName,
    sourceUrl,
    colors: [
      { role: 'background', hex: '#f5f4ed' },
      { role: 'foreground', hex: '#141413' },
      { role: 'accent', hex: '#b8422e' },
    ],
    typography: { display: { family: 'Inter' }, body: { family: 'Inter' } },
    voice: { messagingPillars: [] },
  };
}

async function finalizeProgrammaticBrand(options) {
  const designSystemId = options.meta.designSystemId;
  fs.mkdirSync(path.join(options.brandsRoot, options.id), { recursive: true });
  fs.writeFileSync(
    path.join(options.brandsRoot, options.id, 'brand.json'),
    JSON.stringify(options.brand),
  );
  patchMeta(options.brandsRoot, options.id, { status: 'ready' });
  updateProject(options.db, options.projectId, {
    name: `${options.brand.name} Design System`,
    designSystemId,
  });
  await reconcileProgrammaticExtractionTranscript({
    db: options.db,
    brandsRoot: options.brandsRoot,
    projectsRoot: options.projectsRoot,
    brandId: options.id,
    outcome: 'succeeded',
  });
  return { brand: options.brand, designSystemId, projectId: options.projectId };
}

async function waitForFinished(db, conversationId) {
  for (let i = 0; i < 20; i += 1) {
    const messages = listMessages(db, conversationId);
    if (messages.some(message => message.content.includes('Programmatic extraction finished'))) break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

describe('OD053 · startBrandExtraction (brand-extraction-engine.test.ts)', () => {
  let tempDir;
  let brandsRoot;
  let projectsRoot;
  let userDesignSystemsRoot;
  let db;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-brand-engine-'));
    brandsRoot = path.join(tempDir, 'brands');
    projectsRoot = path.join(tempDir, 'projects');
    userDesignSystemsRoot = path.join(tempDir, 'user-design-systems');
    fs.mkdirSync(brandsRoot, { recursive: true });
    fs.mkdirSync(projectsRoot, { recursive: true });
    fs.mkdirSync(userDesignSystemsRoot, { recursive: true });
    db = openEstudioProjectDb(tempDir);
  });

  afterEach(() => {
    closeEstudioProjectDb(db);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('OD065 · startBrandExtraction seeds a live brand.html tab', async () => {
    const result = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
    });

    assert.equal(result.sourceUrl, 'https://acme.com/');
    const detail = readBrandDetail(brandsRoot, result.id);
    assert.equal(detail?.meta.status, 'extracting');
    assert.equal(detail?.meta.projectId, result.projectId);

    const project = getProject(db, result.projectId);
    assert.ok(project);
    assert.equal(project?.metadata?.kind, 'brand');
    assert.ok((project?.pendingPrompt ?? '').includes('DESIGN SYSTEM ENRICHMENT'));
    assert.ok((project?.pendingPrompt ?? '').includes(`od brand preview ${result.id}`));

    const brandHtmlPath = path.join(projectsRoot, result.projectId, 'brand.html');
    assert.equal(fs.existsSync(brandHtmlPath), true);
    const seeded = fs.readFileSync(brandHtmlPath, 'utf8');
    assert.ok(seeded.includes('"status":"extracting"'));
    assert.ok(seeded.includes('acme.com'));

    const tabs = listTabs(db, result.projectId);
    assert.equal(tabs.active, 'brand.html');
    assert.equal(tabs.browserTabs?.[0]?.url, 'https://acme.com/');
  });

  test('localizes the seeded brand.html copy from the creation locale', async () => {
    const result = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      db,
      locale: 'zh-CN',
      logoFallback: NO_LOGO_FALLBACK,
    });

    const html = fs.readFileSync(path.join(projectsRoot, result.projectId, 'brand.html'), 'utf8');
    assert.ok(html.includes('<html lang="zh-CN">'));
    assert.ok(html.includes('<title>品牌设计体系</title>'));
    assert.ok(html.includes('"logo":"标志"'));
    assert.ok(html.includes('"brandReady":"设计体系已就绪"'));
  });

  test('rolls back the reserved draft design system when brand startup fails', async () => {
    closeEstudioProjectDb(db);

    await assert.rejects(startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      userDesignSystemsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
    }));

    assert.equal(listUserDesignSystems(userDesignSystemsRoot).length, 0);
  });

  test('rolls back brand startup state when setup fails after project insert', async () => {
    await assert.rejects(startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      userDesignSystemsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
      randomId: () => {
        throw new Error('conversation id failed');
      },
    }), /conversation id failed/);

    assert.equal(listProjects(db).length, 0);
    assert.deepEqual(fs.readdirSync(projectsRoot), []);
    assert.deepEqual(fs.readdirSync(brandsRoot), []);
    assert.equal(listUserDesignSystems(userDesignSystemsRoot).length, 0);
  });

  test('rolls back the scoped draft when the project Workspace binding fails', async () => {
    let deleteCalls = 0;
    let bindCalls = 0;
    const deleteDraftDesignSystem = async (root, id) => {
      deleteCalls += 1;
      return deleteDraftUserDesignSystem(root, id);
    };
    const bindCreatedProject = () => {
      bindCalls += 1;
      throw new Error('workspace project binding failed');
    };

    await assert.rejects(startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      userDesignSystemsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
      deleteUserDesignSystem: deleteDraftDesignSystem,
      bindCreatedProject,
    }), /workspace project binding failed/);

    assert.equal(bindCalls, 1);
    assert.equal(deleteCalls, 1);
    assert.equal(listProjects(db).length, 0);
    assert.deepEqual(fs.readdirSync(projectsRoot), []);
    assert.deepEqual(fs.readdirSync(brandsRoot), []);
    assert.equal(listUserDesignSystems(userDesignSystemsRoot).length, 0);
  });

  test('rolls back brand startup state when design-md staging fails before draft reservation', async () => {
    const mkdirSyncOriginal = fs.mkdirSync;
    fs.mkdirSync = (target, options) => {
      if (String(target).endsWith(`${path.sep}context`)) throw new Error('design-md staging failed');
      return mkdirSyncOriginal(target, options);
    };

    try {
      await assert.rejects(startOfflineBrandExtraction({
        designMd: DESIGN_MD_INPUT,
        brandsRoot,
        projectsRoot,
        userDesignSystemsRoot,
        db,
        logoFallback: NO_LOGO_FALLBACK,
      }), /design-md staging failed/);
    } finally {
      fs.mkdirSync = mkdirSyncOriginal;
    }

    assert.equal(listProjects(db).length, 0);
    assert.deepEqual(fs.readdirSync(projectsRoot), []);
    assert.deepEqual(fs.readdirSync(brandsRoot), []);
    assert.equal(listUserDesignSystems(userDesignSystemsRoot).length, 0);
  });

  test('seeds a running chat transcript immediately and completes it when the programmatic pass returns ready',
    async () => {
      const startedBeforeRequest = Date.now();
      let backgroundExtraction = null;

      const result = await startOfflineBrandExtraction({
        designMd: DESIGN_MD_INPUT,
        brandsRoot,
        projectsRoot,
        userDesignSystemsRoot,
        db,
        logoFallback: NO_LOGO_FALLBACK,
        transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
        onBackgroundExtraction: settled => {
          backgroundExtraction = settled;
        },
      });
      const returnedAfterRequest = Date.now();

      assert.equal(result.status, 'extracting');
      assert.match(result.designSystemId, /^user:/);
      if (!backgroundExtraction) throw new Error('expected background extraction promise');
      const initialMessages = listMessages(db, result.conversationId);
      assert.deepEqual(initialMessages.map(message => message.role), ['user', 'assistant']);
      assert.ok(initialMessages[0]?.content.includes('pasted DESIGN.md'));
      assert.ok(initialMessages[1]?.content.includes('Programmatic design-system extraction started'));
      assert.equal(initialMessages[1]?.agentId, 'claude');
      assert.equal(initialMessages[1]?.agentName, 'Claude');
      assert.equal(initialMessages[1]?.runStatus, 'running');
      assert.equal(initialMessages[0]?.createdAt, initialMessages[1]?.startedAt);
      assert.ok(initialMessages[1]?.startedAt >= startedBeforeRequest);
      assert.equal(initialMessages[1]?.endedAt, undefined);
      assert.equal(getProject(db, result.projectId)?.pendingPrompt, undefined);

      await backgroundExtraction;
      await waitForFinished(db, result.conversationId);
      const endedAfterCompletion = Date.now();

      const completedMessages = listMessages(db, result.conversationId);
      assert.deepEqual(completedMessages.map(message => message.role), ['user', 'assistant']);
      assert.ok(completedMessages[1]?.content.includes('Programmatic extraction finished'));
      assert.equal(completedMessages[1]?.agentId, 'claude');
      assert.equal(completedMessages[1]?.agentName, 'Claude');
      assert.equal(completedMessages[1]?.runStatus, 'succeeded');
      assert.equal(completedMessages[0]?.createdAt, completedMessages[1]?.startedAt);
      assert.equal(completedMessages[1]?.startedAt, initialMessages[1]?.startedAt);
      assert.ok(completedMessages[1]?.endedAt >= returnedAfterRequest);
      assert.ok(completedMessages[1]?.endedAt <= endedAfterCompletion);
      assert.ok(completedMessages[1]?.endedAt >= (completedMessages[1]?.startedAt ?? 0));
      const producedFiles = Array.isArray(completedMessages[1]?.producedFiles) ? completedMessages[1].producedFiles : [];
      const producedNames = producedFiles.map(file => file.name).filter(name => typeof name === 'string');
      assert.ok(producedNames.includes('brand.html'));
      assert.equal(producedNames.some(name => name.startsWith('system/')), true);
      assert.ok(producedNames.length > 1);
      const detail = readBrandDetail(brandsRoot, result.id);
      assert.equal(detail?.meta.status, 'ready');
      assert.equal(detail?.meta.designSystemId?.startsWith('user:'), true);
    });

  test('keeps the programmatic transcript when other messages arrive before background completion',
    async () => {
      let releasePrefetch;
      const prefetchGate = new Promise(resolve => {
        releasePrefetch = resolve;
      });
      let backgroundExtraction = null;

      const result = await startOfflineBrandExtraction({
        url: 'acme.com',
        brandsRoot,
        projectsRoot,
        userDesignSystemsRoot,
        db,
        logoFallback: NO_LOGO_FALLBACK,
        prefetch: async url => {
          await prefetchGate;
          return programmaticPrefetchResult(url);
        },
        onBackgroundExtraction: settled => {
          backgroundExtraction = settled;
        },
        transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
      });

      assert.equal(result.status, 'extracting');
      if (!backgroundExtraction) throw new Error('expected background extraction promise');
      const initialMessages = listMessages(db, result.conversationId);
      assert.deepEqual(initialMessages.map(message => message.role), ['user', 'assistant']);
      assert.ok(initialMessages[0]?.content.includes('https://acme.com/'));
      assert.ok(initialMessages[1]?.content.includes('Programmatic design-system extraction started'));
      assert.equal(initialMessages[1]?.agentId, 'claude');
      assert.equal(initialMessages[1]?.runStatus, 'running');
      assert.equal(initialMessages[1]?.startedAt, initialMessages[0]?.createdAt);

      upsertMessage(db, result.conversationId, {
        id: 'manual-user-message',
        role: 'user',
        content: 'hello while extraction is still running',
      });

      releasePrefetch();
      await backgroundExtraction;
      await waitForFinished(db, result.conversationId);

      const messages = listMessages(db, result.conversationId);
      assert.equal(messages.some(message => message.content === 'hello while extraction is still running'), true);
      const assistant = messages.find(message => message.content.includes('Programmatic extraction finished'));
      assert.equal(assistant?.role, 'assistant');
      assert.equal(assistant?.agentId, 'claude');
      assert.equal(assistant?.runStatus, 'succeeded');
      assert.ok(assistant?.producedFiles?.length > 1);
    });

  test('stops the programmatic pass without finalizing or seeding a fallback run prompt', async () => {
    const controller = new AbortController();
    let releasePrefetch;
    const prefetchGate = new Promise(resolve => {
      releasePrefetch = resolve;
    });
    let backgroundExtraction = null;

    const result = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      userDesignSystemsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
      prefetch: async url => {
        await prefetchGate;
        return programmaticPrefetchResult(url);
      },
      programmaticAbortSignal: controller.signal,
      onBackgroundExtraction: settled => {
        backgroundExtraction = settled;
      },
      transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
    });

    assert.equal(getProject(db, result.projectId)?.pendingPrompt, undefined);
    controller.abort();
    releasePrefetch();
    if (!backgroundExtraction) throw new Error('expected background extraction promise');
    await backgroundExtraction;
    await new Promise(resolve => setTimeout(resolve, 5));

    const detail = readBrandDetail(brandsRoot, result.id);
    assert.equal(detail?.meta.status, 'extracting');
    assert.match(detail?.meta.designSystemId, /^user:/);
    const stoppedSystems = listUserDesignSystems(userDesignSystemsRoot);
    assert.equal(stoppedSystems.find(s => s.id === detail?.meta.designSystemId)?.status, 'draft');
    assert.equal(getProject(db, result.projectId)?.pendingPrompt, undefined);
    const messages = listMessages(db, result.conversationId);
    assert.deepEqual(messages.map(message => message.role), ['user', 'assistant']);
    assert.equal(messages[1]?.runStatus, 'running');
    assert.ok(messages[1]?.content.includes('Programmatic design-system extraction started'));
  });

  test('retires the synthetic row into an actionable terminal when the programmatic pass gives up', async () => {
    let backgroundExtraction = null;
    const result = await startOfflineBrandExtraction({
      url: 'blocked.example',
      brandsRoot,
      projectsRoot,
      userDesignSystemsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
      prefetch: async () => null,
      onBackgroundExtraction: settled => {
        backgroundExtraction = settled;
      },
      transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
    });
    if (!backgroundExtraction) throw new Error('expected background extraction promise');
    await backgroundExtraction;

    const messages = listMessages(db, result.conversationId);
    assert.equal(messages[1]?.runStatus, 'failed');
    assert.ok(messages[1]?.endedAt > 0);
    assert.ok(messages[1]?.content.includes('needs a hand'));
    assert.ok(getProject(db, result.projectId)?.pendingPrompt.includes('DESIGN SYSTEM EXTRACTION'));
    assert.equal(readBrandDetail(brandsRoot, result.id)?.meta.status, 'failed');
  });

  test('overwrites a stalled row with success on finalize and never downgrades it', async () => {
    let backgroundExtraction = null;
    const result = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      userDesignSystemsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
      prefetch: async () => null,
      onBackgroundExtraction: settled => {
        backgroundExtraction = settled;
      },
      transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
    });
    if (!backgroundExtraction) throw new Error('expected background extraction promise');
    await backgroundExtraction;
    assert.equal(listMessages(db, result.conversationId)[1]?.runStatus, 'failed');

    patchMeta(brandsRoot, result.id, { status: 'ready', designSystemId: 'user:acme-late' });
    await reconcileProgrammaticExtractionTranscript({
      db,
      brandsRoot,
      projectsRoot,
      brandId: result.id,
      outcome: 'succeeded',
    });
    const afterSuccess = listMessages(db, result.conversationId)[1];
    assert.equal(afterSuccess?.runStatus, 'succeeded');
    assert.ok(afterSuccess?.content.includes('user:acme-late'));

    await reconcileProgrammaticExtractionTranscript({
      db,
      brandsRoot,
      projectsRoot,
      brandId: result.id,
      outcome: 'needs_attention',
    });
    assert.equal(listMessages(db, result.conversationId)[1]?.runStatus, 'succeeded');
  });

  test('reconciles a still-running row to canceled on user stop', async () => {
    const controller = new AbortController();
    let releasePrefetch;
    const prefetchGate = new Promise(resolve => {
      releasePrefetch = resolve;
    });
    let backgroundExtraction = null;
    const result = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      userDesignSystemsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
      prefetch: async url => {
        await prefetchGate;
        return programmaticPrefetchResult(url);
      },
      programmaticAbortSignal: controller.signal,
      onBackgroundExtraction: settled => {
        backgroundExtraction = settled;
      },
      transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
    });
    assert.equal(listMessages(db, result.conversationId)[1]?.runStatus, 'running');

    controller.abort();
    releasePrefetch();
    if (!backgroundExtraction) throw new Error('expected background extraction promise');
    await backgroundExtraction;
    await reconcileProgrammaticExtractionTranscript({
      db,
      brandsRoot,
      projectsRoot,
      brandId: result.id,
      outcome: 'stopped',
    });
    const stopped = listMessages(db, result.conversationId)[1];
    assert.equal(stopped?.runStatus, 'canceled');
    assert.ok(stopped?.content.includes('stopped'));
  });

  test('lets user stop overwrite an earlier stalled programmatic transcript row', async () => {
    const controller = new AbortController();
    let releasePrefetch;
    const prefetchGate = new Promise(resolve => {
      releasePrefetch = resolve;
    });
    let backgroundExtraction = null;
    const result = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      userDesignSystemsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
      prefetch: async url => {
        await prefetchGate;
        return programmaticPrefetchResult(url);
      },
      programmaticAbortSignal: controller.signal,
      onBackgroundExtraction: settled => {
        backgroundExtraction = settled;
      },
      transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
    });

    await reconcileProgrammaticExtractionTranscript({
      db,
      brandsRoot,
      projectsRoot,
      brandId: result.id,
      outcome: 'needs_attention',
    });
    const stalled = listMessages(db, result.conversationId)[1];
    assert.equal(stalled?.runStatus, 'failed');
    assert.ok(stalled?.content.includes('needs a hand'));
    assert.ok(stalled?.content.includes('<od-card type="brand-browser-assist">'));
    assert.ok(stalled?.content.includes('"browserTabId":"__browser__:1"'));

    controller.abort();
    releasePrefetch();
    if (!backgroundExtraction) throw new Error('expected background extraction promise');
    await backgroundExtraction;
    await reconcileProgrammaticExtractionTranscript({
      db,
      brandsRoot,
      projectsRoot,
      brandId: result.id,
      outcome: 'stopped',
    });

    const stopped = listMessages(db, result.conversationId)[1];
    assert.equal(stopped?.runStatus, 'canceled');
    assert.ok(stopped?.content.includes('stopped'));
  });

  test('rejects a non-http(s) URL', async () => {
    await assert.rejects(
      startOfflineBrandExtraction({ url: 'ftp://nope', brandsRoot, projectsRoot, db }),
      /valid http/i,
    );
  });

  test('website ENRICHMENT prompt never tells the agent to invoke a brand-extract skill', async () => {
    const result = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
    });
    const prompt = getProject(db, result.projectId)?.pendingPrompt ?? '';
    assert.ok(prompt.includes('DESIGN SYSTEM ENRICHMENT'));
    assert.ok(prompt.includes('agent-browser'));
    expectNoPhantomSkillCall(prompt);
    assert.ok(prompt.includes('Do NOT try to load or invoke a `brand-extract` skill'));
  });

  test('website EXTRACTION fallback prompt never tells the agent to invoke a brand-extract skill', async () => {
    let backgroundExtraction = null;
    const result = await startOfflineBrandExtraction({
      url: 'blocked.example',
      brandsRoot,
      projectsRoot,
      db,
      userDesignSystemsRoot,
      prefetch: async () => null,
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
      onBackgroundExtraction: settled => {
        backgroundExtraction = settled;
      },
    });
    if (!backgroundExtraction) throw new Error('expected background extraction promise');
    await backgroundExtraction;
    const prompt = getProject(db, result.projectId)?.pendingPrompt ?? '';
    assert.ok(prompt.includes('DESIGN SYSTEM EXTRACTION'));
    assert.ok(prompt.includes('agent-browser'));
    expectNoPhantomSkillCall(prompt);
    assert.ok(prompt.includes('Do NOT try to load or invoke a `brand-extract` skill'));
  });

  test('DESIGN.md enrichment prompt never tells the agent to invoke a brand-extract skill', async () => {
    let backgroundExtraction = null;
    const result = await startOfflineBrandExtraction({
      designMd: DESIGN_MD_INPUT,
      description: 'A custom newsroom system for sharp editorial tools.',
      brandsRoot,
      projectsRoot,
      db,
      userDesignSystemsRoot,
      prefetch: async () => {
        throw new Error('website prefetch should not run for DESIGN.md-only input');
      },
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
      onBackgroundExtraction: settled => {
        backgroundExtraction = settled;
      },
    });
    if (!backgroundExtraction) throw new Error('expected background extraction promise');
    await backgroundExtraction;
    const prompt = getProject(db, result.projectId)?.pendingPrompt ?? '';
    assert.ok(prompt.includes('context/input-DESIGN.md'));
    expectNoPhantomSkillCall(prompt);
    assert.ok(prompt.includes('`brand.json.seed`'));
    assert.ok(prompt.includes('Do not edit `system/seed.json`'));
  });

  test('startBrandExtraction seeds the deterministic logo fallback into the page', async () => {
    const stubFallback = async (_url, logosDir, logo) => {
      fs.mkdirSync(logosDir, { recursive: true });
      fs.writeFileSync(path.join(logosDir, 'apple-touch-icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      logo.primary = 'logos/apple-touch-icon.png';
      logo.notes = 'Auto-fetched site icon.';
      return { changed: true };
    };

    const started = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      db,
      logoFallback: stubFallback,
    });

    const projectDir = path.join(projectsRoot, started.projectId);
    assert.equal(fs.existsSync(path.join(projectDir, 'logos', 'apple-touch-icon.png')), true);
    const html = fs.readFileSync(path.join(projectDir, 'brand.html'), 'utf8');
    assert.ok(html.includes('logos/apple-touch-icon.png'));
  });

  test('startBrandExtraction starts programmatic design-system extraction in the background',
    async () => {
      let backgroundExtraction = null;
      const stubPrefetch = async (_url, brandDir) => {
        const logosDir = path.join(brandDir, 'logos');
        fs.mkdirSync(logosDir, { recursive: true });
        fs.writeFileSync(
          path.join(logosDir, 'header.svg'),
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40" /></svg>',
          'utf8',
        );
        return {
          url: 'https://acme.com/',
          finalUrl: 'https://acme.com/',
          siteName: 'Acme',
          title: 'Acme — we make things',
          description: 'Acme makes excellent things for everyone.',
          colors: [
            { hex: '#ffffff', count: 50 },
            { hex: '#1a1a18', count: 30 },
            { hex: '#d97757', count: 18 },
          ],
          fonts: [{ family: 'Inter', count: 22 }],
          fontFaceFamilies: [],
          googleFontsUrls: [],
          fontFiles: [],
          logos: [{ file: 'header.svg', sourceUrl: 'https://acme.com/', kind: 'inline-svg', bytes: 120 }],
          headings: ['We make things'],
          paragraphs: ['Acme makes excellent things for everyone.'],
          navLabels: [],
          extraPages: [],
          screenshot: null,
          thin: false,
          blocked: false,
          materialMd: '',
        };
      };

      const result = await startOfflineBrandExtraction({
        url: 'acme.com',
        brandsRoot,
        projectsRoot,
        db,
        userDesignSystemsRoot,
        prefetch: stubPrefetch,
        logoFallback: NO_LOGO_FALLBACK,
        imageryFallback: NO_IMAGERY_FALLBACK,
        onBackgroundExtraction: settled => {
          backgroundExtraction = settled;
        },
      });

      assert.equal(result.status, 'extracting');
      assert.match(result.designSystemId, /^user:/);
      if (!backgroundExtraction) throw new Error('expected background extraction promise');
      const initialMessages = listMessages(db, result.conversationId);
      assert.deepEqual(initialMessages.map(message => message.role), ['user', 'assistant']);
      assert.ok(initialMessages[0]?.content.includes('https://acme.com/'));
      assert.ok(initialMessages[1]?.content.includes('Programmatic design-system extraction started'));
      assert.equal(initialMessages[1]?.runStatus, 'running');

      await backgroundExtraction;
      await waitForFinished(db, result.conversationId);

      const detail = readBrandDetail(brandsRoot, result.id);
      assert.equal(detail?.meta.status, 'ready');
      assert.equal(detail?.meta.designSystemId?.startsWith('user:'), true);
      assert.equal(detail?.brand?.name, 'Acme');
      assert.equal(detail?.brand?.tagline, 'We make things');
      assert.equal(detail?.brand?.logo.primary, 'logos/header.svg');
      const completedAssistant = listMessages(db, result.conversationId)
        .find(message => message.content.includes('Programmatic extraction finished'));
      assert.equal(completedAssistant?.runStatus, 'succeeded');

      const projectDir = path.join(projectsRoot, result.projectId);
      const html = fs.readFileSync(path.join(projectDir, 'brand.html'), 'utf8');
      assert.ok(html.includes('"status":"ready"'));
      assert.equal(fs.existsSync(path.join(projectDir, 'system', 'artifacts', 'landing.html')), true);

      assert.equal(listUserDesignSystems(userDesignSystemsRoot).filter(s => s.title === 'Acme').length, 1);

      const project = getProject(db, result.projectId);
      assert.ok((project?.pendingPrompt ?? '').includes('DESIGN SYSTEM ENRICHMENT'));
      assert.equal(project?.designSystemId, detail?.meta.designSystemId);
    });

  test('startBrandExtraction registers directly from a pasted DESIGN.md without a website',
    async () => {
      let backgroundExtraction = null;

      const result = await startOfflineBrandExtraction({
        designMd: DESIGN_MD_INPUT,
        description: 'A custom newsroom system for sharp editorial tools.',
        brandsRoot,
        projectsRoot,
        db,
        userDesignSystemsRoot,
        prefetch: async () => {
          throw new Error('website prefetch should not run for DESIGN.md-only input');
        },
        logoFallback: NO_LOGO_FALLBACK,
        imageryFallback: NO_IMAGERY_FALLBACK,
        onBackgroundExtraction: settled => {
          backgroundExtraction = settled;
        },
      });

      assert.equal(result.status, 'extracting');
      assert.match(result.designSystemId, /^user:/);
      if (!backgroundExtraction) throw new Error('expected background extraction promise');
      const initialMessages = listMessages(db, result.conversationId);
      assert.deepEqual(initialMessages.map(message => message.role), ['user', 'assistant']);
      assert.ok(initialMessages[0]?.content.includes('pasted DESIGN.md'));
      assert.ok(initialMessages[1]?.content.includes('Programmatic design-system extraction started'));
      assert.equal(initialMessages[1]?.runStatus, 'running');

      await backgroundExtraction;
      await waitForFinished(db, result.conversationId);

      const detail = readBrandDetail(brandsRoot, result.id);
      assert.equal(detail?.meta.status, 'ready');
      assert.equal(detail?.meta.sourceUrl, 'designmd://heritage');
      assert.equal(detail?.meta.designSystemId?.startsWith('user:'), true);
      assert.equal(detail?.brand?.name, 'Heritage');
      assert.ok(detail?.brand?.description.includes('custom newsroom'));
      assert.equal(detail?.brand?.colors.find(color => color.role === 'accent')?.hex, '#b8422e');
      assert.equal(detail?.brand?.typography.display.family, 'Public Sans');
      const completedAssistant = listMessages(db, result.conversationId)
        .find(message => message.content.includes('Programmatic extraction finished'));
      assert.equal(completedAssistant?.runStatus, 'succeeded');

      const projectDir = path.join(projectsRoot, result.projectId);
      assert.ok(fs.readFileSync(path.join(projectDir, 'context', 'input-DESIGN.md'), 'utf8').includes('name: Heritage'));
      assert.equal(fs.existsSync(path.join(projectDir, 'system', 'scripts', 'apply-design-tokens.mjs')), true);
      const project = getProject(db, result.projectId);
      assert.ok((project?.pendingPrompt ?? '').includes('context/input-DESIGN.md'));
      assert.equal(project?.designSystemId, detail?.meta.designSystemId);
      const tabs = listTabs(db, result.projectId);
      assert.equal(('browserTabs' in tabs ? tabs.browserTabs ?? [] : []).length, 0);
    });

  test('OD065 · programmatic harvest failure renders a failed preview', async () => {
    let backgroundExtraction = null;
    const result = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      db,
      userDesignSystemsRoot,
      prefetch: async () => null,
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
      onBackgroundExtraction: settled => {
        backgroundExtraction = settled;
      },
    });
    if (!backgroundExtraction) throw new Error('expected background extraction promise');
    await backgroundExtraction;

    const detail = readBrandDetail(brandsRoot, result.id);
    assert.equal(detail?.meta.status, 'failed');
    assert.match(detail?.meta.designSystemId, /^user:/);
    const draftSystems = listUserDesignSystems(userDesignSystemsRoot);
    assert.equal(draftSystems.find(s => s.id === detail?.meta.designSystemId)?.status, 'draft');

    const html = fs.readFileSync(path.join(projectsRoot, result.projectId, 'brand.html'), 'utf8');
    assert.ok(html.includes('"status":"failed"'));
    assert.ok(html.includes('"extractionFailed":"Extraction failed"'));
  });

  test('OD065 · stopped extraction preview renders as a saved draft', async () => {
    const result = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
    });

    patchMeta(brandsRoot, result.id, { status: 'failed', error: 'Stopped by user' });
    await renderBrandPreviewIntoProject({
      id: result.id,
      brandsRoot,
      projectsRoot,
      projectId: result.projectId,
      previewStatus: 'draft',
    }, kit);

    const html = fs.readFileSync(path.join(projectsRoot, result.projectId, 'brand.html'), 'utf8');
    assert.ok(html.includes('"status":"draft"'));
    assert.ok(html.includes('"draftSaved":"Draft saved"'));
    assert.ok(!html.includes('"status":"extracting"'));
  });

  test('OD065 · genuine extraction failure renders as failed', async () => {
    const result = await startOfflineBrandExtraction({
      url: 'acme.com',
      brandsRoot,
      projectsRoot,
      db,
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
    });

    patchMeta(brandsRoot, result.id, { status: 'failed', error: 'Daemon extraction failed' });
    await renderBrandPreviewIntoProject({
      id: result.id,
      brandsRoot,
      projectsRoot,
      projectId: result.projectId,
    }, kit);

    const html = fs.readFileSync(path.join(projectsRoot, result.projectId, 'brand.html'), 'utf8');
    assert.ok(html.includes('"status":"failed"'));
    assert.ok(html.includes('"extractionFailed":"Extraction failed"'));
  });

  test('OD065 · blocked and thin harvests render their expected status', async () => {
    const cases = [
      ['blocked.example', { blocked: true, thin: true }, 'needs_input', 'extracting'],
      ['thin.example', { blocked: false, thin: true }, 'failed', 'failed'],
    ];
    for (const [host, flags, expectedStatus, expectedKitStatus] of cases) {
      let backgroundExtraction = null;
      const result = await startOfflineBrandExtraction({
        url: host,
        brandsRoot,
        projectsRoot,
        db,
        userDesignSystemsRoot,
        prefetch: async () => ({
          url: `https://${host}/`,
          finalUrl: `https://${host}/`,
          siteName: 'Fallback',
          title: '',
          description: '',
          colors: [
            { hex: '#ffffff', count: 50, extreme: true },
            { hex: '#111111', count: 30, extreme: true },
          ],
          fonts: [],
          fontFaceFamilies: [],
          googleFontsUrls: [],
          fontFiles: [],
          logos: [],
          headings: [],
          paragraphs: [],
          navLabels: [],
          extraPages: [],
          screenshot: null,
          materialMd: '',
          ...flags,
        }),
        logoFallback: NO_LOGO_FALLBACK,
        imageryFallback: NO_IMAGERY_FALLBACK,
        onBackgroundExtraction: settled => {
          backgroundExtraction = settled;
        },
      });
      if (!backgroundExtraction) throw new Error('expected background extraction promise');
      await backgroundExtraction;

      const detail = readBrandDetail(brandsRoot, result.id);
      assert.equal(detail?.meta.status, expectedStatus);
      assert.match(detail?.meta.designSystemId, /^user:/);
      const html = fs.readFileSync(path.join(projectsRoot, result.projectId, 'brand.html'), 'utf8');
      assert.ok(html.includes(`"status":"${expectedKitStatus}"`));

      const prompt = getProject(db, result.projectId)?.pendingPrompt ?? '';
      assert.ok(prompt.includes('DESIGN SYSTEM EXTRACTION'));
      assert.ok(prompt.includes('ready design system is NOT guaranteed yet'));
      assert.ok(!prompt.includes('DESIGN SYSTEM ENRICHMENT'));
      assert.ok(!prompt.includes('ALREADY been extracted programmatically'));
    }

    const systems = listUserDesignSystems(userDesignSystemsRoot);
    assert.equal(systems.length, 2);
    assert.equal(systems.every(s => s.status === 'draft'), true);
  });

  test('returns fast without blocking on a slow programmatic harvest, then finalizes in the background',
    async () => {
      const SLOW_MS = 1_500;
      const stubPrefetch = async (_url, brandDir) => {
        await new Promise(resolve => setTimeout(resolve, SLOW_MS));
        const logosDir = path.join(brandDir, 'logos');
        fs.mkdirSync(logosDir, { recursive: true });
        fs.writeFileSync(
          path.join(logosDir, 'header.svg'),
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40" /></svg>',
          'utf8',
        );
        return {
          url: 'https://slow.com/',
          finalUrl: 'https://slow.com/',
          siteName: 'Slow',
          title: 'Slow — eventually',
          description: 'Slow makes things, eventually.',
          colors: [
            { hex: '#ffffff', count: 50 },
            { hex: '#1a1a18', count: 30 },
            { hex: '#d97757', count: 18 },
          ],
          fonts: [{ family: 'Inter', count: 22 }],
          fontFaceFamilies: [],
          googleFontsUrls: [],
          fontFiles: [],
          logos: [{ file: 'header.svg', sourceUrl: 'https://slow.com/', kind: 'inline-svg', bytes: 120 }],
          headings: ['Eventually'],
          paragraphs: ['Slow makes things, eventually.'],
          navLabels: [],
          extraPages: [],
          screenshot: null,
          thin: false,
          blocked: false,
          materialMd: '',
        };
      };

      let background = null;
      const startedAt = Date.now();
      const result = await startOfflineBrandExtraction({
        url: 'slow.com',
        brandsRoot,
        projectsRoot,
        db,
        userDesignSystemsRoot,
        prefetch: stubPrefetch,
        logoFallback: NO_LOGO_FALLBACK,
        imageryFallback: NO_IMAGERY_FALLBACK,
        onBackgroundExtraction: settled => {
          background = settled;
        },
      });
      const elapsed = Date.now() - startedAt;

      assert.ok(elapsed < SLOW_MS);
      assert.notEqual(background, null);
      assert.equal(result.status, 'extracting');
      assert.match(result.designSystemId, /^user:/);
      assert.equal(readBrandDetail(brandsRoot, result.id)?.meta.status, 'extracting');

      await background;
      const detail = readBrandDetail(brandsRoot, result.id);
      assert.equal(detail?.meta.status, 'ready');
      assert.equal(detail?.meta.designSystemId?.startsWith('user:'), true);
    });
});

describe('OD055 · continueBrandExtraction (brand-extraction-engine.test.ts)', () => {
  let tempDir;
  let brandsRoot;
  let projectsRoot;
  let userDesignSystemsRoot;
  let db;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-brand-retry-'));
    brandsRoot = path.join(tempDir, 'brands');
    projectsRoot = path.join(tempDir, 'projects');
    userDesignSystemsRoot = path.join(tempDir, 'user-design-systems');
    fs.mkdirSync(brandsRoot, { recursive: true });
    fs.mkdirSync(projectsRoot, { recursive: true });
    fs.mkdirSync(userDesignSystemsRoot, { recursive: true });
    db = openEstudioProjectDb(tempDir);
  });

  afterEach(() => {
    closeEstudioProjectDb(db);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function options(extra = {}) {
    return {
      brandsRoot,
      projectsRoot,
      userDesignSystemsRoot,
      skillsRoot: path.join(tempDir, 'skills'),
      db,
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
      prefetch: async url => programmaticPrefetchResult(url),
      brandFromMaterial,
      finalizeBrandCore: finalizeProgrammaticBrand,
      ...extra,
    };
  }

  test('continues an incomplete programmatic extraction in the same project and design system', async () => {
    let firstBackground;
    const result = await startOfflineBrandExtraction(options({
      url: 'blocked.example',
      prefetch: async () => null,
      onBackgroundExtraction: settled => { firstBackground = settled; },
      transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
    }));
    await firstBackground;

    const draftDesignSystemId = readBrandDetail(brandsRoot, result.id)?.meta.designSystemId;
    assert.match(draftDesignSystemId, /^user:/);
    assert.deepEqual(listMessages(db, result.conversationId).map(message => message.role), ['user', 'assistant']);

    let retryBackground;
    const retry = await od.continueBrandExtraction(options({
      id: result.id,
      onBackgroundExtraction: settled => { retryBackground = settled; },
      transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
    }));

    assert.equal(retry.projectId, result.projectId);
    assert.equal(retry.conversationId, result.conversationId);
    assert.equal(retry.designSystemId, draftDesignSystemId);
    assert.equal(retry.status, 'extracting');
    const started = listMessages(db, result.conversationId);
    assert.deepEqual(started.map(message => message.role), ['user', 'assistant', 'user', 'assistant']);
    assert.equal(started[3]?.runStatus, 'running');
    assert.match(started[3]?.content, /Programmatic design-system extraction started/);

    await retryBackground;
    await waitForFinished(db, result.conversationId);
    const completed = readBrandDetail(brandsRoot, result.id);
    assert.equal(completed?.meta.status, 'ready');
    assert.equal(completed?.meta.designSystemId, draftDesignSystemId);
    assert.equal(listUserDesignSystems(userDesignSystemsRoot)
      .filter(system => system.id === draftDesignSystemId).length, 1);
    assert.equal(listMessages(db, result.conversationId)[3]?.runStatus, 'succeeded');
  });

  test('ignores a stale programmatic attempt that resumes after a newer retry finalizes', async () => {
    let releaseFirstPrefetch;
    const firstPrefetchGate = new Promise(resolve => { releaseFirstPrefetch = resolve; });
    let firstBackground;
    const staleMaterial = url => ({
      ...programmaticPrefetchResult(url),
      siteName: 'Staleco',
      title: 'Staleco',
      description: 'Staleco should never overwrite the retry.',
      headings: ['Staleco stale attempt'],
      paragraphs: ['Staleco resumed after a newer retry completed.'],
      materialMd: '# Staleco\n\nStale attempt',
    });
    const retryMaterial = url => ({
      ...programmaticPrefetchResult(url),
      siteName: 'Retryco',
      title: 'Retryco',
      description: 'Retryco is the newer successful retry.',
      headings: ['Retryco retry attempt'],
      paragraphs: ['Retryco completed before the original attempt resumed.'],
      materialMd: '# Retryco\n\nNewer retry attempt',
    });
    const result = await startOfflineBrandExtraction(options({
      url: 'acme.com',
      prefetch: async url => { await firstPrefetchGate; return staleMaterial(url); },
      onBackgroundExtraction: settled => { firstBackground = settled; },
    }));
    const firstAttemptId = readBrandDetail(brandsRoot, result.id)?.meta.extractionAttemptId;
    assert.ok(firstAttemptId);

    let retryBackground;
    await od.continueBrandExtraction(options({
      id: result.id,
      prefetch: async url => retryMaterial(url),
      onBackgroundExtraction: settled => { retryBackground = settled; },
    }));
    const retryAttemptId = readBrandDetail(brandsRoot, result.id)?.meta.extractionAttemptId;
    assert.ok(retryAttemptId);
    assert.notEqual(retryAttemptId, firstAttemptId);
    await retryBackground;
    assert.equal(readBrandDetail(brandsRoot, result.id)?.brand?.name, 'Retryco');

    releaseFirstPrefetch();
    await firstBackground;
    const completed = readBrandDetail(brandsRoot, result.id);
    assert.equal(completed?.meta.status, 'ready');
    assert.equal(completed?.meta.extractionAttemptId, retryAttemptId);
    assert.equal(completed?.brand?.name, 'Retryco');
    assert.equal(getProject(db, result.projectId)?.name, 'Retryco Design System');
  });

  test('continues a brand extraction with a fresh conversation when the recorded one was deleted', async () => {
    let firstBackground;
    const result = await startOfflineBrandExtraction(options({
      url: 'blocked.example',
      prefetch: async () => null,
      onBackgroundExtraction: settled => { firstBackground = settled; },
      transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
    }));
    await firstBackground;

    const draftDesignSystemId = readBrandDetail(brandsRoot, result.id)?.meta.designSystemId;
    deleteConversation(db, result.conversationId);
    assert.equal(listConversations(db, result.projectId)
      .some(conversation => conversation.id === result.conversationId), false);

    const ids = ['retry-conversation', 'retry-user-message', 'retry-assistant-message'];
    let idIndex = 0;
    let retryBackground;
    const retry = await od.continueBrandExtraction(options({
      id: result.id,
      randomId: () => ids[idIndex++] ?? `retry-extra-${idIndex}`,
      onBackgroundExtraction: settled => { retryBackground = settled; },
      transcriptAgent: { agentId: 'claude', agentName: 'Claude' },
    }));

    assert.equal(retry.projectId, result.projectId);
    assert.equal(retry.conversationId, 'retry-conversation');
    assert.notEqual(retry.conversationId, result.conversationId);
    assert.equal(retry.designSystemId, draftDesignSystemId);
    assert.equal(readBrandDetail(brandsRoot, result.id)?.meta.conversationId, 'retry-conversation');
    const started = listMessages(db, retry.conversationId);
    assert.deepEqual(started.map(message => message.role), ['user', 'assistant']);
    assert.equal(started[1]?.runStatus, 'running');

    await retryBackground;
    assert.equal(readBrandDetail(brandsRoot, result.id)?.meta.status, 'ready');
    assert.equal(readBrandDetail(brandsRoot, result.id)?.meta.designSystemId, draftDesignSystemId);
    assert.equal(listMessages(db, retry.conversationId)[1]?.runStatus, 'succeeded');
  });
});

// tests/routes/project-move-to-personal.test.ts usa `startBrandExtraction` só como montagem para testar as rotas de
// colaboração de equipe (workspace_projects, catálogo do hub de times, mover para pessoal).
const SKIP_TEAM = 'motivo: recurso de plataforma que a Koema substitui — a Koema é monousuário, sem hub de times nem '
  + 'tabela workspace_projects; o vínculo projeto↔workspace é o OD068 (bindBrandProjectIntoRequestWorkspace), testado '
  + 'em estudio_ds_onda2_teste.mjs';
describe('OD053 · startBrandExtraction (routes/project-move-to-personal.test.ts)', () => {
  test.skip(`never locally binds the backing project a real design-system extraction creates — ${SKIP_TEAM}`);
  test.skip('closes the causal gap: the real endpoint the web client reads for "is this shared" reports the unbound '
    + `project as shared — ${SKIP_TEAM}`);
  test.skip(`fails a catalog-only owner move retryably without unsharing when materialization fails — ${SKIP_TEAM}`);
});
