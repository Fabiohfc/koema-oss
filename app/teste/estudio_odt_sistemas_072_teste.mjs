import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  clearDesignSystemAssetsCacheForTests,
  resolveDesignSystemAssets,
} from '../servidor/estudio/sistemas/assets.mjs';

const roots = new Set();

function fresh() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od072-'));
  roots.add(root);
  return root;
}

function brandDir(root, id) {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeProject(root, id, { tokens, components } = {}) {
  const dir = brandDir(root, id);
  fs.writeFileSync(path.join(dir, 'DESIGN.md'), `# ${id}\n`);
  fs.writeFileSync(path.join(dir, 'tokens.css'), tokens ?? ':root { --bg: #fff; }');
  if (components !== null) {
    fs.writeFileSync(path.join(dir, 'components.html'), components ?? '<button>fixture</button>');
  }
  return dir;
}

after(() => {
  clearDesignSystemAssetsCacheForTests();
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

describe('OD072 · resolveDesignSystemAssets', () => {
  it('keeps a user-prefixed selection on the user-installed package root', async () => {
    clearDesignSystemAssetsCacheForTests();
    const builtIn = fresh();
    const user = fresh();
    writeProject(builtIn, 'default', {
      tokens: ':root { --authority: built-in; }',
      components: '<button class="built-in">Built-in fixture</button>',
    });
    writeProject(user, 'default', {
      tokens: ':root { --authority: user; }',
      components: '<button class="user-installed">User fixture</button>',
    });

    const assets = await resolveDesignSystemAssets('user:default', builtIn, user, {});

    assert.equal(assets.tokensCss, ':root { --authority: user; }');
    assert.equal(assets.fixtureHtml,
      '<button class="user-installed">User fixture</button>');
    clearDesignSystemAssetsCacheForTests();
  });

  it('returns built-in assets when the channel is unset and defaults on', async () => {
    const builtIn = fresh();
    const user = fresh();
    writeProject(builtIn, 'sample', {
      tokens: ':root { --bg: #fff; }',
      components: '<button>btn</button>',
    });

    const assets = await resolveDesignSystemAssets('sample', builtIn, user, {});

    assert.equal(assets.tokensCss, ':root { --bg: #fff; }');
    assert.equal(assets.fixtureHtml, '<button>btn</button>');
    assert.match(assets.componentsManifest, /Buttons and calls to action/);
  });

  it('returns empty assets when OD_DESIGN_TOKEN_CHANNEL is 0', async () => {
    const builtIn = fresh();
    const user = fresh();
    writeProject(builtIn, 'sample');

    const assets = await resolveDesignSystemAssets('sample', builtIn, user, {
      OD_DESIGN_TOKEN_CHANNEL: '0',
    });

    assert.equal(assets.tokensCss, undefined);
    assert.equal(assets.fixtureHtml, undefined);
    assert.equal(assets.componentsManifest, undefined);
  });

  it('supports the legacy explicit opt-in value 1', async () => {
    const builtIn = fresh();
    const user = fresh();
    writeProject(builtIn, 'sample', {
      tokens: ':root { --bg: #fff; }',
      components: '<button>btn</button>',
    });

    const assets = await resolveDesignSystemAssets('sample', builtIn, user, {
      OD_DESIGN_TOKEN_CHANNEL: '1',
    });

    assert.match(assets.tokensCss, /--bg: #fff/);
    assert.match(assets.fixtureHtml, /<button>/);
    assert.match(assets.componentsManifest, /Buttons and calls to action/);
  });

  it('falls back per file to the user-installed root', async () => {
    const builtIn = fresh();
    const user = fresh();
    const builtInDir = brandDir(builtIn, 'split');
    fs.writeFileSync(path.join(builtInDir, 'tokens.css'), ':root { --bg: built-in; }');
    const userDir = brandDir(user, 'split');
    fs.writeFileSync(path.join(userDir, 'components.html'), '<from-user-installed/>');

    const assets = await resolveDesignSystemAssets('split', builtIn, user, {});

    assert.equal(assets.tokensCss, ':root { --bg: built-in; }');
    assert.equal(assets.fixtureHtml, '<from-user-installed/>');
    assert.match(assets.componentsManifest, /components\.manifest schema v1 for split/);
  });

  it('returns built-in assets verbatim when both files exist there', async () => {
    const builtIn = fresh();
    const user = fresh();
    writeProject(builtIn, 'sample', {
      tokens: ':root { --bg: built-in; }',
      components: '<from-built-in/>',
    });
    writeProject(user, 'sample', {
      tokens: ':root { --bg: user-installed; }',
      components: '<from-user-installed/>',
    });

    const assets = await resolveDesignSystemAssets('sample', builtIn, user, {});

    assert.equal(assets.tokensCss, ':root { --bg: built-in; }');
    assert.equal(assets.fixtureHtml, '<from-built-in/>');
    assert.match(assets.componentsManifest, /components\.manifest schema v1 for sample/);
  });

  it('returns undefined asset fields when neither root contains the files', async () => {
    const builtIn = fresh();
    const user = fresh();
    brandDir(builtIn, 'prose-only');

    const assets = await resolveDesignSystemAssets('prose-only', builtIn, user, {});

    assert.equal(assets.tokensCss, undefined);
    assert.equal(assets.fixtureHtml, undefined);
    assert.equal(assets.componentsManifest, undefined);
  });

  it('returns undefined asset fields when the system directory is absent', async () => {
    const builtIn = fresh();
    const user = fresh();

    const assets = await resolveDesignSystemAssets('nonexistent', builtIn, user, {});

    assert.equal(assets.tokensCss, undefined);
    assert.equal(assets.fixtureHtml, undefined);
    assert.equal(assets.componentsManifest, undefined);
  });

  it('refreshes cached assets after token files change', async () => {
    clearDesignSystemAssetsCacheForTests();
    const builtIn = fresh();
    const user = fresh();
    const dir = writeProject(builtIn, 'cached-system', {
      tokens: ':root { --x: 1; }',
      components: '<button>one</button>',
    });

    const first = await resolveDesignSystemAssets('cached-system', builtIn, user);
    assert.equal(first.tokensCss, ':root { --x: 1; }');

    fs.writeFileSync(path.join(dir, 'tokens.css'), ':root { --x: 222222; }');

    const second = await resolveDesignSystemAssets('cached-system', builtIn, user);
    assert.equal(second.tokensCss, ':root { --x: 222222; }');
    clearDesignSystemAssetsCacheForTests();
  });
});
