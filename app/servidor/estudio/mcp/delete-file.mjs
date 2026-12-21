import fs from 'node:fs';

// Porta de apps/daemon/src/mcp.ts:2417-2440.
export async function excluirArquivoMcp({
  args,
  gate,
  resolverProjeto,
  obterContextoAtivo,
  caminhoProjeto,
}) {
  if (typeof args.path !== 'string' || args.path.length === 0) {
    throw new Error('path is required (string).');
  }

  let projectId = args.project ?? args.id;
  let active = null;
  if (typeof projectId !== 'string' || projectId.length === 0) {
    if (typeof obterContextoAtivo !== 'function') {
      throw new Error('project é obrigatório quando não há contexto ativo.');
    }
    const context = await obterContextoAtivo();
    if (!context || context.active === false || !context.projectId) {
      throw new Error('Estúdio sem projeto ativo. Informe project.');
    }
    projectId = context.projectId;
    active = {
      projectId,
      projectName: context.projectName ?? null,
      fileName: context.fileName ?? null,
      ageMs: context.ageMs ?? null,
    };
  }

  const project = resolverProjeto(projectId);
  const target = caminhoProjeto(project.id, args.path);
  if (!fs.existsSync(target)) {
    throw new Error('arquivo não encontrado no projeto.');
  }
  if (!fs.lstatSync(target).isFile()) {
    throw new Error('o destino não é um arquivo regular.');
  }
  if (typeof gate !== 'function') {
    throw new Error(
      'Operação de escrita indisponível: falta o portão mcp_chamar → confere → card.',
    );
  }

  const result = await gate({
    servidor: 'estudio',
    ferramenta: 'excluir_arquivo',
    argumentos: {
      caminho: args.path,
      projeto: project.id,
    },
  });
  return active ? { ...result, usedActiveContext: active } : result;
}
