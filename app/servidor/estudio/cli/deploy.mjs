// Porta de apps/daemon/src/cli.ts:12687-12777 (transporte adaptado ao MCP).

const FLAGS_TEXTO = new Set([
  'file', 'provider', 'target', 'cf-zone-id', 'cf-zone-name',
  'cf-domain-prefix', 'workspace', 'workspace-member', 'daemon-url',
]);
const FLAGS_BOOLEANAS = new Set(['help', 'h', 'json']);

function analisarFlags(args) {
  const flags = {};
  const posicionais = [];
  for (let indice = 0; indice < args.length; indice += 1) {
    const argumento = args[indice];
    if (!argumento.startsWith('--')) {
      posicionais.push(argumento);
      continue;
    }
    const igual = argumento.indexOf('=');
    const nome = argumento.slice(2, igual < 0 ? undefined : igual);
    if (FLAGS_BOOLEANAS.has(nome)) {
      flags[nome] = true;
      continue;
    }
    if (!FLAGS_TEXTO.has(nome)) throw new Error(`unknown flag: --${nome}`);
    const valor = igual < 0 ? args[++indice] : argumento.slice(igual + 1);
    if (valor === undefined || valor.startsWith('--')) {
      throw new Error(`flag --${nome} requires a value`);
    }
    flags[nome] = valor;
  }
  return { flags, posicionais };
}

export async function executarDeploy(args, {
  chamarMcp,
  credencial,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  let analisado;
  try {
    analisado = analisarFlags(args);
  } catch (erro) {
    stderr.write(`${erro.message}\n`);
    return 2;
  }
  const { flags, posicionais } = analisado;
  if (flags.help || flags.h) {
    stdout.write('Uso: koema-estudio deploy <projectId> --file <fileName> [--provider <id>] [--target preview|production] [--json]\n');
    return 0;
  }
  const projeto = posicionais[0] ?? '';
  if (!projeto) {
    stderr.write('projectId is required: koema-estudio deploy <projectId> --file <fileName>\n');
    return 2;
  }
  const arquivo = typeof flags.file === 'string' ? flags.file.trim() : '';
  if (!arquivo) {
    stderr.write('--file <fileName> is required\n');
    return 2;
  }
  if (flags.target !== undefined && !['preview', 'production'].includes(flags.target)) {
    stderr.write(`invalid --target value: "${flags.target}" (must be "preview" or "production")\n`);
    return 2;
  }
  if (!credencial) {
    stderr.write('deploy: recusado; configure a credencial no cofre da Koema antes de usar.\n');
    return 2;
  }
  if (typeof chamarMcp !== 'function') {
    stderr.write('MCP do Estúdio indisponível; configure KOEMA_ESTUDIO_MCP_URL.\n');
    return 2;
  }

  const payload = {
    projectId: projeto,
    fileName: arquivo,
    providerId: typeof flags.provider === 'string' ? flags.provider : 'vercel-self',
  };
  if (flags.target !== undefined) payload.target = flags.target;
  const zoneId = flags['cf-zone-id'];
  const zoneName = flags['cf-zone-name'];
  const domainPrefix = flags['cf-domain-prefix'];
  if (zoneId !== undefined || zoneName !== undefined || domainPrefix !== undefined) {
    payload.cloudflarePages = { zoneId, zoneName, domainPrefix };
  }
  if (flags.workspace !== undefined) payload.workspaceId = flags.workspace;
  if (flags['workspace-member'] !== undefined) {
    payload.workspaceMemberId = flags['workspace-member'];
  }

  try {
    const resposta = await chamarMcp('deploy', payload);
    if (flags.json) {
      stdout.write(`${JSON.stringify(resposta)}\n`);
    } else {
      const url = resposta?.url ?? resposta?.deploymentUrl ?? '';
      stdout.write(`[deploy] ${resposta?.id ?? 'done'}${url ? ` → ${url}` : ''}\n`);
    }
    return 0;
  } catch (erro) {
    stderr.write(`${erro.message || 'deploy failed'}\n`);
    return 1;
  }
}
