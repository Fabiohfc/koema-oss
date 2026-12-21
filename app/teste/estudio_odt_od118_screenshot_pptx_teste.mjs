import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScreenshotPptx, decodeSlideDataUrls } from '../servidor/estudio/exportar/exportar.mjs';

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/6gAAAABJRU5ErkJggg==';

function readZipEntry(buffer, wanted) {
    let offset = 0;
    while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
        const method = buffer.readUInt16LE(offset + 8);
        const size = buffer.readUInt32LE(offset + 18);
        const nameSize = buffer.readUInt16LE(offset + 26);
        const extraSize = buffer.readUInt16LE(offset + 28);
        const nameStart = offset + 30;
        const name = buffer.toString('utf8', nameStart, nameStart + nameSize);
        const dataStart = nameStart + nameSize + extraSize;
        if (name === wanted) {
            assert.equal(method, 0, 'Koema writes ZIP entries without compression');
            return buffer.subarray(dataStart, dataStart + size).toString('utf8');
        }
        offset = dataStart + size;
    }
    throw new Error(`missing ZIP entry: ${wanted}`);
}

async function slideAspect(buffer) {
    const xml = readZipEntry(buffer, 'ppt/presentation.xml');
    const match = /<p:sldSz[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/.exec(xml);
    if (!match) throw new Error('no sldSz in presentation.xml');
    return Number(match[1]) / Number(match[2]);
}

test('OD118 · buildScreenshotPptx gera OOXML não vazio com um slide por imagem', async () => {
    const images = decodeSlideDataUrls([PNG_DATA_URL, PNG_DATA_URL]);
    const output = await buildScreenshotPptx(images, { title: 'Test Deck' });
    assert.ok(output.length > 0);
    assert.equal(output.subarray(0, 2).toString('latin1'), 'PK');
    assert.match(readZipEntry(output, 'ppt/presentation.xml'), /<p:sldId /g);
    assert.match(readZipEntry(output, 'ppt/slides/slide1.xml'), /<p:pic>/);
    assert.match(readZipEntry(output, 'ppt/slides/slide2.xml'), /<p:pic>/);
    assert.match(readZipEntry(output, 'docProps/core.xml'), /<dc:title>Test Deck<\/dc:title>/);
});

test('OD118 · buildScreenshotPptx usa layout 16:9 por padrão', async () => {
    const output = await buildScreenshotPptx(decodeSlideDataUrls([PNG_DATA_URL]));
    assert.ok(Math.abs(await slideAspect(output) - 16 / 9) < 0.01);
});

test('OD118 · buildScreenshotPptx segue proporção 4:3 do deck', async () => {
    const output = await buildScreenshotPptx(
        decodeSlideDataUrls([PNG_DATA_URL]),
        { aspect: 4 / 3 },
    );
    assert.ok(Math.abs(await slideAspect(output) - 4 / 3) < 0.01);
});

test('OD118 · buildScreenshotPptx segue proporção retrato 9:16', async () => {
    const output = await buildScreenshotPptx(
        decodeSlideDataUrls([PNG_DATA_URL]),
        { aspect: 9 / 16 },
    );
    assert.ok(Math.abs(await slideAspect(output) - 9 / 16) < 0.01);
});

test('OD118 · buildScreenshotPptx recusa export sem slides', async () => {
    await assert.rejects(buildScreenshotPptx([]), /no slides/i);
});
