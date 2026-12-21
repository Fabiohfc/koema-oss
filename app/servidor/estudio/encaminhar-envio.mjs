// porta de apps/daemon/src/routes/runs.ts:2539-2596.
export function encaminharEnvioEstudio(harness, sessao, texto, origem, opcoes) {
  const { beforeClaimCommit, ...privado } = opcoes || {};
  return harness.enviar(sessao, texto, origem, privado, { beforeClaimCommit });
}
