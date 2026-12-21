import test, { before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadCraftSections, resolveCraftRequirements } from '../servidor/estudio/sistemas/craft.mjs';

let craftDir;

before(async () => {
    craftDir = await mkdtemp(path.join(tmpdir(), 'od-craft-test-'));
    await writeFile(path.join(craftDir, 'typography.md'), '# typography\n\nALL CAPS ≥ 0.06em.\n', 'utf8');
    await writeFile(path.join(craftDir, 'color.md'), '# color\n\nAccent ≤ 2 per screen.\n', 'utf8');
    await writeFile(path.join(craftDir, 'empty.md'), '   \n\n', 'utf8');
});

after(async () => {
    if (craftDir)
        await rm(craftDir, { recursive: true, force: true });
});

describe('OD028 · loadCraftSections', () => {
    test('returns empty when nothing requested', async () => {
        const result = await loadCraftSections(craftDir, []);
        assert.equal(result.body, '');
        assert.deepEqual(result.sections, []);
    });

    test('concatenates requested sections in order with section headers', async () => {
        const result = await loadCraftSections(craftDir, ['typography', 'color']);
        assert.deepEqual(result.sections, ['typography', 'color']);
        assert.equal(result.body.startsWith('### typography'), true);
        assert.equal(result.body.includes('### color'), true);
        assert.ok(result.body.indexOf('### typography') < result.body.indexOf('### color'));
    });

    test('drops missing files silently (forward-compatible)', async () => {
        const result = await loadCraftSections(craftDir, ['typography', 'motion', 'color']);
        assert.deepEqual(result.sections, ['typography', 'color']);
    });

    test('drops empty files silently', async () => {
        const result = await loadCraftSections(craftDir, ['empty', 'typography']);
        assert.deepEqual(result.sections, ['typography']);
    });

    test('rejects bogus slugs (path traversal, special chars)', async () => {
        const result = await loadCraftSections(craftDir, ['../etc/passwd', 'typo/graphy', 'typography']);
        assert.deepEqual(result.sections, ['typography']);
    });

    test('dedupes repeated requests', async () => {
        const result = await loadCraftSections(craftDir, ['typography', 'TYPOGRAPHY', 'typography']);
        assert.deepEqual(result.sections, ['typography']);
    });
});

describe('OD028 · resolveCraftRequirements', () => {
    test('adds typography for a deck project even when no skill requested craft', () => {
        assert.deepEqual(resolveCraftRequirements({
            metadataKind: 'deck',
            skillModes: [],
            skillRequires: [],
            designSystemApplies: [],
            designSystemExemptions: [],
        }), ['typography']);
    });

    test('adds typography for a freeform request whose user-authored text signals a deck', () => {
        assert.deepEqual(resolveCraftRequirements({
            metadataKind: 'other',
            skillModes: [],
            freeformDeckSignal: true,
            skillRequires: [],
            designSystemApplies: [],
            designSystemExemptions: [],
        }), ['typography']);
    });

    test('does not add deck craft to unrelated freeform requests', () => {
        assert.deepEqual(resolveCraftRequirements({
            metadataKind: 'other',
            skillModes: [],
            freeformDeckSignal: false,
            skillRequires: ['color'],
            designSystemApplies: [],
            designSystemExemptions: [],
        }), ['color']);
    });

    test('preserves declarations, dedupes them, and lets design systems exempt defaults', () => {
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

    test('keeps web-clone runs craft-free for source fidelity', () => {
        assert.deepEqual(resolveCraftRequirements({
            isWebCloneRun: true,
            metadataKind: 'deck',
            skillModes: ['deck'],
            skillRequires: ['typography'],
            designSystemApplies: ['color'],
            designSystemExemptions: [],
        }), []);
    });
});
