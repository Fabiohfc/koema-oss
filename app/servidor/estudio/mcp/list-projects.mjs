// Porta de apps/daemon/src/mcp.ts:2213-2228.
// O harness da Koema substitui o daemon HTTP e o diretório de workspace pelo
// registro local mantido pelo Estúdio.
export function listarProjetosMcp(estudio) {
  const resultado = estudio.listarProjetos();
  return resultado.projetos;
}
