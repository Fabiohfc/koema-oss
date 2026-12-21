import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    buildScreenshotPptx,
    decodeSlideDataUrls,
    readSlideFiles,
} from '../servidor/estudio/exportar/exportar.mjs';
import { bundleStandaloneHtml } from '../servidor/estudio/artefatos/standalone.mjs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('OD082 · decodifica PNG e JPEG e rejeita tipo ou payload inválido', () => {
    const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2w==';
    assert.equal(decodeSlideDataUrls([PNG])[0].mimeType, 'image/png');
    assert.equal(decodeSlideDataUrls([jpeg])[0].mimeType, 'image/jpeg');
    assert.throws(() => decodeSlideDataUrls(['data:text/plain;base64,aGk=']), /PNG\/JPEG/);
    assert.throws(() => decodeSlideDataUrls(['not-a-data-url']), /PNG\/JPEG/);
});

test('OD082 · lê capturas locais e recusa caminho fora do diretório', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od082-'));
    try {
        fs.writeFileSync(path.join(dir, 'slide.png'), Buffer.from(PNG.split(',')[1], 'base64'));
        assert.ok(readSlideFiles(dir, ['slide.png'])[0].bytes.length > 0);
        assert.throws(() => readSlideFiles(dir, ['../outside.png']), /inválido|fora/);
        assert.throws(() => readSlideFiles(dir, ['missing.png']), /ENOENT/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('OD082 · monta PPTX screenshot com uma captura por slide', async () => {
    const slides = decodeSlideDataUrls([PNG, PNG]);
    const output = await buildScreenshotPptx(slides);
    assert.equal(output.subarray(0, 2).toString('latin1'), 'PK');
    await assert.rejects(buildScreenshotPptx([]), /no slides/i);
});

test('OD092 · recursa CSS importado e embute srcset local', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od092-'));
    try {
        fs.mkdirSync(path.join(dir, 'css'));
        fs.mkdirSync(path.join(dir, 'img'));
        fs.writeFileSync(path.join(dir, 'css/main.css'), '@import "nested.css";');
        fs.writeFileSync(path.join(dir, 'css/nested.css'), '.hero{background:url(../img/bg.svg#shape)}');
        fs.writeFileSync(path.join(dir, 'img/bg.svg'), '<svg/>');
        fs.writeFileSync(path.join(dir, 'img/hero.png'), 'hero');
        const result = bundleStandaloneHtml({
            html: '<link rel="stylesheet" href="css/main.css"><img srcset="img/hero.png?v=1 1x">',
            projectDir: dir,
        });
        assert.match(result.html, /data:image\/svg\+xml;base64,[^" ]+#shape/);
        assert.match(result.html, /data:image\/png;base64,aGVybw== 1x/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('OD092 · mantém dependências externas e as declara no manifesto', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od092-'));
    try {
        const result = bundleStandaloneHtml({
            html: '<link rel="stylesheet" href="https://cdn.example/site.css">',
            projectDir: dir,
        });
        assert.deepEqual(result.dependencies, [{ type: 'stylesheet', url: 'https://cdn.example/site.css' }]);
        assert.match(result.html, /koema-external-dependencies/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
