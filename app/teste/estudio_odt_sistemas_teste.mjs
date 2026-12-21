import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseFrontmatter } from '../servidor/estudio/sistemas/frontmatter.mjs';
import { resolveCraftRequirements, loadCraftSections } from '../servidor/estudio/sistemas/craft.mjs';
import { didRunCreateDesignSystemFile } from '../servidor/estudio/sistemas/run-artifacts.mjs';
import {
  checkPromptArgvBudget,
  checkWindowsCmdShimCommandLineBudget,
  checkWindowsDirectExeCommandLineBudget,
} from '../servidor/estudio/sistemas/prompt-budget.mjs';
import { brandToDesignMd } from '../servidor/estudio/marca/design-md.mjs';
import { safeFetch } from '../servidor/estudio/marca/safe-fetch.mjs';
import { selfHostGoogleFonts } from '../servidor/estudio/marca/fonts.mjs';

test('OD043 · frontmatter preserves nested maps, arrays, block strings and body', () => {
  const input = '\uFEFF---\nname: Google Material\ncolors:\n  background: "#fafafa"\n  text: "#111111"\nitems:\n  - first\n  - second\ninline: [one, "two, too", 12]\nsummary: |\n  first line\n  second line\n---\n\nBody stays intact.';
  const result = parseFrontmatter(input);
  assert.deepEqual(result.data.colors, { background: '#fafafa', text: '#111111' });
  assert.deepEqual(result.data.items, ['first', 'second']);
  assert.deepEqual(result.data.inline, ['one', 'two, too', 12]);
  assert.equal(result.data.summary, 'first line\nsecond line');
  assert.equal(result.body, '\nBody stays intact.');
});

test('OD043 · malformed, empty, and delimiter-free frontmatter does not throw', () => {
  assert.deepEqual(parseFrontmatter('plain body'), { data: {}, body: 'plain body' });
  assert.deepEqual(parseFrontmatter('---\n\n---\nbody'), { data: {}, body: 'body' });
  assert.deepEqual(parseFrontmatter('---\nnot a pair\n---\nbody'), { data: {}, body: 'body' });
});

test('OD069 · adds typography for deck projects without skill craft opt-in', () => {
  assert.deepEqual(resolveCraftRequirements({
    metadataKind: 'deck',
    skillModes: [],
    skillRequires: [],
    designSystemApplies: [],
    designSystemExemptions: [],
  }), ['typography']);
});

test('OD069 · adds typography for freeform requests signaling a deck', () => {
  assert.deepEqual(resolveCraftRequirements({
    metadataKind: 'other',
    skillModes: [],
    freeformDeckSignal: true,
    skillRequires: [],
    designSystemApplies: [],
    designSystemExemptions: [],
  }), ['typography']);
});

test('OD069 · does not add deck craft to unrelated freeform requests', () => {
  assert.deepEqual(resolveCraftRequirements({
    metadataKind: 'other',
    skillModes: [],
    freeformDeckSignal: false,
    skillRequires: ['color'],
    designSystemApplies: [],
    designSystemExemptions: [],
  }), ['color']);
});

test('OD069 · preserves, deduplicates, and exempts declarations', () => {
  assert.deepEqual(resolveCraftRequirements({
    metadataKind: 'deck',
    skillModes: ['deck'],
    skillRequires: ['color', 'typography'],
    designSystemApplies: ['color', 'anti-ai-slop'],
    designSystemExemptions: [],
  }), ['color', 'typography', 'anti-ai-slop']);

  assert.deepEqual(resolveCraftRequirements({
    metadataKind: 'deck',
    skillModes: [],
    skillRequires: [],
    designSystemApplies: [],
    designSystemExemptions: ['typography'],
  }), []);
});

test('OD069 · keeps web-clone runs craft-free', () => {
  assert.deepEqual(resolveCraftRequirements({
    isWebCloneRun: true,
    metadataKind: 'deck',
    skillModes: ['deck'],
    skillRequires: ['typography'],
    designSystemApplies: ['color'],
    designSystemExemptions: [],
  }), []);
});

test('OD070 · returns empty when nothing is requested', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-craft-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(await loadCraftSections(dir, []), { body: '', sections: [] });
});

test('OD070 · concatenates requested sections in order with section headers', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-craft-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'color.md'), 'Color rules');
  fs.writeFileSync(path.join(dir, 'typography.md'), '  Type rules  \n');
  const result = await loadCraftSections(dir, ['typography', 'color']);
  assert.deepEqual(result.sections, ['typography', 'color']);
  assert.ok(result.body.startsWith('### typography'));
  assert.ok(result.body.includes('### color'));
  assert.ok(result.body.indexOf('### typography') < result.body.indexOf('### color'));
});

test('OD070 · drops missing files silently for forward compatibility', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-craft-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'typography.md'), 'Type rules');
  fs.writeFileSync(path.join(dir, 'color.md'), 'Color rules');
  const result = await loadCraftSections(dir, ['typography', 'motion', 'color']);
  assert.deepEqual(result.sections, ['typography', 'color']);
});

test('OD070 · drops empty files silently', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-craft-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'empty.md'), '  \n');
  fs.writeFileSync(path.join(dir, 'typography.md'), 'Type rules');
  const result = await loadCraftSections(dir, ['empty', 'typography']);
  assert.deepEqual(result.sections, ['typography']);
});

test('OD070 · rejects bogus slugs including traversal and special characters', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-craft-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'typography.md'), 'Type rules');
  const result = await loadCraftSections(dir, ['../etc/passwd', 'typo/graphy', 'typography']);
  assert.deepEqual(result.sections, ['typography']);
});

test('OD070 · deduplicates repeated requests case-insensitively', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-craft-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'typography.md'), 'Type rules');
  const result = await loadCraftSections(dir, ['typography', 'TYPOGRAPHY', 'typography']);
  assert.deepEqual(result.sections, ['typography']);
});

test('OD070 · loaded sections retain bundled state-coverage guidance', async () => {
  const dir = fileURLToPath(new URL('../servidor/estudio/od/craft/', import.meta.url));
  const result = await loadCraftSections(dir, ['state-coverage']);
  assert.deepEqual(result.sections, ['state-coverage']);
  assert.match(result.body, /Render-and-screenshot test/);
});

const toolUse = (id, name, input) => ({ event: 'agent', data: { type: 'tool_use', id, name, input } });
const toolResult = (toolUseId, isError = false) => ({ event: 'agent', data: { type: 'tool_result', toolUseId, isError } });

test('OD077 · detects successful DESIGN.md writes by tool-use/result pairing', () => {
  assert.equal(didRunCreateDesignSystemFile([toolUse('a', 'Write', { file_path: 'DESIGN.md' }), toolResult('a')]), true);
  assert.equal(didRunCreateDesignSystemFile([toolUse('b', 'Edit', { path: 'design.md' }), toolResult('b')]), true);
  assert.equal(didRunCreateDesignSystemFile([toolUse('c', 'Write', { path: 'nested/DESIGN.md' }), toolResult('c')]), true);
});

test('OD077 · failed, unmatched, read-only and unrelated writes do not count', () => {
  assert.equal(didRunCreateDesignSystemFile([toolUse('a', 'Write', { path: 'DESIGN.md' }), toolResult('a', true)]), false);
  assert.equal(didRunCreateDesignSystemFile([toolUse('b', 'Write', { path: 'DESIGN.md' })]), false);
  assert.equal(didRunCreateDesignSystemFile([toolUse('c', 'Read', { path: 'DESIGN.md' }), toolResult('c')]), false);
  assert.equal(didRunCreateDesignSystemFile([toolUse('d', 'Write', { path: 'README.md' }), toolResult('d')]), false);
  assert.equal(didRunCreateDesignSystemFile([{ event: 'other', data: { type: 'tool_use', id: 'e', name: 'Write', input: { path: 'DESIGN.md' } } }]), false);
});

const deepseek = { id: 'deepseek', name: 'DeepSeek TUI', maxPromptArgBytes: 30_000 };

describe('OD075 · checkPromptArgvBudget', () => {
  test('flags oversized DeepSeek prompts and lets short prompts through', () => {
    const budget = deepseek.maxPromptArgBytes;
    const oversized = 'x'.repeat(budget + 1);
    const flagged = checkPromptArgvBudget(deepseek, oversized, 'win32');

    assert.ok(flagged, 'oversized prompts must trip the argv-byte guard');
    assert.equal(flagged.code, 'AGENT_PROMPT_TOO_LARGE');
    assert.equal(flagged.limit, budget);
    assert.equal(flagged.bytes, budget + 1);
    assert.match(flagged.message, /DeepSeek/);
    assert.match(flagged.message, /command-line argument/);
    assert.match(flagged.message, /stdin-capable adapter/);
    assert.equal(checkPromptArgvBudget(deepseek, 'hello'), null);

    const atLimit = 'x'.repeat(budget);
    assert.equal(checkPromptArgvBudget(deepseek, atLimit), null);

    const cjkOversized = '汉'.repeat(Math.ceil(budget / 3) + 1);
    const cjkFlagged = checkPromptArgvBudget(
      deepseek,
      cjkOversized,
      'win32',
    );
    assert.ok(cjkFlagged, 'byte-counted UTF-8 prompts must trip the guard');
    assert.equal(cjkFlagged.code, 'AGENT_PROMPT_TOO_LARGE');
  });

  test('does not false-positive on POSIX where argv ceilings are higher', () => {
    const fiftyKb = 'x'.repeat(50_000);
    assert.equal(
      checkPromptArgvBudget(deepseek, fiftyKb, 'linux'),
      null,
      'Linux must not flag a 50 KB argv prompt',
    );
    assert.equal(
      checkPromptArgvBudget(deepseek, fiftyKb, 'darwin'),
      null,
      'macOS must not flag a 50 KB argv prompt',
    );

    const win = checkPromptArgvBudget(deepseek, fiftyKb, 'win32');
    assert.ok(win, 'Windows must still flag a 50 KB argv prompt');
    assert.equal(win.code, 'AGENT_PROMPT_TOO_LARGE');

    const designRouterFirstTurn = 'x'.repeat(116_534);
    assert.equal(
      checkPromptArgvBudget(deepseek, designRouterFirstTurn, 'linux'),
      null,
      'Linux must allow a 116 KB first-turn design-router prompt',
    );
    assert.equal(
      checkPromptArgvBudget(deepseek, designRouterFirstTurn, 'darwin'),
      null,
      'macOS must allow a 116 KB first-turn design-router prompt',
    );
    assert.ok(
      checkPromptArgvBudget(deepseek, designRouterFirstTurn, 'win32'),
      'Windows must still flag a 116 KB argv prompt',
    );

    const huge = 'x'.repeat(200_000);
    assert.ok(
      checkPromptArgvBudget(deepseek, huge, 'linux'),
      'POSIX must still flag a 200 KB prompt near MAX_ARG_STRLEN',
    );
  });

  test('gives DeepSeek-specific guidance for large contexts', () => {
    const oversized = 'x'.repeat(deepseek.maxPromptArgBytes + 1);
    const flagged = checkPromptArgvBudget(deepseek, oversized, 'win32');

    assert.ok(flagged, 'oversized DeepSeek prompts must return a diagnostic');
    assert.match(flagged.message, /DeepSeek TUI/);
    assert.match(
      flagged.message,
      /currently accepts prompts only as a command-line argument/,
    );
    assert.match(flagged.message, /API\/provider model connection/);
    assert.match(flagged.message, /stdin-capable adapter/);
  });
});

const deepseekCmdShim =
  'C:\\Users\\Tester\\AppData\\Roaming\\npm\\deepseek.cmd';

test('OD076 · flags quote-heavy prompts that exceed the CreateProcess limit', () => {
  const prompt = '"'.repeat(deepseek.maxPromptArgBytes - 100);
  assert.equal(checkPromptArgvBudget(deepseek, prompt, 'win32'), null);

  const flagged = checkWindowsCmdShimCommandLineBudget(
    deepseek,
    deepseekCmdShim,
    ['exec', '--auto', prompt],
  );

  assert.ok(flagged, 'quote-heavy prompts must trip the cmd-shim guard');
  assert.equal(flagged.code, 'AGENT_PROMPT_TOO_LARGE');
  assert.ok(flagged.commandLineLength !== undefined);
  assert.ok(flagged.commandLineLength > flagged.limit);
  assert.ok(flagged.limit < 32_768);
  assert.match(flagged.message, /DeepSeek/);
  assert.match(flagged.message, /cmd\.exe quote-doubling/);
  assert.match(flagged.message, /stdin support/);
});

test('OD076 · allows ordinary prompts through .cmd resolutions', () => {
  assert.equal(
    checkWindowsCmdShimCommandLineBudget(
      deepseek,
      deepseekCmdShim,
      ['exec', '--auto', 'write hello world'],
    ),
    null,
  );
});

test('OD076 · is a no-op for non-shim resolutions', () => {
  const args = ['exec', '--auto', 'x'.repeat(20_000)];
  assert.equal(
    checkWindowsCmdShimCommandLineBudget(
      deepseek,
      '/usr/local/bin/deepseek',
      args,
    ),
    null,
  );
  assert.equal(
    checkWindowsCmdShimCommandLineBudget(
      deepseek,
      'C:\\Program Files\\DeepSeek\\deepseek.exe',
      args,
    ),
    null,
  );
});

test('OD076 · projects cmd percent escapes into the command line length', () => {
  const prompt = '%DEEPSEEK_API_KEY%'.repeat(200);
  assert.equal(checkPromptArgvBudget(deepseek, prompt, 'win32'), null);

  assert.equal(
    checkWindowsCmdShimCommandLineBudget(
      deepseek,
      deepseekCmdShim,
      ['exec', '--auto', prompt],
    ),
    null,
  );
});

test('OD076 · no-ops when the binary or adapter budget is unavailable', () => {
  assert.equal(
    checkWindowsCmdShimCommandLineBudget(deepseek, null, []),
    null,
  );
  assert.equal(
    checkWindowsCmdShimCommandLineBudget(
      { name: 'stdin' },
      'C:\\fake\\claude.cmd',
      [],
    ),
    null,
  );
});

test('OD076 · direct Windows exe guard follows libuv quoting and stays exclusive with cmd shims', () => {
  const exe = 'C:\\Program Files\\DeepSeek\\deepseek.exe';
  const args = ['exec', '--auto', '"'.repeat(30_000)];
  const direct = checkWindowsDirectExeCommandLineBudget(deepseek, exe, args);
  assert.ok(direct.commandLineLength > direct.limit);
  assert.match(direct.message, /libuv quote-escaping/);
  assert.equal(checkWindowsDirectExeCommandLineBudget(deepseek, exe, ['hello']), null);
  assert.equal(checkWindowsDirectExeCommandLineBudget(deepseek, 'C:\\fake\\deepseek.cmd', args), null);
  assert.equal(checkWindowsDirectExeCommandLineBudget(deepseek, '/usr/bin/deepseek', args), null);
  assert.equal(checkWindowsDirectExeCommandLineBudget(deepseek, null, []), null);
  assert.equal(checkWindowsCmdShimCommandLineBudget(deepseek, exe, args), null);
});

test('OD057 · brandToDesignMd renders the brand schema into frontmatter and all guide sections', () => {
  const brand = {
    name: 'Acme "North"', tagline: 'Make better tools.', description: 'A useful brand.',
    colors: [
      { role: 'background', name: 'Paper', hex: '#fafafa', usage: 'canvas' },
      { role: 'foreground', name: 'Ink', hex: '#111111', usage: '' },
      { role: 'accent', name: 'Brand', hex: '#ff3366', usage: 'actions' },
      { role: 'border', name: 'Bad', hex: '#fff', usage: 'not in frontmatter' },
    ],
    typography: {
      display: { family: 'Acme Display', fallbacks: ['Georgia'], weights: [400, 700] },
      body: { family: 'Acme Sans', fallbacks: [], weights: [] },
    },
    voice: {
      adjectives: ['clear', 'bold'], tone: 'Direct', messagingPillars: [],
      vocabulary: { use: ['build'], avoid: ['synergy'] },
    },
    imagery: { style: 'Documentary', subjects: ['people'], treatment: 'Natural', avoid: ['stock'] },
    layout: { radius: '8px', borderWeight: '1px', spacing: '8px', postureRules: [] },
  };
  const markdown = brandToDesignMd(brand);
  assert.match(markdown, /name: "Acme \\\"North\\\""/);
  assert.match(markdown, /category: Brands[\s\S]*surface: web[\s\S]*paper: "#fafafa"/);
  assert.match(markdown, /# Acme "North"[\s\S]*## Color Palette[\s\S]*## Typography/);
  assert.match(markdown, /## Voice & Tone[\s\S]*## Imagery[\s\S]*## Layout/);
  assert.match(markdown, /- \(none\)/);
  assert.doesNotMatch(markdown, /bad: "#fff"/);
  assert.match(markdown, /\| border \| Bad \| `#fff` \| not in frontmatter \|/);
});

test('OD061 · safe fetch follows public redirects and revalidates every target before fetching', async () => {
  const calls = [];
  const result = await safeFetch('http://93.184.216.34/', {
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      if (calls.length === 1) {
        return new Response(null, { status: 302, headers: { location: 'http://93.184.216.35/final' } });
      }
      return new Response('ok', { status: 200 });
    },
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.bytes.toString(), 'ok');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.redirect, 'manual');

  let privateRedirectCalls = 0;
  await assert.rejects(safeFetch('http://93.184.216.34/', {
    fetchImpl: async () => {
      privateRedirectCalls += 1;
      return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
    },
  }));
  assert.equal(privateRedirectCalls, 1);
});

test('OD061 · safe fetch rejects private DNS results, unsupported protocols, and oversized response bodies', async () => {
  let calls = 0;
  await assert.rejects(safeFetch('https://internal.example/', {
    lookup: async () => [{ address: '100.64.0.1' }],
    fetchImpl: async () => { calls += 1; return new Response('never'); },
  }));
  await assert.rejects(safeFetch('ftp://93.184.216.34/', {
    fetchImpl: async () => { calls += 1; return new Response('never'); },
  }));
  await assert.rejects(safeFetch('http://127.0.0.1/', {
    fetchImpl: async () => { calls += 1; return new Response('never'); },
  }));
  assert.equal(calls, 0);
  await assert.rejects(safeFetch('http://93.184.216.34/', {
    maxBytes: 2,
    fetchImpl: async () => new Response('too large'),
  }));
});

test('OD064 · self-host Google Fonts downloads, validates and writes font files and manifest', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-fonts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const binary = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(8)]);
  let binaryFetches = 0;
  const result = await selfHostGoogleFonts({
    typography: {
      display: { family: 'Acme Display', googleFontsUrl: 'https://fonts.googleapis.com/css?family=Acme' },
      body: { family: 'Acme Display', googleFontsUrl: 'https://fonts.googleapis.com/css?family=Acme' },
    },
  }, dir, {
    lookup: async () => [{ address: '93.184.216.34' }],
    fetchImpl: async url => {
      if (String(url).includes('googleapis.com')) {
        return new Response("@font-face{font-family:'Acme Display';font-weight:400;src:url(https://fonts.example/acme.woff2) format('woff2')}");
      }
      binaryFetches += 1;
      return new Response(binary);
    },
  });
  assert.equal(result.length, 1, 'duplicate family/weight/style faces are fetched once');
  assert.equal(binaryFetches, 1);
  const fontPath = path.join(dir, 'fonts', result[0].file);
  assert.deepEqual(fs.readFileSync(fontPath), binary);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'fonts', 'manifest.json'), 'utf8')).files.length, 1);
  assert.match(fs.readFileSync(path.join(dir, 'fonts', 'fonts.css'), 'utf8'), /font-display: swap/);
});

test('OD064 · self-host ignores non-Google URLs and invalid font bytes', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-fonts-invalid-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(await selfHostGoogleFonts({ typography: { display: { googleFontsUrl: 'https://example.com/css' } } }, dir), []);
  const result = await selfHostGoogleFonts({
    typography: { display: { googleFontsUrl: 'https://fonts.googleapis.com/css?family=Acme' } },
  }, dir, {
    lookup: async () => [{ address: '93.184.216.34' }],
    fetchImpl: async url => String(url).includes('googleapis.com')
      ? new Response("@font-face{font-family:'Acme';src:url(https://fonts.example/not-font.woff2) format('woff2')}")
      : new Response('not a font'),
  });
  assert.deepEqual(result, []);
  assert.equal(fs.existsSync(path.join(dir, 'fonts', 'manifest.json')), false);
});
