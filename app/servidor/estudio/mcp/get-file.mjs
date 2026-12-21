// Porta de apps/daemon/src/mcp.ts:3160-3212.
import fs from 'node:fs';
import path from 'node:path';

const TIPOS_TEXTUAIS = new Set([
  '.css', '.csv', '.html', '.htm', '.js', '.jsx', '.json', '.md', '.mjs',
  '.cjs', '.ts', '.tsx', '.txt', '.svg', '.xml', '.yaml', '.yml',
]);

export function getFile({ root, relPath, active = null, offset = 0, limit = 2000 }) {
  const absoluto = resolverArquivo(root, relPath);
  const stat = fs.lstatSync(absoluto);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    return erro(`arquivo indisponível: ${relPath}`);
  }

  if (!TIPOS_TEXTUAIS.has(path.extname(absoluto).toLowerCase())) {
    return erro(
      `file at "${relPath}" has mime "${mimeDe(absoluto)}"; binary content is not yet supported by od mcp. Use list_files to inspect its metadata.`,
    );
  }

  const texto = fs.readFileSync(absoluto, 'utf8');
  const linhas = texto.split('\n');
  const totalLinhas = linhas.length;
  const inicio = Math.min(offset, totalLinhas);
  const fatia = linhas.slice(inicio, inicio + limit);
  const linhasRetornadas = fatia.length;
  const truncado = inicio + linhasRetornadas < totalLinhas;
  const conteudo = [];

  if (active) conteudo.push({ type: 'text', text: activeEcho(active, relPath) });
  if (truncado || inicio > 0) {
    const proximoOffset = inicio + linhasRetornadas;
    const proximo = truncado
      ? `; call get_file again with offset=${proximoOffset} to read more`
      : '';
    conteudo.push({
      type: 'text',
      text: `[od:file-window offset=${inicio} returnedLines=${linhasRetornadas} totalLines=${totalLinhas}${proximo}]`,
    });
  }
  conteudo.push({ type: 'text', text: fatia.join('\n') });
  return { content: conteudo };
}

export function erroGetFile(texto) {
  return erro(texto);
}

function resolverArquivo(root, relPath) {
  const raiz = path.resolve(root);
  const arquivo = path.resolve(raiz, String(relPath));
  if (arquivo !== raiz && !arquivo.startsWith(raiz + path.sep)) {
    throw new Error('caminho fora do projeto');
  }
  const raizReal = fs.realpathSync(raiz);
  let existente = arquivo;
  while (!fs.existsSync(existente) && existente !== raiz) {
    existente = path.dirname(existente);
  }
  const realExistente = fs.realpathSync(existente);
  if (realExistente !== raizReal && !realExistente.startsWith(raizReal + path.sep)) {
    throw new Error('caminho fora do projeto');
  }
  return arquivo;
}

function mimeDe(arquivo) {
  const ext = path.extname(arquivo).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.webp') return 'image/webp';
  return 'application/octet-stream';
}

function activeEcho(active, relPath) {
  const projeto = active.projectName || active.projectId;
  const nota = `[od:active-context project="${projeto}" file="${relPath}"]`;
  return active.fileName === relPath
    ? nota
    : `${nota} (active file: ${active.fileName ?? 'none'})`;
}

function erro(texto) {
  return { isError: true, content: [{ type: 'text', text: texto }] };
}
