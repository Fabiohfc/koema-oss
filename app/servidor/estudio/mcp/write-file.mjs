import crypto from 'node:crypto';
import fs from 'node:fs';

// Porta de apps/daemon/src/mcp.ts:2390-2420.
export async function escreverArquivoMcp({
  args,
  gate,
  resolverProjeto,
  obterContextoAtivo,
  caminhoProjeto,
}) {
  const path = args.path;
  const content = args.content;
  if (typeof path !== 'string' || path.length === 0) {
    throw new Error('path is required (string).');
  }
  if (typeof content !== 'string' || content.length === 0) {
    throw new Error('content is required (string).');
  }
  if (args.encoding !== undefined && !['utf8', 'base64'].includes(args.encoding)) {
    throw new Error('encoding must be utf8 or base64.');
  }
  if (args.encoding === 'base64') {
    throw new Error(
      'encoding base64 indisponível: o writer aprovado do Estúdio grava texto UTF-8.',
    );
  }

  let projectId = args.project;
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
  const target = caminhoProjeto(project.id, path);
  let shaAnterior = null;
  if (fs.existsSync(target)) {
    const stat = fs.lstatSync(target);
    if (!stat.isFile()) throw new Error('o destino não é um arquivo regular.');
    shaAnterior = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
  }

  if (typeof gate !== 'function') {
    throw new Error(
      'Operação de escrita indisponível: falta o portão mcp_chamar → confere → card.',
    );
  }
  const result = await gate({
    servidor: 'estudio',
    ferramenta: 'escrever_arquivo',
    argumentos: {
      caminho: path,
      conteudo: content,
      shaAnterior,
      projeto: project.id,
    },
  });
  return active ? { ...result, usedActiveContext: active } : result;
}
