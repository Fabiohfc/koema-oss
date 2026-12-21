// Porta de apps/daemon/src/mcp.ts:2511-2530.

export async function criarProjetoMcp(args, gate) {
  if (typeof args.name !== 'string' || args.name.length === 0) {
    throw new Error('name is required (string).');
  }
  if (typeof gate !== 'function') {
    throw new Error(
      'Operação de escrita indisponível: falta o portão mcp_chamar → confere → card.',
    );
  }

  // No Estúdio, a criação nativa gera UUID e só ocorre após aprovação.
  // Os campos OD ficam no cartão para a confirmação aplicar as opções pedidas.
  const argumentos = {
    nome: args.name,
    ...(typeof args.kind === 'string' && args.kind.length > 0
      ? { kind: args.kind }
      : {}),
    ...(typeof args.id === 'string' && args.id.length > 0
      ? { id: args.id }
      : {}),
    ...(typeof args.designSystem === 'string' && args.designSystem.length > 0
      ? { sistema: args.designSystem }
      : {}),
    ...(typeof args.skill === 'string' && args.skill.length > 0
      ? { skill: args.skill }
      : {}),
    skipDiscoveryBrief: true,
  };
  return gate({
    servidor: 'estudio',
    ferramenta: 'criar_projeto',
    argumentos,
  });
}
