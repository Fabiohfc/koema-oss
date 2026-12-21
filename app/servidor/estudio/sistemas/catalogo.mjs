import fs from 'node:fs';
import path from 'node:path';
import { parseFrontmatter } from './frontmatter.mjs';

const validId = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

// porta de apps/daemon/src/design-systems/index.ts:320
export function criarCatalogoDesignSystems({ fabrica, raiz, koema = null, extractSwatches = parseSwatches }) {
  const userRoot = path.join(raiz, 'sistemas');

  function catalogEntries(root) {
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && validId.test(entry.name))
      .map(entry => entry.name);
  }

  function readSystem(root, id) {
    if (typeof id !== 'string' || !validId.test(id)) return null;
    const dir = path.join(root, id);
    const manifest = readJson(path.join(dir, 'manifest.json'));
    const designPath = path.join(dir, manifest?.files?.design || 'DESIGN.md');
    let raw;
    try {
      if (!fs.statSync(designPath).isFile()) return null;
      raw = fs.readFileSync(designPath, 'utf8');
    } catch {
      return null;
    }

    const parsed = parseFrontmatter(raw);
    const titleMatch = /^#\s+(.+?)\s*$/m.exec(parsed.body);
    const title = cleanTitle(titleMatch?.[1] || manifest?.name || parsed.data.name || id);
    const markdownSummary = summarize(parsed.body);
    const summary = String(manifest?.description?.trim() || markdownSummary || parsed.data.description || '');
    const markdownCategory = /^>\s*Category:\s*(.+?)\s*$/im.exec(parsed.body)?.[1];
    const category = String(manifest?.category || markdownCategory || parsed.data.category || 'Uncategorized');
    const markdownSwatches = extractSwatches(raw);
    const swatches = frontmatterSwatches(parsed.data, markdownSwatches);
    return { id, title, category, summary, swatches, raw, body: parsed.body, frontmatter: parsed.data,
      manifest: manifest || {}, dir, files: listFiles(dir) };
  }

  function systemRoot(id) {
    const cleanId = normalizeId(id);
    if (!validId.test(cleanId)) return raiz;
    if (String(id).startsWith('user:')) return userRoot;
    // porta de apps/daemon/src/design-systems/server-services.ts:480 — sem prefixo, fábrica antes do usuário.
    if (fs.existsSync(path.join(fabrica, cleanId))) return fabrica;
    if (fs.existsSync(path.join(userRoot, cleanId))) return userRoot;
    return raiz;
  }

  // porta de apps/daemon/src/design-systems/index.ts:320, chamada como em server-services.ts:365-379: fábrica com o id
  // da pasta e usuário com `idPrefix: 'user:'` — as duas pistas aparecem, sem uma sombrear a outra.
  function listDesignSystems() {
    const rows = koema ? [{ ...koema, categoria: 'system', swatches: [] }] : [];
    const lanes = [[fabrica, '', 'fabrica'], [userRoot, 'user:', 'usuario']];
    for (const [root, idPrefix, origem] of lanes) {
      for (const id of catalogEntries(root)) {
        const system = readSystem(root, id);
        if (!system) continue;
        rows.push({ id: `${idPrefix}${system.id}`, nome: system.title, categoria: system.category,
          resumo: system.summary, swatches: system.swatches, origem });
      }
    }
    return rows;
  }

  // porta de apps/daemon/src/design-systems/index.ts:476
  function readDesignSystem(id, what = 'design') {
    const system = readSystem(systemRoot(id), normalizeId(id));
    if (!system) return null;
    const usagePath = system.manifest.usage || 'USAGE.md';
    const tokenPath = system.manifest.files?.tokens || 'tokens.css';
    const componentsPath = system.manifest.files?.components || 'components.html';
    const values = {
      design: system.raw,
      usage: readText(path.join(system.dir, usagePath)),
      tokens: readText(path.join(system.dir, tokenPath)),
      manifest: system.manifest,
      packageInfo: readDesignSystemPackageInfo(system),
      assets: listFiles(system.dir).map(file => ({ ...file, kind: assetKind(file.path) })),
    };
    if (!(what in values)) throw new Error('tipo de leitura inválido');
    if (what === 'assets' && !system.manifest.files?.components) {
      return values.assets.map(asset => asset.path === componentsPath ? { ...asset, kind: 'components' } : asset);
    }
    return values[what];
  }

  // porta de apps/daemon/src/design-systems/index.ts:496
  function readDesignSystemPackageInfo(system) {
    if (!system.manifest || !Object.keys(system.manifest).length) return null;
    return { manifest: system.manifest, availableFiles: system.files.map(file => file.path) };
  }

  // porta de apps/daemon/src/design-systems/index.ts:592
  function readDesignSystemAssets(id) {
    const system = readSystem(systemRoot(id), normalizeId(id));
    if (!system) return {};
    const manifest = system.manifest;
    return {
      usageMd: readOptional(path.join(system.dir, manifest.usage || 'USAGE.md')),
      tokensCss: readOptional(path.join(system.dir, manifest.files?.tokens || 'tokens.css')),
      fixtureHtml: readOptional(path.join(system.dir, manifest.files?.components || 'components.html')),
    };
  }

  return {
    listar: listDesignSystems,
    ler: readDesignSystem,
    lerAssets: readDesignSystemAssets,
    lerPackageInfo(id) {
      const system = readSystem(systemRoot(id), normalizeId(id));
      return system ? readDesignSystemPackageInfo(system) : null;
    },
    pegar(id) {
      const system = readSystem(systemRoot(id), normalizeId(id));
      return system ? { ...system, disponivel: true } : null;
    },
    userDir: userRoot,
    marcasDir: path.join(raiz, 'marcas'),
  };
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function readText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

function readOptional(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined;
    throw error;
  }
}

function listFiles(root) {
  const files = [];
  const walk = (directory, prefix = '') => {
    let entries;
    try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || entry.name === '.git' || entry.name === 'node_modules') continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(file, relative);
      else if (entry.isFile()) files.push({ path: relative, size: fs.statSync(file).size });
    }
  };
  walk(root);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

function assetKind(file) {
  if (file.startsWith('preview/')) return 'preview';
  if (file.startsWith('components/') || file.includes('components')) return 'components';
  return 'system';
}

function normalizeId(id) {
  if (typeof id !== 'string') return '';
  return id.startsWith('user:') ? id.slice('user:'.length) : id;
}

function cleanTitle(value) {
  return String(value || '').replace(/^Design System Inspired by\s+/i, '').trim();
}

function summarize(body) {
  const lines = body.split(/\r?\n/);
  const heading = lines.findIndex(line => /^#\s+/.test(line));
  if (heading < 0) return '';
  const following = lines.slice(heading + 1);
  const nextHeading = following.findIndex(line => /^#{1,6}\s+/.test(line));
  const block = (nextHeading < 0 ? following : following.slice(0, nextHeading))
    .filter(line => !/^>\s*(Category|Surface):/i.test(line))
    .map(line => line.replace(/^>\s*/, ''))
    .join('\n').trim();
  return block.split(/\n\n/)[0]?.slice(0, 240) || '';
}

function frontmatterSwatches(data, markdownSwatches) {
  const colors = data.colors;
  if (!colors || Array.isArray(colors) || typeof colors !== 'object') return markdownSwatches;
  const mapped = Object.entries(colors)
    .filter(([, value]) => typeof value === 'string' && /^#[\da-f]{3,8}$/i.test(value))
    .map(([name, value]) => ({ name: name.trim().toLowerCase(), value: normalizeHex(value) }));
  if (!mapped.length) return markdownSwatches;
  const row = pickSwatchRow(mapped);
  return row.filledAllSlots ? row.values : markdownSwatches.length ? markdownSwatches : row.values;
}

function normalizeHex(value) {
  const hex = value.toLowerCase();
  if (hex.length === 4 || hex.length === 5) {
    return `#${[...hex.slice(1)].map(character => character + character).join('')}`;
  }
  return hex;
}

function pickSwatchRow(colors) {
  const pick = names => colors.find(color => names.some(name => color.name.includes(name)))?.value;
  const background = pick(['page background', 'background', 'canvas', 'paper', 'surface']) || '#ffffff';
  const foreground = pick(['heading', 'foreground', 'ink', 'fg', 'text', 'navy', 'graphite']) || '#111111';
  const accent = pick(['primary brand', 'brand primary', 'accent', 'brand', 'primary'])
    || colors.find(color => !isNeutral(color.value))?.value || colors[0]?.value || '#888888';
  const support = pick(['border', 'divider', 'rule', 'muted', 'secondary', 'subtle'])
    || colors.find(color => isNeutral(color.value) && color.value !== background && color.value !== foreground)?.value
    || '#cccccc';
  const filledAllSlots = Boolean(
    pick(['page background', 'background', 'canvas', 'paper', 'surface'])
      && pick(['heading', 'foreground', 'ink', 'fg', 'text', 'navy', 'graphite'])
      && pick(['primary brand', 'brand primary', 'accent', 'brand', 'primary'])
      && pick(['border', 'divider', 'rule', 'muted', 'secondary', 'subtle']),
  );
  return { values: [background, support, foreground, accent], filledAllSlots };
}

function isNeutral(value) {
  if (!/^#[0-9a-f]{6}$/.test(value)) return false;
  const channels = [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16));
  return Math.max(...channels) - Math.min(...channels) < 10;
}

function parseSwatches(markdown) {
  const colors = [];
  const patterns = [
    /^[\s>*-]*([A-Za-z][A-Za-z0-9 /&()+_-]{1,40}?)\s*[:：]?\s*\**\s*[:：]?\s*`?(#[0-9a-fA-F]{3,8})/gm,
    /\*\*([A-Za-z][A-Za-z0-9 /&()+_-]{1,40}?)\*\*\s*\(?\s*`?(#[0-9a-fA-F]{3,8})/g,
  ];
  for (const pattern of patterns) {
    for (const match of markdown.matchAll(pattern)) {
      colors.push({ name: match[1].replace(/[*_`]+/g, '').trim().toLowerCase(), value: normalizeHex(match[2]) });
    }
  }
  const rows = /^[ \t]*\|(.+)\|[ \t]*$/gm;
  for (const match of markdown.matchAll(rows)) {
    const cells = match[1].split('|').map(cell => cell.trim());
    const hexCell = cells.find(cell => /#[\da-f]{3,8}\b/i.test(cell));
    if (!hexCell) continue;
    const name = cells.find(cell => cell && !/#[\da-f]{3,8}/i.test(cell) && !/^[-:\s]+$/.test(cell));
    colors.push({ name: name || '', value: normalizeHex(hexCell.match(/#[\da-f]{3,8}/i)[0]) });
  }
  const swiftColors = /(?:(?:static\s+|public\s+|private\s+|internal\s+){0,4}(?:let|var)\s+([A-Za-z_]\w*)\s*(?::[^=\n]+)?=\s*)?\bColor\s*\(([^)]*)\)/gu;
  for (const match of markdown.matchAll(swiftColors)) {
    const hex = swiftColorToHex(match[2]);
    if (hex) colors.push({ name: match[1] || '', value: hex });
  }
  if (!colors.length) return [];
  return pickSwatchRow(colors).values;
}

function swiftColorToHex(args) {
  const value = key => {
    const expression = args.match(new RegExp(`\\b${key}\\s*:\\s*([^,)]+)`, 'u'))?.[1];
    if (!expression) return null;
    const parts = expression.split('/').map(part => part.trim());
    if (parts.length > 2) return null;
    const parse = part => /^0x[\da-f]+$/i.test(part)
      ? Number.parseInt(part, 16)
      : /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(part) ? Number.parseFloat(part) : NaN;
    const numerator = parse(parts[0]);
    const denominator = parts.length === 2 ? parse(parts[1]) : 1;
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return null;
    return numerator / denominator;
  };
  const clamp = number => Math.max(0, Math.min(1, number));
  const toHex = (red, green, blue) => `#${[red, green, blue]
    .map(channel => Math.round(clamp(channel) * 255).toString(16).padStart(2, '0')).join('')}`;
  const red = value('red');
  const green = value('green');
  const blue = value('blue');
  if (red !== null && green !== null && blue !== null) return toHex(red, green, blue);
  const hue = value('hue');
  const saturation = value('saturation');
  const brightness = value('brightness');
  if (hue !== null && saturation !== null && brightness !== null) {
    const h = ((hue % 1) + 1) % 1;
    const s = clamp(saturation);
    const v = clamp(brightness);
    const sector = Math.floor(h * 6);
    const f = h * 6 - sector;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const t = v * (1 - (1 - f) * s);
    const rgb = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][sector % 6];
    return toHex(...rgb);
  }
  const white = value('white');
  return white === null ? null : toHex(white, white, white);
}
