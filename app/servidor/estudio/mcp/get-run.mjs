// Porta de apps/daemon/src/mcp.ts:2734-2812.

/** Recupera o estado mais recente da corrida iniciada pelo harness do Estúdio. */
export function obterRunEstudio({ argumentos, corridas, runtimes }) {
  const runId = argumentos?.runId;
  if (typeof runId !== 'string' || runId.trim() === '') {
    throw new Error('runId is required');
  }

  const corrida = corridas?.get(runId) ?? runtimes?.obter?.(runId) ?? null;
  if (!corrida) {
    throw new Error(`corrida não encontrada: ${runId}`);
  }

  // O OD enriquece uma cópia do status; não alteramos o registro do runtime.
  const resultado = { ...corrida };
  const status = resultado.status ?? resultado.estado;

  if (
    status !== 'succeeded'
    && typeof resultado.eventsLogPath === 'string'
    && resultado.eventsLogPath.length > 0
  ) {
    resultado.hint = `Corrida em andamento. Acompanhe ${resultado.eventsLogPath} `
      + 'para ver o progresso; continue consultando get_run.';
  }

  if (status === 'succeeded' && typeof resultado.projectId === 'string') {
    resultado.hint = `Corrida concluída. Para ler os arquivos, chame get_artifact `
      + `com project: "${resultado.projectId}" explicitamente.`;
  }

  return resultado;
}
