import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { buildDesktopPdfExportInput } from '../servidor/estudio/exportar/exportar.mjs';
import {
    criarEstudioOnda3,
    registrarEstudioOnda3,
} from '../servidor/estudio/artefatos/rotas.mjs';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od083-'));

test('OD083 · prepara HTML do projeto e base local para exportação PDF', async () => {
    const root = temp();
    const projectDir = path.join(root, 'proj-pdf-test');
    fs.mkdirSync(path.join(projectDir, 'deck', 'assets'), { recursive: true });
    fs.writeFileSync(
        path.join(projectDir, 'deck', 'index.html'),
        '<!doctype html><section class="slide">One</section>',
    );
    try {
        const input = await buildDesktopPdfExportInput({
            projectDir,
            fileName: 'deck/index.html',
            title: 'Seed Deck',
            deck: true,
        });
        assert.deepEqual(input, {
            baseHref: pathToFileURL(`${projectDir}${path.sep}`).href,
            deck: true,
            defaultFilename: 'Seed-Deck.pdf',
            html: '<!doctype html><section class="slide">One</section>',
            title: 'Seed Deck',
        });
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD083 · usa o nome-base quando o título é omitido', async () => {
    const root = temp();
    fs.writeFileSync(path.join(root, 'index.html'), '<h1>Seed</h1>');
    try {
        const input = await buildDesktopPdfExportInput({
            projectDir: root,
            fileName: 'index.html',
        });
        assert.equal(input.title, 'index');
        assert.equal(input.defaultFilename, 'index.pdf');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD083 · rota encaminha HTML do projeto ao exportador desktop injetado', async () => {
    const root = temp();
    const projectId = '00000000-0000-4000-8000-000000000083';
    const projectDir = path.join(root, projectId);
    const html = '<!doctype html><section class="slide">One</section>';
    fs.mkdirSync(path.join(projectDir, 'deck'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'deck', 'index.html'), html);
    const calls = [];
    const api = criarEstudioOnda3({
        raizProjetos: root,
        renderer: {
            desktopPdfExporter: async (input) => {
                calls.push(input);
                return { ok: true, path: '/tmp/seed.pdf' };
            },
        },
    });
    const routes = new Map();
    registrarEstudioOnda3({
        escrita: (route, fn) => routes.set(`POST ${route}`, fn),
        leitura: () => {},
    }, api);
    try {
        const response = await routes.get('POST /api/k/estudio/export/pdf')({
            projeto: projectId,
            fileName: 'deck/index.html',
            deck: true,
            title: 'Seed Deck',
        });
        assert.deepEqual(response, { ok: true, path: '/tmp/seed.pdf' });
        assert.deepEqual(calls, [{
            baseHref: pathToFileURL(`${projectDir}${path.sep}`).href,
            deck: true,
            defaultFilename: 'Seed-Deck.pdf',
            html,
            title: 'Seed Deck',
        }]);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
