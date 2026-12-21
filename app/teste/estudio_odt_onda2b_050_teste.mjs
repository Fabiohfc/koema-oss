import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  createDesignSystemGenerationJobStore,
  listDesignSystemGenerationRevisions,
  updateDesignSystemGenerationRevision,
} from '../servidor/estudio/sistemas/jobs.mjs';

describe('OD050 · createDesignSystemGenerationJobStore', () => {
  let root;
  before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od050-')); });
  after(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it('creates a pollable job that produces a user design system draft', async () => {
    const store = makeStore({ id: 'job-1' });
    const started = store.start({
      title: 'Acme Product', summary: 'Dense product UI.', category: 'Custom', status: 'draft',
      provenance: { companyBlurb: 'Acme builds dense product UI.',
        githubUrls: ['https://github.com/acme/product'] },
    });
    assert.deepEqual(
      { id: started.id, status: started.status, progress: started.progress },
      { id: 'job-1', status: 'running', progress: 0 },
    );
    const done = await waitForJob(store, 'job-1');
    assert.equal(done.status, 'succeeded');
    assert.equal(done.progress, 100);
    assert.equal(done.designSystemId, 'user:acme-product');
    assert.deepEqual(done.steps.map(step => step.status), Array(5).fill('succeeded'));
    assert.match(done.steps.map(step => step.message).join('\n'), /1 GitHub repo link\(s\)/);
    assert.match(fs.readFileSync(systemFile(done.designSystemId), 'utf8'), /# Acme Product/);
  });

  it('merges collected source context into the generated draft', async () => {
    let capturedInput;
    const store = makeStore({
      id: 'job-context',
      collectSourceContext: async () => ({ github: [{
        url: 'https://github.com/acme/product', owner: 'acme', repo: 'product',
        description: 'Acme repository.',
      }], notes: 'Fetched GitHub context:\n- acme/product: README excerpt: Dense editor primitives.' }),
      createDesignSystem: async (_root, input) => {
        capturedInput = input;
        return createSystem(input);
      },
    });
    store.start({
      title: 'Context Product', sourceNotes: 'GitHub/code: https://github.com/acme/product',
      provenance: { githubUrls: ['https://github.com/acme/product'],
        sourceNotes: 'GitHub/code: https://github.com/acme/product' },
    });
    const done = await waitForJob(store, 'job-context');
    const body = fs.readFileSync(systemFile(done.designSystemId), 'utf8');
    assert.match(done.steps.find(step => step.id === 'explore-resources').message,
      /read 1 GitHub repo/);
    assert.match(capturedInput.sourceNotes, /GitHub\/code: https:\/\/github\.com\/acme\/product/);
    assert.match(capturedInput.sourceNotes, /Fetched GitHub context/);
    assert.match(capturedInput.provenance.sourceNotes, /Dense editor primitives/);
    assert.doesNotMatch(capturedInput.provenance.sourceNotes, /GitHub\/code:/);
    assert.match(body, /Dense editor primitives/);
  });

  it('exposes failed generation status when draft creation fails', async () => {
    const store = makeStore({ id: 'job-fail', createDesignSystem: async () => {
      throw new Error('draft write failed');
    } });
    store.start({ title: 'Broken System' });
    const done = await waitForJob(store, 'job-fail');
    assert.equal(done.status, 'failed');
    assert.equal(done.error, 'draft write failed');
    assert.equal(done.steps.find(step => step.id === 'create-draft').status, 'failed');
  });

  it('runs a revision job against an existing user design system', async () => {
    const system = createSystem({ title: 'Revision Product', summary: 'Initial system.' });
    const store = makeStore({ id: 'revision-1' });
    const started = store.revise({ designSystemId: system.id,
      sectionTitle: 'Visual Foundations',
      feedback: 'Make the palette warmer and reduce decorative effects.' });
    assert.equal(started.kind, 'revision');
    assert.equal(started.designSystemId, system.id);
    const done = await waitForJob(store, 'revision-1');
    const revisions = listDesignSystemGenerationRevisions(root, system.id);
    assert.equal(done.status, 'succeeded');
    assert.equal(done.progress, 100);
    assert.ok(done.revisionId);
    assert.doesNotMatch(readDesign(system.id), /## Revision Request: Visual Foundations/);
    assert.equal(revisions[0].status, 'pending');
    assert.equal(revisions[0].feedback,
      'Make the palette warmer and reduce decorative effects.');
    assert.equal(revisions[0].sectionTitle, 'Visual Foundations');
    assert.match(revisions[0].proposedBody, /## Revision Request: Visual Foundations/);
    assert.equal(updateDesignSystemGenerationRevision(root, system.id, done.revisionId,
      'accepted').status, 'accepted');
    assert.match(readDesign(system.id), /## Revision Request: Visual Foundations/);
  });

  it('runs a Team revision against the exact materialized root without touching same-id Personal', async () => {
    const teamRoot = path.join(root, 'team-a');
    const personal = createSystem({ title: 'Same ID', summary: 'Personal canonical.' });
    const team = createSystem({ title: 'Same ID', summary: 'Team materialization.' }, teamRoot);
    assert.equal(team.id, personal.id);
    const store = makeStore({ id: 'team-revision' });
    store.revise({ root: teamRoot, designSystemId: team.id, feedback: 'Team-only revision.' });
    assert.equal((await waitForJob(store, 'team-revision')).status, 'succeeded');
    assert.equal(listDesignSystemGenerationRevisions(teamRoot, team.id).length, 1);
    assert.equal(listDesignSystemGenerationRevisions(root, personal.id).length, 0);
  });

  it('creates a review-gated token contract rebuild revision with file changes', async () => {
    const system = createSystem({ title: 'Token Product', summary: 'Initial system.' });
    const baseBody = system.design;
    const store = makeStore({ id: 'token-rebuild-1' });
    const started = store.rebuildTokenContract({
      designSystemId: system.id,
      decision: { designSystemId: system.id, available: true, recommended: true,
        forced: false, reason: 'Token contract rebuild recommended.',
        triggers: ['quality report recommends rebuild'],
        reportPath: 'source/token-contract.report.json', grade: 'needs-review', score: 42 },
      feedback: 'Rebuild TOKEN_SCHEMA slots from evidence.', sectionTitle: 'Token Contract',
      baseBody, proposedBody: `${baseBody}\n\n## Token Contract Rebuild Review\n\nPending.\n`,
      fileChanges: [{ path: 'source/token-contract.rebuild-request.md', baseContent: '',
        proposedContent: '# Token Contract Rebuild Request\n' }],
    });
    assert.equal(started.kind, 'token-contract-rebuild');
    assert.equal(started.designSystemId, system.id);
    const done = await waitForJob(store, 'token-rebuild-1');
    const revisions = listDesignSystemGenerationRevisions(root, system.id);
    assert.equal(done.status, 'succeeded');
    assert.ok(done.revisionId);
    assert.equal(revisions[0].status, 'pending');
    assert.equal(revisions[0].sectionTitle, 'Token Contract');
    assert.equal(revisions[0].fileChanges[0].path,
      'source/token-contract.rebuild-request.md');
    assert.equal(fs.existsSync(path.join(systemDir(system.id), 'source',
      'token-contract.rebuild-request.md')), false);
    updateDesignSystemGenerationRevision(root, system.id, done.revisionId, 'accepted');
    assert.match(fs.readFileSync(path.join(systemDir(system.id), 'source',
      'token-contract.rebuild-request.md'), 'utf8'), /Token Contract Rebuild Request/);
  });

  it('stores a Team token rebuild only under the exact materialized root', async () => {
    const teamRoot = path.join(root, 'team-token');
    const personal = createSystem({ title: 'Same ID' });
    const team = createSystem({ title: 'Same ID' }, teamRoot);
    const store = makeStore({ id: 'team-token-rebuild' });
    store.rebuildTokenContract({ root: teamRoot, designSystemId: team.id,
      decision: { designSystemId: team.id, available: true, recommended: true,
        forced: false, reason: 'Token contract rebuild recommended.', triggers: [] },
      feedback: 'Team-only token rebuild.', sectionTitle: 'Token Contract',
      baseBody: team.design, proposedBody: `${team.design}\n\n## Team token review\n` });
    assert.equal((await waitForJob(store, 'team-token-rebuild')).status, 'succeeded');
    assert.equal(listDesignSystemGenerationRevisions(teamRoot, team.id).length, 1);
    assert.equal(listDesignSystemGenerationRevisions(root, personal.id).length, 0);
  });

  function makeStore({ id, ...overrides } = {}) {
    return createDesignSystemGenerationJobStore({
      root, delayMs: 0, idFactory: () => id,
      collectSourceContext: async () => ({ github: [], notes: '' }),
      createDesignSystem: async (_target, input) => createSystem(input),
      readDesignSystem: async (target, designSystemId) => {
        const file = path.join(target, designSystemId.replace(/^user:/, ''), 'DESIGN.md');
        return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
      },
      listFiles: async (target, designSystemId) => {
        const dir = path.join(target, designSystemId.replace(/^user:/, ''));
        return fs.readdirSync(dir).map(file => ({ path: file }));
      },
      ...overrides,
    });
  }

  function createSystem(input, targetRoot = root) {
    const id = `user:${String(input.title || input.name || 'design-system')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    const directory = path.join(targetRoot, id.slice(5));
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const title = input.title || input.name;
    const design = [
      '---', `name: ${title}`, `category: ${input.category || 'Custom'}`,
      '---', '', `# ${title}`, '', input.summary || '', input.sourceNotes || '', '',
    ].join('\n');
    fs.writeFileSync(path.join(directory, 'DESIGN.md'), design, { mode: 0o600 });
    fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({ id }), { mode: 0o600 });
    return { id, title: input.title || input.name, design };
  }

  function systemDir(id) { return path.join(root, id.replace(/^user:/, '')); }
  function systemFile(id) { return path.join(systemDir(id), 'DESIGN.md'); }
  function readDesign(id) { return fs.readFileSync(systemFile(id), 'utf8'); }
});

async function waitForJob(store, id) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const job = store.get(id);
    if (job && ['succeeded', 'failed'].includes(job.status)) return job;
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  throw new Error(`Timed out waiting for ${id}`);
}
