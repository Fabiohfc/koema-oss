import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const script = new URL('../scripts/koema-estudio.mjs', import.meta.url);
const rotas = {
    html: 'export/html',
    pdf: 'export/pdf-image',
    pptx: 'export/pptx',
    image: 'export/image',
};

test('OD084 · CLI resolve rotas dedicadas e exporta HTML standalone', () => {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od084-cli-'));
    const projeto = path.join(raiz, 'projeto');
    fs.mkdirSync(projeto);
    fs.writeFileSync(path.join(projeto, 'index.html'),
        '<!doctype html><html><head><title>Ensaio</title></head><body><h1>Ensaio sintético</h1></body></html>');
    try {
        for (const [formato, rota] of Object.entries(rotas)) {
            const result = spawnSync(process.execPath,
                [script.pathname, 'export', formato, '--file', 'index.html'],
                { encoding: 'utf8' });
            assert.equal(result.status, 0, result.stderr);
            assert.equal(JSON.parse(result.stdout).route, rota);
        }

        const output = path.join(raiz, 'saida.html');
        const result = spawnSync(process.execPath,
            [script.pathname, 'export', 'html', '--file', 'index.html', '--execute', '--out', output],
            { encoding: 'utf8', env: { ...process.env, KOEMA_ESTUDIO_PROJETO: projeto } });
        assert.equal(result.status, 0, result.stderr);
        assert.equal(JSON.parse(result.stdout).route, 'export/html');
        assert.match(fs.readFileSync(output, 'utf8'), /Ensaio sintético/);
    } finally {
        fs.rmSync(raiz, { recursive: true, force: true });
    }
});
