import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { finalizeBrand } from '../servidor/estudio/marca/finalize.mjs';
import { renderBrandPreviewIntoProject } from '../servidor/estudio/sistemas-od.mjs';
import { openEstudioProjectDb, insertProject, getProject, closeEstudioProjectDb } from '../servidor/estudio/marca/projetos-db.mjs';

const VALID_BRAND = {
  name: 'Acme',
  sourceUrl: 'https://acme.com/',
  colors: [
    { role: 'background', hex: '#ffffff' },
    { role: 'foreground', hex: '#111111' },
    { role: 'accent', hex: '#3366ff' },
  ],
  logo: { primary: null, alternates: [], notes: '' },
  typography: { display: { family: 'Inter' }, body: { family: 'Inter' } },
  imagery: { style: 'bold gradients', subjects: [], treatment: '', avoid: [] },
};

function fixture({ brand = VALID_BRAND, writeBrand = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od054-'));
  const brandsRoot = path.join(root, 'brands');
  const projectsRoot = path.join(root, 'projects');
  const userDesignSystemsRoot = path.join(root, 'systems');
  const db = openEstudioProjectDb(path.join(root, 'studio'));
  const id = 'acme';
  const projectId = `brand-${id}`;
  const brandDir = path.join(brandsRoot, id);
  const projectDir = path.join(projectsRoot, projectId);
  fs.mkdirSync(brandDir, { recursive: true });
  fs.mkdirSync(projectDir, { recursive: true });
  insertProject(db, {
    id: projectId,
    name: 'Acme extraction',
    createdAt: 1,
    updatedAt: 1,
    metadata: { kind: 'brand', brandId: id },
  });
  fs.writeFileSync(path.join(brandDir, 'meta.json'), JSON.stringify({
    id,
    sourceUrl: 'https://acme.com/',
    status: 'failed',
    error: 'Old extraction failed.',
    extractionTerminalRunId: 'run-old-failed',
    extractionTerminalError: 'Old extraction failed.',
    projectId,
  }));
  if (writeBrand) {
    fs.writeFileSync(path.join(projectDir, 'brand.json'), JSON.stringify(brand));
  }
  return { root, brandsRoot, projectsRoot, userDesignSystemsRoot, db, id, projectId,
    brandDir, projectDir };
}

function finalizeOptions(f) {
  return {
    id: f.id,
    brandsRoot: f.brandsRoot,
    projectsRoot: f.projectsRoot,
    userDesignSystemsRoot: f.userDesignSystemsRoot,
    db: f.db,
    projectId: f.projectId,
    logoFallback: async () => ({ changed: false }),
    imageryFallback: async () => ({ changed: false }),
  };
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

test('OD054 · finalizeBrand registers kit, ready state, and system artifacts', async t => {
  const f = fixture();
  t.after(() => { closeEstudioProjectDb(f.db); fs.rmSync(f.root, { recursive: true, force: true }); });
  const result = await finalizeBrand(finalizeOptions(f));
  const meta = readJson(path.join(f.brandDir, 'meta.json'));
  const page = fs.readFileSync(path.join(f.projectDir, 'brand.html'), 'utf8');
  assert.equal(result.brand.name, 'Acme');
  assert.equal(result.designSystemId, 'user:acme');
  assert.equal(result.projectId, f.projectId);
  assert.ok(result.files.length > 0);
  assert.equal(meta.status, 'ready');
  assert.equal(meta.error, undefined);
  assert.equal(meta.extractionTerminalRunId, undefined);
  assert.equal(meta.extractionTerminalError, undefined);
  assert.equal(meta.designSystemId, result.designSystemId);
  assert.equal(meta.blocked, false);
  assert.equal(getProject(f.db, f.projectId).designSystemId, 'user:acme');
  assert.deepEqual(getProject(f.db, f.projectId).metadata, {
    kind: 'brand', brandId: 'acme', importedFrom: 'brand-extraction',
    entryFile: 'system/index.html', sourceFileName: 'Acme', nameSource: 'generated',
    skipDiscoveryBrief: true, brandSourceUrl: 'https://acme.com/',
    brandDesignSystemId: 'user:acme',
  });
  assert.match(page, /"status":"ready"/);
  assert.match(page, /system\/kit\.html/);
  // brand-extraction-engine.test.ts:1419 — o kit é o template do OD (kit-render) com os tokens derivados do system/;
  // r48 c23: a Koema gravava uma página própria sem tokens nem peças.
  assert.match(page, /"colorPrimary":"#/);
  assert.match(page, /id="od-brand-payload"/);
  assert.ok(fs.existsSync(path.join(f.projectDir, 'system', 'artifacts', 'landing.html')));
  assert.ok(fs.existsSync(path.join(f.projectDir, 'system', 'kit.html')));
  for (const kind of ['deck', 'poster', 'email', 'newsletter', 'form']) {
    assert.ok(fs.existsSync(path.join(f.projectDir, 'system', 'artifacts', `${kind}.html`)));
  }
  assert.ok(fs.existsSync(path.join(f.brandDir, 'system', 'artifacts', 'landing.html')));
  assert.match(fs.readFileSync(path.join(f.userDesignSystemsRoot, 'acme', 'DESIGN.md'), 'utf8'), /Acme/);
});

test('OD064 · finalizeBrand self-hosts declared Google Fonts before syncing the project', async t => {
  const brand = {
    ...VALID_BRAND,
    typography: {
      display: {
        family: 'Inter',
        googleFontsUrl: 'https://fonts.googleapis.com/css2?family=Inter:wght@400',
      },
      body: { family: 'Inter' },
    },
  };
  const f = fixture({ brand });
  let receivedBrand = null;
  let receivedDirectory = '';
  t.after(() => {
    closeEstudioProjectDb(f.db);
    fs.rmSync(f.root, { recursive: true, force: true });
  });
  const result = await finalizeBrand({
    ...finalizeOptions(f),
    fontSelfHost: async (input, brandDir) => {
      receivedBrand = input;
      receivedDirectory = brandDir;
      const fontsDir = path.join(brandDir, 'fonts');
      fs.mkdirSync(fontsDir, { recursive: true });
      fs.writeFileSync(path.join(fontsDir, 'inter.woff2'), Buffer.from('wOF2synthetic'));
      return [{ file: 'fonts/inter.woff2' }];
    },
  });
  assert.equal(readJson(path.join(f.brandDir, 'meta.json')).status, 'ready');
  assert.equal(receivedBrand.typography.display.googleFontsUrl, brand.typography.display.googleFontsUrl);
  assert.equal(receivedDirectory, f.brandDir);
  assert.equal(fs.existsSync(path.join(f.projectDir, 'fonts', 'inter.woff2')), true);
});

test('OD054 · finalizeBrand preserves authored seed overrides', async t => {
  const f = fixture({ brand: { ...VALID_BRAND, seed: { controlHeight: 44 } } });
  t.after(() => { closeEstudioProjectDb(f.db); fs.rmSync(f.root, { recursive: true, force: true }); });
  await finalizeBrand(finalizeOptions(f));
  assert.equal(readJson(path.join(f.projectDir, 'brand.json')).seed.controlHeight, 44);
  assert.equal(readJson(path.join(f.projectDir, 'system', 'seed.json')).controlHeight, 44);
  assert.equal(readJson(path.join(f.userDesignSystemsRoot, 'acme', 'system', 'seed.json')).controlHeight, 44);
  const guide = fs.readFileSync(path.join(f.projectDir, 'system', 'BRAND-SYSTEM.md'), 'utf8');
  assert.match(guide, /brand\.json\.seed/);
  assert.doesNotMatch(guide, /only authored surface/);
});

test('OD054 · finalizeBrand is idempotent and reuses the registered system', async t => {
  const f = fixture();
  t.after(() => { closeEstudioProjectDb(f.db); fs.rmSync(f.root, { recursive: true, force: true }); });
  const first = await finalizeBrand(finalizeOptions(f));
  const second = await finalizeBrand(finalizeOptions(f));
  assert.equal(second.designSystemId, first.designSystemId);
  assert.equal(fs.readdirSync(f.userDesignSystemsRoot).length, 1);
  assert.equal(readJson(path.join(f.brandDir, 'meta.json')).designSystemId, first.designSystemId);
  assert.equal(fs.readdirSync(path.join(f.userDesignSystemsRoot, 'acme', 'system', 'artifacts')).length, 6);
});

test('OD054 · finalizeBrand fails clearly when brand.json is missing', async t => {
  const f = fixture({ writeBrand: false });
  t.after(() => { closeEstudioProjectDb(f.db); fs.rmSync(f.root, { recursive: true, force: true }); });
  await assert.rejects(finalizeBrand(finalizeOptions(f)), /brand\.json not found/i);
});

test('OD054 · finalizeBrand adopts existing logo files when primary is empty', async t => {
  const f = fixture();
  t.after(() => { closeEstudioProjectDb(f.db); fs.rmSync(f.root, { recursive: true, force: true }); });
  const logos = path.join(f.projectDir, 'logos');
  fs.mkdirSync(logos);
  fs.writeFileSync(path.join(logos, 'header.svg'), '<svg/>');
  fs.writeFileSync(path.join(logos, 'apple-touch-icon.png'), Buffer.from([1, 2, 3]));
  const result = await finalizeBrand(finalizeOptions(f));
  assert.equal(result.brand.logo.primary, 'logos/header.svg');
  assert.equal(readJson(path.join(f.projectDir, 'brand.json')).logo.primary, 'logos/header.svg');
  assert.ok(fs.existsSync(path.join(f.projectDir, 'logos', 'header.svg')));
});

test('OD054 · finalizeBrand mirrors imagery and renders it on the ready page', async t => {
  const brand = { ...VALID_BRAND, imagery: { ...VALID_BRAND.imagery, samples: [
    { file: 'imagery/hero.png', kind: 'hero', caption: 'Homepage hero' },
  ] } };
  const f = fixture({ brand });
  t.after(() => { closeEstudioProjectDb(f.db); fs.rmSync(f.root, { recursive: true, force: true }); });
  fs.mkdirSync(path.join(f.projectDir, 'imagery'));
  fs.writeFileSync(path.join(f.projectDir, 'imagery', 'hero.png'), Buffer.from([1, 2, 3]));
  const result = await finalizeBrand(finalizeOptions(f));
  assert.equal(result.brand.imagery.samples[0].file, 'imagery/hero.png');
  assert.ok(fs.existsSync(path.join(f.brandDir, 'imagery', 'hero.png')));
  assert.ok(fs.existsSync(path.join(f.projectDir, 'imagery', 'hero.png')));
  assert.match(fs.readFileSync(path.join(f.projectDir, 'brand.html'), 'utf8'), /imagery\/hero\.png/);
});

test('OD054 · finalizeBrand adopts on-disk imagery when the agent saved no samples', async t => {
  const f = fixture();
  t.after(() => { closeEstudioProjectDb(f.db); fs.rmSync(f.root, { recursive: true, force: true }); });
  fs.mkdirSync(path.join(f.projectDir, 'imagery'));
  fs.writeFileSync(path.join(f.projectDir, 'imagery', 'hero.png'), Buffer.from([1, 2, 3]));
  const result = await finalizeBrand({ ...finalizeOptions(f), imageryFallback: undefined });
  assert.equal(result.brand.imagery.samples[0].file, 'imagery/hero.png');
  assert.ok(fs.existsSync(path.join(f.brandDir, 'imagery', 'hero.png')));
});

// r48 c23 · POST /preview depois do finalize (adapter de sistemas-od.mjs): o OD passa projectsRoot/projectId ao kit
// (kit-render.ts:166), então as peças do system/ acendem e os tokens aparecem. O adapter perdia esse estado.
test('OD065 · preview da marca pronta re-renderiza o kit com system/ e peças disponíveis', async t => {
  const f = fixture();
  t.after(() => { closeEstudioProjectDb(f.db); fs.rmSync(f.root, { recursive: true, force: true }); });
  await finalizeBrand(finalizeOptions(f));
  const r = await renderBrandPreviewIntoProject({ id: f.id, brandsRoot: f.brandsRoot, projectsRoot: f.projectsRoot });
  assert.equal(r.rendered, true);
  const page = fs.readFileSync(path.join(f.projectDir, 'brand.html'), 'utf8');
  const payload = JSON.parse(page.match(/<script id="od-brand-payload" type="application\/json">(.*?)<\/script>/s)[1]);
  assert.equal(payload.status, 'ready');
  assert.match(JSON.stringify(payload.system), /"colorPrimary":"#/);
  assert.ok(payload.assets.length > 0 && payload.assets.every(a => a.available));
  assert.match(page, /#3366ff/i);
});
