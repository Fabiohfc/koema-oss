// Porta de apps/daemon/src/artifacts-cli.ts:12-152.
import { readFile } from 'node:fs/promises';

const USAGE = `Uso:
  koema-estudio artifacts create --name <caminho> --input <arquivo>
    [--project <id-ou-nome>] [--manifest artifact.json]
    [--encoding utf8|base64] [--daemon-url <url>]

Cria um artefato pelo portão de aprovação do Estúdio.
Sem --project, usa o projeto ativo.
`;

function parseOptions(args) {
  const [command, ...rest] = args;
  const options = {
    command: command === '-h' || command === '--help' ? undefined : command,
    encoding: 'utf8',
    help: command === '-h' || command === '--help',
  };

  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    const flags = {
      '--project': ['project', 'value'],
      '--name': ['name', 'path'],
      '--input': ['inputPath', 'file path'],
      '--manifest': ['manifestPath', 'file path'],
      '--daemon-url': ['daemonUrl', 'URL'],
    };
    if (flags[arg]) {
      const [key, description] = flags[arg];
      const value = rest[++index];
      if (!value) return { error: `${arg} requires a ${description}` };
      options[key] = value;
    } else if (arg === '--encoding') {
      const value = rest[++index];
      if (value !== 'utf8' && value !== 'base64') {
        return { error: '--encoding must be utf8 or base64' };
      }
      options.encoding = value;
    } else if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else {
      return { error: `unknown option: ${arg}` };
    }
  }
  return options;
}

function gravarJson(stream, value) {
  stream.write(`${JSON.stringify(value)}\n`);
}

function falhar(stderr, message, { details, status } = {}) {
  gravarJson(stderr, {
    ok: false,
    ...(status === undefined ? {} : { status }),
    error: {
      message,
      ...(details === undefined ? {} : { details }),
    },
  });
  return 1;
}

async function lerManifesto(readFileImpl, filePath) {
  const text = await readFileImpl(filePath, 'utf8');
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`invalid JSON in ${filePath}: ${error.message}`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${filePath} must contain a JSON object`);
  }
  return value;
}

export async function executarArtifacts(args, {
  chamarMcp,
  criarChamada,
  stdout = process.stdout,
  stderr = process.stderr,
  readFileImpl = readFile,
} = {}) {
  const options = parseOptions(args);
  if (options.error) return falhar(stderr, options.error);
  if (options.help || !options.command) {
    stdout.write(USAGE);
    return options.command ? 0 : 1;
  }
  if (options.command !== 'create') {
    return falhar(stderr, `unknown artifacts command: ${options.command}`);
  }
  if (!options.name) return falhar(stderr, 'create requires --name <path>');
  if (!options.inputPath) return falhar(stderr, 'create requires --input <file>');

  try {
    let chamar = chamarMcp;
    if (options.daemonUrl) {
      if (typeof criarChamada !== 'function') {
        throw new Error('conexão MCP indisponível para --daemon-url');
      }
      chamar = criarChamada(options.daemonUrl);
    }
    if (typeof chamar !== 'function') {
      throw new Error('MCP do Estúdio indisponível; configure KOEMA_ESTUDIO_MCP_URL.');
    }

    const fileBuffer = await readFileImpl(options.inputPath);
    const content = options.encoding === 'base64'
      ? fileBuffer.toString('base64')
      : fileBuffer.toString('utf8');
    const artifactManifest = options.manifestPath === undefined
      ? undefined
      : await lerManifesto(readFileImpl, options.manifestPath);
    const payload = {
      name: options.name,
      content,
      encoding: options.encoding,
      ...(artifactManifest === undefined ? {} : { artifactManifest }),
      ...(options.project === undefined ? {} : { project: options.project }),
    };
    const response = await chamar('create_artifact', payload);
    const result = response && typeof response === 'object' && !Array.isArray(response)
      ? response
      : { result: response };
    gravarJson(stdout, { ok: true, ...result });
    return 0;
  } catch (error) {
    const details = error && typeof error === 'object' ? error.details : undefined;
    const status = error && typeof error === 'object' ? error.status : undefined;
    return falhar(stderr, error instanceof Error ? error.message : String(error), {
      details,
      status,
    });
  }
}
