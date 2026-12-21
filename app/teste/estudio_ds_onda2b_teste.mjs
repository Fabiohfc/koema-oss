import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ds from '../servidor/estudio/sistemas-od.mjs';

const factory = fileURLToPath(new URL('../servidor/estudio/od/design-systems/', import.meta.url));
const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od2b-'));
const writeSystem = (root, id, design, manifest) => {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'DESIGN.md'), design);
  if (manifest) fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  return dir;
};
const catalog = root => ds.criarCatalogoDesignSystems({ fabrica: factory, raiz: root });

// Ported from apps/daemon/tests/design-systems/index.test.ts and frontmatter.test.ts.
test('OD032 · lista sistemas bundled como publicados e não editáveis', () => {
  const root = temporary();
  try {
    writeSystem(root, 'acme', '# Acme\n\n> Category: Custom\n> Surface: web\n\nAcme brand.\n');
    const rows = ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).listar();
    assert.deepEqual(rows, [{ id: 'acme', nome: 'Acme', categoria: 'Custom', resumo: 'Acme brand.',
      swatches: [], origem: 'fabrica' }]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · lista sistemas de fábrica e de usuário junto do sistema Koema', () => {
  const root = temporary();
  try {
    writeSystem(root, 'factory-one', '# Factory one');
    writeSystem(path.join(root, 'sistemas'), 'user-one', '# User one');
    const rows = ds.criarCatalogoDesignSystems({
      fabrica: root,
      raiz: root,
      koema: { id: 'koema', nome: 'Koema' },
    }).listar();
    assert.deepEqual(rows.map(row => [row.id, row.origem]), [
      ['koema', undefined], ['factory-one', 'fabrica'], ['user:user-one', 'usuario'],
    ]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// r48 c23: o seletor da tela usa o `id` da lista; o OD lista o usuário com `idPrefix: 'user:'` (server-services.ts:374),
// então a marca `user:127-0-0-1` tem de sair com esse id. Sem prefixo, o mesmo id de fábrica sombreava a pista.
test('OD032 · sistema do usuário sai como user:<id> e não sombreia a fábrica de mesmo id', () => {
  const root = temporary();
  try {
    writeSystem(root, 'airbnb', '# Airbnb');
    writeSystem(path.join(root, 'sistemas'), 'airbnb', '# Sombra');
    writeSystem(path.join(root, 'sistemas'), '127-0-0-1', '# Marca');
    const rows = ds.criarCatalogoDesignSystems({ fabrica: root, raiz: root }).listar();
    assert.deepEqual(rows.map(row => [row.id, row.nome, row.origem]), [
      ['airbnb', 'Airbnb', 'fabrica'], ['user:127-0-0-1', 'Marca', 'usuario'], ['user:airbnb', 'Sombra', 'usuario'],
    ]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · título, resumo, categoria e superfície vêm do frontmatter quando faltam equivalentes Markdown', () => {
  const root = temporary();
  try {
    writeSystem(root, 'google-only', [
      '---', 'name: Google Material', 'description: A clean material-inspired system.',
      'category: Productivity', 'surface: web', '---', '', 'Rationale without heading.',
    ].join('\n'));
    const [row] = ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).listar();
    assert.equal(row.nome, 'Google Material');
    assert.equal(row.categoria, 'Productivity');
    assert.equal(row.resumo, 'A clean material-inspired system.');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · cores do frontmatter viram swatches quando o corpo não tem hex', () => {
  const root = temporary();
  try {
    writeSystem(root, 'colors-only', [
      '---', 'name: Colors Only', 'colors:', '  background: "#fafafa"', '  text: "#111111"',
      '  accent: "#ff3366"', '  border: "#dddddd"', '---', '', 'No hex colors here.',
    ].join('\n'));
    assert.deepEqual(ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).listar()[0].swatches,
      ['#fafafa', '#dddddd', '#111111', '#ff3366']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · tabela Markdown de cores fornece os quatro swatches escolhidos', () => {
  const root = temporary();
  try {
    writeSystem(root, 'table-colors', [
      '# Table Colors', '', '## Color', '', '| Role | Token | Hex | Notes |', '| --- | --- | --- | --- |',
      '| Window canvas | `--window-background` | `#1a1a1d` | base |',
      '| Border | `--border` | `#2a2a2e` | rules |', '| Primary text | `--fg` | `#f5f5f7` | |',
      '| Accent | `--accent` | `#0a84ff` | brand |',
    ].join('\n'));
    assert.deepEqual(ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).listar()[0].swatches,
      ['#1a1a1d', '#2a2a2e', '#f5f5f7', '#0a84ff']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · preserva shape e swatches de DESIGN.md legado sem frontmatter', () => {
  const root = temporary();
  try {
    writeSystem(root, 'legacy', [
      '# Design System Inspired by Legacy', '', '> Category: Productivity', '',
      'A productivity-oriented system.', '', '- **Background:** `#ffffff`', '- **Text:** `#222222`',
      '- **Accent:** `#ff3366`', '- **Border:** `#dddddd`',
    ].join('\n'));
    const row = ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).listar()[0];
    assert.equal(row.nome, 'Legacy');
    assert.equal(row.resumo, 'A productivity-oriented system.');
    assert.deepEqual(row.swatches, ['#ffffff', '#dddddd', '#222222', '#ff3366']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · frontmatter incompleto usa swatches do corpo e Markdown vence no título/categoria', () => {
  const root = temporary();
  try {
    writeSystem(root, 'hybrid', [
      '---', 'name: Frontmatter Title', 'category: Frontmatter Category', '---', '',
      '# Markdown H1 Title', '', '> Category: Markdown Category', '', 'Markdown summary.',
      '', '- **Background:** `#ffffff`', '- **Text:** `#222222`', '- **Accent:** `#ff3366`',
      '- **Border:** `#dddddd`',
    ].join('\n'));
    const row = ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).listar()[0];
    assert.equal(row.nome, 'Markdown H1 Title');
    assert.equal(row.categoria, 'Markdown Category');
    assert.deepEqual(row.swatches, ['#ffffff', '#dddddd', '#222222', '#ff3366']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · frontmatter de cores sem nomes reconhecidos cede aos swatches Markdown', () => {
  const root = temporary();
  try {
    writeSystem(root, 'fallback-colors', [
      '---', 'colors:', '  surface: "#121318"', '  on-surface: "#e3e1e9"',
      '  outline: "#999077"', '  primary: "#fff6df"', '---', '',
      '# Totality', '', '> Category: Themed & Unique', '', 'Cosmic premium.', '',
      '- **Background:** `#121318`', '- **Text:** `#e3e1e9`',
      '- **Text Muted:** `#d0c6ab`', '- **Primary:** `#fff6df`',
    ].join('\n'));
    const row = ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).listar()[0];
    assert.deepEqual(row.swatches, ['#121318', '#d0c6ab', '#e3e1e9', '#fff6df']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · mantém listagem funcional com frontmatter malformado ou vazio', () => {
  const root = temporary();
  try {
    writeSystem(root, 'malformed', '---\n: invalid\n---\n# Still visible\n\n> Category: Legacy\n\nVisible body.');
    writeSystem(root, 'empty', '---\n---\n# Empty metadata\n\nBody remains visible.');
    const rows = ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).listar();
    assert.deepEqual(rows.map(row => row.id).sort(), ['empty', 'malformed']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · retorna DESIGN.md integral incluindo delimitadores do frontmatter', () => {
  const root = temporary();
  try {
    const body = '---\nname: Verbatim\n---\n# Verbatim\n\nExact body.';
    writeSystem(root, 'verbatim', body);
    assert.equal(ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).ler('verbatim'), body);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · não trava ao listar markdown com sequência patológica de marcadores', () => {
  const root = temporary();
  try {
    writeSystem(root, 'acme', `# Acme\n\n${'*'.repeat(24000)}\n`);
    const start = performance.now();
    assert.equal(ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).listar()[0].id, 'acme');
    assert.ok(performance.now() - start < 1000);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD032 · seletor do Estúdio consome o catálogo completo de sistemas', () => {
  const tela = fs.readFileSync(new URL('../src/v2/criar/Estudio.tsx', import.meta.url), 'utf8');
  assert.match(tela, /pega<SistemaDesign\[]>\('estudio\/sistemas'\)/);
  assert.match(tela, /\(sistemas \|\| \[\]\)\.map\(/);
  assert.doesNotMatch(tela, /pega<Sobre>\('d\/sobre'\)/);
});

// Ported from apps/daemon/tests/design-systems/index.test.ts.
test('OD033 · lê sistema de design com id prefixado e recusa traversal', () => {
  const root = temporary();
  const userRoot = temporary();
  try {
    writeSystem(root, 'acme', '# Acme\n\nPublished.\n');
    writeSystem(path.join(userRoot, 'sistemas'), 'acme', '# User Acme');
    const c = ds.criarCatalogoDesignSystems({ fabrica: root, raiz: userRoot });
    assert.match(c.ler('acme', 'design'), /# Acme/);
    assert.match(c.ler('user:acme', 'design'), /# User Acme/);
    assert.equal(c.ler('../package', 'design'), null);
    assert.equal(c.ler('user:../package', 'design'), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(userRoot, { recursive: true, force: true });
  }
});

test('OD033 · manifesto muda caminho do DESIGN.md sem perder o corpo', () => {
  const root = temporary();
  try {
    const dir = writeSystem(root, 'custom', '# Custom design body');
    fs.writeFileSync(path.join(dir, 'DESIGN.md'), 'wrong');
    fs.writeFileSync(path.join(dir, 'CUSTOM.md'), '# Manifest body');
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ files: { design: 'CUSTOM.md' } }));
    assert.equal(ds.criarCatalogoDesignSystems({ fabrica: root, raiz: temporary() }).ler('custom'), '# Manifest body');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// Ported from apps/daemon/tests/design-systems/assets.test.ts.
test('OD035 · lê tokens e componentes presentes de forma independente', () => {
  const root = temporary();
  try {
    const dir = writeSystem(root, 'both', '# Both');
    fs.writeFileSync(path.join(dir, 'tokens.css'), ':root { --bg: #fff; }');
    fs.writeFileSync(path.join(dir, 'components.html'), '<button>fixture</button>');
    const both = catalog(root).lerAssets('both');
    assert.equal(both.tokensCss, ':root { --bg: #fff; }');
    assert.equal(both.fixtureHtml, '<button>fixture</button>');
    const onlyTokensDir = writeSystem(root, 'tokens-only', '# Tokens');
    fs.writeFileSync(path.join(onlyTokensDir, 'tokens.css'), ':root { --x: 1; }');
    assert.equal(catalog(root).lerAssets('tokens-only').tokensCss, ':root { --x: 1; }');
    assert.equal(catalog(root).lerAssets('tokens-only').fixtureHtml, undefined);
    const onlyHtmlDir = writeSystem(root, 'html-only', '# HTML');
    fs.writeFileSync(path.join(onlyHtmlDir, 'components.html'), '<p>only</p>');
    assert.equal(catalog(root).lerAssets('html-only').tokensCss, undefined);
    assert.equal(catalog(root).lerAssets('html-only').fixtureHtml, '<p>only</p>');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD035 · missing files and missing system are optional', () => {
  const root = temporary();
  try {
    writeSystem(root, 'prose-only', '# Prose');
    assert.deepEqual(catalog(root).lerAssets('prose-only'), {
      usageMd: undefined, tokensCss: undefined, fixtureHtml: undefined,
    });
    assert.deepEqual(catalog(root).lerAssets('missing'), {});
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD035 · manifesto declara caminho dos tokens e componentes opcionais ausentes', () => {
  const root = temporary();
  try {
    const dir = writeSystem(root, 'tokens-project', '# Tokens', {
      files: { design: 'DESIGN.md', tokens: 'theme.css' },
    });
    fs.writeFileSync(path.join(dir, 'theme.css'), ':root { --accent: #2F6FEB; }');
    const assets = catalog(root).lerAssets('tokens-project');
    assert.equal(assets.tokensCss, ':root { --accent: #2F6FEB; }');
    assert.equal(assets.fixtureHtml, undefined);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD035 · erro de leitura diferente de arquivo ausente aparece ao chamador', () => {
  const root = temporary();
  try {
    const dir = writeSystem(root, 'broken', '# Broken');
    fs.mkdirSync(path.join(dir, 'tokens.css'));
    assert.throws(() => catalog(root).lerAssets('broken'), /EISDIR|directory/i);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// Ported from apps/daemon/tests/design-systems/assets.test.ts.
test('OD034 · informa manifesto e arquivos declarados no pacote', () => {
  const root = temporary();
  try {
    const dir = writeSystem(root, 'hybrid', '# Hybrid', {
      schemaVersion: 'od-design-system-project/v1', id: 'hybrid', name: 'Hybrid',
      files: { design: 'DESIGN.md', tokens: 'tokens.css', components: 'components.html' },
      usage: 'USAGE.md', preview: { pages: [{ path: 'preview/colors.html' }] },
    });
    fs.writeFileSync(path.join(dir, 'tokens.css'), ':root { --x: 1; }');
    fs.writeFileSync(path.join(dir, 'components.html'), '<button>fixture</button>');
    fs.writeFileSync(path.join(dir, 'USAGE.md'), 'Use cache first.');
    fs.mkdirSync(path.join(dir, 'preview'));
    fs.writeFileSync(path.join(dir, 'preview/colors.html'), '<p>colors</p>');
    const info = catalog(root).lerPackageInfo('hybrid');
    assert.equal(info.manifest.name, 'Hybrid');
    assert.ok(info.availableFiles.includes('preview/colors.html'));
    assert.ok(info.availableFiles.includes('tokens.css'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD035 · classifica assets de preview, componentes e sistema', () => {
  const root = temporary();
  try {
    const dir = writeSystem(root, 'hybrid', '# Hybrid');
    fs.mkdirSync(path.join(dir, 'preview'));
    fs.mkdirSync(path.join(dir, 'components'));
    fs.writeFileSync(path.join(dir, 'preview/colors.html'), 'colors');
    fs.writeFileSync(path.join(dir, 'components/buttons.html'), 'buttons');
    fs.writeFileSync(path.join(dir, 'tokens.css'), ':root {}');
    const assets = catalog(root).ler('hybrid', 'assets');
    assert.ok(assets.some(asset => asset.path === 'preview/colors.html' && asset.kind === 'preview'));
    assert.ok(assets.some(asset => asset.path === 'components/buttons.html' && asset.kind === 'components'));
    assert.ok(assets.some(asset => asset.path === 'tokens.css' && asset.kind === 'system'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD034 · package info ausente ou id inseguro não vaza caminhos', () => {
  const root = temporary();
  try {
    writeSystem(root, 'legacy', '# Legacy');
    assert.equal(catalog(root).lerPackageInfo('legacy'), null);
    assert.equal(catalog(root).lerPackageInfo('../secret'), null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// Ported from apps/daemon/tests/design-systems/index.test.ts and asset-sync.test.ts.
test('OD036 · cria pacote de usuário e rejeita id repetido ou inválido', () => {
  const root = temporary();
  try {
    const created = ds.createUserDesignSystem({ root, id: 'acme-product', name: 'Acme Product',
      designMd: '# Acme Product', files: { generated: { 'tokens.css': ':root {}' } } });
    assert.equal(created.nome, 'Acme Product');
    assert.ok(fs.existsSync(path.join(root, 'acme-product', 'manifest.json')));
    assert.throws(() => ds.createUserDesignSystem({ root, id: 'acme-product' }), /já existe/);
    assert.throws(() => ds.createUserDesignSystem({ root, id: '../escape' }), /id inválido/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD036 · remove rascunho parcial se uma escrita posterior falha', () => {
  const root = temporary();
  try {
    assert.throws(() => ds.createUserDesignSystem({ root, id: 'partial',
      files: { generated: { 'bad/../path': 'x' } } }));
    assert.equal(fs.existsSync(path.join(root, 'partial')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD036 · preserva diretório vencedor quando a reserva concorrente falha', () => {
  const root = temporary();
  try {
    const winner = path.join(root, 'acme-product');
    fs.mkdirSync(winner, { recursive: true });
    fs.writeFileSync(path.join(winner, 'winner.txt'), 'keep winner');
    assert.throws(() => ds.createUserDesignSystem({ root, id: 'acme-product' }), /já existe|EEXIST/);
    assert.equal(fs.readFileSync(path.join(winner, 'winner.txt'), 'utf8'), 'keep winner');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD037 · atualiza documento e arquivos gerados, preservando arquivo editado pelo usuário', () => {
  const root = temporary();
  try {
    ds.createUserDesignSystem({ root, id: 'retention', name: 'Retention',
      designMd: '# Retention', files: { generated: { 'tokens.css': 'generated' } } });
    fs.writeFileSync(path.join(root, 'retention', 'tokens.css'), 'manual edit');
    const result = ds.updateUserDesignSystem({ root, id: 'retention', designMd: '# Retention Pro',
      files: { generated: { 'tokens.css': 'replacement' } } });
    assert.match(result.system.design, /Retention Pro/);
    assert.deepEqual(result.written, []);
    assert.equal(fs.readFileSync(path.join(root, 'retention', 'tokens.css'), 'utf8'), 'manual edit');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD037 · retorna null para sistema inexistente e rejeita id inválido', () => {
  const root = temporary();
  try {
    assert.throws(() => ds.updateUserDesignSystem({ root, id: '../nope' }), /id inválido/);
    assert.throws(() => ds.updateUserDesignSystem({ root, id: 'missing' }), /não encontrado/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD037 · atualiza arquivo gerado sem edição manual', () => {
  const root = temporary();
  try {
    ds.createUserDesignSystem({ root, id: 'refresh', designMd: '# Refresh',
      files: { generated: { 'tokens.css': 'generated v1' } } });
    const result = ds.updateUserDesignSystem({ root, id: 'refresh', designMd: '# Refresh updated',
      files: { generated: { 'tokens.css': 'generated v2' } } });
    assert.deepEqual(result.written, ['tokens.css']);
    assert.equal(fs.readFileSync(path.join(root, 'refresh', 'tokens.css'), 'utf8'), 'generated v2');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// Ported from apps/daemon/tests/design-systems/asset-sync.test.ts.
test('OD039 · sincroniza brand.json/assets sem copiar metadados privados', () => {
  const root = temporary();
  try {
    ds.createUserDesignSystem({ root, id: 'acme', designMd: '# Acme' });
    const brand = Buffer.from('{"name":"Acme","colors":[]}');
    const result = ds.syncUserDesignSystemAssetsFromFiles({ root, id: 'acme', files: [
      { path: 'brand.json', content: brand },
      { path: 'assets/logo.svg', content: Buffer.from('<svg>logo</svg>') },
      { path: 'open-design.json', content: Buffer.from('private') },
    ] });
    assert.deepEqual(result.synced, ['brand.json', 'assets/logo.svg']);
    assert.equal(fs.readFileSync(path.join(root, 'acme', 'brand.json'), 'utf8'), brand.toString());
    assert.equal(fs.readFileSync(path.join(root, 'acme', 'assets', 'logo.svg'), 'utf8'), '<svg>logo</svg>');
    assert.equal(fs.existsSync(path.join(root, 'acme', 'open-design.json')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD039 · sincroniza asset real, retira fingerprint e adota modo agent-managed', () => {
  const root = temporary();
  try {
    ds.createUserDesignSystem({ root, id: 'acme', designMd: '# Acme',
      files: { generated: { 'assets/logo.svg': '<svg>placeholder</svg>' } } });
    const ledgerPath = path.join(root, 'acme', '.od-generated.json');
    const realLogo = Buffer.from('<svg>real agent logo</svg>');
    const result = ds.syncUserDesignSystemAssetsFromFiles({ root, id: 'acme', files: [
      { path: 'assets/logo.svg', content: realLogo },
    ] });
    assert.deepEqual(result.synced, ['assets/logo.svg']);
    assert.deepEqual(fs.readFileSync(path.join(root, 'acme', 'assets', 'logo.svg')), realLogo);
    assert.equal(JSON.parse(fs.readFileSync(ledgerPath, 'utf8'))['assets/logo.svg'], undefined);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'acme', 'metadata.json'), 'utf8')).artifactMode,
      'agent-managed');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD039 · mantém o asset real após atualização posterior do sistema', () => {
  const root = temporary();
  try {
    ds.createUserDesignSystem({ root, id: 'acme', designMd: '# Acme',
      files: { generated: { 'assets/logo.svg': '<svg>placeholder</svg>' } } });
    const realLogo = Buffer.from('<svg>real logo</svg>');
    ds.syncUserDesignSystemAssetsFromFiles({ root, id: 'acme', files: [
      { path: 'assets/logo.svg', content: realLogo },
    ] });
    ds.updateUserDesignSystem({ root, id: 'acme', designMd: '# Updated',
      files: { generated: { 'assets/logo.svg': '<svg>replacement</svg>' } } });
    assert.deepEqual(fs.readFileSync(path.join(root, 'acme', 'assets', 'logo.svg')), realLogo);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD039 · ignora caminhos fora de assets e não muda modo se nada foi aceito', () => {
  const root = temporary();
  try {
    ds.createUserDesignSystem({ root, id: 'acme', designMd: '# Acme' });
    const result = ds.syncUserDesignSystemAssetsFromFiles({ root, id: 'acme', files: [
      { path: 'DESIGN.md', content: Buffer.from('forbidden') },
      { path: '../outside', content: Buffer.from('forbidden') },
    ] });
    assert.deepEqual(result.synced, []);
    assert.match(fs.readFileSync(path.join(root, 'acme', 'DESIGN.md'), 'utf8'), /Acme/);
    assert.notEqual(JSON.parse(fs.readFileSync(path.join(root, 'acme', 'metadata.json'), 'utf8')).artifactMode,
      'agent-managed');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OD039 · ids sem pacote conhecido retornam sem sincronizar', () => {
  const root = temporary();
  try {
    assert.deepEqual(ds.syncUserDesignSystemAssetsFromFiles({ root, id: 'unknown', files: [
      { path: 'assets/logo.svg', content: Buffer.from('x') },
    ] }), { synced: [] });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

const frontmatterData = source => ds.parseFrontmatter(`---\n${source}\n---\n`).data;

test('OD032 · parseFrontmatter converte números inteiros e decimais', () => {
  assert.deepEqual(frontmatterData('a: 42\nb: -7\nc: 3.14'), { a: 42, b: -7, c: 3.14 });
});

test('OD032 · parseFrontmatter converte booleanos e nulos', () => {
  assert.deepEqual(frontmatterData('a: true\nb: false\nc: null\nd: ~'), {
    a: true, b: false, c: null, d: null,
  });
});

test('OD032 · parseFrontmatter converte inteiros com zero à esquerda', () => {
  assert.deepEqual(frontmatterData('zip: 01234\nid: 007'), { zip: 1234, id: 7 });
});

test('OD032 · parseFrontmatter converte inteiro negativo com zero à esquerda', () => {
  assert.equal(frontmatterData('a: -01').a, -1);
});

test('OD032 · parseFrontmatter trata zero simples como número', () => {
  assert.equal(frontmatterData('a: 0').a, 0);
});

test('OD032 · parseFrontmatter converte decimal com zeros à esquerda', () => {
  assert.equal(frontmatterData('a: 00.5').a, 0.5);
});

test('OD032 · parseFrontmatter aceita zero antes do ponto decimal opcional', () => {
  assert.deepEqual(frontmatterData('a: 0.5\nb: .5'), { a: 0.5, b: 0.5 });
});

test('OD032 · parseFrontmatter remove aspas correspondentes', () => {
  assert.deepEqual(frontmatterData('a: "hello"\nb: \'world\''), { a: 'hello', b: 'world' });
});

test('OD032 · parseFrontmatter preserva aspas sem par', () => {
  assert.deepEqual(frontmatterData('a: "\nb: \''), { a: '"', b: "'" });
});

test('OD032 · parseFrontmatter lê sequência sem indentação', () => {
  assert.deepEqual(frontmatterData('tags:\n- a\n- b'), { tags: ['a', 'b'] });
});

test('OD032 · parseFrontmatter lê sequência aninhada sem perder chaves superiores', () => {
  assert.deepEqual(frontmatterData('od:\n  craft:\n    requires:\n    - alpha\n    - beta'), {
    od: { craft: { requires: ['alpha', 'beta'] } },
  });
});

test('OD032 · parseFrontmatter lê sequência sem indentação de objetos', () => {
  assert.deepEqual(frontmatterData('items:\n- k: 1\n  v: 2\n- k: 3'), {
    items: [{ k: 1, v: 2 }, { k: 3 }],
  });
});

test('OD032 · parseFrontmatter retorna ao nível pai após sequência sem indentação', () => {
  assert.deepEqual(frontmatterData('tags:\n- a\n- b\nname: foo'), {
    tags: ['a', 'b'], name: 'foo',
  });
});

test('OD032 · parseFrontmatter continua lendo sequência indentada', () => {
  assert.deepEqual(frontmatterData('tags:\n  - a\n  - b'), { tags: ['a', 'b'] });
});

test('OD032 · parseFrontmatter não divide elementos inline nas vírgulas entre aspas', () => {
  assert.deepEqual(frontmatterData('a: ["a,b", "c"]\nb: [\'x, y\', z]'), {
    a: ['a,b', 'c'], b: ['x, y', 'z'],
  });
});

test('OD032 · parseFrontmatter mantém apóstrofo em item inline sem aspas', () => {
  assert.deepEqual(frontmatterData("tags: [don't, stop]"), { tags: ["don't", 'stop'] });
});

test('OD032 · parseFrontmatter divide arrays inline simples', () => {
  assert.deepEqual(frontmatterData('a: [x, y, z]'), { a: ['x', 'y', 'z'] });
});

test('OD032 · parseFrontmatter remove indentação-base de bloco literal', () => {
  assert.equal(frontmatterData('text: |\n    line one\n    line two').text, 'line one\nline two');
});

test('OD032 · parseFrontmatter preserva indentação relativa de bloco literal', () => {
  assert.equal(frontmatterData('text: |\n  a\n    b').text, 'a\n  b');
});
