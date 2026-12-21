// Porta de apps/daemon/src/mcp.ts:2613-2723.
// O daemon remoto é substituído pelo harness de sessão da Koema.

const CAMPOS_CREDENCIAL =
  /^(?:api[_-]?key|authorization|access[_-]?token|refresh[_-]?token|secret|password)$/iu;

function contemCampoCredencial(valor, profundidade = 0) {
  if (profundidade > 20) return true;
  if (!valor || typeof valor !== 'object') return false;

  if (Array.isArray(valor)) {
    return valor.some(item => contemCampoCredencial(item, profundidade + 1));
  }

  return Object.entries(valor).some(([chave, item]) => (
    CAMPOS_CREDENCIAL.test(chave)
    || contemCampoCredencial(item, profundidade + 1)
  ));
}

/**
 * Inicia uma corrida no harness e registra o resultado para get_run/cancel_run.
 * Nenhum segredo cru atravessa a fronteira MCP.
 */
export async function iniciarRunEstudio({ argumentos, executarRun, runtimes, corridas }) {
  if (!argumentos || typeof argumentos !== 'object' || Array.isArray(argumentos)) {
    throw new Error('start_run exige argumentos em objeto');
  }

  if (
    Object.hasOwn(argumentos, 'apiKey')
    || Object.hasOwn(argumentos, 'byokProvider')
    || contemCampoCredencial(argumentos.inputs)
  ) {
    throw new Error(
      'credenciais não são aceitas no MCP do Estúdio; configure-as no cofre da Koema',
    );
  }

  if (
    argumentos.inputs !== undefined
    && (!argumentos.inputs || typeof argumentos.inputs !== 'object'
      || Array.isArray(argumentos.inputs))
  ) {
    throw new Error('inputs deve ser um objeto');
  }

  const iniciar = executarRun ?? runtimes?.iniciar;
  if (typeof iniciar !== 'function') {
    throw new Error('runtime do harness não configurado');
  }

  const corrida = await iniciar(argumentos);
  if (!corrida || typeof corrida !== 'object' || corrida.id == null) {
    throw new Error('runtime do harness não devolveu uma corrida com id');
  }

  corridas.set(corrida.id, corrida);
  return corrida;
}
