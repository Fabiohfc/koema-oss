import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import {
    buildDeckRenderRequest,
    buildScreenshotPdf,
    buildScreenshotPptx,
    decodeSlideDataUrls,
    readSlideFiles,
} from '../servidor/estudio/exportar/exportar.mjs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const JPEG = 'data:image/jpeg;base64,'
    + '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////'
    + '//////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAA'
    + 'AAAAAAAAAAAAAv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AfwD/2Q==';
const VALID_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';

function lerZip(buffer, arquivo) {
    let fim = buffer.length - 22;
    while (fim >= 0 && buffer.readUInt32LE(fim) !== 0x06054b50) fim -= 1;
    assert.ok(fim >= 0, 'EOCD ausente');
    const total = buffer.readUInt16LE(fim + 10);
    let offset = buffer.readUInt32LE(fim + 16);
    for (let i = 0; i < total; i += 1) {
        assert.equal(buffer.readUInt32LE(offset), 0x02014b50);
        const metodo = buffer.readUInt16LE(offset + 10);
        const tamanho = buffer.readUInt32LE(offset + 20);
        const nomeTam = buffer.readUInt16LE(offset + 28);
        const extraTam = buffer.readUInt16LE(offset + 30);
        const comentarioTam = buffer.readUInt16LE(offset + 32);
        const nome = buffer.toString('utf8', offset + 46, offset + 46 + nomeTam);
        const local = buffer.readUInt32LE(offset + 42);
        if (nome === arquivo) {
            const localNome = buffer.readUInt16LE(local + 26);
            const localExtra = buffer.readUInt16LE(local + 28);
            const inicio = local + 30 + localNome + localExtra;
            const dados = buffer.subarray(inicio, inicio + tamanho);
            return metodo === 8 ? inflateRawSync(dados).toString('utf8') : dados.toString('utf8');
        }
        offset += 46 + nomeTam + extraTam + comentarioTam;
    }
    throw new Error(`arquivo ZIP ausente: ${arquivo}`);
}

test('OD082 · decodeSlideDataUrls decodifica PNG base64 e valida assinatura', () => {
    const imagem = decodeSlideDataUrls([PNG])[0];
    assert.equal(Buffer.isBuffer(imagem.buffer), true);
    assert.equal(imagem.jpeg, false);
    assert.equal(imagem.buffer.subarray(0, 4).toString('hex'), '89504e47');
});

test('OD082 · decodeSlideDataUrls decodifica JPEG e marca formato', () => {
    const imagem = decodeSlideDataUrls([JPEG])[0];
    assert.equal(imagem.jpeg, true);
    assert.equal(imagem.buffer.subarray(0, 2).toString('hex'), 'ffd8');
});

test('OD082 · decodeSlideDataUrls rejeita data URL sem imagem', () => {
    assert.throws(() => decodeSlideDataUrls(['data:text/plain;base64,aGk=']));
});

test('OD082 · decodeSlideDataUrls rejeita texto que não é data URL', () => {
    assert.throws(() => decodeSlideDataUrls(['not-a-data-url']));
});

test('OD082 · resolvePptxConstructor foi substituído pelo escritor OOXML local', {
    skip: 'motivo: Koema substitui pptxgenjs por escritor OOXML em exportar.mjs; saída validada nos casos OD082 de buildScreenshotPptx abaixo',
}, () => {});

test('OD082 · resolvePptxConstructor aceita constructor CJS puro', {
    skip: 'motivo: Koema substitui pptxgenjs por escritor OOXML em exportar.mjs; saída validada nos casos OD082 de buildScreenshotPptx abaixo',
}, () => {});

test('OD082 · resolvePptxConstructor aceita default ESM e default duplo do tsx', {
    skip: 'motivo: Koema substitui pptxgenjs por escritor OOXML em exportar.mjs; saída validada nos casos OD082 de buildScreenshotPptx abaixo',
}, () => {});

test('OD082 · resolvePptxConstructor rejeita formatos sem construtor', {
    skip: 'motivo: Koema substitui pptxgenjs por escritor OOXML em exportar.mjs; saída validada nos casos OD082 de buildScreenshotPptx abaixo',
}, () => {});

test('OD082 · readSlideFiles lê PNG/JPEG absolutos e identifica a extensão', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od082-files-'));
    try {
        const png = path.join(dir, 'slide-0.png');
        const jpeg = path.join(dir, 'slide-1.jpeg');
        fs.writeFileSync(png, Buffer.from(PNG.split(',')[1], 'base64'));
        fs.writeFileSync(jpeg, Buffer.from(JPEG.split(',')[1], 'base64'));
        const [p, j] = readSlideFiles([png, jpeg]);
        assert.equal(p.jpeg, false);
        assert.equal(p.buffer.subarray(0, 4).toString('hex'), '89504e47');
        assert.equal(j.jpeg, true);
        assert.equal(j.buffer.subarray(0, 2).toString('hex'), 'ffd8');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('OD082 · readSlideFiles rejeita caminho vazio', () => {
    assert.throws(() => readSlideFiles(['']));
});

test('OD082 · readSlideFiles propaga erro de arquivo ausente', () => {
    assert.throws(() => readSlideFiles(['/arquivo-inexistente-od082.png']), { code: 'ENOENT' });
});

test('OD082 · buildDeckRenderRequest injeta fallback do deck-stage', async () => {
    const projectsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od082-render-'));
    const projectDir = path.join(projectsRoot, 'project-1');
    fs.mkdirSync(projectDir, { recursive: true });
    const html = '<html><body><deck-stage><section class="slide">One</section></deck-stage></body></html>';
    fs.writeFileSync(path.join(projectDir, 'deck.html'), html);
    try {
        const request = await buildDeckRenderRequest({
            daemonUrl: 'http://127.0.0.1:60636',
            deck: true,
            fileName: 'deck.html',
            projectId: 'project-1',
            projectsRoot,
        });
        assert.match(request.input.html, /data-od-deck-stage-fallback/);
        assert.match(request.input.html, /customElements\.define\('deck-stage'/);
        assert.match(request.input.html, /type: "od:slide-state"/);
        assert.match(request.input.html, /protocolVersion: 1/);
    } finally {
        fs.rmSync(projectsRoot, { recursive: true, force: true });
    }
});

test('OD082 · buildDeckRenderRequest usa HTML da versão e base raw autorizado', async () => {
    const projectsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od082-render-'));
    const projectDir = path.join(projectsRoot, 'project-1');
    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'deck.html'), '<html><body>Current deck</body></html>');
    try {
        const request = await buildDeckRenderRequest({
            daemonUrl: 'http://127.0.0.1:60636', deck: true, fileName: 'deck.html',
            projectId: 'project-1', projectsRoot,
            sourceHtml: '<html><body>Historical deck version</body></html>',
        });
        assert.match(request.input.html, /Historical deck version/);
        assert.doesNotMatch(request.input.html, /Current deck/);
        assert.equal(request.input.baseHref, 'http://127.0.0.1:60636/api/projects/project-1/raw/');
    } finally {
        fs.rmSync(projectsRoot, { recursive: true, force: true });
    }
});

test('OD082 · buildScreenshotPptx produz OOXML válido com uma captura por slide', async () => {
    const output = await buildScreenshotPptx(decodeSlideDataUrls([PNG, PNG]));
    assert.ok(output.length > 0);
    assert.equal(output.subarray(0, 2).toString('latin1'), 'PK');
    const xml = lerZip(output, 'ppt/presentation.xml');
    assert.equal((xml.match(/<p:sldId\b/g) || []).length, 2);
    assert.match(lerZip(output, 'ppt/slides/slide2.xml'), /Slide 2/);
});

test('OD082 · buildScreenshotPptx mantém aspecto padrão 16:9', async () => {
    const output = await buildScreenshotPptx(decodeSlideDataUrls([PNG]));
    const xml = lerZip(output, 'ppt/presentation.xml');
    const dimensoes = /<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(xml);
    assert.ok(dimensoes);
    assert.ok(Math.abs(Number(dimensoes[1]) / Number(dimensoes[2]) - 16 / 9) < 0.01);
});

for (const aspect of [4 / 3, 9 / 16]) {
    test(`OD082 · buildScreenshotPptx segue aspecto ${aspect}`, async () => {
        const output = await buildScreenshotPptx(decodeSlideDataUrls([PNG]), { aspect });
        const xml = lerZip(output, 'ppt/presentation.xml');
        const dimensoes = /<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(xml);
        assert.ok(dimensoes);
        assert.ok(Math.abs(Number(dimensoes[1]) / Number(dimensoes[2]) - aspect) < 0.01);
    });
}

test('OD082 · buildScreenshotPptx rejeita lista vazia', async () => {
    await assert.rejects(buildScreenshotPptx([]), /no slides/i);
});

test('OD082 · buildScreenshotPdf produz documento PDF', async () => {
    const output = await buildScreenshotPdf(decodeSlideDataUrls([VALID_PNG]));
    assert.equal(output.subarray(0, 5).toString('latin1'), '%PDF-');
});

test('OD082 · buildScreenshotPdf normaliza tamanho físico de página', async () => {
    const output = await buildScreenshotPdf(decodeSlideDataUrls([VALID_PNG]));
    assert.match(output.toString('latin1'), /\/MediaBox \[0 0 960 960\]/);
});

test('OD082 · buildScreenshotPdf rejeita lista vazia', async () => {
    await assert.rejects(buildScreenshotPdf([]), /no slides/i);
});
