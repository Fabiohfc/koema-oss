// Porta de apps/daemon/src/mcp.ts:221-288,365-650,2372-2381,2343-2344,2511-2723.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  createLocalMcpBriefStore,
  localMcpBriefResponseCopy,
} from './brief.mjs';
import { listarProjetosMcp } from './list-projects.mjs';
import { obterContextoAtivo } from './get-active-context.mjs';
import { getArtifact } from './get-artifact.mjs';
import { obterProjetoMcp } from './get-project.mjs';
import { getFile, erroGetFile } from './get-file.mjs';
import { buscarArquivosProjeto } from './search-files.mjs';
import { listarArquivosProjeto } from './list-files.mjs';
import { criarArtefatoMcp } from './create-artifact.mjs';
import { escreverArquivoMcp } from './write-file.mjs';
import { excluirArquivoMcp } from './delete-file.mjs';
import { validatePluginWorkflowId } from './brief_observability.mjs';
import { iniciarRunEstudio } from './start-run.mjs';
import { obterRunEstudio } from './get-run.mjs';
import { cancelarRunEstudio } from './cancel-run.mjs';
import { listarAgentes } from './list-agents.mjs';
import { listarSkillsMcp } from './list-skills.mjs';
import { listarPluginsMcp } from './list-plugins.mjs';
import { criarProjetoMcp } from './create-project.mjs';
import { criarCicloTarefasMidia } from './media-tasks.mjs';
import {
  _createMcpIdleExitController,
  _resolveMcpStdioIdleExitMs,
} from './idle-exit.mjs';
import { detectAgents } from '../runtimes/detection.mjs';

const exigeGate = async (gate, operacao, args) => { if (typeof gate !== 'function') throw new Error('Operação de escrita indisponível: falta o portão mcp_chamar → confere → card.'); return gate({ servidor: 'estudio', ferramenta: operacao, argumentos: args }); };
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
export const DEFINICOES_FERRAMENTAS_ESTUDIO = Object.freeze([
  ['collect_brief', schema({
    artifactType: {
      type: 'string',
      enum: ['website', 'product-prototype', 'presentation', 'document', 'image', 'video', 'audio', 'design-system'],
      description: 'Artifact workflow whose brief should be collected.',
    },
    projectTitle: { type: 'string', description: 'Concise human-readable project title.' },
    locale: {
      type: 'string',
      description: 'BCP-47 request language; prefer it over host UI language. Supported: en, zh-CN, zh-TW, ja; otherwise English.',
    },
    knownAnswers: {
      type: 'object',
      additionalProperties: true,
      description: 'Stable question-id answers already supplied by the user.',
    },
    skip: {
      type: 'boolean',
      description: 'Use recommended defaults without asking. Defaults to false.',
    },
    pluginWorkflowId: {
      type: 'string',
      description: 'Opaque workflow id issued by the local MCP. Reuse it; never invent or display it.',
    },
    externalPluginContext: {
      type: 'object',
      properties: {
        id: { type: 'string', const: 'open-design' },
        version: { type: 'string' },
        distributionMechanism: {
          type: 'string',
          enum: ['git_marketplace', 'local_repo', 'manual', 'unknown'],
        },
        publisherClass: {
          type: 'string',
          enum: ['open_design_first_party', 'third_party', 'unknown'],
        },
      },
      required: ['id', 'version', 'distributionMechanism', 'publisherClass'],
      additionalProperties: false,
      description: 'Bounded analytics context; never authorization or billing.',
    },
  }, ['artifactType'])],
  ['confirm_brief', schema({
    briefDraftId: { type: 'string' },
    nonce: { type: 'string' },
    answers: { type: 'object', additionalProperties: true },
    locale: { type: 'string' },
    pluginWorkflowId: { type: 'string' },
  }, ['briefDraftId', 'nonce', 'answers'])],
  ['list_projects', schema({ pluginWorkflowId: { type: 'string' } })],
  ['get_active_context', schema({ pluginWorkflowId: { type: 'string' } })],
  ['get_artifact', schema({
    project: { type: 'string' },
    entry: { type: 'string' },
    include: { type: 'string', enum: ['auto', 'all', 'shallow'] },
    maxBytes: { type: 'number' },
  })],
  ['get_project', schema({ project: { type: 'string' } })],
  ['create_project', schema({
    name: { type: 'string', description: 'Human-readable project name.' },
    kind: { type: 'string' },
    id: { type: 'string', description: 'Optional project id.' },
    designSystem: { type: 'string', description: 'Optional design system id.' },
    skill: { type: 'string', description: 'Optional skill id to seed the project with.' },
    pluginWorkflowId: { type: 'string' },
  }, ['name'])],
  ['get_file', schema({ project: { type: 'string' }, path: { type: 'string' }, offset: { type: 'number' }, limit: { type: 'number' } })],
  ['search_files', schema({ project: { type: 'string' }, query: { type: 'string' }, pattern: { type: 'string' }, max: { type: 'number' } }, ['query'])],
  ['list_files', schema({ project: { type: 'string' }, since: { type: 'number' } })],
  ['create_artifact', schema({
    project: { type: 'string' },
    name: { type: 'string' },
    content: { type: 'string' },
    encoding: { type: 'string', enum: ['utf8', 'base64'] },
    artifactManifest: { type: 'object', additionalProperties: true },
  }, ['name', 'content'])],
  ['write_file', schema({ project: { type: 'string' }, path: { type: 'string' }, content: { type: 'string' }, encoding: { type: 'string', enum: ['utf8', 'base64'] } }, ['path', 'content'])],
  ['delete_file', schema({ project: { type: 'string' }, path: { type: 'string' } }, ['path'])],
  ['start_run', schema({
    project: { type: 'string' },
    prompt: { type: 'string' },
    skill: { type: 'string' },
    skills: { type: 'array', items: { type: 'string' } },
    plugin: { type: 'string' },
    inputs: { type: 'object', additionalProperties: true },
    agent: { type: 'string' },
    model: { type: 'string' },
    serviceTier: { type: 'string' },
    requestId: { type: 'string' },
    resume: { type: 'boolean' },
  })],
  ['get_run', schema({ runId: { type: 'string' }, project: { type: 'string' } }, ['runId'])],
  ['cancel_run', schema({ runId: { type: 'string' } }, ['runId'])],
  ['list_agents', schema({
    includeUnavailable: {
      type: 'boolean',
      description: 'Quando true, inclui agentes conhecidos cujo executável não está instalado.',
    },
    pluginWorkflowId: { type: 'string' },
  })],
  ['list_skills', schema({
    pluginWorkflowId: { type: 'string', description: 'Id opaco emitido pelo MCP local para chamadas atribuídas.' },
  })],
  ['list_plugins', schema({})],
  ['generate_media', schema({
    project: { type: 'string' }, surface: { type: 'string', enum: ['image', 'video', 'audio'] },
    model: { type: 'string' }, prompt: { type: 'string' }, output: { type: 'string' },
    aspect: { type: 'string' }, quality: { type: 'string' }, resolution: { type: 'string' },
    length: { type: 'number' }, duration: { type: 'number' }, voice: { type: 'string' },
    audioKind: { type: 'string' }, language: { type: 'string' }, loop: { type: 'boolean' },
    promptInfluence: { type: 'number' }, image: { type: 'string' },
    images: { type: 'array', items: { type: 'string' } }, compositionDir: { type: 'string' },
  }, ['project', 'surface', 'model'])],
  ['get_media_task', schema({ taskId: { type: 'string' }, since: { type: 'number' } }, ['taskId'])],
  ['wait_media_task', schema({ taskId: { type: 'string' }, since: { type: 'number' }, timeoutMs: { type: 'number' } }, ['taskId'])],
].map(([name, inputSchema]) => Object.freeze({ name, inputSchema: Object.freeze(inputSchema) })));
export const FERRAMENTAS_ESTUDIO = Object.freeze(DEFINICOES_FERRAMENTAS_ESTUDIO.map(def => def.name));

export function criarMcpEstudio({
  estudio,
  raizProjetos,
  gate,
  executarRun,
  runtimes,
  catalogos = {},
  obterContextoAtivoAtual,
  idleMs = _resolveMcpStdioIdleExitMs(),
  onIdleExit = () => {},
} = {}) {
  if (!estudio) throw new TypeError('estudio é obrigatório');
  const corridas = new Map();
  const briefStore = createLocalMcpBriefStore();
  const mediaTasks = criarCicloTarefasMidia({
    raizProjetos,
    listarProjetos: () => estudio.listarProjetos?.() || [],
    provider: catalogos.mediaProvider,
    providerRegistry: catalogos.mediaProviders,
  });
  let emVoo = 0;
  let fechado = false;
  const idleExit = _createMcpIdleExitController({
    idleMs,
    onIdle: () => {
      fechado = true;
      onIdleExit();
    },
  });
  const projeto = id => obterProjetoMcp(estudio, raizProjetos, id);
  const caminho = (id, rel) => {
    const raiz = path.resolve(raizProjetos(id));
    const f = path.resolve(raiz, String(rel));
    if (!(f === raiz || f.startsWith(raiz + path.sep))) {
      throw new Error('caminho fora do projeto');
    }
    const raizReal = fs.realpathSync(raiz);
    let existente = f;
    while (!fs.existsSync(existente) && existente !== raiz) {
      existente = path.dirname(existente);
    }
    const realExistente = fs.realpathSync(existente);
    if (!(realExistente === raizReal || realExistente.startsWith(raizReal + path.sep))) {
      throw new Error('caminho fora do projeto');
    }
    return { raiz, f, rel: path.relative(raiz, f) };
  };
  const arquivos = id => { const { raiz } = caminho(id, '.'); const out = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isSymbolicLink()) continue; if (e.isDirectory()) walk(f); else if (e.isFile()) out.push(path.relative(raiz, f)); } }; walk(raiz); return out; };
  const tools = {
    collect_brief: async a => {
      return briefStore.collect(a);
    },
    // Porta de apps/daemon/src/mcp.ts:2189-2212; resolveAttribution:1258-1284.
    confirm_brief: async a => {
      const inherited = briefStore.attributionForDraft(a.briefDraftId);
      if (inherited) {
        if (
          a.pluginWorkflowId !== undefined
          && validatePluginWorkflowId(a.pluginWorkflowId)
            !== inherited.pluginWorkflowId
        ) {
          throw new Error(
            'PLUGIN_CONTRACT_REJECTED: pluginWorkflowId does not match the brief draft',
          );
        }
      } else if (a.pluginWorkflowId !== undefined) {
        validatePluginWorkflowId(a.pluginWorkflowId);
        throw new Error(
          'PLUGIN_CONTRACT_REJECTED: pluginWorkflowId requires an attributed brief draft',
        );
      }
      const confirmado = briefStore.confirm(a);
      return confirmado;
    },
    list_projects: () => listarProjetosMcp(estudio),
    get_project: a => projeto(a.project ?? a.id),
    create_project: a => criarProjetoMcp(a, gate),
    get_active_context: () => obterContextoAtivo(obterContextoAtivoAtual),
    list_files: async a => {
      let projectId = a.project ?? a.id;
      let active = null;
      if (typeof projectId !== 'string' || projectId.length === 0) {
        if (typeof obterContextoAtivoAtual === 'function') {
          active = await obterContextoAtivoAtual();
        }
        if (active?.active === false || !active?.projectId) {
          throw new Error(
            'project arg omitted and OpenDesign has no active project. Pass project="<id-or-name>".',
          );
        }
        projectId = active.projectId;
      }

      const resolved = projeto(projectId);
      const resultado = listarArquivosProjeto({
        root: raizProjetos(resolved.id),
        since: a.since,
      });
      if (active) {
        resultado.usedActiveContext = {
          projectId: active.projectId,
          projectName: active.projectName ?? null,
          fileName: active.fileName ?? null,
          ageMs: active.ageMs ?? null,
        };
      }
      return resultado;
    },
    get_file: async a => {
      const project = a.project ?? a.id;
      let relPath = a.path;
      let active = null;
      if ((!project || !relPath) && typeof obterContextoAtivoAtual === 'function') {
        const contexto = await obterContextoAtivoAtual();
        if (contexto?.active !== false) active = contexto;
      }
      const projectId = project ?? active?.projectId;
      relPath ??= active?.fileName;
      if (!projectId || !relPath) {
        return erroGetFile('OpenDesign has no active project. Pass project and path explicitly.');
      }
      return getFile({
        root: raizProjetos(projectId),
        relPath,
        active: project && a.path ? null : active,
        offset: a.offset ?? 0,
        limit: a.limit ?? 2000,
      });
    },
    // Porta do handler OD: resolve projeto, exige query e aplica pattern/max.
    search_files: async a => {
      let projectId = a.project ?? a.id;
      let active = null;
      if (typeof projectId !== 'string' || projectId.length === 0) {
        if (typeof obterContextoAtivoAtual === 'function') {
          active = await obterContextoAtivoAtual();
        }
        if (active?.active === false || !active?.projectId) {
          throw new Error(
            'project arg omitted and OpenDesign has no active project. Pass project="<id-or-name>".',
          );
        }
        projectId = active.projectId;
      }

      const projetoResolvido = projeto(projectId);
      const resultado = buscarArquivosProjeto({
        root: raizProjetos(projetoResolvido.id),
        query: a.query,
        pattern: a.pattern,
        max: a.max,
      });
      if (active) {
        resultado.usedActiveContext = {
          projectId: active.projectId,
          projectName: active.projectName ?? null,
          fileName: active.fileName ?? null,
          ageMs: active.ageMs ?? null,
        };
      }
      return resultado;
    },
    get_artifact: async (a) => {
      let id = a.project ?? a.id;
      let active = null;
      if (!id && typeof obterContextoAtivoAtual === 'function') {
        const contexto = await obterContextoAtivoAtual();
        if (contexto?.active !== false && contexto?.projectId) {
          active = contexto;
          id = contexto.projectId;
        }
      }
      if (!id) throw new Error('no entry file: pass project and entry explicitly');
      return getArtifact({
        root: raizProjetos(id),
        project: projeto(id),
        active,
        entry: a.entry ?? a.path,
        include: a.include,
        maxBytes: a.maxBytes,
      });
    },
    create_artifact: a => criarArtefatoMcp({
      args: a,
      gate,
      projeto: id => projeto(id),
      listarProjetos: () => estudio.listarProjetos?.().projetos || [],
      contextoAtivo: obterContextoAtivoAtual,
    }),
    write_file: a => escreverArquivoMcp({
      args: a,
      gate,
      resolverProjeto: projeto,
      obterContextoAtivo: obterContextoAtivoAtual,
      caminhoProjeto: (id, rel) => caminho(id, rel).f,
    }),
    delete_file: a => excluirArquivoMcp({
      args: a,
      gate,
      resolverProjeto: projeto,
      obterContextoAtivo: obterContextoAtivoAtual,
      caminhoProjeto: (id, rel) => caminho(id, rel).f,
    }),
    start_run: a => iniciarRunEstudio({
      argumentos: a,
      executarRun,
      runtimes,
      corridas,
    }),
    get_run: a => obterRunEstudio({ argumentos: a, corridas, runtimes }),
    cancel_run: a => cancelarRunEstudio({ argumentos: a, corridas, runtimes }),
    list_agents: a => listarAgentes(a, {
      obterAgentes: catalogos.agentes
        ? async () => catalogos.agentes
        : detectAgents,
    }),
    list_skills: () => listarSkillsMcp({
      obterSkills: async () => {
        const skills = typeof catalogos.skills === 'function'
          ? await catalogos.skills()
          : catalogos.skills;
        return skills && !Array.isArray(skills) && typeof skills === 'object'
          ? skills
          : { skills: Array.isArray(skills) ? skills : [] };
      },
    }),
    list_plugins: () => listarPluginsMcp({
      obterPlugins: async () => {
        const plugins = typeof catalogos.plugins === 'function'
          ? await catalogos.plugins()
          : catalogos.plugins;
        return plugins && !Array.isArray(plugins) && typeof plugins === 'object'
          ? plugins
          : { plugins: Array.isArray(plugins) ? plugins : [] };
      },
    }),
    // Porta de apps/daemon/src/routes/media.ts:305-448 e cli.ts:2210-2226.
    generate_media: a => mediaTasks.gerar(a),
    get_media_task: a => mediaTasks.obter(a.taskId, a.since),
    wait_media_task: a => mediaTasks.esperar(a.taskId, a),
  };
  return {
    nomes: FERRAMENTAS_ESTUDIO,
    chamar: async (name, args = {}) => {
      const fn = tools[name];
      if (!fn) throw new Error('ferramenta MCP desconhecida');
      emVoo += 1;
      try {
        return await idleExit.trackRequest(() => fn(args));
      } finally {
        emVoo -= 1;
      }
    },
    listar: () => DEFINICOES_FERRAMENTAS_ESTUDIO.map(def => ({
      ...def,
      annotations: {
        readOnlyHint: ![
          'collect_brief', 'create_project', 'create_artifact', 'write_file',
          'delete_file', 'start_run', 'cancel_run', 'generate_media',
        ].includes(def.name),
        openWorldHint: false,
        ...(def.name === 'collect_brief' ? { title: 'Collect OpenDesign brief' } : {}),
      },
    })),
    fechar: () => { fechado = true; idleExit.dispose(); },
    estado: () => ({ ferramentas: FERRAMENTAS_ESTUDIO.length, idleMs, emVoo, fechado }),
  };
}

export function protocoloMcpEstudio(mcp) {
  return async (msg) => {
    if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return {
        jsonrpc: '2.0',
        id: msg?.id ?? null,
        error: { code: -32600, message: 'pedido inválido' },
      };
    }

    const ok = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
    if (msg.id == null) return null;
    if (msg.method === 'initialize') {
      return ok({
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'koema-estudio', version: '1' },
        instructions: 'Estúdio Koema. Escritas e deleções exigem aprovação explícita pelo harness.',
      });
    }
    if (msg.method === 'tools/list') return ok({ tools: mcp.listar() });
    if (msg.method === 'tools/call') {
      try {
        const args = { ...(msg.params?.arguments || {}) };
        if (msg.params?.name === 'collect_brief' && args.locale === undefined) {
          const meta = msg.params?._meta;
          const locale = meta && typeof meta === 'object'
            ? [meta['openai/locale'], meta.locale].find(
              (value) => typeof value === 'string' && value.trim(),
            )
            : undefined;
          if (locale) args.locale = locale.trim();
        }
        const value = await mcp.chamar(msg.params?.name, args);
        if (msg.params?.name === 'confirm_brief') {
          const copy = localMcpBriefResponseCopy(value.locale);
          return ok({
            content: [{
              type: 'text',
              text: [
                copy.confirmed,
                '',
                value.summary,
                '',
                copy.continueWithBrief,
              ].join('\n'),
            }],
            structuredContent: value,
            isError: false,
          });
        }
        return ok({
          content: [{ type: 'text', text: JSON.stringify(value) }],
          isError: false,
        });
      } catch (error) {
        return ok({
          content: [{ type: 'text', text: String(error.message || 'falha') }],
          isError: true,
        });
      }
    }
    return {
      jsonrpc: '2.0',
      id: msg.id,
      error: { code: -32601, message: 'método não atendido' },
    };
  };
}

export async function autorizarRequisicaoMidia(req, chamada, verificador) {
  if (typeof verificador !== 'function') return false;
  try {
    return await verificador(req, chamada) === true;
  } catch {
    return false;
  }
}

export async function iniciarServidorMcpEstudio({
  mcp,
  port = 0,
  host = '127.0.0.1',
  autorizarMidia = async () => false,
} = {}) {
  if (!mcp) throw new TypeError('mcp é obrigatório');
  if (port === 3030) throw new Error('porta 3030 proibida para ensaio');
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) {
    throw new Error('servidor MCP do Estúdio deve permanecer em loopback');
  }
  const responder = protocoloMcpEstudio(mcp);
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' }).end();
      return;
    }
    let body = '';
    for await (const chunk of req) {
      body += chunk.toString('utf8');
      if (Buffer.byteLength(body) > 1024 * 1024) {
        res.writeHead(413).end();
        return;
      }
    }
    try {
      const mensagem = JSON.parse(body);
      const nomeFerramenta = mensagem?.params?.name;
      if (mensagem?.method === 'tools/call'
        && ['generate_media', 'get_media_task', 'wait_media_task'].includes(nomeFerramenta)) {
        const autorizado = await autorizarRequisicaoMidia(req, {
          ferramenta: nomeFerramenta,
          argumentos: mensagem.params?.arguments || {},
        }, autorizarMidia);
        if (!autorizado) {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({
            jsonrpc: '2.0',
            id: mensagem.id ?? null,
            error: { code: -32001, message: 'media tool authorization failed' },
          }));
          return;
        }
      }
      const result = await responder(mensagem);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(result));
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: error.message || 'JSON inválido' },
      }));
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  return {
    port: address.port,
    endpoint: `http://${host}:${address.port}`,
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    }),
  };
}
