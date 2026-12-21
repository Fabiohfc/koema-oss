// Porta de apps/daemon/src/cli.ts:339-350, 6682-6808.
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

const FLAGS_TEXTO = new Set([
  'project', 'file', 'figma-url', 'notes', 'prompt', 'prompt-file',
  'daemon-url',
]);
const FLAGS_BOOLEANAS = new Set(['help', 'h', 'json', 'build']);

function analisarArgumentos(args) {
  const flags = {};
  const posicionais = [];

  for (let indice = 0; indice < args.length; indice += 1) {
    const argumento = args[indice];
    if (!argumento.startsWith('--')) {
      posicionais.push(argumento);
      continue;
    }

    const separador = argumento.indexOf('=');
    const nome = argumento.slice(2, separador < 0 ? undefined : separador);
    if (FLAGS_BOOLEANAS.has(nome)) {
      flags[nome] = true;
      continue;
    }
    if (!FLAGS_TEXTO.has(nome)) throw new Error(`unknown flag: --${nome}`);

    const valor = separador < 0 ? args[++indice] : argumento.slice(separador + 1);
    if (valor === undefined || valor.startsWith('--')) {
      throw new Error(`flag --${nome} requires a value`);
    }
    flags[nome] = valor;
  }

  return { flags, posicionais };
}

function imprimirAjuda(stdout) {
  stdout.write(
    'Uso: koema-estudio figma import --project <id> '
    + '(--file <path.fig> | --figma-url <url>) [--notes <texto>] '
    + '[--build] [--prompt <texto> | --prompt-file <caminho>] [--json]\n',
  );
}

export async function executarFigma(args, {
  credencial,
  chamarMcp,
  stdin = process.stdin,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  let analisado;
  try {
    analisado = analisarArgumentos(args);
  } catch (erro) {
    stderr.write(`${erro.message}\n`);
    return 2;
  }

  const { flags, posicionais } = analisado;
  const subcomando = posicionais[0];
  if (flags.help || flags.h || subcomando === 'help') {
    imprimirAjuda(stdout);
    return 0;
  }
  if (subcomando !== 'import') {
    stderr.write('figma: use o subcomando import.\n');
    return 2;
  }

  const projeto = typeof flags.project === 'string' ? flags.project.trim() : '';
  if (!projeto) {
    stderr.write('--project <id> is required\n');
    return 2;
  }
  if (!flags.file && !flags['figma-url']) {
    stderr.write('one of --file <path.fig> or --figma-url <url> is required\n');
    return 2;
  }
  if (flags.file && flags['figma-url']) {
    stderr.write('use only one of --file <path.fig> or --figma-url <url>\n');
    return 2;
  }

  if (flags['figma-url'] && !credencial) {
    stderr.write(
      'figma: recusado; configure a credencial no cofre da Koema antes de usar.\n',
    );
    return 2;
  }
  if (!chamarMcp) {
    stderr.write(
      'figma: importação indisponível; falta ferramenta com portão de aprovação (MCP).\n',
    );
    return 2;
  }

  if (flags['figma-url']) {
    const run = await chamarMcp('start_run', {
      project: projeto,
      plugin: 'od-figma-migration',
      inputs: {
        figmaUrl: flags['figma-url'],
        ...(flags.notes ? { notes: flags.notes } : {}),
      },
    });
    if (flags.json) {
      stdout.write(`${JSON.stringify(run, null, 2)}\n`);
    } else {
      stdout.write(`[figma] migration run started ${run.runId}\n`);
    }
    return 0;
  }

  let arquivo;
  try {
    arquivo = await readFile(flags.file);
  } catch (erro) {
    stderr.write(`cannot read ${flags.file}: ${erro.message}\n`);
    return 2;
  }

  const dados = await chamarMcp('figma_import', {
    project: projeto,
    fileName: basename(flags.file),
    fileBase64: arquivo.toString('base64'),
    ...(flags.notes ? { notes: flags.notes } : {}),
  });

  if (flags.build) {
    const prompt = await lerPrompt(flags, stdin);
    const build = await chamarMcp('start_run', {
      project: projeto,
      prompt: prompt || dados.suggestedPrompt,
    });
    if (flags.json) {
      stdout.write(`${JSON.stringify({ ...dados, build }, null, 2)}\n`);
      return 0;
    }
    stdout.write(`[figma] build run started ${build.runId}\n`);
    return 0;
  }

  if (flags.json) {
    stdout.write(`${JSON.stringify(dados, null, 2)}\n`);
    return 0;
  }

  const inventario = dados.inventory ?? {};
  stdout.write(`[figma] imported "${dados.label}" → ${dados.snapshotDir}/\n`);
  stdout.write(
    `  ${inventario.decoded ? 'decoded' : 'assets-only'}: `
    + `${inventario.nodeCount} nodes, ${inventario.pageCount} pages, `
    + `${inventario.frameCount} frames, ${inventario.componentCount} components\n`,
  );
  stdout.write(
    `  ${(inventario.colors ?? []).length} colors, `
    + `${(inventario.fonts ?? []).length} fonts, `
    + `${inventario.assetCount} assets${inventario.hasThumbnail ? ', + preview' : ''}\n`,
  );
  for (const aviso of inventario.warnings ?? []) stdout.write(`  ! ${aviso}\n`);
  return 0;
}

async function lerPrompt(flags, stdin) {
  if (flags.prompt) return flags.prompt;
  if (!flags['prompt-file']) return '';
  if (flags['prompt-file'] !== '-') {
    const conteudo = await readFile(flags['prompt-file'], 'utf8');
    return conteudo.trim();
  }
  let conteudo = '';
  for await (const bloco of stdin) conteudo += bloco;
  return conteudo.trim();
}
