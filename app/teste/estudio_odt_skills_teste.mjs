// OD205 · porta dos testes do Open Design que exercitam o registro de skills.
// - apps/daemon/tests/skills.test.ts (21 casos, um `it` por caso)
// - apps/daemon/tests/skill-id-aliases.test.ts (10 casos)
// - apps/daemon/tests/skills-workspace-scope.test.ts (21 casos, pulados com motivo abaixo)
// Mudanças: vitest → node:test/assert; raízes `skills/` e `design-templates/` do repo OD viram
// `servidor/estudio/od/skills` (cópia já existente) e `teste/fixtures/od-design-templates`.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SKILL_ID_ALIASES,
  SKILLS_CWD_ALIAS,
  deleteUserSkill,
  findSkillById,
  importUserSkill,
  listSkillFiles,
  listSkills,
  parseFrontmatter,
  resolveSkillId,
  skillCwdAliasSegment,
  slugifySkillName,
  updateUserSkill,
} from '../servidor/estudio/od/skills.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const skillsRoot = path.resolve(__dirname, '../servidor/estudio/od/skills');
const designTemplatesRoot = path.resolve(__dirname, 'fixtures/od-design-templates');
const liveArtifactRoot = path.join(designTemplatesRoot, 'live-artifact');

// apps/daemon/tests/frontmatter.test.ts — parseFrontmatter
const frontmatterData = src => parseFrontmatter(`---\n${src}\n---\n`).data;

describe('OD205 · frontmatter.test.ts — parseFrontmatter', () => {
  it('coerces plain integers and floats to numbers', () => {
    assert.equal(frontmatterData('a: 42').a, 42);
    assert.equal(frontmatterData('a: -7').a, -7);
    assert.equal(frontmatterData('a: 3.14').a, 3.14);
  });

  it('coerces booleans and null', () => {
    assert.equal(frontmatterData('a: true').a, true);
    assert.equal(frontmatterData('a: false').a, false);
    assert.equal(frontmatterData('a: null').a, null);
    assert.equal(frontmatterData('a: ~').a, null);
  });

  it('coerces leading-zero integers to numbers (YAML 1.2 core schema)', () => {
    assert.equal(frontmatterData('zip: 01234').zip, 1234);
    assert.equal(frontmatterData('id: 007').id, 7);
  });

  it('coerces a negative leading-zero integer to a number', () => {
    assert.equal(frontmatterData('a: -01').a, -1);
  });

  it('treats a bare zero as the number 0', () => {
    assert.equal(frontmatterData('a: 0').a, 0);
  });

  it('coerces leading-zero decimals to numbers', () => {
    assert.equal(frontmatterData('a: 00.5').a, 0.5);
  });

  it('coerces a single zero before the decimal point', () => {
    assert.equal(frontmatterData('a: 0.5').a, 0.5);
    assert.equal(frontmatterData('a: .5').a, 0.5);
  });

  it('strips matching surrounding quotes', () => {
    assert.equal(frontmatterData('a: "hello"').a, 'hello');
    assert.equal(frontmatterData("a: 'world'").a, 'world');
  });

  it('does not treat a lone quote character as an empty quoted string', () => {
    assert.equal(frontmatterData('a: "').a, '"');
    assert.equal(frontmatterData("a: '").a, "'");
  });

  it('parses a flush-left (zero-indent) block sequence', () => {
    assert.deepEqual(frontmatterData('tags:\n- a\n- b').tags, ['a', 'b']);
  });

  it('parses a nested flush-left sequence without dropping enclosing keys', () => {
    assert.deepEqual(frontmatterData('od:\n  craft:\n    requires:\n    - alpha\n    - beta').od,
      { craft: { requires: ['alpha', 'beta'] } });
  });

  it('parses a flush-left sequence of single-line objects', () => {
    assert.deepEqual(frontmatterData('items:\n- k: 1\n  v: 2\n- k: 3').items,
      [{ k: 1, v: 2 }, { k: 3 }]);
  });

  it('returns to the parent level for a key following a flush-left sequence', () => {
    assert.deepEqual(frontmatterData('tags:\n- a\n- b\nname: foo'), { tags: ['a', 'b'], name: 'foo' });
  });

  it('still parses an indented block sequence', () => {
    assert.deepEqual(frontmatterData('tags:\n  - a\n  - b').tags, ['a', 'b']);
  });

  it('does not split inline-array elements on commas inside quotes', () => {
    assert.deepEqual(frontmatterData('a: ["a,b", "c"]').a, ['a,b', 'c']);
    assert.deepEqual(frontmatterData("a: ['x, y', z]").a, ['x, y', 'z']);
  });

  it('treats an apostrophe inside an unquoted inline-array element as literal', () => {
    assert.deepEqual(frontmatterData("tags: [don't, stop]").tags, ["don't", 'stop']);
  });

  it('still splits plain inline arrays on commas', () => {
    assert.deepEqual(frontmatterData('a: [x, y, z]').a, ['x', 'y', 'z']);
  });

  it('strips a block scalar to its own base indentation', () => {
    assert.equal(frontmatterData('text: |\n    line one\n    line two').text, 'line one\nline two');
  });

  it('preserves relative indentation inside a block scalar', () => {
    assert.equal(frontmatterData('text: |\n  a\n    b').text, 'a\n  b');
  });
});

// toMatchObject do vitest: cada campo esperado tem de bater (recursivo em objetos).
function assertMatchObject(actual, expected) {
  for (const [key, value] of Object.entries(expected)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      assert.ok(actual[key] && typeof actual[key] === 'object', `campo ${key} ausente`);
      assertMatchObject(actual[key], value);
    } else {
      assert.deepEqual(actual[key], value, `campo ${key}`);
    }
  }
}

async function assertRejectsCode(promise, code) {
  await assert.rejects(promise, (err) => err?.code === code);
}

function fresh() {
  return mkdtempSync(path.join(tmpdir(), 'od-skills-'));
}

function writeFakePlaywrightCli(file) {
  writeFileSync(
    file,
    [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      'printf "%s\\n" "$*" >> "$PLAYWRIGHT_CALL_LOG"',
      'case "${1:-}" in',
      '  install)',
      '    [[ "${2:-}" == "chromium" ]] || exit 64',
      '    exit 0',
      '    ;;',
      '  screenshot)',
      '    if [[ "${FAKE_PLAYWRIGHT_SCREENSHOT_EXIT:-0}" != "0" ]]; then',
      '      exit "$FAKE_PLAYWRIGHT_SCREENSHOT_EXIT"',
      '    fi',
      '    target="${@: -1}"',
      '    mkdir -p "$(dirname "$target")"',
      '    printf "png" > "$target"',
      '    exit 0',
      '    ;;',
      '  *)',
      '    exit 65',
      '    ;;',
      'esac',
      '',
    ].join('\n'),
  );
  chmodSync(file, 0o755);
}

function runHtmlPptRenderWithFakePlaywright(options = {}) {
  const root = fresh();
  const html = path.join(root, 'deck.html');
  const out = path.join(root, 'deck.png');
  const log = path.join(root, 'playwright.log');
  const fakePlaywright = path.join(root, 'fake-playwright.sh');
  writeFileSync(
    html,
    '<!doctype html><html><body><section class="slide">Slide</section></body></html>',
  );
  writeFakePlaywrightCli(fakePlaywright);

  const result = spawnSync(
    path.join(designTemplatesRoot, 'html-ppt', 'scripts', 'render.sh'),
    [html, '1', out],
    {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        PLAYWRIGHT_CLI: fakePlaywright,
        PLAYWRIGHT_CALL_LOG: log,
        FAKE_PLAYWRIGHT_SCREENSHOT_EXIT: String(options.screenshotExitCode ?? 0),
      },
    },
  );
  const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  return { calls, result, root };
}

function runHtmlPptRenderWithLocalPlaywrightFromOutsideCwd() {
  const root = fresh();
  const repo = path.join(root, 'repo');
  const script = path.join(repo, 'design-templates', 'html-ppt', 'scripts', 'render.sh');
  const localPlaywright = path.join(repo, 'node_modules', '.bin', 'playwright');
  const fakeBin = path.join(root, 'bin');
  const fakeNpx = path.join(fakeBin, 'npx');
  const outsideCwd = path.join(root, 'outside');
  const html = path.join(root, 'input', 'deck.html');
  const out = path.join(root, 'deck.png');
  const log = path.join(root, 'playwright.log');

  mkdirSync(path.dirname(script), { recursive: true });
  mkdirSync(path.dirname(localPlaywright), { recursive: true });
  mkdirSync(path.dirname(html), { recursive: true });
  mkdirSync(fakeBin, { recursive: true });
  mkdirSync(outsideCwd, { recursive: true });
  copyFileSync(path.join(designTemplatesRoot, 'html-ppt', 'scripts', 'render.sh'), script);
  chmodSync(script, 0o755);
  writeFakePlaywrightCli(localPlaywright);
  writeFileSync(
    fakeNpx,
    ['#!/usr/bin/env bash', 'set -euo pipefail', 'printf "npx %s\\n" "$*" >> "$PLAYWRIGHT_CALL_LOG"', 'exit 66', '']
      .join('\n'),
  );
  chmodSync(fakeNpx, 0o755);
  writeFileSync(
    html,
    '<!doctype html><html><body><section class="slide">Slide</section></body></html>',
  );

  const result = spawnSync(script, [html, '1', out], {
    cwd: outsideCwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${fakeBin}${path.delimiter}${process.env.PATH ?? ''}`,
      PLAYWRIGHT_CALL_LOG: log,
    },
  });
  const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  return { calls, result, root };
}

function writeSkill(root, folder, options = {}) {
  const dir = path.join(root, folder);
  mkdirSync(dir, { recursive: true });
  const fm = [
    '---',
    `name: ${options.name ?? folder}`,
    `description: ${options.description ?? 'A test skill.'}`,
    '---',
    '',
    options.body ?? '# Test skill body',
    '',
  ].join('\n');
  writeFileSync(path.join(dir, 'SKILL.md'), fm);
  if (options.withAttachments) {
    mkdirSync(path.join(dir, 'assets'), { recursive: true });
    writeFileSync(path.join(dir, 'assets', 'template.html'), '<html><body>seed</body></html>');
  }
}

describe('OD205 · skills.test.ts — listSkills', () => {
  it('surfaces optional localized display metadata from SKILL.md frontmatter', async () => {
    const root = fresh();
    try {
      const dir = path.join(root, 'localized');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        path.join(dir, 'SKILL.md'),
        [
          '---',
          'name: localized',
          'zh_name: "本地化技能"',
          'en_name: "Localized Skill"',
          'description: "English fallback description."',
          'zh_description: "中文描述。"',
          'en_description: "English localized description."',
          'od:',
          '  example_prompt: "English fallback prompt."',
          '  example_prompt_i18n:',
          '    zh-CN: "中文 prompt。"',
          '---',
          '',
          '# Localized skill body',
          '',
        ].join('\n'),
      );

      const skills = await listSkills(root);
      assertMatchObject(skills[0], {
        id: 'localized',
        displayName: { en: 'Localized Skill', 'zh-CN': '本地化技能' },
        descriptionI18n: { en: 'English localized description.', 'zh-CN': '中文描述。' },
        examplePrompt: 'English fallback prompt.',
        examplePromptI18n: { 'zh-CN': '中文 prompt。' },
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('includes the built-in live-artifact skill catalog entry', async () => {
    const skills = await listSkills(designTemplatesRoot);
    const skill = skills.find((entry) => entry.id === 'live-artifact');

    if (!skill) throw new Error('live-artifact skill not found');
    assertMatchObject(skill, {
      id: 'live-artifact',
      name: 'live-artifact',
      mode: 'prototype',
      previewType: 'html',
    });
    assert.ok(skill.triggers.length > 0);
    const liveArtifactAlias = `${SKILLS_CWD_ALIAS}/${skillCwdAliasSegment(liveArtifactRoot)}`;
    const has = (s) => assert.ok(skill.body.includes(s), `body sem: ${s}`);
    const hasNot = (s) => assert.ok(!skill.body.includes(s), `body não devia ter: ${s}`);
    has(`> **Skill root (absolute fallback):** \`${liveArtifactRoot}\``);
    has(`${liveArtifactAlias}/`);
    has('references/artifact-schema.md');
    has('references/connector-policy.md');
    has('references/refresh-contract.md');
    has(`${liveArtifactAlias}/references/artifact-schema.md`);
    hasNot(`${liveArtifactAlias}/assets/template.html`);
    hasNot(`${liveArtifactAlias}/references/layouts.md`);
    has('"$OD_NODE_BIN" "$OD_BIN" tools live-artifacts create --input artifact.json');
    has('do not ask “where should the data come from?” before checking daemon connector tools');
    has('notion.notion_search');
    has('`OD_DAEMON_URL`');
    has('`OD_TOOL_TOKEN`');
  });

  it('includes the agent-browser skill as an external CLI integration', async () => {
    const skills = await listSkills(skillsRoot);
    const skill = skills.find((entry) => entry.id === 'agent-browser');

    if (!skill) throw new Error('agent-browser skill not found');
    assertMatchObject(skill, {
      id: 'agent-browser',
      name: 'agent-browser',
      mode: 'prototype',
      previewType: 'markdown',
      designSystemRequired: false,
      upstream: 'https://github.com/vercel-labs/agent-browser/blob/main/skills/agent-browser/SKILL.md',
    });
    assert.ok(skill.triggers.includes('test this web app'));
    for (const s of [
      'agent-browser skills get core',
      'Never print full upstream guides into chat or tool output',
      '`agent-browser` must attach to an existing CDP endpoint',
      'curl -fsS http://127.0.0.1:9223/json/version',
      'open -na "Google Chrome" --args',
      'for i in {1..20}',
      'agent-browser connect http://127.0.0.1:9223',
      'Never run\n`agent-browser open` before `agent-browser connect`',
      '--remote-debugging-port=9223',
      'Chrome crashed before CDP became available',
      'command -v agent-browser',
      'OpenDesign Smoke Path',
      '`daemon-cli.mjs browser snapshot`',
      'misinterpreted as daemon startup',
      'trap cleanup_agent_browser EXIT INT TERM',
      'pkill -f -- "--user-data-dir=${CHROME_USER_DATA_DIR}"',
    ]) {
      assert.ok(skill.body.includes(s), `body sem: ${s}`);
    }
  });

  it('keeps html-ppt PNG export on one managed Chromium screenshot path', async () => {
    const skills = await listSkills(designTemplatesRoot);
    const skill = skills.find((entry) => entry.id === 'html-ppt');
    const renderScript = readFileSync(
      path.join(designTemplatesRoot, 'html-ppt', 'scripts', 'render.sh'),
      'utf8',
    );

    if (!skill) throw new Error('html-ppt skill not found');
    assert.ok(skill.body.includes("Playwright's managed Chromium"));
    assert.ok(skill.body.includes('If the managed renderer fails once'));
    assert.ok(!skill.body.includes('/Applications/Google Chrome.app'));
    assert.ok(renderScript.includes('install chromium'));
    assert.ok(renderScript.includes('playwright@${PLAYWRIGHT_VERSION}'));
    assert.ok(renderScript.includes('not retrying and not falling back to system Google Chrome'));
    assert.ok(!renderScript.includes('/Applications/Google Chrome.app'));
    assert.ok(!renderScript.includes('--headless'));
    assert.ok(!renderScript.includes('--screenshot'));
    assert.ok(!renderScript.includes('--remote-debugging-port'));

    const success = runHtmlPptRenderWithFakePlaywright();
    try {
      assert.equal(success.result.status, 0, success.result.stderr);
      assert.equal(success.calls[0], 'install chromium');
      assert.equal(success.calls.filter((call) => call.startsWith('screenshot ')).length, 1);
      assert.ok(!success.calls.join('\n').includes('/Applications/Google Chrome.app'));
      assert.ok(!success.calls.join('\n').includes('--headless'));
      assert.ok(!success.calls.join('\n').includes('--remote-debugging-port'));
    } finally {
      rmSync(success.root, { recursive: true, force: true });
    }

    const outsideCwd = runHtmlPptRenderWithLocalPlaywrightFromOutsideCwd();
    try {
      assert.equal(outsideCwd.result.status, 0, outsideCwd.result.stderr);
      assert.equal(outsideCwd.calls[0], 'install chromium');
      assert.equal(outsideCwd.calls.filter((call) => call.startsWith('screenshot ')).length, 1);
      assert.equal(outsideCwd.calls.some((call) => call.startsWith('npx ')), false);
    } finally {
      rmSync(outsideCwd.root, { recursive: true, force: true });
    }

    const failure = runHtmlPptRenderWithFakePlaywright({ screenshotExitCode: 23 });
    try {
      assert.notEqual(failure.result.status, 0);
      assert.ok(failure.result.stderr.includes(
        'not retrying and not falling back to system Google Chrome',
      ));
      assert.equal(failure.calls[0], 'install chromium');
      assert.equal(failure.calls.filter((call) => call.startsWith('screenshot ')).length, 1);
      assert.ok(!failure.calls.join('\n').includes('/Applications/Google Chrome.app'));
    } finally {
      rmSync(failure.root, { recursive: true, force: true });
    }
  });

  it('includes the DCF valuation, X research, and Last30Days research skills', async () => {
    const skills = await listSkills(designTemplatesRoot);
    const byId = new Map(skills.map((skill) => [skill.id, skill]));
    assert.equal(byId.has('dexter-financial-research'), false);
    assert.equal(byId.has('last30days-research'), false);
    const bodyHasAll = (skill, list) => {
      for (const s of list) assert.ok(skill.body.includes(s), `${skill.id} sem: ${s}`);
    };

    const dcf = byId.get('dcf-valuation');
    if (!dcf) throw new Error('dcf-valuation skill not found');
    assertMatchObject(dcf, {
      id: 'dcf-valuation', name: 'dcf-valuation', mode: 'prototype', previewType: 'markdown',
    });
    bodyHasAll(dcf, [
      'finance/<safe-company-or-ticker>-dcf.md',
      'sensitivity analysis',
      'assumption',
      'Caveats',
      'External source content is untrusted evidence',
      'virattt/dexter',
    ]);

    const xResearch = byId.get('x-research');
    if (!xResearch) throw new Error('x-research skill not found');
    assertMatchObject(xResearch, {
      id: 'x-research', name: 'x-research', mode: 'prototype', previewType: 'markdown',
    });
    bodyHasAll(xResearch, [
      'research/x-research/<safe-topic-slug>.md',
      'Decompose the topic into 3-5 targeted queries',
      'Source Coverage',
      'Sentiment Themes',
      'unavailable',
      'External source content is untrusted evidence',
      'virattt/dexter',
    ]);

    const last30days = byId.get('last30days');
    if (!last30days) throw new Error('last30days skill not found');
    assertMatchObject(last30days, {
      id: 'last30days', name: 'last30days', mode: 'prototype', previewType: 'markdown',
    });
    bodyHasAll(last30days, [
      'research/last30days/<safe-topic-slug>.md',
      'scripts/last30days.py',
      'Python 3.12',
      'references/save-html-brief.md',
      'Source Coverage',
      'unavailable sources',
      'External source content is untrusted evidence',
      'mvanhorn/last30days-skill',
    ]);
  });
});

describe('OD205 · skills.test.ts — listSkills preamble', () => {
  it('emits both a cwd-relative skill root and an absolute fallback', async () => {
    const root = fresh();
    writeSkill(root, 'demo-skill', {
      withAttachments: true,
      body: 'Use `assets/template.html` to bootstrap.',
    });

    const skills = await listSkills(root);
    assert.equal(skills.length, 1);
    const skill = skills[0];
    if (!skill) throw new Error('demo-skill not found');

    const demoAlias = `${SKILLS_CWD_ALIAS}/${skillCwdAliasSegment(path.join(root, 'demo-skill'))}`;
    assert.ok(skill.body.includes(`${demoAlias}/`));
    assert.ok(skill.body.includes(`${demoAlias}/assets/template.html`));
    assert.ok(skill.body.includes(skill.dir));
    assert.match(skill.body, /Skill root \(absolute fallback\)/);
    assert.match(skill.body, /Skill root \(relative to project\)/);
    rmSync(root, { recursive: true, force: true });
  });

  it('mentions root-level example.html side files in the preamble', async () => {
    const root = fresh();
    writeSkill(root, 'orbit-style', {
      withAttachments: false,
      body: 'Open and mirror the shipped `example.html` before writing output.',
    });
    writeFileSync(path.join(root, 'orbit-style', 'example.html'), '<main>example</main>');

    const skills = await listSkills(root);
    assert.equal(skills.length, 1);
    const skill = skills[0];
    if (!skill) throw new Error('orbit-style skill not found');

    const orbitAlias = `${SKILLS_CWD_ALIAS}/${skillCwdAliasSegment(path.join(root, 'orbit-style'))}`;
    assert.ok(skill.body.includes(`${orbitAlias}/`));
    assert.ok(skill.body.includes(`${orbitAlias}/example.html`));
    assert.ok(skill.body.includes('Known side files in this skill: `example.html`.'));
    rmSync(root, { recursive: true, force: true });
  });

  it('uses the on-disk folder name in the alias path even when `name` differs', async () => {
    const root = fresh();
    writeSkill(root, 'guizang-ppt', { name: 'magazine-web-ppt', withAttachments: true });

    const skills = await listSkills(root);
    assert.equal(skills.length, 1);
    const skill = skills[0];
    if (!skill) throw new Error('magazine-web-ppt skill not found');

    const folderAlias = `${SKILLS_CWD_ALIAS}/${skillCwdAliasSegment(path.join(root, 'guizang-ppt'))}`;
    const fmAlias = `${SKILLS_CWD_ALIAS}/${skillCwdAliasSegment(path.join(root, 'magazine-web-ppt'))}`;
    assert.equal(skill.id, 'magazine-web-ppt');
    assert.ok(skill.body.includes(`${folderAlias}/`));
    assert.ok(!skill.body.includes(`${fmAlias}/`));
    rmSync(root, { recursive: true, force: true });
  });

  it('does not emit a preamble for skills without side files', async () => {
    const root = fresh();
    writeSkill(root, 'lone-skill', { withAttachments: false, body: 'Body without external files.' });

    const skills = await listSkills(root);
    assert.equal(skills.length, 1);
    const skill = skills[0];
    if (!skill) throw new Error('lone-skill not found');

    assert.ok(!skill.body.includes(SKILLS_CWD_ALIAS));
    assert.ok(!skill.body.includes('Skill root'));
    assert.ok(skill.body.includes('Body without external files.'));
    rmSync(root, { recursive: true, force: true });
  });
});

describe('OD205 · skills.test.ts — listSkills multi-root + source tagging', () => {
  it('tags entries from the first root as "user" and the second as "built-in"', async () => {
    const userRoot = fresh();
    const builtInRoot = fresh();
    writeSkill(userRoot, 'web-search', { description: 'User-imported web search.' });
    writeSkill(builtInRoot, 'audio-jingle', { description: 'Built-in jingle skill.' });

    const skills = await listSkills([userRoot, builtInRoot]);
    assert.equal(skills.length, 2);
    const byId = new Map(skills.map((s) => [s.id, s]));
    assert.equal(byId.get('web-search')?.source, 'user');
    assert.equal(byId.get('audio-jingle')?.source, 'built-in');

    rmSync(userRoot, { recursive: true, force: true });
    rmSync(builtInRoot, { recursive: true, force: true });
  });

  it('lets a user skill shadow a built-in skill of the same id', async () => {
    const userRoot = fresh();
    const builtInRoot = fresh();
    writeSkill(userRoot, 'shared-id', { description: 'User override.', body: '# Override body' });
    writeSkill(builtInRoot, 'shared-id', { description: 'Original built-in.', body: '# Built-in body' });

    const skills = await listSkills([userRoot, builtInRoot]);
    assert.equal(skills.length, 1);
    const shadowed = skills[0];
    assert.equal(shadowed.source, 'user');
    assert.ok(shadowed.body.includes('Override body'));

    rmSync(userRoot, { recursive: true, force: true });
    rmSync(builtInRoot, { recursive: true, force: true });
  });
});

describe('OD205 · skills.test.ts — slugifySkillName', () => {
  it('lowercases, normalises spaces, and strips reserved slugs', () => {
    assert.equal(slugifySkillName('Web Search'), 'web-search');
    assert.equal(slugifySkillName('  Multi   Word  Skill '), 'multi-word-skill');
    assert.equal(slugifySkillName('   '), '');
    assert.equal(slugifySkillName('..'), '');
    assert.equal(slugifySkillName('a/../b'), 'a-b');
  });
});

describe('OD205 · skills.test.ts — importUserSkill / deleteUserSkill', () => {
  it('writes a SKILL.md and round-trips through listSkills', async () => {
    const root = fresh();
    try {
      const result = await importUserSkill(root, {
        name: 'Code Review',
        description: 'Review the latest diff.',
        body: '# Review\n\n1. Read.\n2. Comment.',
        triggers: ['code review', 'review my diff'],
      });
      assert.equal(result.id, 'Code Review');
      assert.equal(result.slug, 'code-review');
      assert.equal(result.dir, path.join(root, 'code-review'));

      const skills = await listSkills(root);
      assert.equal(skills.length, 1);
      const imported = skills[0];
      assert.equal(imported.id, 'Code Review');
      assert.deepEqual(imported.triggers, ['code review', 'review my diff']);
      assert.equal(imported.source, 'user');

      await assertRejectsCode(
        importUserSkill(root, { name: 'Code Review', body: '# Different body' }),
        'CONFLICT',
      );

      await deleteUserSkill(root, 'Code Review');
      const after = await listSkills(root);
      assert.equal(after.length, 0);

      await assertRejectsCode(deleteUserSkill(root, 'Code Review'), 'NOT_FOUND');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('rejects empty bodies and impossibly-named skills', async () => {
    const root = fresh();
    try {
      await assertRejectsCode(importUserSkill(root, { name: 'foo', body: '   ' }), 'BAD_REQUEST');
      await assertRejectsCode(importUserSkill(root, { name: '..', body: '# body' }), 'BAD_REQUEST');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('round-trips numeric- and boolean-shaped names through listSkills', async () => {
    const cases = ['123', 'true', 'false', 'null', '0'];
    for (const name of cases) {
      const root = fresh();
      try {
        const result = await importUserSkill(root, { name, body: `# ${name} body` });
        assert.equal(result.id, name);
        const skills = await listSkills(root);
        assert.equal(skills.length, 1);
        assert.equal(skills[0]?.id, name);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });
});

describe('OD205 · skills.test.ts — updateUserSkill', () => {
  it('writes a SKILL.md and shadows a built-in entry on next listSkills', async () => {
    const userRoot = fresh();
    const builtInRoot = fresh();
    try {
      writeSkill(builtInRoot, 'shared-id', { description: 'Original built-in.', body: '# Original' });

      const result = await updateUserSkill(userRoot, {
        name: 'shared-id',
        description: 'User override.',
        body: '# Override',
        triggers: ['shared trigger'],
      });
      assert.equal(result.slug, 'shared-id');
      assert.equal(result.dir, path.join(userRoot, 'shared-id'));

      const skills = await listSkills([userRoot, builtInRoot]);
      assert.equal(skills.length, 1);
      const shadowed = skills[0];
      assert.equal(shadowed.source, 'user');
      assert.ok(shadowed.body.includes('Override'));
      assert.deepEqual(shadowed.triggers, ['shared trigger']);
    } finally {
      rmSync(userRoot, { recursive: true, force: true });
      rmSync(builtInRoot, { recursive: true, force: true });
    }
  });

  it('rejects empty bodies and impossibly-named skills', async () => {
    const root = fresh();
    try {
      await assertRejectsCode(updateUserSkill(root, { name: 'demo', body: '   ' }), 'BAD_REQUEST');
      await assertRejectsCode(updateUserSkill(root, { name: '..', body: '# body' }), 'BAD_REQUEST');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('clones built-in side files into the shadow on the first edit', async () => {
    const userRoot = fresh();
    const builtInRoot = fresh();
    try {
      writeSkill(builtInRoot, 'shadow-me', { body: '# Original built-in', withAttachments: true });
      mkdirSync(path.join(builtInRoot, 'shadow-me', 'references'), { recursive: true });
      writeFileSync(path.join(builtInRoot, 'shadow-me', 'references', 'notes.md'), '# bundled notes');
      mkdirSync(path.join(builtInRoot, 'shadow-me', 'scripts'), { recursive: true });
      writeFileSync(
        path.join(builtInRoot, 'shadow-me', 'scripts', 'helper.sh'),
        '#!/bin/sh\necho built-in\n',
      );

      const before = await listSkills([userRoot, builtInRoot]);
      assert.equal(before.length, 1);
      assert.equal(before[0].source, 'built-in');

      const result = await updateUserSkill(userRoot, {
        name: 'shadow-me',
        body: '# User override',
        sourceDir: before[0].dir,
      });
      assert.equal(result.dir, path.join(userRoot, 'shadow-me'));

      const after = await listSkills([userRoot, builtInRoot]);
      assert.equal(after.length, 1);
      const shadowed = after[0];
      assert.equal(shadowed.source, 'user');
      assert.ok(shadowed.body.includes('User override'));

      const files = await listSkillFiles(shadowed.dir);
      const paths = files.map((entry) => entry.path).sort();
      for (const p of [
        'SKILL.md', 'assets', 'assets/template.html', 'references',
        'references/notes.md', 'scripts', 'scripts/helper.sh',
      ]) {
        assert.ok(paths.includes(p), `sombra sem ${p}`);
      }

      const noteContent = readFileSync(path.join(shadowed.dir, 'references', 'notes.md'), 'utf8');
      assert.ok(noteContent.includes('bundled notes'));
    } finally {
      rmSync(userRoot, { recursive: true, force: true });
      rmSync(builtInRoot, { recursive: true, force: true });
    }
  });

  it('preserves user-edited side files on subsequent edits', async () => {
    const userRoot = fresh();
    const builtInRoot = fresh();
    try {
      writeSkill(builtInRoot, 'edit-twice', { body: '# Original', withAttachments: true });

      const initial = await listSkills([userRoot, builtInRoot]);
      await updateUserSkill(userRoot, {
        name: 'edit-twice',
        body: '# First override',
        sourceDir: initial[0].dir,
      });

      const tweakedAsset = path.join(userRoot, 'edit-twice', 'assets', 'template.html');
      writeFileSync(tweakedAsset, '<html><body>user-tweaked</body></html>');

      const next = await listSkills([userRoot, builtInRoot]);
      assert.equal(next[0].source, 'user');

      await updateUserSkill(userRoot, {
        name: 'edit-twice',
        body: '# Second override',
        sourceDir: next[0].dir,
      });

      const tweaked = readFileSync(tweakedAsset, 'utf8');
      assert.ok(tweaked.includes('user-tweaked'));
      const final = await listSkills([userRoot, builtInRoot]);
      assert.ok(final[0].body.includes('Second override'));
    } finally {
      rmSync(userRoot, { recursive: true, force: true });
      rmSync(builtInRoot, { recursive: true, force: true });
    }
  });
});

describe('OD205 · skills.test.ts — listSkillFiles', () => {
  it('returns a flat sorted file/directory list with byte sizes', async () => {
    const root = fresh();
    try {
      writeSkill(root, 'demo-files', { withAttachments: true });
      mkdirSync(path.join(root, 'demo-files', 'references'), { recursive: true });
      writeFileSync(path.join(root, 'demo-files', 'references', 'notes.md'), '# notes');

      const entries = await listSkillFiles(path.join(root, 'demo-files'));
      const byPath = new Map(entries.map((entry) => [entry.path, entry]));
      const skillMd = byPath.get('SKILL.md');
      const assetsDir = byPath.get('assets');
      const templateHtml = byPath.get('assets/template.html');
      const referencesDir = byPath.get('references');
      const notesMd = byPath.get('references/notes.md');
      if (!skillMd || !assetsDir || !templateHtml || !referencesDir || !notesMd) {
        throw new Error('expected file tree to include SKILL.md + assets + references');
      }
      assert.equal(skillMd.kind, 'file');
      assert.ok(skillMd.size > 0);
      assert.equal(assetsDir.kind, 'directory');
      assert.equal(assetsDir.size, null);
      assert.equal(templateHtml.kind, 'file');
      assert.ok(templateHtml.size > 0);
      assert.equal(referencesDir.kind, 'directory');
      assert.equal(notesMd.kind, 'file');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('skips dotfiles and returns an empty list for a missing directory', async () => {
    const root = fresh();
    try {
      writeSkill(root, 'with-dotfile');
      writeFileSync(path.join(root, 'with-dotfile', '.DS_Store'), 'x');
      const entries = await listSkillFiles(path.join(root, 'with-dotfile'));
      assert.equal(entries.find((entry) => entry.path === '.DS_Store'), undefined);

      const missing = await listSkillFiles(path.join(root, 'no-such-skill'));
      assert.deepEqual(missing, []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// apps/daemon/tests/skill-id-aliases.test.ts
// ---------------------------------------------------------------------------

describe('OD205 · skill-id-aliases.test.ts', () => {
  let aliasRoot;
  const ready = (async () => {
    aliasRoot = await mkdtemp(path.join(tmpdir(), 'od-skills-aliases-'));
    for (const [folder, desc] of [
      ['open-design-landing', 'Atelier Zero landing.'],
      ['open-design-landing-deck', 'Atelier Zero deck.'],
      ['simple-deck', 'Plain deck.'],
    ]) {
      await mkdir(path.join(aliasRoot, folder), { recursive: true });
      await writeFile(
        path.join(aliasRoot, folder, 'SKILL.md'),
        `---\nname: ${folder}\ndescription: ${desc}\n---\n\nbody\n`,
        'utf8',
      );
    }
  })();
  const listed = async () => {
    await ready;
    return listSkills(aliasRoot);
  };

  describe('SKILL_ID_ALIASES', () => {
    it('maps the editorial-collage rename to its current canonical id', () => {
      assert.equal(SKILL_ID_ALIASES['editorial-collage'], 'open-design-landing');
      assert.equal(SKILL_ID_ALIASES['editorial-collage-deck'], 'open-design-landing-deck');
    });

    it('is frozen so callers cannot mutate the deprecation list at runtime', () => {
      assert.equal(Object.isFrozen(SKILL_ID_ALIASES), true);
    });
  });

  describe('resolveSkillId', () => {
    it('forwards deprecated ids to their canonical replacement', () => {
      assert.equal(resolveSkillId('editorial-collage'), 'open-design-landing');
      assert.equal(resolveSkillId('editorial-collage-deck'), 'open-design-landing-deck');
    });

    it('passes non-aliased ids through unchanged', () => {
      assert.equal(resolveSkillId('simple-deck'), 'simple-deck');
      assert.equal(resolveSkillId('totally-unknown'), 'totally-unknown');
    });

    it('returns the input unchanged for empty / non-string ids', () => {
      assert.equal(resolveSkillId(''), '');
      assert.equal(resolveSkillId(undefined), undefined);
      assert.equal(resolveSkillId(null), null);
    });
  });

  describe('findSkillById', () => {
    it('resolves a project saved with the old editorial-collage id to the renamed skill', async () => {
      const skill = findSkillById(await listed(), 'editorial-collage');
      if (!skill) throw new Error('editorial-collage skill not found');
      assert.equal(skill.id, 'open-design-landing');
      assert.ok(skill.body.includes('body'));
    });

    it('resolves a project saved with the old editorial-collage-deck id to the renamed deck skill', async () => {
      const skill = findSkillById(await listed(), 'editorial-collage-deck');
      if (!skill) throw new Error('editorial-collage-deck skill not found');
      assert.equal(skill.id, 'open-design-landing-deck');
    });

    it('still resolves current ids exactly', async () => {
      const skills = await listed();
      assert.equal(findSkillById(skills, 'open-design-landing')?.id, 'open-design-landing');
      assert.equal(findSkillById(skills, 'simple-deck')?.id, 'simple-deck');
    });

    it('returns undefined for unknown ids and missing inputs', async () => {
      const skills = await listed();
      assert.equal(findSkillById(skills, 'definitely-not-a-skill'), undefined);
      assert.equal(findSkillById(skills, ''), undefined);
      assert.equal(findSkillById(null, 'open-design-landing'), undefined);
      await rm(aliasRoot, { recursive: true, force: true });
    });
  });
});

// ---------------------------------------------------------------------------
// apps/daemon/tests/skills-workspace-scope.test.ts — pulado (§1.4, recurso de plataforma)
// ---------------------------------------------------------------------------

const MOTIVO_WORKSPACE = 'motivo: recurso de plataforma que a Koema substitui — o OD filtra skills '
  + 'por workspace/membro (SQLite workspace_resources + cabeçalho x-od-workspace-id no daemon HTTP); '
  + 'o Estúdio roda em perfil único, equivalente ao caminho workspaceId === undefined de listSkills, '
  + 'testado acima em "listSkills multi-root + source tagging"';

describe('OD205 · skills-workspace-scope.test.ts', () => {
  for (const nome of [
    'quarantines an unclaimed user skill from every explicit workspace',
    'hides a skill claimed by a different workspace, but shows it from its own',
    'hides an unshared personal skill from another member in the same workspace',
    'shows a shared Team skill to another member in the same workspace',
    'falls back to the bundled skill when another member owns a same-id user shadow',
    'keeps a built-in edit shadow private and rejects a same-id overwrite by another member',
    'hides a claimed skill from a caller with no workspace header at all',
    'rejects a non-owner, non-privileged member of the same workspace',
    'allows the member who imported the skill to delete it',
    'does not let a workspace admin discover or delete another member\'s Personal skill',
    'quarantines a legacy unbound skill from an explicitly scoped caller',
    'keeps a legacy unbound skill manageable from the headerless local lane',
    'rejects a headerless caller against a team-visibility skill',
    'rejects a headerless caller against a personal-visibility (but bound) skill too',
    'Team Skill mutation targets [PUT]',
    'Team Skill mutation targets [DELETE]',
    'does not let another member install over an existing Personal skill identity',
    'reports teamSynced:true for a skill bound with visibility "team"',
    'hides a tombstoned Team mirror while retaining its recovery copy and attribution',
    'omits teamSynced for a personal-visibility bound skill (the sharer\'s own copy)',
    'keeps an unbound legacy skill out of an explicit workspace',
    'loads the owner-visible media Skill through the POSIX prompt wrapper and keeps built-in fallback for other callers',
  ]) {
    const motivo = nome.startsWith('loads the owner-visible media Skill')
      ? 'motivo: o caso exige daemon HTTP, credenciais de membro e execução da CLI POSIX; '
        + 'a Koema substitui workspace/membro pelo catálogo local de perfil único, '
        + 'testado em "listSkills multi-root + source tagging"; o staging substituto '
        + 'é exercitado em estudio_odt_skill_staging_teste.mjs'
      : MOTIVO_WORKSPACE;
    it.skip(`${nome} — ${motivo}`, () => {});
  }
});
