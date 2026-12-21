import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildScreenshotPdf,
    decodeSlideDataUrls,
} from '../servidor/estudio/exportar/exportar.mjs';

// Fixture 1x1 válido equivalente: o PNG literal do OD declara um IDAT truncado.
const PNG_DATA_URL = 'data:image/png;base64,'
    + 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';

test('OD119 · buildScreenshotPdf produces a %PDF document', async () => {
    const images = decodeSlideDataUrls([PNG_DATA_URL]);
    const output = await buildScreenshotPdf(images);

    assert.equal(output.subarray(0, 5).toString('latin1'), '%PDF-');
});

test('OD119 · buildScreenshotPdf normalizes page size to points', async () => {
    const images = decodeSlideDataUrls([PNG_DATA_URL]);
    const output = await buildScreenshotPdf(images);
    const pageBox = output.toString('latin1').match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);

    assert.ok(pageBox, 'PDF page MediaBox is present');
    assert.equal(Math.round(Number(pageBox[1])), 960);
    assert.equal(Math.round(Number(pageBox[2])), 960);
});

test('OD119 · buildScreenshotPdf throws when there are no slides', async () => {
    await assert.rejects(buildScreenshotPdf([]), /no slides/i);
});
