// Porta de apps/daemon/src/mcp.ts:833,2372-2381.

/** Cancela uma corrida local pelo harness/runtime que a iniciou. */
export function cancelarRunEstudio({ argumentos, corridas, runtimes }) {
  const runId = argumentos?.runId;
  if (typeof runId !== 'string' || runId.trim() === '') {
    throw new Error('runId is required');
  }

  const corrida = corridas?.get(runId);
  if (typeof corrida?.cancelar === 'function') {
    return corrida.cancelar();
  }

  return runtimes?.cancelar?.(runId) ?? false;
}
