// Porta de apps/daemon/src/cli.ts:12098-12640.
import { readFile } from 'node:fs/promises';

const stringFlags = new Set([
  'daemon-url', 'name', 'prompt', 'prompt-file', 'schedule', 'target',
  'project', 'skill', 'agent', 'limit', 'plugin', 'mcp', 'connector',
  'status', 'reason', 'template', 'source-kind', 'source-ref', 'title',
  'body', 'body-file', 'compression', 'sensitivity', 'account',
  'candidate-sinks', 'memory-type',
]);
const booleanFlags = new Set(['help', 'h', 'json', 'disabled', 'enabled']);

function parseFlags(argv) {
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg?.startsWith('--')) continue;
    const equal = arg.indexOf('=');
    const key = equal < 0 ? arg.slice(2) : arg.slice(2, equal);
    if (!stringFlags.has(key) && !booleanFlags.has(key)) {
      throw new Error(`unknown flag: --${key}. Run with --help for the list of accepted flags.`);
    }
    if (equal >= 0) {
      flags[key] = arg.slice(equal + 1);
    } else if (booleanFlags.has(key)) {
      flags[key] = true;
    } else if (argv[index + 1] == null) {
      throw new Error(`flag --${key} requires a value`);
    } else {
      flags[key] = argv[++index];
    }
  }
  return flags;
}

function positionalArgs(argv) {
  const out = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg) continue;
    if (!arg.startsWith('--')) {
      out.push(arg);
      continue;
    }
    const key = arg.slice(2).split('=', 1)[0];
    if (!arg.includes('=') && stringFlags.has(key)) index += 1;
  }
  return out;
}

export function parseScheduleFlag(raw) {
  if (!raw || typeof raw !== 'string') {
    throw new Error('--schedule is required. Forms: hourly:<minute> | daily:HH:MM[:TZ] | weekdays:HH:MM[:TZ] | weekly:DAY:HH:MM[:TZ]');
  }
  const parts = raw.split(':');
  const kind = parts[0];
  if (kind === 'hourly') {
    const minute = Number(parts[1]);
    if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
      throw new Error('--schedule hourly requires :<minute>, 0-59');
    }
    return { kind, minute };
  }
  if (kind === 'daily' || kind === 'weekdays') {
    if (parts.length < 3) throw new Error(`--schedule ${kind} requires :HH:MM[:TZ]`);
    const time = `${parts[1].padStart(2, '0')}:${parts[2].padStart(2, '0')}`;
    if (!/^[0-2]\d:[0-5]\d$/.test(time)) {
      throw new Error(`--schedule ${kind} time must be HH:MM (24h)`);
    }
    return { kind, time, timezone: parts.slice(3).join(':') || 'UTC' };
  }
  if (kind === 'weekly') {
    if (parts.length < 4) {
      throw new Error('--schedule weekly requires :DAY:HH:MM[:TZ] (DAY is 0-6 or sun/mon/...)');
    }
    const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const day = parts[1].toLowerCase();
    const weekday = /^\d$/.test(day) ? Number(day) : days.indexOf(day);
    if (weekday < 0 || weekday > 6) {
      throw new Error(`--schedule weekly day must be 0-6 or sun..sat (got "${parts[1]}")`);
    }
    const time = `${parts[2].padStart(2, '0')}:${parts[3].padStart(2, '0')}`;
    if (!/^[0-2]\d:[0-5]\d$/.test(time)) {
      throw new Error('--schedule weekly time must be HH:MM (24h)');
    }
    return { kind, weekday, time, timezone: parts.slice(4).join(':') || 'UTC' };
  }
  throw new Error(`--schedule kind must be hourly|daily|weekdays|weekly (got "${kind}")`);
}

function splitIds(value) {
  if (typeof value !== 'string' || !value.trim()) return [];
  return [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))];
}

function parseTarget(flags) {
  if (flags.target == null) {
    return flags.project
      ? { mode: 'reuse', projectId: String(flags.project) }
      : { mode: 'create_each_run' };
  }
  const value = String(flags.target);
  if (['worktree', 'new-project', 'create-each-run', 'create_each_run'].includes(value)) {
    return { mode: 'create_each_run' };
  }
  if (value === 'reuse') {
    if (!flags.project) throw new Error('--target reuse needs --project <id>');
    return { mode: 'reuse', projectId: String(flags.project) };
  }
  const match = value.match(/^reuse[=:](.*)$/);
  if (match) {
    const projectId = match[1].trim();
    if (!projectId) throw new Error('--target reuse=<projectId> needs a non-empty id');
    return { mode: 'reuse', projectId };
  }
  throw new Error(`--target must be "new-project" or "reuse=<projectId>" (got "${value}")`);
}

function contextFromFlags(flags) {
  const context = {
    ...(splitIds(flags.skill).length ? { skillIds: splitIds(flags.skill) } : {}),
    ...(splitIds(flags.plugin).length ? { pluginIds: splitIds(flags.plugin) } : {}),
    ...(splitIds(flags.mcp).length ? { mcpServerIds: splitIds(flags.mcp) } : {}),
    ...(splitIds(flags.connector).length ? { connectorIds: splitIds(flags.connector) } : {}),
  };
  return Object.keys(context).length ? context : null;
}

async function promptFromFlags(flags, stdin) {
  if (typeof flags.prompt === 'string' && flags.prompt.length) return flags.prompt;
  if (typeof flags['prompt-file'] !== 'string' || !flags['prompt-file']) return null;
  if (flags['prompt-file'] !== '-') return readFile(flags['prompt-file'], 'utf8');
  const chunks = [];
  for await (const chunk of stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

async function bodyFromFlags(flags, stdin) {
  if (typeof flags.body === 'string') return flags.body;
  if (typeof flags['body-file'] === 'string') {
    if (flags['body-file'] !== '-') return readFile(flags['body-file'], 'utf8');
    const chunks = [];
    for await (const chunk of stdin) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString('utf8');
  }
  return promptFromFlags(flags, stdin);
}

function formatSchedule(schedule) {
  if (!schedule) return '-';
  if (schedule.kind === 'hourly') return `hourly:${String(schedule.minute).padStart(2, '0')}`;
  if (schedule.kind === 'weekly') {
    const day = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][schedule.weekday] ?? schedule.weekday;
    return `weekly:${day}:${schedule.time}:${schedule.timezone}`;
  }
  return `${schedule.kind}:${schedule.time}:${schedule.timezone}`;
}

function formatTarget(target) {
  return target?.mode === 'reuse' ? `reuse=${target.projectId}` : target ? 'new-project' : '-';
}

function formatRow(routine) {
  const next = routine.nextRunAt
    ? new Date(routine.nextRunAt).toISOString()
    : routine.enabled ? '-' : 'paused';
  return [routine.id, routine.name, formatSchedule(routine.schedule), formatTarget(routine.target),
    routine.enabled ? 'enabled' : 'paused', next].join('\t');
}

async function readError(response) {
  try { return await response.json(); } catch { return {}; }
}

/** CLI adapter for the OD routine API. Mutating requests are routed through the
 * configured Estúdio API endpoint; no local storage or fake routine engine is used. */
export async function executarAutomation(argv = [], {
  fetchImpl = fetch,
  approvalPort,
  endpoint,
  env = process.env,
  stdin = process.stdin,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  if (!argv.length || argv[0] === 'help' || argv.includes('--help') || argv.includes('-h')) {
    stdout.write('Usage: koema-estudio automation <list|get|create|update|run|runs|pause|resume|delete> [options]\n');
    return argv.length ? 0 : 2;
  }
  const sub = argv[0];
  const rest = argv.slice(1);
  let flags;
  try { flags = parseFlags(rest); } catch (error) {
    stderr.write(`${error.message}\n`);
    return 2;
  }
  const base = String(flags['daemon-url'] || endpoint || env.KOEMA_ESTUDIO_API_URL || '').replace(/\/+$/, '');
  if (!base) {
    stderr.write('API de automações do Estúdio indisponível; configure KOEMA_ESTUDIO_API_URL.\n');
    return 2;
  }
  const parts = positionalArgs(rest);
  const nestedAction = parts[0] ?? 'list';
  const json = data => stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  const request = async (path, init) => {
    if (init?.method && init.method !== 'GET') {
      if (!approvalPort) {
        stderr.write('automação mutável recusada: portão de aprovação do Estúdio indisponível.\n');
        return { code: 4, response: null };
      }
      let approved;
      try {
        approved = await approvalPort({ path, method: init.method, body: init.body });
      } catch (error) {
        stderr.write(`portão de aprovação indisponível: ${error.message}\n`);
        return { code: 4, response: null };
      }
      if (!approved) {
        stderr.write('automação mutável recusada pelo portão de aprovação.\n');
        return { code: 4, response: null };
      }
    }
    const headers = { ...(init?.headers || {}) };
    if (env.KOEMA_ESTUDIO_API_TOKEN) {
      headers['x-koema-token'] = env.KOEMA_ESTUDIO_API_TOKEN;
      try { headers.origin = new URL(base).origin; } catch { /* the fetch error reports malformed URLs */ }
    }
    let response;
    try { response = await fetchImpl(`${base}${path}`, { ...init, headers }); } catch (error) {
      stderr.write(`${error.message}\n`);
      return { code: 3, response: null };
    }
    return { code: 0, response };
  };
  const id = parts[0];
  const encodedId = id == null ? '' : encodeURIComponent(id);
  const requireId = () => {
    if (!id) {
      stderr.write(`Usage: koema-estudio automation ${sub} <id>\n`);
      return false;
    }
    return true;
  };
  const sendJson = (method, body) => ({
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const fail = async (response, method, path) => {
    const data = await readError(response);
    stderr.write(`${method} ${path} failed: ${response.status} ${JSON.stringify(data)}\n`);
    return 1;
  };
  let path;
  let init;
  let view = sub;
  if (sub === 'template' || sub === 'templates') {
    view = 'template';
    if (nestedAction === 'list') path = '/api/automation-templates';
    else if (nestedAction === 'get' && parts[1]) {
      path = `/api/automation-templates/${encodeURIComponent(parts[1])}`;
    } else {
      stderr.write(nestedAction === 'get'
        ? 'Usage: koema-estudio automation template get <id>\n'
        : `unknown subcommand: koema-estudio automation template ${nestedAction}\n`);
      return 2;
    }
  } else if (sub === 'ingest' || sub === 'source' || sub === 'sources') {
    view = 'source';
    const action = sub === 'ingest' ? 'ingest' : nestedAction;
    if (action === 'ingest') {
      const sourceKind = flags['source-kind'] ?? (sub === 'ingest' ? parts[0] : parts[1]);
      if (!sourceKind) {
        stderr.write('Usage: koema-estudio automation source ingest --source-kind <kind> --body-file <path|->\n');
        return 2;
      }
      const bodyMarkdown = await bodyFromFlags(flags, stdin);
      if (!bodyMarkdown) {
        stderr.write('--body, --body-file, --prompt, or --prompt-file is required\n');
        return 2;
      }
      const sinks = typeof flags['candidate-sinks'] === 'string'
        ? flags['candidate-sinks'].split(',').map(item => item.trim()).filter(Boolean)
        : undefined;
      path = '/api/automation-ingestions';
      init = sendJson('POST', {
        templateId: flags.template,
        sourceKind,
        sourceRef: flags['source-ref'],
        title: flags.title ?? flags.name,
        bodyMarkdown,
        projectId: flags.project,
        connectorId: flags.connector,
        accountLabel: flags.account,
        sensitivity: flags.sensitivity,
        tokenCompression: flags.compression,
        candidateSinks: sinks,
        memoryType: flags['memory-type'],
      });
    } else if (action === 'list') {
      path = `/api/automation-source-packets${flags.limit
        ? `?limit=${encodeURIComponent(String(flags.limit))}` : ''}`;
    } else if (action === 'get' && parts[1]) {
      path = `/api/automation-source-packets/${encodeURIComponent(parts[1])}`;
    } else {
      stderr.write(action === 'get'
        ? 'Usage: koema-estudio automation source get <id>\n'
        : `unknown subcommand: koema-estudio automation source ${action}\n`);
      return 2;
    }
  } else if (sub === 'proposal' || sub === 'proposals') {
    view = 'proposal';
    if (nestedAction === 'list') {
      path = `/api/automation-proposals${flags.status
        ? `?status=${encodeURIComponent(String(flags.status))}` : ''}`;
    } else if (nestedAction === 'get' && parts[1]) {
      path = `/api/automation-proposals/${encodeURIComponent(parts[1])}`;
    } else if (['apply', 'reject'].includes(nestedAction) && parts[1]) {
      path = `/api/automation-proposals/${encodeURIComponent(parts[1])}/${nestedAction}`;
      init = sendJson('POST', nestedAction === 'reject' ? { reason: flags.reason ?? '' } : {});
    } else {
      stderr.write(['get', 'apply', 'reject'].includes(nestedAction)
        ? `Usage: koema-estudio automation proposal ${nestedAction} <id>\n`
        : `unknown subcommand: koema-estudio automation proposal ${nestedAction}\n`);
      return 2;
    }
  } else if (sub === 'crystallize-run') {
    view = 'crystallize';
    if (!parts[0] || !parts[1]) {
      stderr.write('Usage: koema-estudio automation crystallize-run <routineId> <runId> [--json]\n');
      return 2;
    }
    path = `/api/routines/${encodeURIComponent(parts[0])}/runs/${encodeURIComponent(parts[1])}/crystallize`;
    init = { method: 'POST' };
  } else if (sub === 'list') {
    path = '/api/routines';
  } else if (sub === 'get') {
    if (!requireId()) return 2;
    path = `/api/routines/${encodeURIComponent(id)}`;
  } else if (sub === 'runs') {
    if (!requireId()) return 2;
    const limit = Number(flags.limit) > 0 ? Number(flags.limit) : 20;
    path = `/api/routines/${encodeURIComponent(id)}/runs?limit=${limit}`;
  } else if (sub === 'create') {
    const name = typeof flags.name === 'string' ? flags.name.trim() : '';
    if (!name) { stderr.write('--name is required\n'); return 2; }
    const prompt = (await promptFromFlags(flags, stdin)) || '';
    if (!prompt.trim()) { stderr.write('--prompt or --prompt-file is required\n'); return 2; }
    let schedule;
    let target;
    try { schedule = parseScheduleFlag(flags.schedule); target = parseTarget(flags); } catch (error) {
      stderr.write(`${error.message}\n`);
      return 2;
    }
    const body = { name, prompt: prompt.trim(), schedule, target, enabled: !flags.disabled };
    const context = contextFromFlags(flags);
    if (context) body.context = context;
    if (splitIds(flags.skill).length) body.skillId = splitIds(flags.skill)[0];
    if (flags.agent) body.agentId = String(flags.agent);
    path = '/api/routines';
    init = sendJson('POST', body);
  } else if (sub === 'update') {
    if (!requireId()) return 2;
    const patch = {};
    if (typeof flags.name === 'string') patch.name = flags.name.trim();
    const prompt = await promptFromFlags(flags, stdin);
    if (prompt != null) patch.prompt = prompt.trim();
    if (flags.schedule) {
      try { patch.schedule = parseScheduleFlag(flags.schedule); } catch (error) {
        stderr.write(`${error.message}\n`);
        return 2;
      }
    }
    if (flags.target || flags.project) {
      try { patch.target = parseTarget(flags); } catch (error) {
        stderr.write(`${error.message}\n`);
        return 2;
      }
    }
    if (flags.disabled) patch.enabled = false;
    if (flags.enabled) patch.enabled = true;
    const context = contextFromFlags(flags);
    if (context) {
      if (splitIds(flags.skill).length) patch.skillId = splitIds(flags.skill)[0];
      patch.context = context;
    }
    if (!Object.keys(patch).length) {
      stderr.write('update needs at least one of --name --prompt(--prompt-file) --schedule --target --skill --plugin --mcp --connector --enabled --disabled\n');
      return 2;
    }
    path = `/api/routines/${encodeURIComponent(id)}`;
    init = sendJson('PATCH', patch);
  } else if (sub === 'pause' || sub === 'resume') {
    if (!requireId()) return 2;
    path = `/api/routines/${encodeURIComponent(id)}`;
    init = sendJson('PATCH', { enabled: sub === 'resume' });
  } else if (sub === 'run') {
    if (!requireId()) return 2;
    path = `/api/routines/${encodedId}/run`;
    init = { method: 'POST' };
  } else if (sub === 'delete') {
    if (!requireId()) return 2;
    path = `/api/routines/${encodedId}`;
    init = { method: 'DELETE' };
  } else {
    stderr.write(`unknown subcommand: koema-estudio automation ${sub}\n`);
    return 2;
  }
  const result = await request(path, init);
  if (!result.response) return result.code;
  const response = result.response;
  if (!response.ok && !(sub === 'run' && response.status === 202)) {
    return fail(response, init?.method || 'GET', path);
  }
  if (sub === 'delete') {
    if (flags.json) json({ ok: true, id });
    else stdout.write(`[automation] deleted ${id}\n`);
    return 0;
  }
  const data = await readError(response);
  if (flags.json || ['template', 'source'].includes(view) && view === 'source' && nestedAction === 'get'
      || view === 'proposal' && nestedAction === 'get') {
    json(data);
    return 0;
  }
  if (view === 'template') {
    const templates = data.templates ?? [];
    if (nestedAction === 'get') json(data.template ?? data);
    else if (!templates.length) stdout.write('No automation templates available.\n');
    else {
      stdout.write('# id\ttitle\ttriggers\tsources\toutputs\tcompression\treview\n');
      for (const template of templates) stdout.write([
        template.id, template.title, (template.triggerKinds ?? []).join(','),
        (template.sourceKinds ?? []).join(','), (template.outputSinks ?? []).join(','),
        template.tokenCompression, template.reviewPolicy,
      ].join('\t') + '\n');
    }
  } else if (view === 'source' && nestedAction === 'ingest') {
    stdout.write(`[automation source] ingested ${data.packet?.id}\n`);
    const report = data.compressionReport ?? {};
    const before = report.beforeTokens ?? 0;
    const after = report.afterTokens ?? 0;
    stdout.write(`compression: ${report.status ?? 'unknown'} (${before} -> ${after} tokens)\n`);
    for (const proposal of data.proposals ?? []) stdout.write([
      proposal.id, proposal.targetKind, proposal.action, proposal.status, proposal.title,
    ].join('\t') + '\n');
  } else if (view === 'source') {
    const packets = data.packets ?? [];
    if (!packets.length) stdout.write('No automation source packets.\n');
    else {
      stdout.write('# id\tkind\tcapturedAt\ttokens\ttitle\n');
      for (const packet of packets) stdout.write([
        packet.id, packet.sourceKind, packet.capturedAt,
        packet.tokenStats?.originalTokens ?? 0, packet.title,
      ].join('\t') + '\n');
    }
  } else if (view === 'proposal') {
    if (nestedAction === 'apply' || nestedAction === 'reject') {
      const result = nestedAction === 'apply' ? 'applied' : 'rejected';
      stdout.write(`[automation proposal] ${result} ${data.proposal?.id ?? parts[1]}\n`);
    } else {
      const proposals = data.proposals ?? [];
      if (!proposals.length) stdout.write('No automation proposals.\n');
      else {
        stdout.write('# id\tstatus\ttarget\taction\tupdatedAt\ttitle\n');
        for (const proposal of proposals) stdout.write([
          proposal.id, proposal.status, proposal.targetKind, proposal.action,
          proposal.updatedAt, proposal.title,
        ].join('\t') + '\n');
      }
    }
  } else if (view === 'crystallize') {
    stdout.write(`[automation] crystallized ${parts[1]}\n`);
    stdout.write(`sourcePacket\t${data.packet?.id ?? ''}\n`);
    const report = data.compressionReport ?? {};
    const before = report.beforeTokens ?? 0;
    const after = report.afterTokens ?? 0;
    stdout.write(`compression\t${report.status ?? 'unknown'}\t${before}->${after}\n`);
    for (const proposal of data.proposals ?? []) stdout.write([
      proposal.id, proposal.targetKind, proposal.action, proposal.status, proposal.title,
    ].join('\t') + '\n');
  } else if (sub === 'list') {
    const routines = data.routines ?? [];
    if (!routines.length) {
      stdout.write('No automations. Create one with `koema-estudio automation create` ');
      stdout.write('--name "..." --prompt "..." --schedule daily:09:00.\n');
    }
    else {
      stdout.write('# id\tname\tschedule\ttarget\tstatus\tnextRun\n');
      for (const routine of routines) stdout.write(`${formatRow(routine)}\n`);
    }
  } else if (sub === 'get') {
    json(data.routine ?? data);
  } else if (sub === 'runs') {
    const runs = data.runs ?? [];
    if (!runs.length) stdout.write(`No runs yet for ${id}.\n`);
    else {
      stdout.write('# runId\tstatus\ttrigger\tstartedAt\tprojectId\tconversationId\n');
      for (const run of runs) {
        stdout.write([run.id, run.status, run.trigger, new Date(run.startedAt).toISOString(),
          run.projectId, run.conversationId].join('\t') + '\n');
      }
    }
  } else if (sub === 'create') {
    stdout.write(`[automation] created ${data.routine?.id}\n${formatRow(data.routine)}\n`);
  } else if (sub === 'update') {
    stdout.write(`[automation] updated ${id}\n${formatRow(data.routine)}\n`);
  } else if (sub === 'pause' || sub === 'resume') {
    stdout.write(`[automation] ${sub}d ${id}\n`);
  } else if (sub === 'run') {
    stdout.write(`[automation] triggered ${id}\n`);
    for (const key of ['projectId', 'conversationId', 'agentRunId']) {
      if (data[key]) stdout.write(`${key}\t${data[key]}\n`);
    }
  }
  return 0;
}
