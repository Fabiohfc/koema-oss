import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { it } from './estudio_odt_149_vitest.mjs';
import { assinaturaConteudoArquivos } from '../servidor/estudio/estudio.mjs';
import {
    createProjectFileVersion,
    createProjectFileVersionSync,
    ensureCurrentProjectFileVersion,
    listProjectFileVersions,
    readProjectFileVersion,
} from '../servidor/estudio/versoes/versoes.mjs';

function projetoTemporario() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-od108-'));
}

function diretorioVersoes(root, nome) {
    const chave = crypto.createHash('sha256').update(nome).digest('hex');
    return path.join(root, '.versions', chave);
}

// porta de apps/daemon/tests/project-file-versions.test.ts:317.
it.each([
    ['version e label ausentes usam índice e padrão', [
        { id: 'versao-a', promptSource: 'message' },
    ], [{ version: 1, label: 'Version 1', source: 'ai' }]],
    ['origem manual inferida pelo promptSource', [
        { id: 'versao-a', promptSource: 'manual' },
    ], [{ version: 1, label: 'Version 1', source: 'manual' }]],
    ['origem restore inferida pelo promptSource', [
        { id: 'versao-a', promptSource: 'restore' },
    ], [{ version: 1, label: 'Version 1', source: 'restore' }]],
    ['id inválido descartado sem alterar índice do seguinte', [
        { id: 'inválido!', version: 1, label: 'descartar', source: 'manual' },
        { id: 'versao-b', promptSource: 'message' },
    ], [{ version: 2, label: 'Version 2', source: 'ai' }]],
])('OD108 · normaliza leitura de versões: %s', (_caso, entries, esperado) => {
    const root = projetoTemporario();
    try {
        const dir = diretorioVersoes(root, 'index.html');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(entries));
        assert.deepEqual(listProjectFileVersions(root, 'index.html').versions.map(
            ({ version, label, source }) => ({ version, label, source }),
        ), esperado);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD108 · revisão muda quando o conteúdo muda com o mesmo nome', () => {
    const root = projetoTemporario();
    try {
        const file = path.join(root, 'index.html');
        fs.writeFileSync(file, '<p>v1</p>');
        const before = assinaturaConteudoArquivos(root, ['index.html']);
        fs.writeFileSync(file, '<p>v2</p>');
        const after = assinaturaConteudoArquivos(root, ['index.html']);

        assert.notEqual(before['index.html'], after['index.html']);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD108 · Estúdio refaz a busca de versões quando a revisão do conteúdo muda', () => {
    const source = fs.readFileSync(
        new URL('../src/v2/criar/Estudio.tsx', import.meta.url), 'utf8',
    );

    assert.match(source, /estado\?\.revisoesArquivos/);
    assert.match(source, /\}, \[arquivosChave\]\)/);
    assert.match(source, /\}, \[id, selecionado, previaEm\]\)/);
});

test('OD108 · lista histórico vazio e estado corrente ausente', () => {
    const root = projetoTemporario();
    try {
        assert.deepEqual(listProjectFileVersions(root, 'novo.html'), {
            versions: [],
            current: null,
        });
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD108 · gravação AI e checkpoint manual numeram v2 e v3', () => {
    const root = projetoTemporario();
    try {
        fs.writeFileSync(path.join(root, 'index.html'), '<p>v1</p>');
        ensureCurrentProjectFileVersion(root, 'index.html', { promptSource: 'message' });
        const ai = createProjectFileVersionSync(root, 'index.html', '<p>v2</p>', {
            promptSource: 'ai',
        });
        assert.deepEqual({ version: ai.version, label: ai.label, source: ai.source }, {
            version: 2, label: 'Version 2', source: 'ai',
        });
        const manual = ensureCurrentProjectFileVersion(root, 'index.html', '<p>v3</p>', {
            promptSource: 'manual',
        });
        assert.deepEqual(listProjectFileVersions(root, 'index.html').versions.map(
            ({ version, label, source }) => ({ version, label, source }),
        ), [
            { version: 1, label: 'Version 1', source: 'ai' },
            { version: 2, label: 'Version 2', source: 'ai' },
            { version: 3, label: 'Version 3', source: 'manual' },
        ]);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// porta de apps/daemon/tests/project-file-versions.test.ts:31
test('OD108 · cria snapshots, deduplica, lista, lê e restaura a versão corrente', async () => {
    const root = projetoTemporario();
    try {
        const first = ensureCurrentProjectFileVersion(
            root,
            'brand.html',
            '<html><body>v1</body></html>',
            { prompt: 'first prompt', promptSource: 'message' },
        );
        assert.deepEqual({
            version: first.version,
            current: first.current,
            source: first.source,
            prompt: first.prompt,
            promptSource: first.promptSource,
        }, {
            version: 1,
            current: true,
            source: 'ai',
            prompt: 'first prompt',
            promptSource: 'message',
        });
        const duplicate = ensureCurrentProjectFileVersion(
            root,
            'brand.html',
            '<html><body>v1</body></html>',
            { prompt: 'ignored prompt', promptSource: 'manual' },
        );
        assert.equal(duplicate.id, first.id);

        const second = ensureCurrentProjectFileVersion(
            root,
            'brand.html',
            '<html><body>v2</body></html>',
            { prompt: 'second prompt', promptSource: 'message' },
        );
        assert.deepEqual({
            version: second.version,
            current: second.current,
            source: second.source,
            prompt: second.prompt,
        }, {
            version: 2,
            current: true,
            source: 'ai',
            prompt: 'second prompt',
        });
        const versions = listProjectFileVersions(root, 'brand.html').versions;
        assert.equal(versions.length, 2);
        assert.deepEqual(versions.map((version) => version.current), [false, true]);

        const prior = readProjectFileVersion(root, 'brand.html', first.id);
        assert.equal(prior.content.toString(), '<html><body>v1</body></html>');
        assert.equal(prior.current, false);

        const restored = await createProjectFileVersion(
            root,
            'brand.html',
            prior.content,
            {
                prompt: prior.prompt,
                promptSource: 'restore',
                source: 'restore',
                restoreFromVersionId: prior.id,
            },
        );
        assert.equal(restored.source, 'restore');
        assert.equal(restored.restoreFromVersionId, prior.id);
        const listed = listProjectFileVersions(root, 'brand.html').versions;
        assert.equal(restored.version, 3);
        assert.equal(listed.length, 3);
        assert.deepEqual(listed.map((version) => version.current), [false, false, true]);
        assert.equal(listed.at(-1).id, restored.id);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// porta de apps/daemon/tests/project-file-versions.test.ts:134
test('OD108 · preserva checkpoints explícitos mesmo com conteúdo repetido', async () => {
    const root = projetoTemporario();
    try {
        const first = await createProjectFileVersion(root, 'index.html', '<p>same</p>');
        const second = await createProjectFileVersion(root, 'index.html', '<p>same</p>');
        const result = listProjectFileVersions(root, 'index.html');

        assert.notEqual(first.id, second.id);
        assert.equal(result.versions.at(-1).id, second.id);
        assert.equal(result.versions.filter((version) => version.current).length, 1);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// porta de apps/daemon/tests/project-file-versions.test.ts:367
test('OD108 · mantém os checkpoints concorrentes visíveis na listagem', async () => {
    const root = projetoTemporario();
    try {
        const checkpoints = await Promise.all(
            Array.from({ length: 12 }, (_, index) => createProjectFileVersion(
                root,
                'index.html',
                `<p>v${index + 1}</p>`,
            )),
        );
        const listed = listProjectFileVersions(root, 'index.html');
        const ids = new Set(listed.versions.map((version) => version.id));

        assert.equal(checkpoints.every((item) => ids.has(item.id)), true);
        assert.equal(listed.versions.filter((version) => version.current).length, 1);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD108 · lista histórico mesmo após remoção do arquivo corrente', async () => {
    const root = projetoTemporario();
    try {
        const checkpoint = await createProjectFileVersion(root, 'index.html', '<p>v1</p>');
        fs.unlinkSync(path.join(root, 'index.html'));
        const result = listProjectFileVersions(root, 'index.html');

        assert.equal(result.current, null);
        assert.deepEqual(result.versions.map((version) => version.id), [checkpoint.id]);
        assert.deepEqual(result.versions.map((version) => version.current), [true]);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD108 · preserva o checkpoint atual quando o arquivo de trabalho vira rascunho', async () => {
    const root = projetoTemporario();
    try {
        const checkpoint = await createProjectFileVersion(
            root,
            'index.html',
            '<p>checkpoint salvo</p>',
        );
        const draft = '<p>rascunho ainda sem checkpoint</p>';
        fs.writeFileSync(path.join(root, 'index.html'), draft);

        const result = listProjectFileVersions(root, 'index.html');
        assert.deepEqual(result.versions.map((version) => version.current), [true]);
        assert.equal(result.versions[0].id, checkpoint.id);
        assert.equal(result.current.sha256, crypto.createHash('sha256').update(draft).digest('hex'));
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD108 · identifica arquivo corrente sem checkpoint e não cria histórico na consulta', () => {
    const root = projetoTemporario();
    try {
        const file = path.join(root, 'index.html');
        fs.writeFileSync(file, '<p>fora do histórico</p>');
        const before = fs.readdirSync(root);

        assert.deepEqual(listProjectFileVersions(root, 'index.html'), {
            versions: [],
            current: {
                sha256: 'a6d0cdfa6c0c62cba4bda2dc5d391a23bbbd2427ffa1dc3b2450c99ff909c520',
                bytes: Buffer.byteLength('<p>fora do histórico</p>'),
            },
        });
        assert.deepEqual(fs.readdirSync(root), before);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('OD108 · propaga índice inválido sem apagar os arquivos de versão', async () => {
    const root = projetoTemporario();
    try {
        await createProjectFileVersion(root, 'index.html', '<p>v1</p>');
        const store = path.join(root, '.versions');
        const entry = fs.readdirSync(store)[0];
        const index = path.join(store, entry, 'index.json');
        fs.writeFileSync(index, '{inválido');

        assert.throws(() => listProjectFileVersions(root, 'index.html'), SyntaxError);
        assert.equal(fs.existsSync(index), true);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// porta de apps/daemon/tests/project-file-versions.test.ts:317
test('OD108 · lista histórico v1 sem inventar digest ou origem', async () => {
    const root = projetoTemporario();
    try {
        const created = await createProjectFileVersion(
            root,
            'legacy.html',
            '<html><body>legacy</body></html>',
            { source: 'ai', origin: { entrySurface: 'unknown' } },
        );
        const indexFile = path.join(diretorioVersoes(root, 'legacy.html'), 'index.json');
        const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
        index[0] = {
            id: created.id,
            version: created.version,
            fileName: 'legacy.html',
            label: created.label,
            sha256: created.sha256,
            bytes: created.bytes,
            createdAt: created.createdAt,
            source: 'ai',
            currentSnapshot: false,
        };
        fs.writeFileSync(indexFile, JSON.stringify(index));

        assert.deepEqual(listProjectFileVersions(root, 'legacy.html'), {
            versions: [{ ...index[0], current: true }],
            current: {
                sha256: created.sha256,
                bytes: Buffer.byteLength('<html><body>legacy</body></html>'),
            },
        });
        assert.equal('origin' in listProjectFileVersions(root, 'legacy.html').versions[0], false);
        assert.equal('contentDigest' in listProjectFileVersions(root, 'legacy.html').versions[0], false);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// porta de apps/daemon/tests/project-file-versions.test.ts:507
test('OD108 · lista histórico já movido para o caminho novo do HTML', async () => {
    const root = projetoTemporario();
    try {
        const oldName = 'foo.html';
        const newName = 'nested/bar.html';
        const created = await createProjectFileVersion(
            root,
            oldName,
            '<html><body>first</body></html>',
            { source: 'ai', promptSource: 'message' },
        );
        const oldStore = diretorioVersoes(root, oldName);
        const newStore = diretorioVersoes(root, newName);
        fs.mkdirSync(path.dirname(newStore), { recursive: true });
        fs.renameSync(oldStore, newStore);
        const indexFile = path.join(newStore, 'index.json');
        const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
        index[0].fileName = newName;
        fs.writeFileSync(indexFile, JSON.stringify(index));
        fs.mkdirSync(path.dirname(path.join(root, newName)), { recursive: true });
        fs.renameSync(path.join(root, oldName), path.join(root, newName));

        const renamed = listProjectFileVersions(root, newName);
        assert.equal(listProjectFileVersions(root, oldName).versions.length, 0);
        assert.deepEqual(renamed.versions.map((item) => item.id), [created.id]);
        assert.equal(renamed.versions[0].fileName, newName);
        assert.equal(renamed.versions[0].current, true);
    }
    finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
