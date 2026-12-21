import fs from 'node:fs';
import path from 'node:path';

// porta de apps/daemon/src/mcp.ts:2239-2278,2923-2948.
export function obterProjetoMcp(estudio, raizProjetos, id) {
  const projetos = estudio.listarProjetos?.().projetos || [];
  const encontrado = projetos.find(projeto => projeto.id === id
    || projeto.nome === id || projeto.name === id);
  const projectId = encontrado?.id ?? id;
  const estado = estudio.obter(projectId);
  const raiz = path.resolve(raizProjetos(projectId));
  const arquivos = listarArquivosRegulares(raiz);
  const metadata = estado.projeto.metadata || {};
  const entryFile = resolverArquivoEntrada(metadata.entryFile, arquivos);
  return {
    ...estado.projeto,
    id: projectId,
    name: estado.projeto.nome,
    kind: metadata.kind ?? estado.projeto.kind ?? null,
    metadata: { ...metadata, kind: metadata.kind ?? estado.projeto.kind ?? null },
    entryFile,
    resolvedDir: raiz,
    arquivos: estado.arquivos,
    fase: estado.fase,
    sessao: estado.sessao,
    // porta de apps/daemon/src/routes/runs.ts:2539-2596; task row remains SQLite-only.
    strategyTaskExecution: estado.strategyTaskExecution,
    odNextRolloutDecision: estado.odNextRolloutDecision,
  };
}

function listarArquivosRegulares(raiz) {
  const encontrados = [];
  const visitar = diretorio => {
    for (const entrada of fs.readdirSync(diretorio, { withFileTypes: true })) {
      if (entrada.isSymbolicLink()) continue;
      const absoluto = path.join(diretorio, entrada.name);
      if (entrada.isDirectory()) visitar(absoluto);
      else if (entrada.isFile()) encontrados.push(path.relative(raiz, absoluto));
    }
  };
  visitar(raiz);
  return encontrados;
}

function resolverArquivoEntrada(declarado, arquivos) {
  if (typeof declarado === 'string' && declarado.length > 0) return declarado;
  const indexHtml = arquivos.find(arquivo => arquivo === 'index.html'
    || path.basename(arquivo) === 'index.html');
  if (indexHtml) return indexHtml;
  const htmlNaRaiz = arquivos.filter(arquivo => !arquivo.includes('/')
    && arquivo.toLowerCase().endsWith('.html'));
  return htmlNaRaiz.length === 1 ? htmlNaRaiz[0] : null;
}
