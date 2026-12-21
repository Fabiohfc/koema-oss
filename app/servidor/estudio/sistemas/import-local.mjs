import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildDesignTokenContract,
  createDesignTokenEvidenceCollector,
} from './tokens.mjs';

const IGNORED_DIRS = new Set([
  '.git', '.hg', '.next', '.nuxt', '.od', '.tmp', 'build', 'coverage',
  'dist', 'node_modules', 'out', 'target',
]);
const READABLE_EXTENSIONS = /\.(css|scss|sass|less|json|html|md|tsx|jsx|vue|svelte)$/i;
const COMPONENT_EXTENSIONS = /\.(tsx|jsx|vue|svelte)$/i;
const STYLE_EXTENSIONS = /\.(css|scss|sass|less)$/i;
const ASSET_EXTENSIONS = /\.(svg|png|jpe?g|webp|ico)$/i;
const FONT_EXTENSIONS = /\.(woff2?|ttf|otf)$/i;

// porta de apps/daemon/src/design-systems/import.ts:119
export async function importLocalDesignSystemProject(sourceInput, userRoot, options = {}) {
  const source = fs.realpathSync(sourceInput);
  if (!fs.statSync(source).isDirectory()) {
    throw new Error('local project path must be a directory');
  }

  const files = walkProject(source).filter(file => !isIgnored(file.path));
  const readable = files.filter(file => READABLE_EXTENSIONS.test(file.path));
  // porta de apps/daemon/src/plugins/atoms/design-extract.ts:59
  const evidence = createDesignTokenEvidenceCollector();
  for (const file of readable) {
    const language = path.extname(file.path).slice(1).toLowerCase();
    evidence.scanText({ text: readText(file.absolute), file: file.path, language });
  }
  const evidenceReport = evidence.toReport();
  const packageInfo = readJson(path.join(source, 'package.json'));
  const displayName = cleanDisplayName(
    options.name ?? packageInfo.name ?? options.fallbackName ?? path.basename(source),
  );
  const id = await reserveSlug(userRoot, slugify(displayName), options.reservedIds);
  const outputDir = path.join(userRoot, id);
  const projectText = readable.map(file => readText(file.absolute)).join('\n');
  const sourceTokens = extractCssVariables(files);
  const generatedAt = options.now ?? new Date();
  const contract = buildDesignTokenContract({ sourceTokens, generatedAt });
  const colors = unique([...projectText.matchAll(/#[0-9a-f]{3,8}\b/gi)]
    .map(match => match[0]));
  const components = readable.filter(file => COMPONENT_EXTENSIONS.test(file.path));
  const design = renderDesignMarkdown(displayName, packageInfo, sourceTokens, components);
  const usage = renderUsageMarkdown(displayName);
  const componentHtml = renderComponentsHtml(contract.tokensCss, components);
  const componentManifest = {
    schemaVersion: 1,
    brandId: id,
    source: { componentsHtml: 'components.html', tokensCss: 'tokens.css' },
  };
  const tokenJson = renderTokenJson(contract);
  const previewFiles = renderPreviewFiles(displayName, contract, colors, componentHtml);
  const scannedFiles = readable.map(file => ({
    path: file.path,
    kind: STYLE_EXTENSIONS.test(file.path)
      ? 'style'
      : COMPONENT_EXTENSIONS.test(file.path) ? 'component' : 'text',
  }));
  const sourceTokenData = renderSourceTokens(sourceTokens);
  const snippets = renderSnippets(components);
  const manifest = renderManifest({
    id, displayName, source, generatedAt, options, packageInfo,
    previewPages: Object.keys(previewFiles),
  });
  const writes = renderFiles({
    usage, design, contract, tokenJson, evidenceReport, componentHtml, componentManifest,
    previewFiles, scannedFiles, sourceTokens, sourceTokenData, snippets, manifest,
  });

  for (const [relative, content] of Object.entries(writes)) {
    writeFile(outputDir, relative, content);
  }
  copyProjectFiles(files, outputDir);

  const copied = files.filter(file => ASSET_EXTENSIONS.test(file.path) || FONT_EXTENSIONS.test(file.path));
  return {
    id,
    dir: outputDir,
    files: [...Object.keys(writes), ...copied.map(copiedRelativePath)],
  };
}

function walkProject(root) {
  const files = [];
  const queue = [root];
  while (queue.length > 0 && files.length < 900) {
    const directory = queue.shift();
    let entries = [];
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.storybook') continue;
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) queue.push(absolute);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        const size = fs.statSync(absolute).size;
        if (size > 512 * 1024) continue;
        files.push({ absolute, path: relative, size });
      } catch {
        // Ignore files that disappear during scanning.
      }
    }
  }
  return files;
}

function isIgnored(relative) {
  return relative.split('/').some(part => IGNORED_DIRS.has(part));
}

function extractCssVariables(files) {
  const tokens = [];
  for (const file of files.filter(item => STYLE_EXTENSIONS.test(item.path))) {
    const body = readText(file.absolute);
    const pattern = /--([\w-]+)\s*:\s*([^;{}\n]+)/g;
    let match;
    while ((match = pattern.exec(body))) {
      tokens.push({
        name: `--${match[1]}`,
        value: match[2].trim(),
        source: file.path,
        line: body.slice(0, match.index).split('\n').length,
      });
    }
  }
  return tokens.slice(0, 80);
}

function renderDesignMarkdown(name, packageInfo, tokens, components) {
  const lines = [
    '---', `name: ${name}`, 'category: Imported', '---', '',
    `# ${name}`, '', packageInfo.description || 'Imported local project.', '',
    '## Source tokens', '',
  ];
  for (const token of tokens) {
    lines.push(`- \`${token.name}: ${token.value}\` (${token.source})`);
  }
  lines.push('', '## Components', '');
  for (const component of components) {
    const name = path.basename(component.path, path.extname(component.path));
    lines.push(`- ${name}: \`${component.path}\``);
  }
  return `${lines.join('\n')}\n`;
}

function renderUsageMarkdown(name) {
  return [
    `# ${name} usage`, '', 'Auto-generated by OpenDesign importer.', '',
    '## Read Order', '', '1. DESIGN.md', '2. tokens.css',
    '3. source/tokens.source.json', '4. source/token-contract.report.json', '',
  ].join('\n');
}

function renderComponentsHtml(tokensCss, components) {
  const sections = components.map(file => `<section>${escapeHtml(file.path)}</section>`).join('');
  return `<!doctype html><html><head><style>${tokensCss}</style></head>`
    + `<body><h1>Component fixture</h1>${sections}</body></html>`;
}

function renderTokenJson(contract) {
  const tokens = contract.bindings.map(binding => ({
    ...binding,
    type: tokenType(binding.name),
  }));
  return JSON.stringify({
    format: 'od-design-tokens/v1', contract: 'TOKEN_SCHEMA', tokens,
    report: contract.report,
  }, null, 2);
}

function tokenType(name) {
  if (name.includes('font')) return 'font';
  if (name.includes('radius')) return 'radius';
  if (name.includes('space')) return 'spacing';
  return 'color';
}

function renderPreviewFiles(name, contract, colors, componentHtml) {
  const typography = contract.bindings.filter(item => item.name.includes('font'));
  const spacing = contract.bindings.filter(item => item.name.includes('space'));
  return {
    'colors.html': previewPage(name, 'colors', colors.join('\n')),
    'typography.html': previewPage(name, 'typography', typography.map(x => x.value).join('\n')),
    'spacing.html': previewPage(name, 'spacing', spacing.map(x => x.value).join('\n')),
    'components-buttons.html': componentHtml,
    'components-inputs.html': componentHtml,
    'app.html': componentHtml,
  };
}

function previewPage(name, section, body) {
  return `<!doctype html><title>${escapeHtml(name)} ${section}</title><pre>${escapeHtml(body)}</pre>`;
}

function renderSourceTokens(tokens) {
  const aliases = {
    'color-primary': 'accent',
    'color-background': 'bg',
    'color-foreground': 'fg',
    'radius-card': 'radius-md',
  };
  return {
    tokenCount: tokens.length,
    tokens: tokens.map(token => ({
      ...token,
      normalizedRole: aliases[token.name.slice(2)]
        || token.name.replace(/^--(?:color-)?/, ''),
    })),
  };
}

function renderSnippets(components) {
  return components.map(file => {
    const extension = path.extname(file.path).toLowerCase();
    const basename = path.basename(file.path, path.extname(file.path));
    return {
      path: `source/snippets/${slugify(basename)}${extension}`,
      role: componentRole(file.path),
      sourcePath: file.path,
      content: readText(file.absolute),
    };
  });
}

function renderManifest({ id, displayName, source, generatedAt, options, packageInfo, previewPages }) {
  const applies = unique(options.craftApplies ?? []);
  return {
    schemaVersion: 'od-design-system-project/v1',
    id,
    name: displayName,
    category: 'Imported',
    source: { type: 'local', path: source, importedAt: generatedAt.toISOString() },
    files: {
      design: 'DESIGN.md', tokens: 'tokens.css', designTokens: 'design-tokens.json',
      tailwind: 'tailwind-v4.css', components: 'components.html',
    },
    usage: 'USAGE.md',
    componentsManifest: 'components.manifest.json',
    importMode: normalizeImportMode(options.importMode),
    assetsDir: 'assets',
    craft: {
      applies,
      suggested: options.importMode === 'verbatim' ? [] : ['color'],
      exemptions: [],
    },
    preview: { dir: 'preview', pages: previewPages },
    sourceFiles: {
      scanned: 'source/scanned-files.json', evidence: 'source/evidence.md',
      tokens: 'source/tokens.source.json', report: 'source/token-contract.report.json',
      snippets: 'source/snippets/INDEX.json',
    },
    fonts: findFontsFromPackage(source),
    description: packageInfo.description,
  };
}

function renderFiles(data) {
  const evidence = [
    '# Source evidence', '', `Scanned ${data.scannedFiles.length} files.`, '',
    ...data.sourceTokens.map(token => `- ${token.name}: ${token.value} — ${token.source}:${token.line}`),
  ].join('\n');
  const tokenIndex = data.snippets.map(({ content, ...entry }) => entry);
  const files = {
    'USAGE.md': data.usage,
    'DESIGN.md': data.design,
    'tokens.css': data.contract.tokensCss,
    'design-tokens.json': data.tokenJson,
    'tailwind-v4.css': renderTailwindCss(),
    'components.html': data.componentHtml,
    'components.manifest.json': JSON.stringify(data.componentManifest, null, 2),
    'manifest.json': JSON.stringify(data.manifest, null, 2),
    'source/scanned-files.json': JSON.stringify({ files: data.scannedFiles }, null, 2),
    'source/evidence.md': evidence,
    'source/tokens.source.json': JSON.stringify(data.sourceTokenData, null, 2),
    'source/token-contract.report.json': JSON.stringify(data.contract.report, null, 2),
    'source/token-evidence.json': JSON.stringify(data.evidenceReport, null, 2),
    'source/snippets/INDEX.json': JSON.stringify({ snippets: tokenIndex }, null, 2),
  };
  for (const [name, content] of Object.entries(data.previewFiles)) {
    files[`preview/${name}`] = content;
  }
  for (const snippet of data.snippets) files[snippet.path] = snippet.content;
  return files;
}

function renderTailwindCss() {
  return '@import "tailwindcss";\n'
    + '@import "./tokens.css";\n'
    + '@theme {\n  --color-accent: var(--accent);\n'
    + '  --radius-md: var(--radius-md);\n}\n';
}

function copyProjectFiles(files, outputDir) {
  for (const file of files.filter(item => ASSET_EXTENSIONS.test(item.path))) {
    writeFile(outputDir, `assets/${path.basename(file.path)}`, fs.readFileSync(file.absolute));
  }
  for (const file of files.filter(item => FONT_EXTENSIONS.test(item.path))) {
    writeFile(outputDir, `fonts/${path.basename(file.path).toLowerCase()}`,
      fs.readFileSync(file.absolute));
  }
}

async function reserveSlug(root, base, reserved = []) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const used = new Set(reserved);
  for (let index = 1; index < 10000; index += 1) {
    const id = index === 1 ? base : `${base}-${index}`;
    if (used.has(id) || fs.existsSync(path.join(root, id))) continue;
    try {
      fs.mkdirSync(path.join(root, id), { mode: 0o700 });
      return id;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  throw new Error('unable to reserve design system id');
}

function writeFile(root, relative, content) {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const temporary = `${target}.tmp-${crypto.randomBytes(5).toString('hex')}`;
  fs.writeFileSync(temporary, content, { mode: 0o600, flag: 'wx' });
  fs.renameSync(temporary, target);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

function cleanDisplayName(value) {
  return String(value).replace(/^@[^/]+\//, '').replace(/[-_]+/g, ' ')
    .trim().replace(/\b\w/g, letter => letter.toLowerCase());
}

function slugify(value) {
  return String(value).toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'imported';
}

function normalizeImportMode(value) {
  return ['normalized', 'hybrid', 'verbatim'].includes(value) ? value : 'hybrid';
}

function findFontsFromPackage(source) {
  return walkProject(source).filter(file => FONT_EXTENSIONS.test(file.path)).map(file => {
    const family = path.basename(file.path, path.extname(file.path)).replace(/[-_]+/g, ' ');
    return { family, file: `fonts/${path.basename(file.path).toLowerCase()}` };
  });
}

function copiedRelativePath(file) {
  const folder = FONT_EXTENSIONS.test(file.path) ? 'fonts' : 'assets';
  return `${folder}/${path.basename(file.path).toLowerCase()}`;
}

function componentRole(relative) {
  const name = path.basename(relative).toLowerCase();
  if (name.includes('button')) return 'button';
  if (name.includes('input')) return 'input';
  if (name.includes('card')) return 'card';
  return 'component';
}

function escapeHtml(value) {
  const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, character => escaped[character]);
}

function unique(values) {
  return [...new Set(values)];
}
