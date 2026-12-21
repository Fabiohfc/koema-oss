import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExportCliRequestBody } from '../servidor/estudio/exportar/exportar.mjs';

// Porta de apps/daemon/tests/export-cli-routing.test.ts:57-104.
test('OD122 · omite deck para PDF/imagem sem escolha explícita', () => {
    assert.deepEqual(
        buildExportCliRequestBody({ fileName: 'deck.html', format: 'pdf' }),
        { fileName: 'deck.html' },
    );
    assert.deepEqual(
        buildExportCliRequestBody({
            fileName: 'deck.html',
            format: 'image',
            imageFormat: 'jpeg',
        }),
        { fileName: 'deck.html', imageFormat: 'jpeg' },
    );
});

test('OD122 · serializa deck explícito e força deck para PPTX', () => {
    assert.deepEqual(
        buildExportCliRequestBody({
            fileName: 'deck.html',
            format: 'pdf',
            deck: true,
        }),
        { fileName: 'deck.html', deck: true },
    );
    assert.deepEqual(
        buildExportCliRequestBody({ fileName: 'deck.html', format: 'pptx' }),
        { fileName: 'deck.html', deck: true },
    );
});

test('OD122 · serializa modo página explícito e imageFormat', () => {
    assert.deepEqual(
        buildExportCliRequestBody({
            fileName: 'landing-with-carousel.html',
            format: 'pdf',
            deck: false,
        }),
        { fileName: 'landing-with-carousel.html', deck: false },
    );
    assert.deepEqual(
        buildExportCliRequestBody({
            fileName: 'landing-with-testimonials.html',
            format: 'image',
            deck: false,
            imageFormat: 'jpeg',
        }),
        {
            fileName: 'landing-with-testimonials.html',
            deck: false,
            imageFormat: 'jpeg',
        },
    );
});
