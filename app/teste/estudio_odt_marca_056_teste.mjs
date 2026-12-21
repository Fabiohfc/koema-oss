import test from 'node:test';
import assert from 'node:assert/strict';
import { browserHarvestIsUnusable, extractBrandFromHtml } from
  '../servidor/estudio/marca/extract-html.mjs';

const material = (overrides = {}) => ({
  blocked: false,
  colors: [],
  headings: [],
  description: '',
  paragraphs: [],
  navLabels: [],
  ...overrides,
});

const baseOpts = {
  id: 'acme',
  meta: { sourceUrl: 'https://acme.example/path' },
  brandsRoot: '/brands',
  html: '<main>rendered</main>',
};

function dependencies(result, events = [], current = true) {
  return {
    resolveBrandFile: (...args) => {
      events.push(['resolve', ...args]);
      return '/brands/acme';
    },
    patchMeta: (...args) => {
      events.push(['patch', ...args]);
      return { ...baseOpts.meta, status: 'extracting', ...args[2] };
    },
    prefetchFromHtml: async (...args) => {
      events.push(['prefetch', ...args]);
      return result;
    },
    brandFromMaterial: (...args) => {
      events.push(['synthesize', ...args]);
      return { name: 'Acme' };
    },
    brandGuideMd: brand => `# ${brand.name}`,
    finalizeBrandCore: async args => {
      events.push(['finalize', args]);
      return { designSystemId: 'user:acme', brand: args.brand };
    },
    updateProject: (...args) => events.push(['updateProject', ...args]),
    brandExtractionPrompt: input => `enrich ${input.host}`,
    isAttemptCurrent: () => current,
  };
}

test.describe('OD056 · extractBrandFromHtml', () => {
test('blocked ou ausência simultânea de copy e cor torna o harvest inutilizável', () => {
  assert.equal(browserHarvestIsUnusable(material({ blocked: true })), true);
  assert.equal(browserHarvestIsUnusable(material()), true);
  assert.equal(browserHarvestIsUnusable(material({ colors: [{ extreme: true }] })), true);
});

test('OD056 · copy ou cor real basta, mesmo com paleta esparsa', () => {
  assert.equal(browserHarvestIsUnusable(material({ headings: ['Hello'] })), false);
  assert.equal(browserHarvestIsUnusable(material({ description: 'Brand' })), false);
  assert.equal(browserHarvestIsUnusable(material({ paragraphs: ['Copy'] })), false);
  assert.equal(browserHarvestIsUnusable(material({ navLabels: ['Home'] })), false);
  assert.equal(browserHarvestIsUnusable(material({ colors: [{ extreme: false }] })), false);
});

test('OD056 · missing brand directory returns null before touching extraction state', async () => {
  const deps = dependencies(material());
  deps.resolveBrandFile = () => null;
  deps.patchMeta = () => assert.fail('patchMeta must not run');
  assert.equal(await extractBrandFromHtml(baseOpts, deps), null);
});

test('OD056 · null material and placeholder DOM return null without finalizing', async () => {
  for (const harvested of [null, material({ blocked: true }), material()]) {
    const deps = dependencies(harvested);
    deps.finalizeBrandCore = () => assert.fail('unusable harvest cannot finalize');
    assert.equal(await extractBrandFromHtml(baseOpts, deps), null);
  }
});

test('OD056 · sparse real page synthesizes, finalizes, then sets enrichment prompt', async () => {
  const events = [];
  const deps = dependencies(material({ headings: ['A measured heading'] }), events);
  const result = await extractBrandFromHtml({ ...baseOpts, css: 'body { color: #111; }' }, deps);
  assert.equal(result.designSystemId, 'user:acme');
  assert.equal(events[2][0], 'prefetch');
  assert.deepEqual(events[2].slice(1), [
    baseOpts.html, 'body { color: #111; }', baseOpts.meta.sourceUrl, '/brands/acme',
  ]);
  assert.equal(events.at(-1)[0], 'updateProject');
  assert.equal(events.at(-1)[1], undefined);
  assert.equal(events.at(-1)[2], 'brand-acme');
  assert.deepEqual(events.at(-1)[3], { pendingPrompt: 'enrich acme.example' });
});

test('OD056 · superseded extraction aborts before synthesis', async () => {
  const deps = dependencies(material({ colors: [{ extreme: false }] }), [], false);
  deps.brandFromMaterial = () => assert.fail('stale extraction cannot synthesize');
  await assert.rejects(extractBrandFromHtml(baseOpts, deps), {
    name: 'ProgrammaticExtractionAbortError',
  });
});

test('OD056 · superseded extraction after finalize does not update project prompt', async () => {
  let current = true;
  const events = [];
  const deps = dependencies(material({ headings: ['Copy'] }), events);
  deps.isAttemptCurrent = () => current;
  deps.finalizeBrandCore = async args => {
    events.push(['finalize', args]);
    current = false;
    return { ok: true };
  };
  deps.updateProject = () => assert.fail('stale extraction cannot update prompt');
  await assert.rejects(extractBrandFromHtml(baseOpts, deps), {
    name: 'ProgrammaticExtractionAbortError',
  });
  assert.ok(events.some(event => event[0] === 'finalize'));
});

test('OD056 · explicit project, trimmed base URL, and attempt id override metadata defaults', async () => {
  const events = [];
  const deps = dependencies(material({ headings: ['Brand'] }), events);
  await extractBrandFromHtml({
    ...baseOpts,
    projectId: 'chosen-project',
    baseUrl: '  https://assets.acme.example/  ',
    extractionAttemptId: 'attempt-42',
  }, deps);

  assert.equal(events[1][3].extractionAttemptId, 'attempt-42');
  assert.equal(events[2][3], 'https://assets.acme.example/');
  assert.equal(events.at(-1)[2], 'chosen-project');
});

test('OD056 · abort signal after prefetch prevents synthesis', async () => {
  const controller = new AbortController();
  const events = [];
  const deps = dependencies(material({ headings: ['Brand'] }), events);
  deps.prefetchFromHtml = async (...args) => {
    events.push(['prefetch', ...args]);
    controller.abort();
    return material({ headings: ['Brand'] });
  };
  deps.brandFromMaterial = () => assert.fail('aborted extraction cannot synthesize');

  await assert.rejects(extractBrandFromHtml({
    ...baseOpts,
    abortSignal: controller.signal,
  }, deps), { name: 'ProgrammaticExtractionAbortError' });
});
});
