// Porta de apps/daemon/src/cli-help/brands-cli-help.ts:1-43.

export const BRAND_USAGE = `Usage:
  od brand list [--json]               List extracted brands (id, name, domain, status).
  od brand extract <url> [--json]      Start an agent-driven brand extraction. Reserves the
  od brand create <url> [--json]       brand and a backing project with the site open in a
                                       browser tab; open it to run the extraction agent.
                                       --prompt-file <path|-> reads the URL from a file or stdin.
                                       --locale <locale> localizes generated brand.html copy.
  od brand continue <id> [--json]      Restart the deterministic extraction pass for an
                                       existing brand/project/design-system without creating
                                       a duplicate design system.
  od brand preview <id> [--json]       Re-render brand.html from the project's current
                                       brand.json so the kit page fills in live during
                                       extraction. --project <projectId> overrides the project.
                                       --locale <locale> overrides the stored brand locale.
  od brand finalize <id> [--json]      Register the agent's extracted kit (brand.json in the
                                       backing project) as a design system; marks it ready.
                                       --project <projectId> overrides the backing project.
                                       --locale <locale> overrides the stored brand locale.
  od brand extract-from-html <id> --html-file <path|->
                       [--css-file <path>] [--base-url <url>] [--json]
                                       Re-run extraction against pre-captured rendered HTML
                                       (e.g. a page already loaded past an anti-bot wall),
                                       instead of fetching. --html-file reads from a file or
                                       stdin; --css-file folds in collected stylesheet text.
  od brand get <id> [--json]           Print one brand's full detail (meta + brand + guide).
  od brand delete <id> [--json]        Remove a brand and its registered design system.

Output:
  Plain text by default; --json prints raw JSON for any subcommand.
  extract prints "<id>\\t<projectId>" to stdout; continue prints
  "<id>\\t<status>\\t<projectId>\\t<conversationId>"; finalize prints "<id>\\t<name>".

Common options:
  --daemon-url <url>   OpenDesign daemon HTTP base.`;

export function isBrandHelpArg(arg) {
  return arg === 'help' || arg === '--help' || arg === '-h';
}

// Porta de apps/daemon/src/cli.ts:6843-6868, 7004-7055.
export async function executarBrand(argv = [], {
  endpoint,
  env = process.env,
  fetchImpl = fetch,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  if (!argv.length || isBrandHelpArg(argv[0])
      || argv.includes('--help') || argv.includes('-h')) {
    stdout.write(`${BRAND_USAGE}\n`);
    return argv.length ? 0 : 2;
  }

  const subcommand = argv[0];
  if (subcommand !== 'continue') {
    stderr.write(`subcomando brand não portado no Estúdio: ${subcommand}\n`);
    return 2;
  }

  const args = argv.slice(1);
  let id;
  let json = false;
  let base = '';
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--json') {
      json = true;
    } else if (arg === '--daemon-url') {
      base = args[index + 1] || '';
      index += 1;
    } else if (arg.startsWith('--daemon-url=')) {
      base = arg.slice('--daemon-url='.length);
    } else if (!arg.startsWith('--') && id === undefined) {
      id = arg;
    } else if (arg.startsWith('--')) {
      stderr.write(`unknown flag: ${arg}\n`);
      return 2;
    }
  }

  if (!id) {
    stderr.write('Usage: od brand continue <id> [--json]\n');
    return 2;
  }
  base = String(base || endpoint || env.KOEMA_ESTUDIO_API_URL || '').replace(/\/+$/, '');
  if (!base) {
    stderr.write('API de marcas do Estúdio indisponível; configure KOEMA_ESTUDIO_API_URL.\n');
    return 2;
  }

  let response;
  try {
    response = await fetchImpl(
      `${base}/api/brands/${encodeURIComponent(id)}/continue-extraction`,
      { method: 'POST', headers: { accept: 'application/json' } },
    );
  } catch (error) {
    stderr.write(`falha ao acessar a API do Estúdio em ${base}: ${error.message}\n`);
    return 3;
  }
  if (response.status === 404) {
    stderr.write(`brand not found: ${id}\n`);
    return 4;
  }
  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json();
      detail = body?.message || body?.error || '';
    } catch {}
    stderr.write(`${detail || `HTTP ${response.status}`}\n`);
    return 1;
  }

  const data = await response.json();
  if (json) {
    stdout.write(`${JSON.stringify({ ok: true, ...data }, null, 2)}\n`);
  } else {
    stdout.write([
      data?.id ?? id,
      data?.status ?? '-',
      data?.projectId ?? '',
      data?.conversationId ?? '',
    ].join('\t') + '\n');
  }
  return 0;
}
