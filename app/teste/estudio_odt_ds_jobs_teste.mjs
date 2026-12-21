// Porte de ~/src/open-design/apps/daemon/tests/design-systems/generation-jobs.test.ts (OD050).
// Mesmos casos, entradas e expectativas; só muda a infraestrutura: vitest → node:test, createUserDesignSystem(root, input)
// do OD → createDesignSystemDraft (rascunho padrão do job), revisões do OD → listDesignSystemGenerationRevisions /
// updateDesignSystemGenerationRevision, teamResourceWorkspaceRoot → pasta irmã que nunca é id válido (`_team/...`).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  createDesignSystemDraft,
  createDesignSystemGenerationJobStore,
  listDesignSystemGenerationRevisions,
  updateDesignSystemGenerationRevision,
} from '../servidor/estudio/sistemas/jobs.mjs';

const readDesignSystem = (root, id) => {
  const file = path.join(root, String(id).replace(/^user:/, ''), 'DESIGN.md');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
};
const teamResourceWorkspaceRoot = (root, team) => path.join(root, '_team', team);

describe('OD050 · createDesignSystemGenerationJobStore (generation-jobs.test.ts)', () => {
  let root;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'od-design-system-jobs-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('creates a pollable job that produces a user design system draft', async () => {
    const store = createDesignSystemGenerationJobStore({
      root,
      delayMs: 0,
      idFactory: () => 'job-1',
      collectSourceContext: async () => ({ github: [], notes: '' }),
    });

    const started = store.start({
      title: 'Acme Product',
      summary: 'Dense product UI.',
      category: 'Custom',
      status: 'draft',
      provenance: {
        companyBlurb: 'Acme builds dense product UI.',
        githubUrls: ['https://github.com/acme/product'],
      },
    });

    assert.equal(started.id, 'job-1');
    assert.equal(started.status, 'running');
    assert.equal(started.progress, 0);

    const done = await waitForJob(store, 'job-1');

    assert.equal(done.id, 'job-1');
    assert.equal(done.status, 'succeeded');
    assert.equal(done.progress, 100);
    assert.equal(done.designSystemId, 'user:acme-product');
    assert.deepEqual(done.steps.map(step => step.status), [
      'succeeded',
      'succeeded',
      'succeeded',
      'succeeded',
      'succeeded',
    ]);
    assert.ok(done.steps.map(step => step.message).join('\n').includes('1 GitHub repo link(s)'));
  });

  it('merges collected source context into the generated draft', async () => {
    let capturedInput;
    const store = createDesignSystemGenerationJobStore({
      root,
      delayMs: 0,
      idFactory: () => 'job-context',
      collectSourceContext: async () => ({
        github: [{
          url: 'https://github.com/acme/product',
          owner: 'acme',
          repo: 'product',
          description: 'Acme repository.',
        }],
        notes: 'Fetched GitHub context:\n- acme/product: README excerpt: Dense editor primitives.',
      }),
      createDesignSystem: async (targetRoot, input) => {
        capturedInput = input;
        return createDesignSystemDraft(targetRoot, input);
      },
    });

    store.start({
      title: 'Context Product',
      sourceNotes: 'GitHub/code: https://github.com/acme/product',
      provenance: {
        githubUrls: ['https://github.com/acme/product'],
        sourceNotes: 'GitHub/code: https://github.com/acme/product',
      },
    });

    const done = await waitForJob(store, 'job-context');
    const body = readDesignSystem(root, done.designSystemId ?? '');

    assert.ok(done.steps.find(step => step.id === 'explore-resources')?.message.includes('read 1 GitHub repo'));
    assert.ok(capturedInput?.sourceNotes.includes('GitHub/code: https://github.com/acme/product'));
    assert.ok(capturedInput?.sourceNotes.includes('Fetched GitHub context'));
    assert.ok(capturedInput?.provenance?.sourceNotes.includes('Dense editor primitives'));
    assert.ok(!capturedInput?.provenance?.sourceNotes.includes('GitHub/code:'));
    assert.ok(body.includes('Dense editor primitives'));
  });

  it('exposes failed generation status when draft creation fails', async () => {
    const store = createDesignSystemGenerationJobStore({
      root,
      delayMs: 0,
      idFactory: () => 'job-fail',
      createDesignSystem: async () => {
        throw new Error('draft write failed');
      },
    });

    store.start({ title: 'Broken System' });

    const done = await waitForJob(store, 'job-fail');

    assert.equal(done.id, 'job-fail');
    assert.equal(done.status, 'failed');
    assert.equal(done.error, 'draft write failed');
    assert.equal(done.steps.find(step => step.id === 'create-draft')?.status, 'failed');
  });

  it('runs a revision job against an existing user design system', async () => {
    const store = createDesignSystemGenerationJobStore({
      root,
      delayMs: 0,
      idFactory: () => 'revision-1',
    });
    const created = await createDesignSystemDraft(root, {
      title: 'Revision Product',
      summary: 'Initial system.',
      status: 'draft',
    });

    const started = store.revise({
      designSystemId: created.id,
      sectionTitle: 'Visual Foundations',
      feedback: 'Make the palette warmer and reduce decorative effects.',
    });

    assert.equal(started.id, 'revision-1');
    assert.equal(started.kind, 'revision');
    assert.equal(started.designSystemId, created.id);

    const done = await waitForJob(store, 'revision-1');
    const body = readDesignSystem(root, created.id);
    const revisions = listDesignSystemGenerationRevisions(root, created.id);

    assert.equal(done.id, 'revision-1');
    assert.equal(done.status, 'succeeded');
    assert.equal(done.progress, 100);
    assert.equal(done.designSystemId, created.id);
    assert.equal(typeof done.revisionId, 'string');
    assert.ok(!body.includes('## Revision Request: Visual Foundations'));
    assert.equal(revisions?.[0]?.status, 'pending');
    assert.equal(revisions?.[0]?.feedback, 'Make the palette warmer and reduce decorative effects.');
    assert.equal(revisions?.[0]?.sectionTitle, 'Visual Foundations');
    assert.ok(revisions?.[0]?.proposedBody.includes('## Revision Request: Visual Foundations'));

    const accepted = updateDesignSystemGenerationRevision(root, created.id, revisions?.[0]?.id ?? '', 'accepted');
    const acceptedBody = readDesignSystem(root, created.id);

    assert.equal(accepted?.status, 'accepted');
    assert.ok(acceptedBody.includes('## Revision Request: Visual Foundations'));
  });

  it('runs a Team revision against the exact materialized root without touching same-id Personal', async () => {
    const teamRoot = teamResourceWorkspaceRoot(root, 'team-a');
    const personal = await createDesignSystemDraft(root, {
      title: 'Same ID',
      summary: 'Personal canonical.',
      status: 'draft',
    });
    const team = await createDesignSystemDraft(teamRoot, {
      title: 'Same ID',
      summary: 'Team materialization.',
      status: 'published',
    });
    assert.equal(team.id, personal.id);
    const store = createDesignSystemGenerationJobStore({
      root,
      delayMs: 0,
      idFactory: () => 'team-revision',
    });

    store.revise({
      root: teamRoot,
      designSystemId: team.id,
      feedback: 'Team-only revision.',
    });
    assert.equal((await waitForJob(store, 'team-revision')).status, 'succeeded');

    assert.equal(listDesignSystemGenerationRevisions(teamRoot, team.id).length, 1);
    assert.equal(listDesignSystemGenerationRevisions(root, personal.id).length, 0);
  });

  it('creates a review-gated token contract rebuild revision with file changes', async () => {
    const store = createDesignSystemGenerationJobStore({
      root,
      delayMs: 0,
      idFactory: () => 'token-rebuild-1',
    });
    const created = await createDesignSystemDraft(root, {
      title: 'Token Product',
      summary: 'Initial system.',
      status: 'draft',
    });
    const baseBody = readDesignSystem(root, created.id);

    const started = store.rebuildTokenContract({
      designSystemId: created.id,
      decision: {
        designSystemId: created.id,
        available: true,
        recommended: true,
        forced: false,
        reason: 'Token contract rebuild recommended.',
        triggers: ['quality report recommends rebuild'],
        reportPath: 'source/token-contract.report.json',
        grade: 'needs-review',
        score: 42,
      },
      feedback: 'Rebuild TOKEN_SCHEMA slots from evidence.',
      sectionTitle: 'Token Contract',
      baseBody: baseBody ?? '',
      proposedBody: `${baseBody ?? ''}\n\n## Token Contract Rebuild Review\n\nPending.\n`,
      fileChanges: [{
        path: 'source/token-contract.rebuild-request.md',
        baseContent: '',
        proposedContent: '# Token Contract Rebuild Request\n',
      }],
    });

    assert.equal(started.id, 'token-rebuild-1');
    assert.equal(started.kind, 'token-contract-rebuild');
    assert.equal(started.designSystemId, created.id);

    const done = await waitForJob(store, 'token-rebuild-1');
    const revisions = listDesignSystemGenerationRevisions(root, created.id);
    assert.equal(done.status, 'succeeded');
    assert.equal(typeof done.revisionId, 'string');
    assert.equal(revisions?.[0]?.status, 'pending');
    assert.equal(revisions?.[0]?.sectionTitle, 'Token Contract');
    assert.equal(revisions?.[0]?.fileChanges.length, 1);
    assert.equal(revisions?.[0]?.fileChanges[0].path, 'source/token-contract.rebuild-request.md');

    const requestFile = path.join(root, 'token-product', 'source', 'token-contract.rebuild-request.md');
    assert.throws(() => fs.readFileSync(requestFile, 'utf8'));
    const accepted = updateDesignSystemGenerationRevision(root, created.id, revisions?.[0]?.id ?? '', 'accepted');
    assert.equal(accepted?.status, 'accepted');
    assert.ok(fs.readFileSync(requestFile, 'utf8').includes('Token Contract Rebuild Request'));
  });

  it('stores a Team token rebuild only under the exact materialized root', async () => {
    const teamRoot = teamResourceWorkspaceRoot(root, 'team-a');
    const personal = await createDesignSystemDraft(root, {
      title: 'Same ID',
      summary: 'Personal canonical.',
      status: 'draft',
    });
    const team = await createDesignSystemDraft(teamRoot, {
      title: 'Same ID',
      summary: 'Team materialization.',
      status: 'published',
    });
    const store = createDesignSystemGenerationJobStore({
      root,
      delayMs: 0,
      idFactory: () => 'team-token-rebuild',
    });

    store.rebuildTokenContract({
      root: teamRoot,
      designSystemId: team.id,
      decision: {
        designSystemId: team.id,
        available: true,
        recommended: true,
        forced: false,
        reason: 'Token contract rebuild recommended.',
        triggers: ['quality report recommends rebuild'],
      },
      feedback: 'Team-only token rebuild.',
      sectionTitle: 'Token Contract',
      baseBody: team.body,
      proposedBody: `${team.body}\n\n## Team token review\n`,
    });
    assert.equal((await waitForJob(store, 'team-token-rebuild')).status, 'succeeded');

    assert.equal(listDesignSystemGenerationRevisions(teamRoot, team.id).length, 1);
    assert.equal(listDesignSystemGenerationRevisions(root, personal.id).length, 0);
  });
});

async function waitForJob(store, id, attempts = 30) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const job = store.get(id);
    if (job && (job.status === 'succeeded' || job.status === 'failed')) return job;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for ${id}`);
}
