// Porta de apps/daemon/src/mcp.ts:536-557,2316-2330 e
// apps/daemon/src/projects.ts:149-162,1688-1720.
import fs from 'node:fs';
import path from 'node:path';

const EXTENSOES_TEXTUAIS = new Set([
  '.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx',
  '.py', '.json', '.md', '.txt', '.svg',
]);

const DIRETORIOS_IGNORADOS = new Set([
  '.git', 'node_modules', 'vendor', '.od', 'debug', 'dist', 'build',
  '.build', 'deriveddata', 'target', '.next', '.nuxt', '.turbo', '.cache',
  '.output', 'out', 'coverage', '.gradle', '.swiftpm', '.tmp', '.venv',
  'venv', '__pycache__', '.mypy_cache', '.pytest_cache', '.tox',
  '.ruff_cache',
]);

export function buscarArquivosProjeto({ root, query, pattern, max, io = fs } = {}) {
  if (typeof query !== 'string' || query.length === 0) {
    throw new Error('query is required (string).');
  }

  const limite = Math.min(Number(max) || 200, 1000);
  const raiz = path.resolve(root);
  const raizReal = fs.realpathSync(raiz);
  const arquivos = listarArquivos(raiz, raizReal)
    .sort((a, b) => b.mtime - a.mtime);
  const literal = new RegExp(escaparRegex(query), 'i');
  const matches = [];

  for (const arquivo of arquivos) {
    if (!EXTENSOES_TEXTUAIS.has(path.extname(arquivo.name).toLowerCase())) {
      continue;
    }
    if (pattern && !correspondeGlob(arquivo.name, String(pattern))) continue;

    let conteudo;
    try {
      conteudo = io.readFileSync(arquivo.fullPath, 'utf8');
    } catch {
      continue;
    }

    const linhas = conteudo.split('\n');
    for (let indice = 0; indice < linhas.length; indice += 1) {
      const linha = linhas[indice];
      if (!literal.test(linha)) continue;

      matches.push({
        file: arquivo.name,
        line: indice + 1,
        snippet: linha.length > 220 ? `${linha.slice(0, 220)}…` : linha,
      });
      if (matches.length >= limite) return { query, matches };
    }
  }

  return { query, matches };
}

function listarArquivos(raiz, raizReal) {
  const arquivos = [];

  const visitar = diretorio => {
    for (const entrada of fs.readdirSync(diretorio, { withFileTypes: true })) {
      if (entrada.name.startsWith('.')) continue;
      const absoluto = path.join(diretorio, entrada.name);

      if (entrada.isSymbolicLink()) continue;
      if (entrada.isDirectory()) {
        const nomeNormalizado = entrada.name.toLowerCase();
        if (DIRETORIOS_IGNORADOS.has(nomeNormalizado)
          || nomeNormalizado.startsWith('deriveddata-')) continue;
        visitar(absoluto);
        continue;
      }
      if (!entrada.isFile() || entrada.name.endsWith('.artifact.json')) continue;

      const real = fs.realpathSync(absoluto);
      if (real !== raizReal && !real.startsWith(`${raizReal}${path.sep}`)) continue;
      const stat = fs.statSync(real);
      arquivos.push({
        name: path.relative(raiz, absoluto).split(path.sep).join('/'),
        fullPath: real,
        mtime: stat.mtimeMs,
      });
    }
  };

  visitar(raiz);
  return arquivos;
}

function escaparRegex(valor) {
  return String(valor).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function correspondeGlob(nome, glob) {
  const corpo = glob.split('*')
    .map(segmento => segmento.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${corpo}$`).test(nome);
}
