// Porta de apps/daemon/src/cli.ts:9389-9540.

const STRING_FLAGS = new Set(['daemon-url', 'name', 'description']);

function parseFlags(args, stderr) {
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--json') flags.json = true;
    else if (arg === '--help' || arg === '-h') flags.help = true;
    else if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const key = arg.slice(2, eq < 0 ? undefined : eq);
      if (!STRING_FLAGS.has(key)) {
        stderr.write(`unknown option: --${key}\n`);
        return null;
      }
      const value = eq < 0 ? args[++i] : arg.slice(eq + 1);
      if (typeof value !== 'string') {
        stderr.write(`missing value for --${key}\n`);
        return null;
      }
      flags[key] = value;
    }
  }
  return flags;
}

function positionalArgs(values) {
  const out = [];
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (!value) continue;
    if (value.startsWith('--')) {
      const eq = value.indexOf('=');
      const key = value.slice(2, eq < 0 ? undefined : eq);
      if (eq < 0 && STRING_FLAGS.has(key)) i += 1;
      continue;
    }
    if (!value.startsWith('-')) out.push(value);
  }
  return out;
}

const USAGE = `Usage:
  od templates list                                  List user-saved templates.
  od templates save  <projectId> --name <name>      Snapshot a project's current
                                                    files as a new template.
                     [--description <text>]
  od templates delete <id>                          Delete a saved template by id.

Common options:
  --daemon-url <url>   Estúdio API base.
  --json               Emit raw JSON.`;

function printJson(stdout, data) {
  stdout.write(`${JSON.stringify(data, null, 2)}\n`);
}

async function httpFailure(response, stderr, fallback = 'daemon-not-running') {
  let raw = '';
  let parsed = {};
  try { raw = await response.text(); parsed = raw ? JSON.parse(raw) : {}; } catch {}
  const error = typeof parsed?.error === 'string'
    ? { message: parsed.error }
    : parsed?.error;
  const code = error?.code || fallback;
  const message = error?.message || `HTTP ${response.status}${raw ? `: ${raw}` : ''}`;
  stderr.write(`${JSON.stringify({ error: { code, message } })}\n`);
  if (code === 'project-not-found') return 68;
  if (code === 'missing-input') return 67;
  return 1;
}

function fetchErrorMessage(error) {
  const cause = error?.cause;
  return cause?.code ? `${cause.code}${cause.message ? ` — ${cause.message}` : ''}`
    : error?.message || String(error);
}

// porta de apps/daemon/src/cli.ts:9389-9540 (runTemplates).
export async function executarTemplates(argv = [], {
  endpoint,
  env = process.env,
  fetchImpl = fetch,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  if (!argv.length || ['help', '--help', '-h'].includes(argv[0])
      || argv.includes('--help') || argv.includes('-h')) {
    stdout.write(`${USAGE}\n`);
    return argv.length ? 0 : 2;
  }
  const sub = argv[0];
  const rest = argv.slice(1);
  const flags = parseFlags(rest, stderr);
  if (!flags) return 2;
  const base = String(flags['daemon-url'] || endpoint || env.KOEMA_ESTUDIO_API_URL || '')
    .replace(/\/+$/, '');
  if (!base) {
    stderr.write('API do Estúdio indisponível; configure KOEMA_ESTUDIO_API_URL.\n');
    return 2;
  }
  const path = '/api/k/estudio/templates';
  let origin;
  try { origin = new URL(base).origin; }
  catch { stderr.write(`invalid daemon URL: ${base}\n`); return 2; }
  const headers = { accept: 'application/json', origin };
  if (env.KOEMA_ESTUDIO_TOKEN) headers['x-koema-token'] = env.KOEMA_ESTUDIO_TOKEN;
  if (sub === 'list') {
    let response;
    try { response = await fetchImpl(`${base}${path}`, { headers }); }
    catch (error) {
      stderr.write(`failed to reach daemon at ${base}: ${fetchErrorMessage(error)}\n`);
      return 3;
    }
    if (!response.ok) return httpFailure(response, stderr);
    const data = await response.json();
    if (flags.json) printJson(stdout, data);
    else {
      const templates = Array.isArray(data?.templates) ? data.templates : [];
      if (!templates.length) stdout.write('No templates. Save one with `od templates save <projectId> --name "..."`.\n');
      else for (const template of templates) stdout.write(`${template.id}\t${template.name}\n`);
    }
    return 0;
  }
  if (sub === 'save') {
    const projectId = positionalArgs(rest)[0] || '';
    if (!projectId) {
      stderr.write('Usage: od templates save <projectId> --name <name> [--description <text>]\n');
      return 2;
    }
    const name = typeof flags.name === 'string' ? flags.name.trim() : '';
    if (!name) { stderr.write('--name required\n'); return 2; }
    const body = { name, sourceProjectId: projectId };
    if (typeof flags.description === 'string' && flags.description.length > 0) {
      body.description = flags.description;
    }
    let response;
    try {
      response = await fetchImpl(`${base}${path}/save`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (error) {
      stderr.write(`failed to reach daemon at ${base}: ${fetchErrorMessage(error)}\n`);
      return 3;
    }
    if (!response.ok) {
      const fallback = response.status === 404 ? 'project-not-found'
        : response.status === 400 ? 'missing-input' : 'daemon-not-running';
      return httpFailure(response, stderr, fallback);
    }
    const data = await response.json();
    if (flags.json) printJson(stdout, data);
    else {
      const id = data?.template?.id || '';
      const savedName = data?.template?.name || name;
      stdout.write(`[templates] saved ${savedName}${id ? ` (${id})` : ''}\n`);
    }
    return 0;
  }
  if (sub === 'delete') {
    const id = positionalArgs(rest)[0] || '';
    if (!id) { stderr.write('Usage: od templates delete <id>\n'); return 2; }
    let response;
    try {
      response = await fetchImpl(`${base}${path}/delete`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ id }),
      });
    } catch (error) {
      stderr.write(`failed to reach daemon at ${base}: ${fetchErrorMessage(error)}\n`);
      return 3;
    }
    if (!response.ok) return httpFailure(response, stderr);
    if (flags.json) {
      let data = { ok: true };
      try { data = await response.json(); } catch {}
      printJson(stdout, data);
    } else stdout.write(`[templates] deleted ${id}\n`);
    return 0;
  }
  stderr.write(`unknown subcommand: od templates ${sub}\n`);
  return 2;
}
