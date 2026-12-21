import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { criarEstudioOnda3 } from '../servidor/estudio/artefatos/rotas.mjs';

function zipDocx() {
    const name = Buffer.from('word/document.xml');
    const body = Buffer.from('<w:document><w:p><w:r><w:t>Trecho sintético de ensaio</w:t>'
        + '</w:r></w:p></w:document>');
    const data = deflateRawSync(body);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(body.length, 24);
    central.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(central.length + name.length, 12);
    end.writeUInt32LE(local.length + name.length + data.length, 16);
    return Buffer.concat([local, name, data, central, name, end]);
}

test('OD125/126 · gatilhos do manifesto e da prévia leem artefatos do projeto', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-p18-'));
    const projectId = '12345678-1234-4234-8234-123456789abc';
    const dir = path.join(root, projectId);
    fs.mkdirSync(dir, { recursive: true });
    try {
        fs.writeFileSync(path.join(dir, 'index.html'), '<h1>Peça sintética</h1>');
        fs.writeFileSync(path.join(dir, 'styles.css'), 'h1 { color: #123456; }');
        fs.writeFileSync(path.join(dir, 'marca.png'), Buffer.from('synthetic-image'));
        fs.writeFileSync(path.join(dir, 'index.html.manifest.json'), JSON.stringify({
            kind: 'html', title: 'Peça sintética', entry: 'index.html',
            supportingFiles: ['styles.css'], primary: true,
        }));
        fs.writeFileSync(path.join(dir, 'nota.docx'), zipDocx());
        const api = criarEstudioOnda3({
            raizProjetos: root, raizDados: root, runChatMaintenance: false,
        });
        const manifest = api.exportarManifesto(projectId, { nome: 'Projeto sintético' });
        assert.equal(manifest.projectName, 'Projeto sintético');
        assert.equal(manifest.entryFile, 'index.html');
        assert.equal(manifest.files.find((file) => file.name === 'styles.css').role, 'supporting');
        assert.equal(manifest.files.find((file) => file.name === 'marca.png').role, 'asset');
        const preview = await api.previaDocumento(projectId, 'nota.docx');
        assert.equal(preview.kind, 'document');
        assert.deepEqual(preview.sections[0].lines, ['Trecho sintético de ensaio']);
        fs.symlinkSync(path.join(dir, 'nota.docx'), path.join(dir, 'link.docx'));
        assert.throws(() => api.previaDocumento(projectId, 'link.docx'), /file not found/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
