import fs from 'node:fs';
import path from 'node:path';

// porta de apps/daemon/src/projects.ts:149-164,283-328
export function listarArquivosProjeto({ root, since, io = fs } = {}) {
  const raiz = path.resolve(root);
  const arquivos = [];
  coletarArquivos(raiz, '', raiz, arquivos, io);
  arquivos.sort((a, b) => b.mtime - a.mtime);

  const marca = Number(since);
  if (Number.isFinite(marca) && marca > 0) {
    return arquivos.filter(arquivo => Number(arquivo.mtime) > marca);
  }
  return arquivos;
}

function coletarArquivos(diretorio, relativo, raiz, saida, io) {
  let entradas;
  try {
    entradas = io.readdirSync(diretorio, { withFileTypes: true });
  } catch (erro) {
    if (erro?.code === 'ENOENT') return;
    throw erro;
  }

  for (const entrada of entradas) {
    if (entrada.name.startsWith('.')) continue;
    const nome = relativo ? `${relativo}/${entrada.name}` : entrada.name;
    const absoluto = path.join(diretorio, entrada.name);

    if (entrada.isSymbolicLink()) continue;
    if (entrada.isDirectory()) {
      if (diretorioIgnorado(entrada.name)) continue;
      coletarArquivos(absoluto, nome, raiz, saida, io);
      continue;
    }
    if (!entrada.isFile() || entrada.name.endsWith('.artifact.json')) continue;

    let stat;
    try {
      stat = io.statSync(absoluto);
    } catch (erro) {
      if (erro?.code === 'ENOENT') continue;
      throw erro;
    }

    const manifest = lerManifesto(io, raiz, nome);
    saida.push({
      name: nome,
      path: nome,
      localPath: path.resolve(absoluto),
      type: 'file',
      size: stat.size,
      mtime: stat.mtimeMs,
      kind: tipoArquivo(nome),
      mime: mimeArquivo(nome),
      artifactKind: manifest?.kind,
      artifactManifest: manifest,
    });
  }
}

function lerManifesto(io, raiz, nome) {
  const caminhoManifesto = path.join(raiz, `${nome}.artifact.json`);
  try {
    const dados = JSON.parse(io.readFileSync(caminhoManifesto, 'utf8'));
    if (manifestoValido(dados)) return sanitizarManifesto(dados, nome);
  } catch {
    // OD ignora manifestos ausentes ou inválidos e usa inferência legada.
  }
  return inferirManifestoLegado(nome);
}

function inferirManifestoLegado(nome) {
  const ext = path.extname(nome).toLowerCase();
  if (['.html', '.htm'].includes(ext)) {
    const deck = ext === '.html' && /deck|slides|pitch/.test(nome.toLowerCase());
    return manifestoInferido(nome, deck ? 'deck' : 'html', deck ? 'deck-html' : 'html',
      ['html', 'pdf', 'zip']);
  }
  if (ext === '.md') {
    return manifestoInferido(nome, 'markdown-document', 'markdown',
      ['md', 'html', 'pdf', 'zip']);
  }
  if (ext === '.svg') {
    return manifestoInferido(nome, 'svg', 'svg', ['svg', 'zip']);
  }
  return null;
}

function manifestoInferido(entry, kind, renderer, exportsList) {
  const now = new Date().toISOString();
  return {
    version: 1,
    kind,
    title: entry,
    entry,
    renderer,
    status: 'complete',
    exports: exportsList,
    createdAt: now,
    updatedAt: now,
    metadata: { inferred: true },
  };
}

function sanitizarManifesto(manifest, fallbackEntry) {
  const entry = typeof manifest.entry === 'string' && manifest.entry.trim()
    ? manifest.entry.trim()
    : fallbackEntry;
  const now = new Date().toISOString();
  return {
    version: 1,
    kind: manifest.kind,
    title: manifest.title || entry,
    entry: entry.replace(/\\/g, '/'),
    renderer: manifest.renderer,
    status: ['streaming', 'complete', 'error'].includes(manifest.status)
      ? manifest.status
      : 'complete',
    exports: manifest.exports,
    primary: manifest.primary === true
      ? true
      : typeof manifest.primary === 'string'
        ? manifest.primary.replace(/\\/g, '/')
        : undefined,
    supportingFiles: Array.isArray(manifest.supportingFiles)
      ? manifest.supportingFiles.map(file => String(file).replace(/\\/g, '/'))
      : undefined,
    createdAt: typeof manifest.createdAt === 'string' ? manifest.createdAt : now,
    updatedAt: typeof manifest.updatedAt === 'string' ? manifest.updatedAt : now,
    sourceSkillId: manifest.sourceSkillId,
    designSystemId: manifest.designSystemId ?? undefined,
    metadata: manifest.metadata,
  };
}

function manifestoValido(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return false;
  if (manifest.version !== 1) return false;
  const kinds = new Set([
    'html', 'deck', 'react-component', 'markdown-document', 'svg', 'diagram',
    'code-snippet', 'mini-app', 'design-system',
  ]);
  const renderers = new Set([
    'html', 'deck-html', 'react-component', 'markdown', 'svg', 'diagram',
    'code', 'mini-app', 'design-system',
  ]);
  const formats = new Set(['html', 'pdf', 'zip', 'jsx', 'md', 'svg', 'txt']);
  if (!kinds.has(manifest.kind) || !renderers.has(manifest.renderer)) return false;
  if (!Array.isArray(manifest.exports) || manifest.exports.length === 0) return false;
  if (!manifest.exports.every(format => formats.has(format))) return false;
  const entry = typeof manifest.entry === 'string' && manifest.entry.trim()
    ? manifest.entry.trim()
    : '';
  if (!caminhoManifestoSeguro(entry)) return false;
  return true;
}

function caminhoManifestoSeguro(value) {
  if (!value || /^[A-Za-z]:/.test(value) || value.startsWith('/')) return false;
  if (value.includes('\0') || value.replace(/\\/g, '/').includes('..')) return false;
  return !value.replace(/\\/g, '/').split('/').some(segment => segment === '.' || segment === '..');
}

function diretorioIgnorado(nome) {
  const normalizado = nome.toLowerCase();
  return [
    'node_modules', 'vendor', '.od', 'debug', 'dist', 'build', '.build',
    'deriveddata', 'target', '.next', '.nuxt', '.turbo', '.cache', '.output',
    'out', 'coverage', '.gradle', '.swiftpm', '.tmp', '.venv', 'venv',
    '__pycache__', '.mypy_cache', '.pytest_cache', '.tox', '.ruff_cache',
  ].includes(normalizado) || normalizado.startsWith('deriveddata-');
}

function tipoArquivo(nome) {
  if (nome.endsWith('.sketch.json')) return 'sketch';
  const ext = path.extname(nome).toLowerCase();
  if (['.html', '.htm'].includes(ext)) return 'html';
  if (ext === '.svg') return 'sketch';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif'].includes(ext)) {
    return nome.startsWith('sketch-') ? 'sketch' : 'image';
  }
  if (['.mp4', '.mov', '.webm'].includes(ext)) return 'video';
  if (['.mp3', '.wav', '.m4a'].includes(ext)) return 'audio';
  if (['.md', '.txt'].includes(ext)) return 'text';
  if (['.js', '.mjs', '.cjs', '.ts', '.tsx', '.json', '.css', '.py'].includes(ext)) {
    return 'code';
  }
  if (ext === '.pdf') return 'pdf';
  if (ext === '.docx') return 'document';
  if (ext === '.pptx') return 'presentation';
  if (ext === '.xlsx') return 'spreadsheet';
  return 'binary';
}

function mimeArquivo(nome) {
  const ext = path.extname(nome).toLowerCase();
  return TIPOS_MIME[ext] || 'application/octet-stream';
}

const TIPOS_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.jsx': 'text/javascript; charset=utf-8',
  '.ts': 'text/typescript; charset=utf-8',
  '.tsx': 'text/javascript; charset=utf-8',
  '.py': 'text/x-python; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
};
