import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
    criarEstudioOnda3,
} from '../servidor/estudio/artefatos/rotas.mjs';

function fixture() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od116-'));
    const projects = path.join(root, 'projects');
    const projectId = randomUUID();
    const projectDir = path.join(projects, projectId);
    fs.mkdirSync(projectDir, { recursive: true });
    return {
        api: criarEstudioOnda3({
            raizProjetos: projects,
            raizDados: path.join(root, 'data'),
            previewBaseUrl: 'http://localhost',
        }),
        projectId,
        projectDir,
        close: async (api) => {
            await api.chatMaintenance.stop();
            fs.rmSync(root, { recursive: true, force: true });
        },
    };
}

function setup(t) {
    const f = fixture();
    t.after(() => f.close(f.api));
    return f;
}

test('OD116 · emite URL autenticada e codifica o caminho do arquivo', (t) => {
    const f = setup(t);
    fs.writeFileSync(path.join(f.projectDir, 'a b.html'), '<h1>preview</h1>');
    const url = f.api.previewUrl(f.projectId, 'a b.html', 'scoped key');
    assert.equal(
        url,
        `http://localhost/api/k/estudio/arquivo?projeto=${f.projectId}`
            + '&caminho=a%20b.html&k=scoped%20key',
    );
});

test('OD116 · recusa caminho que sai da raiz do projeto', (t) => {
    const f = setup(t);
    assert.throws(
        () => f.api.previewUrl(f.projectId, '../outside.html', 'key'),
        { status: 400 },
    );
});

test('OD116 · retorna 404 para arquivo ausente', (t) => {
    const f = setup(t);
    assert.throws(
        () => f.api.previewUrl(f.projectId, 'missing.html', 'key'),
        { status: 404 },
    );
});

test('OD116 · exige chave de prévia', (t) => {
    const f = setup(t);
    fs.writeFileSync(path.join(f.projectDir, 'index.html'), '<h1>preview</h1>');
    assert.throws(
        () => f.api.previewUrl(f.projectId, 'index.html', ''),
        { status: 400 },
    );
});

test.skip(
    'OD116 · renovação do escopo temporário — motivo: Koema substitui por HMAC '
        + 'estável por projeto, testado em estudio_od_teste.mjs (Onda 1b)',
    () => {},
);

test.skip(
    'OD116 · payload CSP/sandbox/expiração — motivo: CSP e chave por projeto são '
        + 'testadas em estudio_od_teste.mjs (Onda 1b)',
    () => {},
);
