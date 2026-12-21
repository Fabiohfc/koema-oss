import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    decodeSlideDataUrls,
    readSlideFiles,
} from '../servidor/estudio/exportar/exportar.mjs';

// Porta de apps/daemon/tests/deck-export.test.ts:27-115.
const pngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const pngDataUrl = `data:image/png;base64,${pngBase64}`;
const jpegDataUrl = 'data:image/jpeg;base64,/9j/2Q==';

test('OD120 · decodifica PNG base64 em buffer tipado', () => {
    const imagem = decodeSlideDataUrls([pngDataUrl])[0];
    assert.ok(Buffer.isBuffer(imagem.buffer));
    assert.equal(imagem.jpeg, false);
    assert.equal(imagem.buffer.subarray(0, 4).toString('hex'), '89504e47');
});

test('OD120 · decodifica JPEG base64 e marca o formato', () => {
    const imagem = decodeSlideDataUrls([jpegDataUrl])[0];
    assert.equal(imagem.jpeg, true);
    assert.equal(imagem.buffer.subarray(0, 2).toString('hex'), 'ffd8');
});

test('OD120 · rejeita data URL que não seja de imagem', () => {
    assert.throws(() => decodeSlideDataUrls(['data:text/plain;base64,aGk=']));
});

test('OD120 · rejeita valor que não seja data URL', () => {
    assert.throws(() => decodeSlideDataUrls(['not-a-data-url']));
});

test('OD120 · lê arquivos de slides e identifica PNG/JPEG pela extensão', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-slide-files-'));
    try {
        const pngPath = path.join(dir, 'slide-0.png');
        const jpegPath = path.join(dir, 'slide-1.jpeg');
        fs.writeFileSync(pngPath, Buffer.from(pngBase64, 'base64'));
        fs.writeFileSync(jpegPath, Buffer.from(jpegDataUrl.split(',')[1], 'base64'));

        const [png, jpeg] = readSlideFiles([pngPath, jpegPath]);
        assert.equal(png.jpeg, false);
        assert.equal(png.buffer.subarray(0, 4).toString('hex'), '89504e47');
        assert.equal(jpeg.jpeg, true);
        assert.equal(jpeg.buffer.subarray(0, 2).toString('hex'), 'ffd8');
    }
    finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('OD120 · rejeita caminho de arquivo vazio', () => {
    assert.throws(() => readSlideFiles(['']));
});

test('OD120 · propaga erro quando arquivo do slide não existe', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-slide-files-'));
    try {
        assert.throws(
            () => readSlideFiles([path.join(dir, 'missing.png')]),
            { code: 'ENOENT' },
        );
    }
    finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
