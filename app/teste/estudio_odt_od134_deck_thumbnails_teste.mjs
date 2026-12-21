import os from 'node:os';
import path from 'node:path';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { carregarTs } from './_carregar_ts.mjs';

const appRequire = createRequire(new URL('../package.json', import.meta.url));
const odRequire = createRequire(
    (process.env.KOEMA_OD_SRC || path.join(os.homedir(), 'src/open-design')) + '/apps/web/tests/runtime/deck-thumbnail-parser.test.ts',
);
const { JSDOM } = appRequire('jsdom'); // jsdom é dependência de teste do app (antes vinha do Open Design)
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
globalThis.DOMParser = dom.window.DOMParser;
globalThis.XMLSerializer = dom.window.XMLSerializer;

const helpers = carregarTs(
    new URL('../src/v2/criar/miniaturasDeck.ts', import.meta.url),
);

const frameworkDeck = `<!doctype html><html><head><style>
.deck-stage{width:1920px;height:1080px}.slide:not(.active){display:none}
</style></head><body><div class="deck-shell"><div class="deck-stage">
<section class="slide active"><h1>Slide 1</h1><img src="one.png"></section>
<section class="slide"><h1>Slide 2</h1><img src="two.png"></section>
</div></div><nav>Controls</nav><script>runDeck()</script></body></html>`;

describe('OD134 · nextMountedThumbnails', () => {
    test('sempre mantém o slide ativo montado antes de receber visibilidade', async () => {
        const { nextMountedThumbnails } = await helpers;
        assert.deepEqual(nextMountedThumbnails([], new Set(), 4, 10), [4]);
    });
    test('mantém slides vistos e acrescenta os atualmente relevantes', async () => {
        const { nextMountedThumbnails } = await helpers;
        assert.deepEqual(nextMountedThumbnails([5], new Set([1, 2]), 0, 10), [5, 0, 1, 2]);
    });
    test('remove os slides menos recentes acima do limite', async () => {
        const { nextMountedThumbnails } = await helpers;
        assert.deepEqual(nextMountedThumbnails([0, 1, 2, 3], new Set([4]), 4, 10, 3), [2, 3, 4]);
    });
    test('preserva todos os slides visíveis mesmo acima do limite', async () => {
        const { nextMountedThumbnails } = await helpers;
        const visible = new Set([0, 1, 2, 3, 4, 5]);
        assert.deepEqual(nextMountedThumbnails([], visible, 0, 10, 3), [0, 1, 2, 3, 4, 5]);
    });
    test('descarta índices fora do deck depois de encolher', async () => {
        const { nextMountedThumbnails } = await helpers;
        assert.deepEqual(nextMountedThumbnails([1, 4], new Set(), 0, 3), [1, 0]);
    });
    test('retorna a mesma lista quando nada mudou', async () => {
        const { nextMountedThumbnails } = await helpers;
        const previous = [0, 1];
        assert.equal(nextMountedThumbnails(previous, new Set([0, 1]), 0, 3), previous);
    });
});

describe('OD134 · buildDeckSlideThumbnail', () => {
    test('extrai apenas o slide solicitado e preserva o CSS e os wrappers', async () => {
        const { buildDeckSlideThumbnail } = await helpers;
        const thumbnail = buildDeckSlideThumbnail(frameworkDeck, 1);
        assert.ok(thumbnail);
        assert.match(thumbnail, /Slide 2/);
        assert.doesNotMatch(thumbnail, /Slide 1/);
        assert.match(thumbnail, /deck-shell/);
        assert.match(thumbnail, /\.deck-stage/);
    });
    test('remove scripts, forms e handlers do markup da miniatura', async () => {
        const { buildDeckSlideThumbnail } = await helpers;
        const unsafe = frameworkDeck.replace(
            '<h1>Slide 2</h1>', '<form onsubmit="steal()"><h1>Slide 2</h1></form>',
        );
        const thumbnail = buildDeckSlideThumbnail(unsafe, 1);
        assert.ok(thumbnail);
        assert.doesNotMatch(thumbnail, /<script|<form|onsubmit/i);
    });
});
