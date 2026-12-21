import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { syncBrandSystemToUserDesignSystem } from '../servidor/estudio/marca/sync-user-design-system.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od079-'));
  const brandsRoot = path.join(root, 'marcas');
  const systemsRoot = path.join(root, 'sistemas');
  const brandRoot = path.join(brandsRoot, 'acme');
  const systemRoot = path.join(brandRoot, 'system');
  const userRoot = path.join(systemsRoot, 'acme');
  fs.mkdirSync(systemRoot, { recursive: true });
  fs.mkdirSync(userRoot, { recursive: true });
  fs.writeFileSync(path.join(systemRoot, 'kit.html'), '<main>new kit</main>');
  fs.writeFileSync(path.join(brandRoot, 'brand.json'), '{"name":"Acme"}');
  fs.writeFileSync(path.join(brandRoot, 'meta.json'), '{"id":"acme"}');
  fs.mkdirSync(path.join(brandRoot, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(brandRoot, 'assets', 'mark.svg'), '<svg />');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, brandsRoot, systemsRoot, brandRoot, systemRoot, userRoot };
}

test('OD079 · synchronizes DESIGN.md, system, brand.json and optional brand assets', t => {
  const f = fixture(t);
  for (const slot of ['logos', 'fonts', 'imagery', 'prefetch']) {
    const nested = path.join(f.brandRoot, slot, 'nested');
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, `${slot}.txt`), slot);
  }

  syncBrandSystemToUserDesignSystem(
    f.systemsRoot, 'user:acme', f.brandsRoot, 'acme', '# Acme\n',
  );

  assert.equal(fs.readFileSync(path.join(f.userRoot, 'DESIGN.md'), 'utf8'), '# Acme\n');
  assert.equal(fs.readFileSync(path.join(f.userRoot, 'system', 'kit.html'), 'utf8'),
    '<main>new kit</main>');
  assert.equal(fs.readFileSync(path.join(f.userRoot, 'brand.json'), 'utf8'), '{"name":"Acme"}');
  assert.equal(fs.readFileSync(path.join(f.userRoot, 'assets', 'mark.svg'), 'utf8'), '<svg />');
  for (const slot of ['logos', 'fonts', 'imagery', 'prefetch']) {
    assert.equal(fs.readFileSync(path.join(f.userRoot, slot, 'nested', `${slot}.txt`), 'utf8'),
      slot);
  }
  assert.equal(fs.existsSync(path.join(f.userRoot, 'meta.json')), false);
});

test('OD079 · replaces the generated system directory and leaves absent optional slots alone', t => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.userRoot, 'system', 'stale'), { recursive: true });
  fs.writeFileSync(path.join(f.userRoot, 'system', 'stale', 'old.txt'), 'old');
  fs.mkdirSync(path.join(f.userRoot, 'logos'), { recursive: true });
  fs.writeFileSync(path.join(f.userRoot, 'logos', 'user.txt'), 'kept');

  syncBrandSystemToUserDesignSystem(f.systemsRoot, 'user:acme', f.brandsRoot, 'acme', 'Design');

  assert.equal(fs.existsSync(path.join(f.userRoot, 'system', 'stale')), false);
  assert.equal(fs.readFileSync(path.join(f.userRoot, 'logos', 'user.txt'), 'utf8'), 'kept');
});

test('OD079 · rejects design-system ids outside the user namespace or slug contract', t => {
  const f = fixture(t);
  for (const id of ['acme', 'user:../escape', 'user:UPPER']) {
    assert.throws(() => syncBrandSystemToUserDesignSystem(
      f.systemsRoot, id, f.brandsRoot, 'acme', 'Design',
    ), /invalid design system id/);
  }
});

test('OD079 · rejects an invalid brand id before touching the user system', t => {
  const f = fixture(t);
  assert.throws(() => syncBrandSystemToUserDesignSystem(
    f.systemsRoot, 'user:acme', f.brandsRoot, '../escape', 'Design',
  ), /invalid brand id/);
  assert.equal(fs.existsSync(path.join(f.userRoot, 'DESIGN.md')), false);
});

test('OD079 · skips an absent brand.json while still syncing the generated system', t => {
  const f = fixture(t);
  fs.rmSync(path.join(f.brandRoot, 'brand.json'));

  syncBrandSystemToUserDesignSystem(f.systemsRoot, 'user:acme', f.brandsRoot, 'acme', 'Design');

  assert.equal(fs.existsSync(path.join(f.userRoot, 'brand.json')), false);
  assert.equal(fs.existsSync(path.join(f.userRoot, 'system', 'kit.html')), true);
});
