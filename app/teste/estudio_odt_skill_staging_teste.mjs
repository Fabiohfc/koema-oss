import assert from 'node:assert/strict';
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { SKILLS_CWD_ALIAS, stageActiveSkill } from '../servidor/estudio/od/cwd-aliases.mjs';

const roots = new Set();
const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir';

function fresh() {
  const root = mkdtempSync(path.join(tmpdir(), 'od-skill-stage-'));
  roots.add(root);
  return root;
}

function writeSampleSkill(root, folder) {
  const dir = path.join(root, folder);
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  mkdirSync(path.join(dir, 'references'), { recursive: true });
  writeFileSync(path.join(dir, 'SKILL.md'), '# original SKILL\n');
  writeFileSync(path.join(dir, 'assets', 'template.html'), '<html>original</html>');
  writeFileSync(path.join(dir, 'references', 'checklist.md'), '- original');
  return dir;
}

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe('OD205 · stageActiveSkill (cwd-aliases.test.ts)', () => {
  it('exposes the documented alias name so the skill preamble stays in sync', () => {
    assert.equal(SKILLS_CWD_ALIAS, '.od-skills');
  });

  it('stages a per-project copy under <cwd>/.od-skills/<folder>/', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    const sourceDir = writeSampleSkill(path.join(root, 'skills'), 'blog-post');
    mkdirSync(cwd);
    const result = await stageActiveSkill(cwd, 'blog-post', sourceDir);
    assert.equal(result.staged, true);
    assert.equal(result.stagedPath, path.join(cwd, SKILLS_CWD_ALIAS, 'blog-post'));
    assert.match(readFileSync(path.join(result.stagedPath, 'SKILL.md'), 'utf8'), /original SKILL/);
    assert.match(readFileSync(path.join(result.stagedPath, 'assets', 'template.html'), 'utf8'), /original/);
  });

  it('produces a real directory entry, not a symlink (write barrier)', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    const sourceDir = writeSampleSkill(path.join(root, 'skills'), 'blog-post');
    mkdirSync(cwd);
    await stageActiveSkill(cwd, 'blog-post', sourceDir);
    const stagedSkill = path.join(cwd, SKILLS_CWD_ALIAS, 'blog-post');
    assert.equal(lstatSync(stagedSkill).isSymbolicLink(), false);
    assert.equal(lstatSync(stagedSkill).isDirectory(), true);
    assert.equal(lstatSync(path.join(stagedSkill, 'SKILL.md')).isSymbolicLink(), false);
    assert.equal(lstatSync(path.join(stagedSkill, 'SKILL.md')).isFile(), true);
  });

  it('REGRESSION: writes through the staged copy do not mutate the source', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    const sourceDir = writeSampleSkill(path.join(root, 'skills'), 'blog-post');
    mkdirSync(cwd);
    await stageActiveSkill(cwd, 'blog-post', sourceDir);
    const staged = path.join(cwd, SKILLS_CWD_ALIAS, 'blog-post', 'SKILL.md');
    writeFileSync(staged, '# AGENT MUTATED');
    assert.match(readFileSync(path.join(sourceDir, 'SKILL.md'), 'utf8'), /original SKILL/);
    assert.match(readFileSync(staged, 'utf8'), /AGENT MUTATED/);
  });

  it('replaces a previous stage so removed files are not left behind', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    const sourceDir = writeSampleSkill(path.join(root, 'skills'), 'blog-post');
    mkdirSync(cwd);
    await stageActiveSkill(cwd, 'blog-post', sourceDir);
    const stale = path.join(cwd, SKILLS_CWD_ALIAS, 'blog-post', 'stale.md');
    writeFileSync(stale, 'should be wiped on next stage');
    await stageActiveSkill(cwd, 'blog-post', sourceDir);
    assert.throws(() => readFileSync(stale));
  });

  it('follows a symlinked source root via stat() instead of skipping it', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    const realRoot = path.join(root, 'skills-real');
    const linkedRoot = path.join(root, 'skills');
    writeSampleSkill(realRoot, 'blog-post');
    symlinkSync(realRoot, linkedRoot, dirLinkType);
    mkdirSync(cwd);
    const result = await stageActiveSkill(cwd, 'blog-post', path.join(linkedRoot, 'blog-post'));
    assert.equal(result.staged, true);
    assert.match(readFileSync(path.join(result.stagedPath, 'SKILL.md'), 'utf8'), /original SKILL/);
  });

  it('upgrades a legacy symlink left by an earlier daemon to a real directory', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    const sourceDir = writeSampleSkill(path.join(root, 'skills'), 'blog-post');
    mkdirSync(cwd);
    symlinkSync(path.dirname(sourceDir), path.join(cwd, SKILLS_CWD_ALIAS), dirLinkType);
    const messages = [];
    const result = await stageActiveSkill(cwd, 'blog-post', sourceDir, message => messages.push(message));
    assert.equal(result.staged, true);
    assert.equal(lstatSync(path.join(cwd, SKILLS_CWD_ALIAS)).isSymbolicLink(), false);
    assert.equal(messages.some(message => message.includes('replacing legacy symlink')), true);
  });

  it('refuses to stage when the alias root is a regular file', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    const sourceDir = writeSampleSkill(path.join(root, 'skills'), 'blog-post');
    mkdirSync(cwd);
    writeFileSync(path.join(cwd, SKILLS_CWD_ALIAS), 'user-content');
    const messages = [];
    const result = await stageActiveSkill(cwd, 'blog-post', sourceDir, message => messages.push(message));
    assert.equal(result.staged, false);
    assert.match(result.reason, /non-directory/);
    assert.equal(readFileSync(path.join(cwd, SKILLS_CWD_ALIAS), 'utf8'), 'user-content');
    assert.equal(messages.some(message => message.includes('refusing to stage')), true);
  });

  it('skips silently when the source directory does not exist', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    mkdirSync(cwd);
    const result = await stageActiveSkill(cwd, 'blog-post', path.join(root, 'skills', 'missing'));
    assert.equal(result.staged, false);
    assert.match(result.reason, /source missing/);
  });

  it('returns false without throwing when cwd is null', async () => {
    const result = await stageActiveSkill(null, 'blog-post', '/does/not/matter');
    assert.equal(result.staged, false);
    assert.equal(result.reason, 'no project cwd');
  });

  for (const [folder, expectedReason] of [
    ['', 'unsafe folder name'], ['.', 'unsafe folder name'], ['..', 'unsafe folder name'],
    ['../escape', 'unsafe folder name'], ['nested/path', 'unsafe folder name'],
    ['back\\slash', 'unsafe folder name'], ['/abs/path', 'unsafe folder name'],
  ]) {
    it(`rejects unsafe folder name ${JSON.stringify(folder)} to keep the alias root sealed`, async () => {
      const root = fresh();
      const cwd = path.join(root, 'project');
      mkdirSync(cwd);
      const result = await stageActiveSkill(cwd, folder, '/anywhere');
      assert.equal(result.staged, false);
      assert.ok(result.reason.includes(expectedReason));
    });
  }

  it('falls back to a dereferenced stream copy when the native copy fails with EPERM', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    const sourceDir = writeSampleSkill(path.join(root, 'skills'), 'blog-post');
    symlinkSync(path.join(sourceDir, 'assets', 'template.html'), path.join(sourceDir, 'assets', 'linked.html'));
    mkdirSync(cwd);
    const messages = [];
    const eperm = Object.assign(new Error('EPERM: operation not permitted, copyfile'), { code: 'EPERM' });
    const result = await stageActiveSkill(cwd, 'blog-post', sourceDir, message => messages.push(message),
      () => Promise.reject(eperm));
    assert.equal(result.staged, true);
    assert.match(readFileSync(path.join(result.stagedPath, 'SKILL.md'), 'utf8'), /original SKILL/);
    const linked = path.join(result.stagedPath, 'assets', 'linked.html');
    assert.equal(lstatSync(linked).isSymbolicLink(), false);
    assert.equal(lstatSync(linked).isFile(), true);
    assert.match(readFileSync(linked, 'utf8'), /original/);
    assert.equal(messages.some(message => message.includes('stream copy')), true);
  });

  it('preserves the source exec bit through the stream-copy fallback (EPERM path)', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    const sourceDir = writeSampleSkill(path.join(root, 'skills'), 'blog-post');
    const script = path.join(sourceDir, 'scripts', 'run.sh');
    mkdirSync(path.dirname(script));
    writeFileSync(script, '#!/usr/bin/env bash\necho hi\n');
    chmodSync(script, 0o755);
    mkdirSync(cwd);
    const eperm = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    const result = await stageActiveSkill(cwd, 'blog-post', sourceDir, () => {},
      () => Promise.reject(eperm));
    assert.equal(result.staged, true);
    const stagedScript = path.join(result.stagedPath, 'scripts', 'run.sh');
    assert.notEqual(statSync(stagedScript).mode & 0o111, 0);
    assert.equal(statSync(path.join(result.stagedPath, 'SKILL.md')).mode & 0o111, 0);
  });

  it('degrades to the absolute-path fallback on a non-recoverable copy error', async () => {
    const root = fresh();
    const cwd = path.join(root, 'project');
    const sourceDir = writeSampleSkill(path.join(root, 'skills'), 'blog-post');
    mkdirSync(cwd);
    const enospc = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    const messages = [];
    const result = await stageActiveSkill(cwd, 'blog-post', sourceDir, message => messages.push(message),
      () => Promise.reject(enospc));
    assert.equal(result.staged, false);
    assert.match(result.reason, /ENOSPC/);
    assert.equal(existsSync(path.join(cwd, SKILLS_CWD_ALIAS, 'blog-post', 'SKILL.md')), false);
    assert.equal(messages.some(message => message.includes('stream copy')), false);
  });
});
