// Porta de apps/daemon/src/mcp.ts:2229-2238.
export async function obterContextoAtivo(getContextoAtivo) {
  const contexto = typeof getContextoAtivo === 'function'
    ? await getContextoAtivo()
    : null;

  if (!contexto || contexto.active === false) {
    return {
      active: false,
      hint: 'Abra um projeto do Estúdio para definir o contexto ativo.',
    };
  }

  return contexto;
}
