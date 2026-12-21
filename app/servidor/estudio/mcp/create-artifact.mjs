// Porta de apps/daemon/src/mcp.ts:2988-3021.

export async function criarArtefatoMcp({
  args,
  gate,
  projeto,
  listarProjetos,
  contextoAtivo,
}) {
  const { projectId, active } = await resolverProjeto(
    args.project,
    projeto,
    listarProjetos,
    contextoAtivo,
  );
  exigirString(args.name, 'name');
  exigirString(args.content, 'content');
  validarManifesto(args.artifactManifest);

  const argumentos = {
    project: projectId,
    name: args.name,
    content: args.content,
    encoding: args.encoding === 'base64' ? 'base64' : 'utf8',
    ...(args.artifactManifest === undefined
      ? {}
      : { artifactManifest: args.artifactManifest }),
  };

  if (typeof gate !== 'function') {
    throw new Error(
      'Operação de escrita indisponível: falta o portão mcp_chamar → confere → card.',
    );
  }

  const result = await gate({
    servidor: 'estudio',
    ferramenta: 'criar_artefato',
    argumentos,
  });

  return active
    ? { ...result, usedActiveContext: active }
    : result;
}

async function resolverProjeto(project, buscarProjeto, listarProjetos, obterContextoAtivo) {
  if (typeof project === 'string' && project.length > 0) {
    if (typeof buscarProjeto !== 'function') {
      throw new Error('Resolução de projeto indisponível.');
    }
    const projectId = resolverIdProjeto(project, listarProjetos);
    const resolved = buscarProjeto(projectId);
    return { projectId: resolved.id, active: null };
  }

  if (typeof obterContextoAtivo !== 'function') {
    throw new Error('project é obrigatório quando não há contexto ativo.');
  }

  const context = await obterContextoAtivo();
  if (!context || context.active === false || !context.projectId) {
    throw new Error('Estúdio sem projeto ativo. Informe project.');
  }

  return {
    projectId: context.projectId,
    active: {
      projectId: context.projectId,
      projectName: context.projectName ?? null,
      fileName: context.fileName ?? null,
      ageMs: context.ageMs ?? null,
    },
  };
}

function resolverIdProjeto(project, listarProjetos) {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(project)) {
    return project;
  }

  const projects = typeof listarProjetos === 'function' ? listarProjetos() : [];
  if (projects.length === 0) throw new Error('no projects in this Estúdio');

  const byId = projects.find(item => item.id === project);
  if (byId) return byId.id;

  const lower = project.toLowerCase();
  const exact = projects.filter(item => String(item.nome ?? item.name ?? '').toLowerCase() === lower);
  if (exact.length === 1) return exact[0].id;

  const normalize = value => String(value || '')
    .toLowerCase()
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/[\s_-]+/g, '-');
  const slugged = projects.filter(item => normalize(item.nome ?? item.name) === normalize(project));
  if (slugged.length === 1) return slugged[0].id;

  const matches = projects.filter(item =>
    String(item.nome ?? item.name ?? '').toLowerCase().includes(lower));
  if (matches.length === 1) return matches[0].id;
  if (matches.length > 1) {
    const choices = matches.map(item => `${item.nome ?? item.name} (${item.id})`).join(', ');
    throw new Error(`multiple projects match "${project}": ${choices}. Pass the project id.`);
  }

  throw new Error(`no project matches "${project}"`);
}

function exigirString(value, name) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${name} is required (string).`);
  }
}

function validarManifesto(manifest) {
  if (manifest !== undefined
    && (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest))) {
    throw new Error('artifactManifest must be an object');
  }
}
