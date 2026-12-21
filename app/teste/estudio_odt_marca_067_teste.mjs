// OD067 · registerBrandRoutes — porta de apps/daemon/tests/brand-routes.test.ts (29 casos) e do caso de marca de
// apps/daemon/tests/design-systems/explicit-workspace-scope-routes.test.ts (1). Mesmos casos, entradas e expectativas;
// muda só a infraestrutura: express → app HTTP de marca/rotas-http.mjs, SQLite → estado do Estúdio (projetos-db.mjs),
// `/api/brands` → `/api/k/estudio/marcas`, vitest → node:test. Conteúdo sintético; nenhuma rede (prefetch injetado).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { registerBrandRoutes } from '../servidor/estudio/sistemas-od.mjs';
import { criarAppHttp } from '../servidor/estudio/marca/rotas-http.mjs';
import {
  closeEstudioProjectDb,
  getProject,
  insertConversation,
  insertProject,
  listMessages,
  openEstudioProjectDb,
  upsertMessage,
} from '../servidor/estudio/marca/projetos-db.mjs';
import { createDraftUserDesignSystem, deleteDraftUserDesignSystem } from '../servidor/estudio/marca/start-extraction.mjs';

const API = '/api/k/estudio/marcas';
const NO_LOGO_FALLBACK = async () => ({ changed: false });
const NO_IMAGERY_FALLBACK = async () => ({ changed: false });

// vi.fn mínimo: guarda as chamadas e delega.
function fn(impl = () => undefined) {
  const mock = (...args) => {
    mock.calls.push(args);
    return impl(...args);
  };
  mock.calls = [];
  return mock;
}

// Infra do OD fora do OD067: `createCreatedProjectWorkspaceResolver({})` (collab/created-project-workspace.ts) lê
// os cabeçalhos x-od-workspace-* sem diretório de membros; sem cabeçalho → null (pedido local/sem login).
async function resolveCreatedProjectHomeFromHeaders(req) {
  const workspaceId = req.get('x-od-workspace-id');
  const workspaceMemberId = req.get('x-od-workspace-member-id');
  if (!workspaceId && !workspaceMemberId) return null;
  return {
    workspaceId,
    workspaceType: req.get('x-od-workspace-type'),
    workspaceMemberId,
    role: req.get('x-od-workspace-role'),
    memberStatus: req.get('x-od-workspace-member-status'),
    lifecycleState: req.get('x-od-workspace-lifecycle-state') ?? 'active',
  };
}

// `getWorkspaceProjectByProjectId`: o vínculo do Estúdio é `metadata.workspaceProject` (OD068).
const getWorkspaceProjectByProjectId = (db, projectId) => getProject(db, projectId)?.metadata?.workspaceProject;

async function waitFor(check, { timeout = 1000, interval = 50 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    try {
      return await check();
    } catch (err) {
      if (Date.now() > deadline) throw err;
      await new Promise(resolve => setTimeout(resolve, interval));
    }
  }
}

describe('OD067 · registerBrandRoutes (brand-routes.test.ts)', () => {
  let tempDir;
  let brandsRoot;
  let projectsRoot;
  let userDesignSystemsRoot;
  let skillsRoot;
  let dataDir;
  let db;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-brand-routes-'));
    dataDir = path.join(tempDir, '.od');
    brandsRoot = path.join(dataDir, 'brands');
    projectsRoot = path.join(dataDir, 'projects');
    userDesignSystemsRoot = path.join(dataDir, 'design-systems');
    skillsRoot = path.join(tempDir, 'skills');
    for (const dir of [brandsRoot, projectsRoot, userDesignSystemsRoot, skillsRoot]) fs.mkdirSync(dir, { recursive: true });
    db = openEstudioProjectDb(dataDir);
  });

  afterEach(() => {
    closeEstudioProjectDb(db);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const readMetaFile = id => JSON.parse(fs.readFileSync(path.join(brandsRoot, id, 'meta.json'), 'utf8'));
  const brandProject = (id, name, brandId) => insertProject(db, {
    id,
    name,
    skillId: null,
    designSystemId: null,
    createdAt: 1,
    updatedAt: 1,
    metadata: { kind: 'brand', brandId },
  });
  const conversation = (id, projectId, title, at = 1) => insertConversation(db, {
    id,
    projectId,
    title,
    createdAt: at,
    updatedAt: at,
  });

  test('serves brand logos from a dot-prefixed data root', async () => {
    writeBrandFixture('brand-dot', {
      logoPrimary: 'logos/header.svg',
      logoBody: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>',
    });

    const response = await requestBrandLogo('brand-dot');

    assert.equal(response.status, 200);
    assert.ok(response.contentType.includes('image/svg+xml'));
    assert.ok(response.body.includes('<svg'));
  });

  test('authorizes a brand-directory logo through its design-system scope only', async () => {
    writeBrandFixture('brand-scoped-logo', {
      designSystemId: 'user:brand-scoped-logo',
      projectId: 'project-scoped-logo',
      logoPrimary: 'logos/header.svg',
      logoBody: '<svg xmlns="http://www.w3.org/2000/svg"/>',
    });
    const authorizeDesignSystemRead = fn(async (req, res, id, allowNavigationQuery) => {
      assert.equal(req.query.workspaceId, 'ws-logo');
      assert.equal(req.query.workspaceMemberId, 'member-logo');
      assert.equal(id, 'user:brand-scoped-logo');
      assert.equal(allowNavigationQuery, true);
      res.status(403).json({ error: 'WORKSPACE_DESIGN_SYSTEM_PERMISSION_DENIED' });
      return false;
    });
    const authorizeProjectRequest = fn();
    const server = await startBrandServer({ authorizeDesignSystemRead, authorizeProjectRequest });
    try {
      const response = await server.requestJson(
        `${API}/brand-scoped-logo/logo?workspaceId=ws-logo&workspaceMemberId=member-logo`,
      );
      assert.equal(response.status, 403);
      assert.equal(authorizeDesignSystemRead.calls.length, 1);
      assert.equal(authorizeProjectRequest.calls.length, 0);
    } finally {
      await server.close();
    }
  });

  test('uses the backing project gate when a brand logo has no bound design-system envelope', async () => {
    writeBrandFixture('brand-project-owned-logo', {
      designSystemId: 'user:legacy-unbound-brand',
      projectId: 'project-bound-brand',
      logoPrimary: 'logos/header.svg',
      logoBody: '<svg xmlns="http://www.w3.org/2000/svg"/>',
    });
    const authorizeDesignSystemRead = fn();
    const authorizeProjectRequest = fn(async (_req, res, projectId, options) => {
      assert.equal(projectId, 'project-bound-brand');
      assert.deepEqual(options, { mode: 'read', allowNavigationQuery: true });
      res.status(403).json({ error: 'WORKSPACE_PROJECT_PERMISSION_DENIED' });
      return false;
    });
    const server = await startBrandServer({
      authorizeDesignSystemRead,
      isDesignSystemWorkspaceBound: () => false,
      authorizeProjectRequest,
    });
    try {
      const response = await server.requestJson(`${API}/brand-project-owned-logo/logo`);
      assert.equal(response.status, 403);
      assert.equal(authorizeProjectRequest.calls.length, 1);
      assert.equal(authorizeDesignSystemRead.calls.length, 0);
    } finally {
      await server.close();
    }
  });

  test('keeps logo 404 responses as JSON when no logo can be resolved', async () => {
    writeBrandFixture('brand-missing', { logoPrimary: 'logos/missing.svg' });

    const response = await requestBrandLogo('brand-missing');

    assert.equal(response.status, 404);
    assert.ok(response.contentType.includes('application/json'));
    assert.deepEqual(JSON.parse(response.body), { error: 'logo not found' });
  });

  test('falls back to the backing project logo when the brand copy is missing', async () => {
    writeBrandFixture('brand-project', { projectId: 'project-brand', logoPrimary: 'logos/header.svg' });
    const logoDir = path.join(projectsRoot, 'project-brand', 'logos');
    fs.mkdirSync(logoDir, { recursive: true });
    fs.writeFileSync(
      path.join(logoDir, 'header.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"><circle cx="1" cy="1" r="1"/></svg>',
    );
    brandProject('project-brand', 'Brand Project', 'brand-project');

    const response = await requestBrandLogo('brand-project');

    assert.equal(response.status, 200);
    assert.ok(response.contentType.includes('image/svg+xml'));
    assert.ok(response.body.includes('<circle'));
  });

  test('authorizes a backing-project logo through that project scope only', async () => {
    writeBrandFixture('brand-project-scoped', {
      designSystemId: 'user:brand-project-scoped',
      projectId: 'project-brand-scoped',
      logoPrimary: 'logos/header.svg',
    });
    const logoDir = path.join(projectsRoot, 'project-brand-scoped', 'logos');
    fs.mkdirSync(logoDir, { recursive: true });
    fs.writeFileSync(path.join(logoDir, 'header.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    brandProject('project-brand-scoped', 'Scoped Brand Project', 'brand-project-scoped');
    const authorizeDesignSystemRead = fn();
    const authorizeProjectRequest = fn(async (req, res, projectId, options) => {
      assert.equal(req.query.workspaceId, 'ws-project-logo');
      assert.equal(req.query.workspaceMemberId, 'member-project-logo');
      assert.equal(projectId, 'project-brand-scoped');
      assert.deepEqual(options, { mode: 'read', allowNavigationQuery: true });
      res.status(403).json({ error: 'WORKSPACE_PROJECT_PERMISSION_DENIED' });
      return false;
    });
    const server = await startBrandServer({ authorizeDesignSystemRead, authorizeProjectRequest });
    try {
      const response = await server.requestJson(
        `${API}/brand-project-scoped/logo?workspaceId=ws-project-logo&workspaceMemberId=member-project-logo`,
      );
      assert.equal(response.status, 403);
      assert.equal(authorizeProjectRequest.calls.length, 1);
      assert.equal(authorizeDesignSystemRead.calls.length, 0);
    } finally {
      await server.close();
    }
  });

  test('reconciles extracting brands to failed when the backing project run failed', async () => {
    writeBrandFixture('brand-failed', {
      projectId: 'project-failed',
      extractionConversationId: 'conversation-failed',
      logoPrimary: 'logos/missing.svg',
      status: 'extracting',
    });
    brandProject('project-failed', 'Failed Brand Project', 'brand-failed');
    conversation('conversation-failed', 'project-failed', 'Extract brand');
    upsertMessage(db, 'conversation-failed', {
      id: 'message-failed',
      role: 'assistant',
      content: 'Extraction failed.',
      runId: 'run-failed',
      runStatus: 'failed',
      startedAt: 1,
      endedAt: 2,
    });

    const detail = await requestJson(`${API}/brand-failed`);
    const list = await requestJson(API);

    assert.equal(detail.status, 200);
    assert.equal(detail.body.meta.status, 'failed');
    assert.equal(detail.body.meta.error, 'Brand extraction failed in the backing project.');
    assert.equal(list.status, 200);
    assert.equal(list.body.brands.find(brand => brand.meta.id === 'brand-failed')?.meta.status, 'failed');

    const storedMeta = readMetaFile('brand-failed');
    assert.equal(storedMeta.status, 'failed');
    assert.equal(storedMeta.error, 'Brand extraction failed in the backing project.');
  });

  test('reconciles extracting brands to failed when the backing run was canceled by the user', async () => {
    writeBrandFixture('brand-canceled', {
      projectId: 'project-canceled',
      extractionConversationId: 'conversation-canceled',
      logoPrimary: 'logos/missing.svg',
      status: 'extracting',
    });
    brandProject('project-canceled', 'Canceled Brand Project', 'brand-canceled');
    conversation('conversation-canceled', 'project-canceled', 'Extract brand');
    upsertMessage(db, 'conversation-canceled', {
      id: 'message-canceled',
      role: 'assistant',
      content: 'Stopped.',
      runId: 'run-canceled',
      runStatus: 'canceled',
      startedAt: 1,
      endedAt: 2,
    });

    const detail = await requestJson(`${API}/brand-canceled`);

    assert.equal(detail.status, 200);
    assert.equal(detail.body.meta.status, 'failed');
    assert.equal(detail.body.meta.error, 'Brand extraction was canceled.');
    assert.equal(readMetaFile('brand-canceled').status, 'failed');
  });

  test('does not regress a successful retry when the old failed run remains the latest status', async () => {
    writeBrandFixture('brand-retry-ready', {
      projectId: 'project-retry-ready',
      logoPrimary: 'logos/missing.svg',
      status: 'ready',
    });
    brandProject('project-retry-ready', 'Retry Ready Brand Project', 'brand-retry-ready');
    conversation('conversation-retry-ready', 'project-retry-ready', 'Extract brand');
    upsertMessage(db, 'conversation-retry-ready', {
      id: 'message-retry-ready-failed',
      role: 'assistant',
      content: 'Old extraction failed.',
      runId: 'run-retry-ready-failed',
      runStatus: 'failed',
      startedAt: 1,
      endedAt: 2,
    });

    const detail = await requestJson(`${API}/brand-retry-ready`);
    const list = await requestJson(API);

    assert.equal(detail.status, 200);
    assert.equal(detail.body.meta.status, 'ready');
    assert.equal(detail.body.meta.error, undefined);
    assert.equal(list.body.brands.find(brand => brand.meta.id === 'brand-retry-ready')?.meta.status, 'ready');

    const storedMeta = readMetaFile('brand-retry-ready');
    assert.equal(storedMeta.status, 'ready');
    assert.equal(storedMeta.error, undefined);
    assert.equal(storedMeta.extractionTerminalRunId, undefined);
    assert.equal(storedMeta.extractionTerminalError, undefined);
  });

  test('keeps stale ready finalize failures visible when the extraction run failed', async () => {
    writeBrandFixture('brand-stale-ready', {
      projectId: 'project-stale-ready',
      extractionConversationId: 'conversation-stale-ready',
      logoPrimary: 'logos/missing.svg',
      status: 'ready',
      extractionTerminalRunId: 'run-stale-ready-failed',
      extractionTerminalError: 'Brand extraction failed after finalize.',
    });
    brandProject('project-stale-ready', 'Stale Ready Brand Project', 'brand-stale-ready');
    conversation('conversation-stale-ready', 'project-stale-ready', 'Extract brand');
    upsertMessage(db, 'conversation-stale-ready', {
      id: 'message-stale-ready-failed',
      role: 'assistant',
      content: 'Extraction failed.',
      runId: 'run-stale-ready-failed',
      runStatus: 'failed',
      startedAt: 1,
      endedAt: 2,
    });

    const detail = await requestJson(`${API}/brand-stale-ready`);
    const list = await requestJson(API);

    assert.equal(detail.status, 200);
    assert.equal(detail.body.meta.status, 'failed');
    assert.equal(detail.body.meta.error, 'Brand extraction failed after finalize.');
    assert.equal(list.body.brands.find(brand => brand.meta.id === 'brand-stale-ready')?.meta.status, 'failed');

    const storedMeta = readMetaFile('brand-stale-ready');
    assert.equal(storedMeta.status, 'failed');
    assert.equal(storedMeta.error, 'Brand extraction failed after finalize.');
    assert.equal(storedMeta.extractionTerminalRunId, 'run-stale-ready-failed');
    assert.equal(storedMeta.extractionTerminalError, 'Brand extraction failed after finalize.');
  });

  test('does not regress ready brands after a later backing project run is canceled', async () => {
    writeBrandFixture('brand-ready', {
      projectId: 'project-ready',
      extractionConversationId: 'conversation-extraction-ready',
      logoPrimary: 'logos/missing.svg',
      status: 'ready',
    });
    brandProject('project-ready', 'Ready Brand Project', 'brand-ready');
    conversation('conversation-ready', 'project-ready', 'Iterate ready brand');
    upsertMessage(db, 'conversation-ready', {
      id: 'message-ready-canceled',
      role: 'assistant',
      content: 'Stopped unrelated follow-up.',
      runId: 'run-ready-canceled',
      runStatus: 'canceled',
      startedAt: 1,
      endedAt: 2,
    });

    const detail = await requestJson(`${API}/brand-ready`);
    const list = await requestJson(API);

    assert.equal(detail.status, 200);
    assert.equal(detail.body.meta.status, 'ready');
    assert.equal(detail.body.meta.error, undefined);
    assert.equal(list.body.brands.find(brand => brand.meta.id === 'brand-ready')?.meta.status, 'ready');

    const storedMeta = readMetaFile('brand-ready');
    assert.equal(storedMeta.status, 'ready');
    assert.equal(storedMeta.error, undefined);
  });

  test('does not fail extracting brands when a later non-extraction project run is canceled', async () => {
    writeBrandFixture('brand-extracting', {
      projectId: 'project-extracting',
      extractionConversationId: 'conversation-extracting',
      logoPrimary: 'logos/missing.svg',
      status: 'extracting',
    });
    brandProject('project-extracting', 'Extracting Brand Project', 'brand-extracting');
    conversation('conversation-extracting', 'project-extracting', 'Extract brand');
    upsertMessage(db, 'conversation-extracting', {
      id: 'message-extracting',
      role: 'assistant',
      content: 'Still extracting.',
      runId: 'run-extracting',
      runStatus: 'running',
      startedAt: 1,
      endedAt: null,
    });
    conversation('conversation-extracting-follow-up', 'project-extracting', 'Follow-up edit', 3);
    upsertMessage(db, 'conversation-extracting-follow-up', {
      id: 'message-extracting-follow-up',
      role: 'assistant',
      content: 'Stopped.',
      runId: 'run-extracting-follow-up',
      runStatus: 'canceled',
      startedAt: 3,
      endedAt: 4,
    });

    const detail = await requestJson(`${API}/brand-extracting`);
    const list = await requestJson(API);

    assert.equal(detail.status, 200);
    assert.equal(detail.body.meta.status, 'extracting');
    assert.equal(detail.body.meta.error, undefined);
    assert.equal(list.body.brands.find(brand => brand.meta.id === 'brand-extracting')?.meta.status, 'extracting');

    const storedMeta = readMetaFile('brand-extracting');
    assert.equal(storedMeta.status, 'extracting');
    assert.equal(storedMeta.error, undefined);
  });

  test('does not fail extracting brands when a later same-conversation run is canceled', async () => {
    const id = 'brand-extracting-same-conversation';
    writeBrandFixture(id, {
      projectId: 'project-extracting-same-conversation',
      extractionConversationId: 'conversation-extracting-same-conversation',
      logoPrimary: 'logos/missing.svg',
      status: 'extracting',
    });
    brandProject('project-extracting-same-conversation', 'Extracting Same Conversation Brand Project', id);
    conversation('conversation-extracting-same-conversation', 'project-extracting-same-conversation', 'Extract brand');
    upsertMessage(db, 'conversation-extracting-same-conversation', {
      id: 'message-extracting-same-conversation',
      role: 'assistant',
      content: 'Still extracting.',
      runId: 'run-extracting-same-conversation',
      runStatus: 'running',
      startedAt: 1,
      endedAt: null,
    });
    upsertMessage(db, 'conversation-extracting-same-conversation', {
      id: 'message-extracting-same-conversation-follow-up',
      role: 'assistant',
      content: 'Stopped follow-up.',
      runId: 'run-extracting-same-conversation-follow-up',
      runStatus: 'canceled',
      startedAt: 3,
      endedAt: 4,
    });

    const detail = await requestJson(`${API}/${id}`);
    const list = await requestJson(API);

    assert.equal(detail.status, 200);
    assert.equal(detail.body.meta.status, 'extracting');
    assert.equal(detail.body.meta.error, undefined);
    assert.equal(list.body.brands.find(brand => brand.meta.id === id)?.meta.status, 'extracting');

    const storedMeta = readMetaFile(id);
    assert.equal(storedMeta.status, 'extracting');
    assert.equal(storedMeta.error, undefined);
    assert.equal(storedMeta.extractionRunId, 'run-extracting-same-conversation');
  });

  test('surfaces needs_input when the backing project is awaiting user input', async () => {
    writeBrandFixture('brand-blocked', {
      projectId: 'project-blocked',
      extractionConversationId: 'conversation-blocked',
      logoPrimary: 'logos/missing.svg',
      status: 'extracting',
    });
    brandProject('project-blocked', 'Blocked Brand Project', 'brand-blocked');
    conversation('conversation-blocked', 'project-blocked', 'Extract brand');
    // O agente parou na barreira anti-bot e perguntou por um form RENDERIZÁVEL (JSON com `questions` não vazio).
    upsertMessage(db, 'conversation-blocked', {
      id: 'message-blocked',
      role: 'assistant',
      content: 'Please complete the Cloudflare check. '
        + '<question-form>{"questions":[{"id":"done","label":"Done?"}]}</question-form>',
      runId: 'run-blocked',
      runStatus: 'running',
      startedAt: 1,
      endedAt: null,
    });

    const detail = await requestJson(`${API}/brand-blocked`);
    const list = await requestJson(API);

    assert.equal(detail.status, 200);
    assert.equal(detail.body.meta.status, 'needs_input');
    assert.equal(list.body.brands.find(brand => brand.meta.id === 'brand-blocked')?.meta.status, 'needs_input');
    // needs_input é reversível — NÃO persiste (ao contrário do failed terminal).
    assert.equal(readMetaFile('brand-blocked').status, 'extracting');
  });

  test('continues deterministic extraction through the HTTP route', async () => {
    const prefetch = fn(async () => null);
    const server = await startBrandServer({
      prefetch,
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
    });
    try {
      const started = await server.requestJson(API, { method: 'POST', body: { url: 'https://example.com' } });

      const continued = await server.requestJson(`${API}/${started.body.id}/continue-extraction`, {
        method: 'POST',
        body: {},
      });

      assert.equal(continued.status, 200);
      assert.equal(continued.body.id, started.body.id);
      assert.equal(continued.body.projectId, started.body.projectId);
      assert.equal(continued.body.status, 'extracting');
      assert.equal(typeof continued.body.conversationId, 'string');
    } finally {
      await server.close();
    }
  });

  test('binds a freshly extracted brand project into the caller\'s ACTIVE team workspace', async () => {
    const server = await startBrandServer({ logoFallback: NO_LOGO_FALLBACK, imageryFallback: NO_IMAGERY_FALLBACK });
    try {
      const started = await server.requestJson(API, {
        method: 'POST',
        body: { url: 'https://example.com', description: 'Aurora Grove is a minimal interior-design studio.' },
        headers: {
          'x-od-workspace-id': 'ws-team-1',
          'x-od-workspace-member-id': 'member-owner',
          'x-od-workspace-type': 'team',
          'x-od-workspace-role': 'member',
          'x-od-workspace-member-status': 'active',
        },
      });
      assert.equal(started.status, 200);

      const binding = getWorkspaceProjectByProjectId(db, started.body.projectId);
      assert.equal(binding.workspaceId, 'ws-team-1');
      assert.equal(binding.visibility, 'personal');
      assert.equal(binding.resourceState, 'active');
      assert.equal(binding.createdByWorkspaceMemberId, 'member-owner');
    } finally {
      await server.close();
    }
  });

  test('binds the draft design system during the same scoped brand-creation request', async () => {
    // Infra do OD fora do OD067 traduzida: `createWorkspaceOwnedDesignSystem` / `deleteWorkspaceOwnedDesignSystem`
    // (design-systems/workspace-owned-create.ts) sobre a tabela `workspace_resources`, aqui um Map em memória.
    const resources = new Map();
    const getWorkspaceResource = (type, workspaceId, resourceId) => resources.get(`${type}|${workspaceId}|${resourceId}`);
    const createScopedDesignSystem = fn(async (root, input, context) => {
      const created = await createDraftUserDesignSystem(root, {
        ...input,
        ...(context ? { workspaceId: context.workspaceId } : {}),
      });
      if (context) {
        resources.set(`design_system|${context.workspaceId}|${created.id}`, {
          workspaceId: context.workspaceId,
          resourceId: created.id,
          visibility: 'personal',
          resourceState: 'active',
          createdByWorkspaceMemberId: context.workspaceMemberId,
        });
      }
      return created;
    });
    const deleteScopedDesignSystem = async (root, designSystemId) => {
      const deleted = await deleteDraftUserDesignSystem(root, designSystemId);
      for (const [key, value] of resources) if (value.resourceId === designSystemId) resources.delete(key);
      return deleted;
    };
    const server = await startBrandServer({
      createWorkspaceOwnedDesignSystem: createScopedDesignSystem,
      deleteWorkspaceOwnedDesignSystem: deleteScopedDesignSystem,
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
    });
    try {
      const started = await server.requestJson(API, {
        method: 'POST',
        body: { url: 'https://catalog.example.com' },
        headers: {
          'x-od-workspace-id': 'ws-team-catalog',
          'x-od-workspace-member-id': 'member-catalog-owner',
          'x-od-workspace-type': 'team',
          'x-od-workspace-role': 'owner',
          'x-od-workspace-member-status': 'active',
        },
      });

      assert.equal(started.status, 200);
      assert.equal(createScopedDesignSystem.calls.length, 1);
      const envelope = getWorkspaceResource('design_system', 'ws-team-catalog', started.body.designSystemId);
      assert.equal(envelope.workspaceId, 'ws-team-catalog');
      assert.equal(envelope.resourceId, started.body.designSystemId);
      assert.equal(envelope.visibility, 'personal');
      assert.equal(envelope.createdByWorkspaceMemberId, 'member-catalog-owner');
      // O `listDesignSystems(..., { workspaceId })` do OD filtra pelo `workspaceId` do manifest do sistema: o rascunho
      // entra no catálogo do mesmo Workspace e fica fora do de outro.
      const dirId = started.body.designSystemId.replace(/^user:/, '');
      const manifest = JSON.parse(fs.readFileSync(path.join(userDesignSystemsRoot, dirId, 'manifest.json'), 'utf8'));
      assert.equal(manifest.workspaceId, 'ws-team-catalog');
      assert.notEqual(manifest.workspaceId, 'ws-other-catalog');

      const deleted = await server.requestJson(`${API}/${started.body.id}`, { method: 'DELETE' });
      assert.equal(deleted.status, 200);
      assert.equal(getWorkspaceResource('design_system', 'ws-team-catalog', started.body.designSystemId), undefined);
    } finally {
      await server.close();
    }
  });

  test('keeps a scoped brand when canonical design-system deletion is denied', async () => {
    writeBrandFixture('brand-delete-denied', {
      designSystemId: 'user:brand-delete-denied',
      projectId: 'project-delete-denied',
      logoPrimary: 'logos/missing.svg',
    });
    const deleteDesignSystemForRequest = fn(async (_req, res, designSystemId, options) => {
      assert.equal(designSystemId, 'user:brand-delete-denied');
      assert.equal(typeof options?.beforeDelete, 'function');
      // A autoridade canônica negou: de propósito NÃO chama o callback que aborta a extração ativa.
      res.status(403).json({ error: 'WORKSPACE_DESIGN_SYSTEM_PERMISSION_DENIED' });
      return false;
    });
    const deleteWorkspaceOwnedDesignSystem = fn(async () => true);
    const server = await startBrandServer({ deleteDesignSystemForRequest, deleteWorkspaceOwnedDesignSystem });
    try {
      const deleted = await server.requestJson(`${API}/brand-delete-denied`, { method: 'DELETE' });
      assert.equal(deleted.status, 403);
      assert.equal(deleteDesignSystemForRequest.calls.length, 1);
      assert.equal(deleteWorkspaceOwnedDesignSystem.calls.length, 0);
      assert.doesNotThrow(() => fs.readFileSync(path.join(brandsRoot, 'brand-delete-denied', 'meta.json'), 'utf8'));
    } finally {
      await server.close();
    }
  });

  test('leaves a signed-out / single-player brand extraction unbound, exactly as before this fix', async () => {
    const server = await startBrandServer({ logoFallback: NO_LOGO_FALLBACK, imageryFallback: NO_IMAGERY_FALLBACK });
    try {
      const started = await server.requestJson(API, {
        method: 'POST',
        body: { url: 'https://example.com', description: 'Signed-out single-player brand.' },
      });
      assert.equal(started.status, 200);
      assert.equal(getWorkspaceProjectByProjectId(db, started.body.projectId), undefined);
    } finally {
      await server.close();
    }
  });

  test('continues extraction against the retry conversation instead of a stale terminal run', async () => {
    writeBrandFixture('brand-retry-route', {
      projectId: 'project-retry-route',
      conversationId: 'conversation-retry-route',
      extractionConversationId: 'conversation-old-route',
      extractionRunId: 'run-old-route',
      logoPrimary: 'logos/missing.svg',
      status: 'failed',
      error: 'Old extraction failed.',
    });
    brandProject('project-retry-route', 'Retry Route Brand Project', 'brand-retry-route');
    conversation('conversation-old-route', 'project-retry-route', 'Old extraction');
    upsertMessage(db, 'conversation-old-route', {
      id: 'message-old-route',
      role: 'assistant',
      content: 'Old extraction failed.',
      runId: 'run-old-route',
      runStatus: 'failed',
      startedAt: 1,
      endedAt: 2,
    });
    conversation('conversation-retry-route', 'project-retry-route', 'Retry extraction', 3);

    let releaseRetryPrefetch;
    const retryPrefetchGate = new Promise(resolve => {
      releaseRetryPrefetch = () => resolve(null);
    });
    const server = await startBrandServer({
      prefetch: fn(async () => retryPrefetchGate),
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
    });
    try {
      const continued = await server.requestJson(`${API}/brand-retry-route/continue-extraction`, {
        method: 'POST',
        body: {},
      });
      assert.equal(continued.status, 200);
      assert.equal(continued.body.conversationId, 'conversation-retry-route');

      const detail = await server.requestJson(`${API}/brand-retry-route`);
      const list = await server.requestJson(API);

      assert.equal(detail.status, 200);
      assert.equal(detail.body.meta.status, 'extracting');
      assert.equal(detail.body.meta.error, undefined);
      assert.equal(detail.body.meta.extractionConversationId, 'conversation-retry-route');
      assert.equal(detail.body.meta.extractionRunId, undefined);
      assert.equal(list.body.brands.find(brand => brand.meta.id === 'brand-retry-route')?.meta.status, 'extracting');
    } finally {
      releaseRetryPrefetch();
      await retryPrefetchGate.catch(() => null);
      await server.close();
    }
  });

  test('aborts an active programmatic pass before extracting from browser HTML', async () => {
    const gate = abortablePrefetch();
    const server = await startBrandServer({
      prefetch: gate.prefetch,
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
    });
    try {
      const started = await server.requestJson(API, { method: 'POST', body: { url: 'acme.com' } });
      assert.equal(started.status, 200);
      await gate.started;
      assert.equal(gate.signal().aborted, false);

      const extracted = await server.requestJson(`${API}/${started.body.id}/extract-from-html`, {
        method: 'POST',
        body: { html: validBrowserHtml(), css: validBrowserCss(), baseUrl: 'https://acme.com/' },
      });

      assert.equal(gate.signal().aborted, true);
      assert.equal(extracted.status, 200);
      assert.equal(extracted.body.id, started.body.id);
    } finally {
      await server.close();
    }
  });

  test('synthesizes from a content-rich page whose minimalist palette the network gate would reject', async () => {
    // Regressão: marca preto/branco/vermelho colhe < 3 cores não extremas, o que o `thin` do prefetch de rede
    // trataria como falha. O DOM pós-barreira é página real: extract-from-html tem de sintetizar mesmo assim.
    const gate = abortablePrefetch();
    const server = await startBrandServer({
      prefetch: gate.prefetch,
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
    });
    try {
      const started = await server.requestJson(API, { method: 'POST', body: { url: 'economist.com' } });
      assert.equal(started.status, 200);
      await gate.started;

      const extracted = await server.requestJson(`${API}/${started.body.id}/extract-from-html`, {
        method: 'POST',
        body: {
          html: [
            '<!doctype html><html><head>',
            '<title>The Economist</title>',
            '<meta name="description" content="Authoritative analysis of world news, politics, business and finance.">',
            '</head><body>',
            '<h1>The world this week</h1><h2>Leaders</h2><h3>Finance &amp; economics</h3>',
            `<p>${'In-depth reporting and rigorous analysis from around the globe. '.repeat(2)}</p>`,
            '</body></html>',
          ].join(''),
          // Branco e preto são "extremos"; só o vermelho é cromático.
          css: 'body{background:#ffffff;color:#000000}a{color:#e3120b}',
          baseUrl: 'https://www.economist.com/',
        },
      });

      assert.equal(extracted.status, 200);
      assert.equal(extracted.body.id, started.body.id);
      assert.equal(readMetaFile(started.body.id).status, 'ready');
    } finally {
      await server.close();
    }
  });

  test('keeps a browser HTML retry recoverable (needs_input, not terminal) after aborting an active programmatic pass',
    async () => {
      const gate = abortablePrefetch();
      const server = await startBrandServer({
        prefetch: gate.prefetch,
        logoFallback: NO_LOGO_FALLBACK,
        imageryFallback: NO_IMAGERY_FALLBACK,
      });
      try {
        const started = await server.requestJson(API, { method: 'POST', body: { url: 'acme.com' } });
        assert.equal(started.status, 200);
        await gate.started;
        assert.equal(gate.signal().aborted, false);

        const extracted = await server.requestJson(`${API}/${started.body.id}/extract-from-html`, {
          method: 'POST',
          body: {
            html: '<!doctype html><html><head><title>Loading</title></head><body>Still loading</body></html>',
            baseUrl: 'https://acme.com/',
          },
        });

        assert.equal(gate.signal().aborted, true);
        // Não sintetizou: 422 + aviso de nova tentativa, mas a marca continua RECUPERÁVEL.
        assert.equal(extracted.status, 422);
        assert.deepEqual(extracted.body, { error: 'Could not extract a design system from the provided page.' });

        const meta = readMetaFile(started.body.id);
        assert.equal(meta.status, 'needs_input');
        assert.equal(meta.error, 'Could not extract a design system from the provided page.');
        assert.equal(meta.extractionTerminalError, undefined);

        // A linha da transcrição sai de "running" para o terminal acionável, sem virar falha dura.
        const assistantMessage = listMessages(db, started.body.conversationId)
          .find(message => message.id === meta.extractionTranscriptMessageId);
        assert.notEqual(assistantMessage?.runStatus, 'running');
      } finally {
        await server.close();
      }
    });

  test('does not downgrade a brand that finalizes while cancel aborts active extraction', async () => {
    let prefetchStarted;
    const prefetchStartedPromise = new Promise(resolve => {
      prefetchStarted = resolve;
    });
    let observedSignal = null;
    const prefetch = fn((_url, brandDir, opts) => {
      observedSignal = opts?.signal ?? null;
      prefetchStarted();
      return new Promise(resolve => {
        observedSignal?.addEventListener('abort', () => {
          const metaPath = path.join(brandDir, 'meta.json');
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          fs.writeFileSync(metaPath, JSON.stringify({
            ...meta,
            status: 'ready',
            error: undefined,
            extractionTerminalError: undefined,
            extractionTerminalRunId: undefined,
          }));
          resolve(null);
        }, { once: true });
      });
    });
    const server = await startBrandServer({
      prefetch,
      logoFallback: NO_LOGO_FALLBACK,
      imageryFallback: NO_IMAGERY_FALLBACK,
    });
    try {
      const started = await server.requestJson(API, { method: 'POST', body: { url: 'acme.com' } });
      assert.equal(started.status, 200);
      await prefetchStartedPromise;
      assert.equal(observedSignal.aborted, false);

      const cancel = await server.requestJson(`${API}/${started.body.id}/cancel-extraction`, { method: 'POST' });

      assert.equal(observedSignal.aborted, true);
      assert.equal(cancel.status, 200);
      assert.deepEqual(cancel.body, { ok: true, status: 'ready' });
      const meta = readMetaFile(started.body.id);
      assert.equal(meta.status, 'ready');
      assert.equal(meta.error, undefined);
      assert.equal(meta.extractionTerminalError, undefined);
    } finally {
      await server.close();
    }
  });

  test('returns cancel promptly when active finalize fallback is still settling', async () => {
    const prefetch = fn(async url => programmaticPrefetchResult(url));
    const logo = gatedLogoFallback();
    const server = await startBrandServer({ prefetch, logoFallback: logo.fallback, imageryFallback: NO_IMAGERY_FALLBACK });
    try {
      const started = await server.requestJson(API, { method: 'POST', body: { url: 'https://acme.com' } });
      assert.equal(started.status, 200);
      await logo.started;

      const cancelRequest = server.requestJson(`${API}/${started.body.id}/cancel-extraction`, { method: 'POST' });
      const cancel = await raceTimeout(cancelRequest, 'cancel-extraction waited for finalize fallback');

      assert.equal(cancel.status, 200);
      assert.deepEqual(cancel.body, { ok: true, status: 'failed' });
      const canceledMeta = readMetaFile(started.body.id);
      assert.equal(canceledMeta.status, 'failed');
      assert.equal(canceledMeta.error, 'Programmatic extraction stopped by the user.');

      logo.release();
      await cancelRequest;
      await new Promise(resolve => setTimeout(resolve, 25));
      const finalMeta = readMetaFile(started.body.id);
      assert.equal(finalMeta.status, 'failed');
      assert.equal(finalMeta.error, 'Programmatic extraction stopped by the user.');
    } finally {
      logo.release();
      await server.close();
    }
  });

  test('keeps rejecting delete retries until an aborted extraction actually settles', async () => {
    const prefetch = fn(async url => programmaticPrefetchResult(url));
    const logo = gatedLogoFallback();
    const deleteDesignSystemForRequest = fn(async (_req, _res, _id, options) => options?.beforeDelete?.() ?? false);
    const server = await startBrandServer({
      prefetch,
      logoFallback: logo.fallback,
      imageryFallback: NO_IMAGERY_FALLBACK,
      deleteDesignSystemForRequest,
    });
    try {
      const started = await server.requestJson(API, { method: 'POST', body: { url: 'https://acme.com' } });
      await logo.started;

      const first = await server.requestJson(`${API}/${started.body.id}`, { method: 'DELETE' });
      const second = await server.requestJson(`${API}/${started.body.id}`, { method: 'DELETE' });
      assert.equal(first.status, 409);
      assert.equal(second.status, 409);
      assert.equal(deleteDesignSystemForRequest.calls.length, 2);
      assert.doesNotThrow(() => fs.readFileSync(path.join(brandsRoot, started.body.id, 'meta.json'), 'utf8'));

      logo.release();
      await waitFor(async () => {
        const settledDelete = await server.requestJson(`${API}/${started.body.id}`, { method: 'DELETE' });
        assert.equal(settledDelete.status, 200);
      });
      assert.ok(deleteDesignSystemForRequest.calls.length >= 3);
    } finally {
      logo.release();
      await server.close();
    }
  });

  test('continues extraction promptly when stale finalize fallback is still settling', async () => {
    let prefetchCalls = 0;
    const prefetch = fn(async url => {
      prefetchCalls += 1;
      return prefetchCalls === 1 ? programmaticPrefetchResult(url) : null;
    });
    const logo = gatedLogoFallback({ onlyFirst: true });
    const server = await startBrandServer({ prefetch, logoFallback: logo.fallback, imageryFallback: NO_IMAGERY_FALLBACK });
    try {
      const started = await server.requestJson(API, { method: 'POST', body: { url: 'https://acme.com' } });
      assert.equal(started.status, 200);
      await logo.started;

      const continueRequest = server.requestJson(`${API}/${started.body.id}/continue-extraction`, {
        method: 'POST',
        body: {},
      });
      const continued = await raceTimeout(continueRequest, 'continue-extraction waited for stale finalize fallback');

      assert.equal(continued.status, 200);
      assert.equal(continued.body.id, started.body.id);
      assert.equal(continued.body.projectId, started.body.projectId);
      assert.equal(continued.body.status, 'extracting');

      logo.release();
      await continueRequest;
      await new Promise(resolve => setTimeout(resolve, 25));
      assert.notEqual(readMetaFile(started.body.id).status, 'ready');
    } finally {
      logo.release();
      await server.close();
    }
  });

  test('starts browser HTML retry promptly when stale finalize fallback is still settling', async () => {
    const prefetch = fn(async url => programmaticPrefetchResult(url));
    const logo = gatedLogoFallback({ onlyFirst: true });
    const server = await startBrandServer({ prefetch, logoFallback: logo.fallback, imageryFallback: NO_IMAGERY_FALLBACK });
    try {
      const started = await server.requestJson(API, { method: 'POST', body: { url: 'https://acme.com' } });
      assert.equal(started.status, 200);
      await logo.started;
      const staleAttemptId = readMetaFile(started.body.id).extractionAttemptId;

      const extractionRequest = server.requestJson(`${API}/${started.body.id}/extract-from-html`, {
        method: 'POST',
        body: { html: validBrowserHtml(), css: validBrowserCss(), baseUrl: 'https://acme.com/' },
      });
      let retryAttemptStarted = false;
      const deadline = Date.now() + 1000;
      while (Date.now() < deadline) {
        const currentMeta = readMetaFile(started.body.id);
        if (currentMeta.extractionAttemptId && currentMeta.extractionAttemptId !== staleAttemptId) {
          retryAttemptStarted = true;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.equal(retryAttemptStarted, true);

      logo.release();
      const extracted = await extractionRequest;
      assert.equal(extracted.status, 200);
      assert.equal(extracted.body.id, started.body.id);
      await new Promise(resolve => setTimeout(resolve, 25));
      assert.equal(readMetaFile(started.body.id).status, 'ready');
    } finally {
      logo.release();
      await server.close();
    }
  });

  test('keeps cancel terminal when browser HTML extraction is in flight', async () => {
    const gate = abortablePrefetch();
    const logo = gatedLogoFallback();
    const server = await startBrandServer({
      prefetch: gate.prefetch,
      logoFallback: logo.fallback,
      imageryFallback: NO_IMAGERY_FALLBACK,
    });
    try {
      const started = await server.requestJson(API, { method: 'POST', body: { url: 'acme.com' } });
      assert.equal(started.status, 200);
      await gate.started;
      assert.equal(gate.signal().aborted, false);

      const extraction = server.requestJson(`${API}/${started.body.id}/extract-from-html`, {
        method: 'POST',
        body: { html: validBrowserHtml(), css: validBrowserCss(), baseUrl: 'https://acme.com/' },
      });
      await logo.started;
      const extractingMeta = readMetaFile(started.body.id);

      const cancel = await server.requestJson(`${API}/${started.body.id}/cancel-extraction`, { method: 'POST' });
      assert.equal(cancel.status, 200);
      const canceledMeta = readMetaFile(started.body.id);
      assert.equal(canceledMeta.status, 'failed');
      assert.equal(canceledMeta.error, 'Programmatic extraction stopped by the user.');
      assert.notEqual(canceledMeta.extractionAttemptId, extractingMeta.extractionAttemptId);

      logo.release();
      const extracted = await extraction;
      assert.equal(extracted.status, 409);
      assert.deepEqual(extracted.body, { error: 'Programmatic extraction stopped by the user.' });

      const finalMeta = readMetaFile(started.body.id);
      assert.equal(finalMeta.status, 'failed');
      assert.equal(finalMeta.error, 'Programmatic extraction stopped by the user.');
      const assistantMessage = listMessages(db, started.body.conversationId)
        .find(message => message.id === finalMeta.extractionTranscriptMessageId);
      assert.equal(assistantMessage?.runStatus, 'canceled');
    } finally {
      logo.release();
      await server.close();
    }
  });

  function writeBrandFixture(id, options) {
    const brandDir = path.join(brandsRoot, id);
    fs.mkdirSync(brandDir, { recursive: true });
    fs.writeFileSync(path.join(brandDir, 'meta.json'), JSON.stringify({
      id,
      sourceUrl: 'https://example.com',
      createdAt: 1,
      updatedAt: 1,
      status: options.status ?? 'ready',
      ...(options.error ? { error: options.error } : {}),
      ...(options.extractionTerminalRunId ? { extractionTerminalRunId: options.extractionTerminalRunId } : {}),
      ...(options.extractionTerminalError ? { extractionTerminalError: options.extractionTerminalError } : {}),
      ...(options.extractionRunId ? { extractionRunId: options.extractionRunId } : {}),
      ...(options.conversationId ? { conversationId: options.conversationId } : {}),
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(options.designSystemId ? { designSystemId: options.designSystemId } : {}),
      ...(options.extractionConversationId ? { extractionConversationId: options.extractionConversationId } : {}),
    }));
    fs.writeFileSync(path.join(brandDir, 'brand.json'), JSON.stringify({
      name: id,
      sourceUrl: 'https://example.com',
      logo: { primary: options.logoPrimary, alternates: [], notes: '' },
    }));
    if (options.logoBody) {
      const logoPath = path.join(brandDir, options.logoPrimary);
      fs.mkdirSync(path.dirname(logoPath), { recursive: true });
      fs.writeFileSync(logoPath, options.logoBody);
    }
  }

  async function requestBrandLogo(id) {
    return requestText(`${API}/${id}/logo`);
  }

  async function requestJson(route) {
    const response = await requestText(route);
    return { ...response, body: JSON.parse(response.body) };
  }

  async function requestText(route, options) {
    const server = await startBrandServer();
    try {
      return await server.requestText(route, options);
    } finally {
      await server.close();
    }
  }

  async function startBrandServer(extraDeps = {}) {
    const app = criarAppHttp();
    registerBrandRoutes(app, {
      brandsRoot,
      userDesignSystemsRoot,
      projectsRoot,
      skillsRoot,
      dataDir,
      db,
      resolveCreatedProjectHome: resolveCreatedProjectHomeFromHeaders,
      ...extraDeps,
    });
    const server = http.createServer((req, res) => {
      app.atende(req, res).then(handled => {
        if (!handled) res.writeHead(404).end();
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const requestTextFromServer = async (route, options = {}) => {
      const init = { method: options.method ?? 'GET', headers: { ...options.headers } };
      if (Object.hasOwn(options, 'body')) {
        init.headers = { ...init.headers, 'content-type': 'application/json' };
        init.body = JSON.stringify(options.body);
      }
      const response = await fetch(`http://127.0.0.1:${port}${route}`, init);
      return {
        status: response.status,
        contentType: response.headers.get('content-type') ?? '',
        body: await response.text(),
      };
    };
    return {
      requestText: requestTextFromServer,
      async requestJson(route, options = {}) {
        const response = await requestTextFromServer(route, options);
        return { ...response, body: JSON.parse(response.body) };
      },
      async close() {
        server.closeAllConnections();
        await new Promise((resolve, reject) => server.close(err => (err ? reject(err) : resolve())));
      },
    };
  }
});

// prefetch que fica pendurado até o abort da passada programática (os casos de extract-from-html/cancel do OD).
function abortablePrefetch() {
  let markStarted;
  const started = new Promise(resolve => {
    markStarted = resolve;
  });
  let observedSignal = null;
  const prefetch = fn((_url, _brandDir, opts) => {
    observedSignal = opts?.signal ?? null;
    markStarted();
    return new Promise(resolve => {
      observedSignal?.addEventListener('abort', () => resolve(null), { once: true });
    });
  });
  const signal = () => {
    if (!observedSignal) throw new Error('expected prefetch abort signal');
    return observedSignal;
  };
  return { prefetch, started, signal };
}

// logoFallback que segura a finalização até `release()` (só a 1ª chamada quando `onlyFirst`).
function gatedLogoFallback({ onlyFirst = false } = {}) {
  let markStarted;
  const started = new Promise(resolve => {
    markStarted = resolve;
  });
  let release;
  const gate = new Promise(resolve => {
    release = resolve;
  });
  let calls = 0;
  const fallback = fn(async () => {
    calls += 1;
    if (!onlyFirst || calls === 1) {
      markStarted();
      await gate;
    }
    return { changed: false };
  });
  return { fallback, started, release: () => release() };
}

function raceTimeout(promise, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(message)), 1000);
    }),
  ]).finally(() => clearTimeout(timer));
}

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

function validBrowserHtml() {
  return [
    '<!doctype html><html><head>',
    '<title>Acme Inc</title>',
    '<meta name="description" content="We build delightful developer tools.">',
    '</head><body>',
    '<h1>Welcome to Acme</h1><h2>Fast, friendly software</h2>',
    `<p>${'Acme builds delightful developer tools teams enjoy using every day. '.repeat(2)}</p>`,
    '</body></html>',
  ].join('');
}

function validBrowserCss() {
  return [
    ':root{--brand:#3b5bdb}',
    'h1{color:#3b5bdb;font-family:"Inter",sans-serif}',
    'body{background:#ffffff;color:#1f2933}',
    'a{color:#e8590c}.accent{color:#0ca678}.cta{background:#3b5bdb}',
  ].join('');
}

describe('OD067 · registerBrandRoutes (design-systems/explicit-workspace-scope-routes.test.ts)', () => {
  test.skip('lists a scoped brand draft immediately only for its exact Workspace member — motivo: a lista '
    + '`GET /api/design-systems` por membro vem de `registerStaticResourceRoutes` + diretório de membros de Workspace '
    + '(fora do OD067); o Estúdio é de perfil único e lista sistemas por `criarCatalogoDesignSystems`. A criação '
    + 'escopada da marca (mesma entrada) está coberta em "binds the draft design system during the same scoped '
    + 'brand-creation request" acima.', () => {});
});

// Local (não é caso do OD): a montagem nativa põe as travas do roteador da ponte na frente das rotas do OD.
describe('OD067 · montagem nativa com as travas da Koema', () => {
  test('registrarSistemasDesign devolve o atendimento com host, token, origem e só leitura', async t => {
    const { criarServicoDesignSystems, registrarSistemasDesign } = await import('../servidor/estudio/sistemas-od.mjs');
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'od-brand-gate-'));
    t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
    const server = http.createServer((req, res) => {
      atende(req, res).then(handled => {
        if (!handled) res.writeHead(404).end();
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const host = `127.0.0.1:${server.address().port}`;
    const roteador = { leitura() {}, escrita() {}, hosts: new Set([host]), token: 'tk-sintetico', soLeitura: false };
    const atende = registrarSistemasDesign(roteador, criarServicoDesignSystems({ raiz }));
    const pedir = (rota, init = {}) => fetch(`http://${host}${rota}`, init);

    assert.equal((await pedir(API)).status, 403);
    const lista = await pedir(API, { headers: { 'x-koema-token': 'tk-sintetico' } });
    assert.equal(lista.status, 200);
    assert.deepEqual(await lista.json(), { brands: [] });
    assert.equal((await pedir(`${API}?kt=tk-sintetico`)).status, 200);
    const semOrigem = await pedir(API, {
      method: 'POST',
      headers: { 'x-koema-token': 'tk-sintetico', 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(semOrigem.status, 403);
    const estrangeira = await pedir(API, { headers: { 'x-koema-token': 'tk-sintetico', origin: 'http://evil.example' } });
    assert.equal(estrangeira.status, 403);
    const local = await pedir(API, {
      method: 'POST',
      headers: { 'x-koema-token': 'tk-sintetico', 'content-type': 'application/json', origin: `http://${host}` },
      body: '{}',
    });
    assert.equal(local.status, 400);
    assert.deepEqual(await local.json(), { error: 'url or designMd is required' });
    assert.equal((await pedir('/api/k/estudio/outra')).status, 404);
  });
});
