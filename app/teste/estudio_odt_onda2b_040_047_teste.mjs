import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as ds from '../servidor/estudio/sistemas-od.mjs';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'odt-040-047-'));
const factory = new URL('../servidor/estudio/od/design-systems/', import.meta.url);

function generateFiles(dir, files, manifest = {}) {
  const writes = Object.entries(files).map(([name, content]) => ({
    targetPath: path.join(dir, name),
    content,
  }));
  const result = ds.filterGeneratedWritesPreservingUserEdits(dir, writes, manifest);
  for (const write of result.writes) {
    fs.mkdirSync(path.dirname(write.targetPath), { recursive: true });
    fs.writeFileSync(write.targetPath, write.content, 'utf8');
  }
  return result.nextManifest;
}

test('OD040 · preserves user-created files and edits when updating', () => {
  const root = temp();
  try {
    const dir = path.join(root, 'kit');
    fs.mkdirSync(dir);
    let manifest = generateFiles(dir, {
      'ui_kits/app/components/App.jsx': 'generated app',
      'src/components/Button.tsx': 'generated button',
    });
    fs.writeFileSync(path.join(dir, 'ui_kits/app/components/App.jsx'), 'MY CUSTOM APP');
    fs.mkdirSync(path.join(dir, 'ui_kits/app/custom'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'ui_kits/app/custom/Panel.jsx'), 'CUSTOM PANEL');

    manifest = generateFiles(dir, {
      'ui_kits/app/components/App.jsx': 'updated app',
      'src/components/Button.tsx': 'updated button',
    }, manifest);

    assert.equal(fs.readFileSync(path.join(dir, 'ui_kits/app/components/App.jsx'), 'utf8'),
      'MY CUSTOM APP');
    assert.equal(fs.readFileSync(path.join(dir, 'ui_kits/app/custom/Panel.jsx'), 'utf8'),
      'CUSTOM PANEL');
    assert.equal(fs.readFileSync(path.join(dir, 'src/components/Button.tsx'), 'utf8'),
      'updated button');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD040 · preserves user edits when accepting a design-system revision', () => {
  const root = temp();
  try {
    const dir = path.join(root, 'kit');
    fs.mkdirSync(dir);
    let manifest = generateFiles(dir, {
      'ui_kits/app/components/App.jsx': 'generated app',
      'src/components/MyButton.tsx': 'generated button',
    });
    fs.writeFileSync(path.join(dir, 'ui_kits/app/components/App.jsx'), 'MY CUSTOM APP');
    fs.writeFileSync(path.join(dir, 'src/components/MyButton.tsx'),
      'export const MyButton = () => null;\n');

    fs.writeFileSync(path.join(dir, 'DESIGN.md'), 'Revised guidance.');
    manifest = generateFiles(dir, {
      'ui_kits/app/components/App.jsx': 'revised app',
      'src/components/MyButton.tsx': 'revised button',
      'README.md': 'revision document',
    }, manifest);

    assert.equal(fs.readFileSync(path.join(dir, 'DESIGN.md'), 'utf8'), 'Revised guidance.');
    assert.equal(fs.readFileSync(path.join(dir, 'ui_kits/app/components/App.jsx'), 'utf8'),
      'MY CUSTOM APP');
    assert.equal(fs.readFileSync(path.join(dir, 'src/components/MyButton.tsx'), 'utf8'),
      'export const MyButton = () => null;\n');
    assert.equal(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'), 'revision document');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD040 · still refreshes untouched generated docs when the title changes', () => {
  const root = temp();
  try {
    const dir = path.join(root, 'kit');
    fs.mkdirSync(dir);
    const manifest = generateFiles(dir, { 'README.md': '# Refresh Kit' });
    generateFiles(dir, { 'README.md': '# Polished System' }, manifest);
    assert.equal(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'), '# Polished System');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD040 · preserves edits when regenerating after README deletion', () => {
  const root = temp();
  try {
    const dir = path.join(root, 'kit');
    fs.mkdirSync(dir);
    const manifest = generateFiles(dir, {
      'README.md': '# Read Path Kit',
      'ui_kits/app/components/App.jsx': 'generated app',
    });
    fs.writeFileSync(path.join(dir, 'ui_kits/app/components/App.jsx'), 'MY CUSTOM APP');
    fs.rmSync(path.join(dir, 'README.md'));
    generateFiles(dir, {
      'README.md': '# Read Path Kit',
      'ui_kits/app/components/App.jsx': 'generated app again',
    }, manifest);
    assert.equal(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'), '# Read Path Kit');
    assert.equal(fs.readFileSync(path.join(dir, 'ui_kits/app/components/App.jsx'), 'utf8'),
      'MY CUSTOM APP');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD040 · keeps a revision file-change to a generated doc across later updates', () => {
  const root = temp();
  try {
    const dir = path.join(root, 'kit');
    fs.mkdirSync(dir);
    const manifest = generateFiles(dir, { 'README.md': '# FileChange Kit' });
    fs.writeFileSync(path.join(dir, 'README.md'), '# Hand-authored README\n\nCustom.\n');
    generateFiles(dir, { 'README.md': '# FileChange Kit Renamed' }, manifest);
    assert.equal(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'),
      '# Hand-authored README\n\nCustom.\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD040 · preserves edits and backfills gaps for legacy systems without a manifest', () => {
  const root = temp();
  try {
    const dir = path.join(root, 'legacy');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'README.md'), 'USER EDITED README');
    const manifest = generateFiles(dir, {
      'README.md': 'generated README',
      'SKILL.md': '# Legacy Renamed',
    });
    assert.equal(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'), 'USER EDITED README');
    assert.equal(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), '# Legacy Renamed');
    assert.deepEqual(Object.keys(manifest), ['SKILL.md']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD040 · refuses generated writes outside the user system root', () => {
  const root = temp();
  try {
    const dir = path.join(root, 'kit');
    fs.mkdirSync(dir);
    assert.throws(() => ds.filterGeneratedWritesPreservingUserEdits(dir, [
      { targetPath: path.join(root, 'escape.txt'), content: 'outside' },
    ], {}));
    assert.equal(fs.existsSync(path.join(root, 'escape.txt')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD040 · UI manual edit preserves generated README on the next refresh', () => {
  const root = temp();
  try {
    ds.createUserDesignSystem({ root, id: 'p03-editor' });
    const directory = path.join(root, 'p03-editor');
    ds.updateUserDesignSystem({ root, id: 'p03-editor', files: { generated: {
      'README.md': 'generated v1\n', 'preview/card.html': '<p>generated v1</p>',
    } } });
    assert.equal(ds.readUserDesignSystemFile({ root, id: 'p03-editor', file: 'README.md' }),
      'generated v1\n');
    ds.updateUserDesignSystem({ root, id: 'p03-editor', files: { manual: {
      'README.md': 'manual edit\n',
    } } });
    ds.updateUserDesignSystem({ root, id: 'p03-editor', files: { generated: {
      'README.md': 'generated v2\n', 'preview/card.html': '<p>generated v2</p>',
    } } });
    assert.equal(fs.readFileSync(path.join(directory, 'README.md'), 'utf8'), 'manual edit\n');
    assert.equal(fs.readFileSync(path.join(directory, 'preview/card.html'), 'utf8'),
      '<p>generated v2</p>');
    assert.throws(() => ds.readUserDesignSystemFile({
      root, id: 'p03-editor', file: '../outside.md',
    }), /caminho inválido/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD041 · extrai swatches de fábrica e evita backtracking patológico', () => {
  for (const [id, expected] of Object.entries({
    stripe: ['#533afd', '#e5edf5', '#061b31', '#1c1e54'],
    airbnb: ['#ffffff', '#f2f2f2', '#ff385c', '#ff385c'],
    airtable: ['#181d26', '#e0e2e6', '#181d26', '#1b61c9'],
  })) {
    const design = fs.readFileSync(new URL(`${id}/DESIGN.md`, factory), 'utf8');
    assert.deepEqual(ds.extractSwatches(design), expected, id);
  }
  const start = performance.now();
  assert.deepEqual(ds.extractSwatches(`${'*'.repeat(24000)}\n`), []);
  assert.ok(performance.now() - start < 1000);
});

test('OD041 · extrai RGB, HSB, grayscale e ignora cores Swift não avaliáveis', () => {
  const raw='static let background = Color(white: 0.1)\nstatic let border = Color(white: 0.5)\nstatic let foreground = Color(red: 0xF4 / 255, green: 0xF4 / 255, blue: 0xF4 / 255)\nstatic let primary = Color(hue: 220 / 360, saturation: 1, brightness: 1)\nlet asset = Color("Accent")';
  assert.deepEqual(ds.extractSwatches(raw),['#1a1a1a','#808080','#f4f4f4','#0055ff']);
});

test('OD042 · escolhe slots por heurística e sinaliza slots ausentes', () => {
  const row = ds.pickSwatchRow([
    { name: 'background', value: '#ffffff' },
    { name: 'text', value: '#111111' },
    { name: 'accent', value: '#ff0000' },
    { name: 'border', value: '#cccccc' },
  ]);
  assert.deepEqual(row, {
    values: ['#ffffff', '#cccccc', '#111111', '#ff0000'],
    filledAllSlots: true,
  });
  assert.equal(ds.pickSwatchRow([]).filledAllSlots, false);
  assert.deepEqual(ds.extractSwatches('sem cores'), []);
});

test('OD043 · parseFrontmatter conserva coerção escalar YAML 1.2', () => {
  const data = src => ds.parseFrontmatter(`---\n${src}\n---\n`).data;
  assert.equal(data('a: 42').a, 42);
  assert.equal(data('a: -7').a, -7);
  assert.equal(data('a: 3.14').a, 3.14);
  assert.deepEqual(data('zip: 01234\nid: 007'), { zip: 1234, id: 7 });
  assert.equal(data('a: -01').a, -1);
  assert.equal(data('a: 0').a, 0);
  assert.equal(data('a: 00.5').a, 0.5);
  assert.deepEqual(data('a: .5\nb: 0.5'), { a: 0.5, b: 0.5 });
  assert.deepEqual(data('a: true\nb: false\nc: null\nd: ~'), {
    a: true, b: false, c: null, d: null,
  });
  assert.equal(data('a: "hello"').a, 'hello');
  assert.equal(data("a: 'world'").a, 'world');
  assert.equal(data('a: "').a, '"');
  assert.equal(data("a: '").a, "'");
});

test('OD043 · parseFrontmatter conserva arrays, objetos e scalars de bloco', () => {
  const data = src => ds.parseFrontmatter(`---\n${src}\n---\n`).data;
  assert.deepEqual(data('tags:\n- a\n- b'), { tags: ['a', 'b'] });
  assert.deepEqual(data('od:\n  craft:\n    requires:\n    - alpha\n    - beta'), {
    od: { craft: { requires: ['alpha', 'beta'] } },
  });
  assert.deepEqual(data('items:\n- k: 1\n  v: 2\n- k: 3').items, [
    { k: 1, v: 2 }, { k: 3 },
  ]);
  assert.deepEqual(data('tags:\n- a\n- b\nname: foo'), { tags: ['a', 'b'], name: 'foo' });
  assert.deepEqual(data('tags:\n  - a\n  - b'), { tags: ['a', 'b'] });
  assert.deepEqual(data('a: ["a,b", "c"]'), { a: ['a,b', 'c'] });
  assert.deepEqual(data("a: ['x, y', z]"), { a: ['x, y', 'z'] });
  assert.deepEqual(data("tags: [don't, stop]"), { tags: ["don't", 'stop'] });
  assert.deepEqual(data('a: [x, y, z]'), { a: ['x', 'y', 'z'] });
  assert.equal(data('text: |\n    line one\n    line two').text, 'line one\nline two');
  assert.equal(data('text: |\n  a\n    b').text, 'a\n  b');
});

test('OD044 · contrato de tokens mapeia aliases, exige fontes e relata valores', () => {
  const contract = ds.buildDesignTokenContract({
    'color-background': '#101014',
    'color-foreground': '#f4f4f5',
    'color-primary': '#ff3366',
    'font-sans': 'Inter, sans-serif',
    radius: '12px',
  });
  assert.equal(contract.report.grade, 'usable');
  assert.match(contract.tokensCss, /--accent: #ff3366/);
  const partial = ds.buildDesignTokenContract({ 'color-primary': '#f36' });
  assert.equal(partial.report.grade, 'needs-review');
  assert.ok(partial.report.missing.includes('--color-background'));
});

test('OD045 · valida referências e recusa cores literais fora do contrato', () => {
  const contract = ds.buildDesignTokenContract({sourceTokens:[]});
  assert.deepEqual(ds.validateDesignTokenOutputs({ tokensCss: contract.tokensCss, fixtureHtml: '<style>a{color:var(--accent)}</style>' }), {ok:true,errors:[],warnings:[]});
  const unknown = ds.validateDesignTokenOutputs({ tokensCss: contract.tokensCss, fixtureHtml: '<style>a{color:var(--evil)}</style>' });
  assert.equal(unknown.ok, false);
  assert.ok(unknown.errors.includes('components.html references undeclared token --evil'));
});

test('OD046 · coletor registra evidência de tokens e localização da origem', () => {
  const collector = ds.createDesignTokenEvidenceCollector();
  collector.scanText({
    file: 'src/theme.css',
    text: ':root {\n --color-brand: #ff3366;\n --font-body: Inter;\n}\n.card { gap: 8px; border-radius: 4px; box-shadow: 0 1px #000; }',
  });
  const report = collector.toReport({ warnings: [], endedAt: '2026-01-01T00:00:00.000Z' });
  assert.deepEqual(report.scannedFiles, ['src/theme.css']);
  assert.ok(report.colors.some(entry => entry.value === '#ff3366'
    && entry.sources.includes('src/theme.css')));
  assert.ok(report.typography.some(entry => entry.value === 'Inter'));
  assert.ok(report.spacing.some(entry => entry.value === '8px'));
  assert.ok(report.radius.some(entry => entry.value === '4px'));
  assert.ok(report.shadow.length);
});

test('OD047 · importa projeto local limitado e produz evidência de cores', () => {
  const root = temp();
  const source = temp();
  try {
    fs.writeFileSync(path.join(source, 'tokens.css'), ':root { color: #112233; }');
    fs.writeFileSync(path.join(source, 'README.md'), '# Projeto Local');
    const result = ds.importLocalDesignSystemProject({ source, root, id: 'importado' });
    assert.ok(result.system);
    assert.deepEqual(result.sourceContext.colors, ['#112233']);
    assert.throws(() => ds.importLocalDesignSystemProject({
      source, root, id: 'outro', limits: { bytes: 1 },
    }), /teto/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(source, { recursive: true, force: true });
  }
});

// r48 c21 · caminho vivo das rotas criar/atualizar: uma atualização só do DESIGN.md (OD037) não roda o gerador e não pode
// zerar o `.od-generated.json`; senão a regeneração seguinte trata o README não editado como do dono e não o atualiza.
test('OD040 · atualizar só o DESIGN.md mantém o ledger; regenerar preserva a edição e atualiza o resto', () => {
  const raiz = temp();
  try {
    const s = ds.criarServicoDesignSystems({ fabrica: factory.pathname, raiz });
    const gerado = v => ({ generated: { 'preview/cartao.html': `<p>gerado ${v}</p>`, 'README.md': `gerado ${v}\n` } });
    s.criarSistema({ id: 'horta', name: 'Horta', designMd: '# Horta\n', files: gerado('v1') });
    s.atualizarSistema({ id: 'horta', designMd: '# Horta\n\nMARCA\n' });
    const dir = path.join(raiz, 'sistemas', 'horta');
    fs.writeFileSync(path.join(dir, 'preview', 'cartao.html'), '<p>editado pelo dono</p>');
    s.atualizarSistema({ id: 'horta', files: gerado('v2') });
    assert.equal(fs.readFileSync(path.join(dir, 'preview', 'cartao.html'), 'utf8'), '<p>editado pelo dono</p>');
    assert.equal(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'), 'gerado v2\n');
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
});
