import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProjectExportManifest } from '../servidor/estudio/exportar/exportar.mjs';

const projectId = 'export-manifest-123';
const artifact = (overrides = {}) => ({
    version: 1,
    kind: 'html',
    title: 'Reviewed prototype',
    entry: 'index.html',
    renderer: 'html',
    status: 'complete',
    exports: ['html', 'zip'],
    primary: true,
    supportingFiles: ['styles.css', 'assets/logo.svg', 'missing.png'],
    updatedAt: '2026-05-28T00:00:00.000Z',
    ...overrides,
});
const file = (name, values = {}) => ({ name, kind: 'text', ...values });
const manifest = (project, files) => buildProjectExportManifest({ projectId, project, files });

test('OD125 · lista arquivos, roles, razões e metadados sem sidecars', () => {
    const result = manifest({ name: 'Export manifest project', metadata: { entryFile: 'index.html' } }, [
        file('styles.css'),
        file('assets/logo.svg', { kind: 'image' }),
        file('index.html', { artifactManifest: artifact() }),
    ]);
    assert.equal(result.schema, 'open-design.project-export-manifest.v1');
    assert.equal(result.projectName, 'Export manifest project');
    assert.equal(result.entryFile, 'index.html');
    assert.deepEqual(result.files.map((item) => item.name), [
        'assets/logo.svg', 'index.html', 'styles.css',
    ]);
    assert.equal(result.files.find((item) => item.name === 'index.html').role, 'entry');
    assert.deepEqual(result.files.find((item) => item.name === 'styles.css').reasons,
        ['artifact-supporting-file']);
    assert.deepEqual(result.artifacts[0].supportingFiles, ['assets/logo.svg', 'styles.css']);
    assert.equal(result.files.some((item) => item.name.endsWith('.artifact.json')), false);
    assert.ok(Number.isFinite(Date.parse(result.generatedAt)));
});

test('OD125 · primary string resolve referência relativa à raiz do projeto', () => {
    const result = manifest({ name: 'Project' }, [
        file('reviewed.html', { kind: 'html' }),
        file('preview/wrapper.html', {
            artifactManifest: artifact({ primary: 'reviewed.html', entry: undefined }),
        }),
    ]);
    assert.equal(result.entryFile, 'reviewed.html');
    assert.equal(result.files.find((item) => item.name === 'reviewed.html').role, 'entry');
});

test('OD125 · entry string resolve referência relativa à raiz sem primary', () => {
    const result = manifest({}, [
        file('index.html', { kind: 'html' }),
        file('reviewed.html', { kind: 'html' }),
        file('preview/wrapper.html', {
            artifactManifest: artifact({ primary: undefined, entry: 'reviewed.html' }),
        }),
    ]);
    assert.equal(result.entryFile, 'reviewed.html');
    assert.ok(result.files.find((item) => item.name === 'reviewed.html')
        .reasons.includes('artifact-entry'));
});

test('OD125 · referências renomeadas continuam entry e supporting do artefato', () => {
    const result = manifest({}, [
        file('index.html', { kind: 'html' }),
        file('reviewed-renamed.html', { kind: 'html' }),
        file('preview/wrapper.html', {
            artifactManifest: artifact({
                entry: 'reviewed-renamed.html',
                primary: 'reviewed-renamed.html',
                supportingFiles: ['reviewed-renamed.html'],
            }),
        }),
    ]);
    const renamed = result.files.find((item) => item.name === 'reviewed-renamed.html');
    assert.equal(result.entryFile, 'reviewed-renamed.html');
    assert.equal(renamed.role, 'entry');
    for (const reason of ['artifact-entry', 'artifact-primary', 'artifact-supporting-file', 'project-entry-file']) {
        assert.ok(renamed.reasons.includes(reason));
    }
    assert.deepEqual(result.artifacts.find((item) => item.file === 'preview/wrapper.html')
        .supportingFiles, ['reviewed-renamed.html']);
});

test('OD125 · referências movidas fora do diretório do wrapper usam caminho de projeto atualizado', () => {
    const result = manifest({}, [
        file('index.html', { kind: 'html' }),
        file('reviewed.html', { kind: 'html' }),
        file('preview/wrapper.html', {
            artifactManifest: artifact({
                entry: '../reviewed.html',
                primary: '../reviewed.html',
                supportingFiles: ['../reviewed.html'],
            }),
        }),
    ]);
    assert.equal(result.entryFile, 'reviewed.html');
    assert.equal(result.files.find((item) => item.name === 'reviewed.html').role, 'entry');
});

test('OD125 · recusa ID inválido antes de montar o manifesto', () => {
    assert.throws(
        () => buildProjectExportManifest({ projectId: 'bad:id', project: {}, files: [] }),
        (error) => error.status === 400,
    );
});

test('OD125 · recusa projeto de pasta importada em modo sandbox', () => {
    assert.throws(
        () => buildProjectExportManifest({
            projectId,
            project: { importedFolder: true, sandboxMode: true },
            files: [],
        }),
        /imported-folder projects.*OD_SANDBOX_MODE/i,
    );
});
