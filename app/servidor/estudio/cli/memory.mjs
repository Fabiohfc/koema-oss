// Porta de apps/daemon/src/cli.ts:310-327,11103-11874.
import { readFile } from 'node:fs/promises';

const MEMORY_STRING_FLAGS = new Set([
  'daemon-url', 'name', 'description', 'type', 'body', 'body-file', 'field',
  'prompt-file', 'assertion', 'check', 'rationale', 'note', 'target', 'file',
  'current-text', 'enabled', 'profile', 'rewrite', 'verify', 'extraction',
]);
const MEMORY_BOOLEAN_FLAGS = new Set(['help', 'h', 'json']);
const PROFILE_ID = 'user_profile';
const TOGGLE_MAP = Object.freeze({
  enabled: 'enabled',
  extraction: 'chatExtractionEnabled',
  profile: 'profileEnabled',
  rewrite: 'rewriteEnabled',
  verify: 'verifyEnabled',
});

const HELP = `Usage: koema-estudio memory <tree|profile|rule|verify|config> [args]
  tree list|view|edit|move     Inspect and edit memory entries
  profile show|set             Read or update the structured profile
  rule list|add|suggest        Manage verified rules or preview proposals
  verify [list|clear]          Inspect or clear verification history
  config [--enabled true|false ...]  Read or update memory switches
Common options: --daemon-url <url> --json`;

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    const key = arg.slice(2, eq < 0 ? undefined : eq);
    if (!MEMORY_STRING_FLAGS.has(key) && !MEMORY_BOOLEAN_FLAGS.has(key)) {
      throw new Error(`unknown flag: --${key}`);
    }
    if (MEMORY_BOOLEAN_FLAGS.has(key)) {
      if (eq >= 0) throw new Error(`--${key} does not take a value`);
      flags[key] = true;
      continue;
    }
    if (eq >= 0) flags[key] = arg.slice(eq + 1);
    else if (args[i + 1] && !args[i + 1].startsWith('--')) flags[key] = args[++i];
    else throw new Error(`--${key} requires a value`);
  }
  return flags;
}

function positionals(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) out.push(arg);
    else if (!arg.includes('=') && MEMORY_STRING_FLAGS.has(arg.slice(2))) i++;
  }
  return out;
}

function jsonOut(stdout, value) {
  return stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function printEntry(stdout, entry) {
  stdout.write(`# ${entry.name}\nid: ${entry.id}\ntype: ${entry.type}\n`);
  stdout.write(`description: ${entry.description || '-'}\n\n${entry.body ?? ''}\n`);
}

function printProfile(stdout, entry) {
  if (!entry) stdout.write('no profile yet\n');
  else printEntry(stdout, entry);
}

function parseProfileBody(body) {
  const labels = [];
  const byLabel = new Map();
  const preamble = [];
  for (const line of (body ?? '').split('\n')) {
    const match = /^\s*-\s+(.+?):\s*(.*)$/.exec(line);
    if (match) {
      const label = match[1].replace(/\*\*/g, '').trim();
      const value = match[2].replace(/^\*\*\s*/, '').replace(/\s*\*\*$/, '').trim();
      if (!byLabel.has(label)) labels.push(label);
      byLabel.set(label, value);
    } else if (line.trim()) preamble.push(line);
  }
  return { labels, byLabel, preamble };
}

function renderProfileBody(parsed) {
  const lines = [];
  if (parsed.preamble.length) lines.push(...parsed.preamble, '');
  for (const label of parsed.labels) lines.push(`- ${label}: ${parsed.byLabel.get(label) ?? ''}`);
  return lines.join('\n');
}

function collectFields(args) {
  const fields = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== '--field') continue;
    const raw = args[++i];
    if (typeof raw !== 'string') continue;
    const eq = raw.indexOf('=');
    if (eq <= 0) continue;
    const label = raw.slice(0, eq).trim();
    if (label) fields.push({ label, value: raw.slice(eq + 1).trim() });
  }
  return fields;
}

async function promptFile(flags, stdin) {
  if (typeof flags['prompt-file'] !== 'string') return undefined;
  if (flags['prompt-file'] !== '-') return readFile(flags['prompt-file'], 'utf8');
  if (typeof stdin === 'string') return stdin;
  if (Buffer.isBuffer(stdin)) return stdin.toString('utf8');
  if (!stdin) throw new Error('--prompt-file - requires stdin');
  let body = '';
  for await (const chunk of stdin) body += chunk;
  return body;
}

async function bodyFromFlags(flags, stdin) {
  if (typeof flags.body === 'string') return flags.body;
  if (typeof flags['body-file'] !== 'string') return undefined;
  return flags['body-file'] === '-'
    ? promptFile({ 'prompt-file': '-' }, stdin)
    : readFile(flags['body-file'], 'utf8');
}

function httpError(response, stderr, method, route) {
  stderr.write(`${method} ${route} failed: ${response.status}\n`);
  return response.status === 404 ? 4 : 1;
}

function formatSwitch(value) {
  return value === true ? 'on' : value === false ? 'off' : '-';
}

export async function executarMemory(args = [], {
  endpoint,
  env = process.env,
  fetchImpl = fetch,
  stdin,
  stdout = process.stdout,
  stderr = process.stderr,
  approvalPort,
} = {}) {
  if (!args.length || args[0] === 'help' || args.includes('--help') || args.includes('-h')) {
    stdout.write(`${HELP}\n`);
    return args.length ? 0 : 2;
  }
  const topic = args[0];
  if (!['tree', 'profile', 'rule', 'config', 'verify'].includes(topic)) {
    stderr.write(`unknown subcommand: koema-estudio memory ${topic}\n${HELP}\n`);
    return 2;
  }
  let flags;
  try { flags = parseFlags(args.slice(1)); } catch (error) {
    stderr.write(`${error.message}\n`);
    return 2;
  }
  const base = (flags['daemon-url'] || endpoint || env.KOEMA_ESTUDIO_API_URL || '').replace(/\/$/, '');
  if (!base) {
    stderr.write('memory: KOEMA_ESTUDIO_API_URL indisponível\n');
    return 2;
  }
  const call = async (route, method = 'GET', payload, { allowNotFound = false } = {}) => {
    const init = { method, headers: { accept: 'application/json' } };
    if (payload !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(payload);
    }
    if (method !== 'GET') {
      if (!approvalPort) {
        stderr.write('memória mutável recusada: portão de aprovação indisponível.\n');
        return { code: 4 };
      }
      try {
        if (!await approvalPort({ path: route, method, body: init.body })) {
          stderr.write('memória mutável recusada pelo portão de aprovação.\n');
          return { code: 4 };
        }
      } catch (error) {
        stderr.write(`portão de aprovação indisponível: ${error.message}\n`);
        return { code: 4 };
      }
    }
    let response;
    try { response = await fetchImpl(`${base}${route}`, init); } catch (error) {
      stderr.write(`${error.message}\n`);
      return { code: 3 };
    }
    if (!response.ok) {
      if (allowNotFound && response.status === 404) return { notFound: true };
      return { code: httpError(response, stderr, method, route) };
    }
    try { return { data: await response.json() }; } catch (error) {
      stderr.write(`resposta JSON inválida em ${route}: ${error.message}\n`);
      return { code: 1 };
    }
  };
  const output = value => flags.json ? jsonOut(stdout, value) : value;
  const rest = args.slice(1);
  const parts = positionals(rest);

  if (topic === 'tree') {
    const action = parts[0] || 'list';
    if (action === 'list') {
      const result = await call('/api/memory/tree');
      if (result.code) return result.code;
      const tree = result.data.tree ?? [];
      if (flags.json) return output(result.data);
      if (!tree.length) stdout.write('No memory tree nodes.\n');
      else {
        stdout.write('# id\tparent\tpath\tkind\ttype\tscope\tname\n');
        for (const node of tree) stdout.write([
          node.id, node.parentId ?? '-', node.path, node.kind, node.type ?? '-', node.scope, node.name,
        ].join('\t') + '\n');
      }
      return 0;
    }
    if (action === 'view') {
      const id = parts[1];
      if (!id) { stderr.write('Usage: koema-estudio memory tree view <id>\n'); return 2; }
      const result = await call('/api/memory/tree');
      if (result.code) return result.code;
      const node = (result.data.tree ?? []).find(item => item.id === id);
      if (!node) { stderr.write(`memory tree node not found: ${id}\n`); return 4; }
      if (node.kind === 'folder') {
        if (flags.json) return output({ node });
        else stdout.write(`${node.path}\t${node.name}\t${node.childrenCount ?? 0} children\n`);
        return 0;
      }
      const entry = await call(`/api/memory/${encodeURIComponent(id)}`);
      if (entry.code) return entry.code;
      if (flags.json) return output(entry.data);
      printEntry(stdout, entry.data.entry ?? entry.data);
      return 0;
    }
    if (action === 'edit' || action === 'move') {
      const id = parts[1];
      const body = {};
      if (action === 'edit') {
        for (const key of ['name', 'description', 'type']) if (typeof flags[key] === 'string') body[key] = flags[key];
        const value = await bodyFromFlags(flags, stdin);
        if (typeof value === 'string') body.body = value;
      } else {
        const type = flags.type ?? parts[2];
        if (type) body.type = type;
      }
      if (!id || !Object.keys(body).length) {
        const message = action === 'edit'
          ? 'nothing to edit; pass --name, --description, --type, --body, or --body-file\n'
          : 'Usage: koema-estudio memory tree move <id> --type user|feedback|project|reference\n';
        stderr.write(message);
        return 2;
      }
      const result = await call(`/api/memory/tree/${encodeURIComponent(id)}`, 'PATCH', body);
      if (result.code) return result.code;
      if (flags.json) return output(result.data);
      else if (action === 'edit') stdout.write(`[memory] updated ${result.data.entry?.id ?? id}\n`);
      else stdout.write(`[memory] moved ${result.data.entry?.id ?? id} to ${result.data.entry?.type ?? body.type}\n`);
      return 0;
    }
    stderr.write(`unknown subcommand: koema-estudio memory tree ${action}\n${HELP}\n`);
    return 2;
  }

  if (topic === 'profile') {
    const action = parts[0] || 'show';
    if (action === 'show') {
      const result = await call(`/api/memory/${PROFILE_ID}`, 'GET', undefined, { allowNotFound: true });
      if (result.notFound) {
        if (flags.json) return output(null);
        printProfile(stdout, null);
        return 0;
      }
      if (result.code) return result.code;
      const entry = result.data.entry ?? result.data;
      if (flags.json) return output(entry);
      printProfile(stdout, entry);
      return 0;
    }
    if (action === 'set') {
      const fields = collectFields(rest);
      let promptBody;
      try { promptBody = await promptFile(flags, stdin); } catch (error) { stderr.write(`${error.message}\n`); return 2; }
      if (!fields.length && typeof promptBody !== 'string') { stderr.write('profile set needs --field or --prompt-file\n'); return 2; }
      const existingResult = await call(`/api/memory/${PROFILE_ID}`, 'GET', undefined, { allowNotFound: true });
      const existing = existingResult.notFound ? null : existingResult.data?.entry ?? existingResult.data;
      if (existingResult.code) return existingResult.code;
      const parsed = parseProfileBody(typeof promptBody === 'string' ? promptBody : existing?.body ?? '');
      for (const { label, value } of fields) {
        if (!parsed.byLabel.has(label)) parsed.labels.push(label);
        parsed.byLabel.set(label, value);
      }
      const payload = {
        type: 'profile', name: existing?.name || 'Work profile',
        description: flags.description ?? existing?.description ?? 'How I work — read by the intent gateway.',
        body: renderProfileBody(parsed),
      };
      const result = await call(`/api/memory/${PROFILE_ID}`, 'PUT', payload);
      if (result.code) return result.code;
      const entry = result.data.entry ?? result.data;
      if (flags.json) return output(entry);
      stdout.write(`[memory] saved profile ${entry.id ?? PROFILE_ID}\n`);
      printProfile(stdout, entry);
      return 0;
    }
    stderr.write(`unknown subcommand: koema-estudio memory profile ${action}\n${HELP}\n`);
    return 2;
  }

  if (topic === 'rule') {
    const action = parts[0] || 'list';
    if (action === 'list') {
      const result = await call('/api/memory');
      if (result.code) return result.code;
      const rules = (result.data.entries ?? []).filter(entry => entry.type === 'rule');
      if (flags.json) return output({ rules });
      else if (!rules.length) stdout.write('No rule memories.\n');
      else for (const rule of rules) stdout.write(`${rule.id}\t${rule.name}\t${rule.description || '-'}\n`);
      return 0;
    }
    if (action === 'add') {
      if (typeof flags.name !== 'string' || !flags.name) { stderr.write('rule add needs --name\n'); return 2; }
      let promptBody;
      try { promptBody = await promptFile(flags, stdin); } catch (error) { stderr.write(`${error.message}\n`); return 2; }
      let body = promptBody;
      if (typeof body !== 'string') {
        if (typeof flags.assertion !== 'string' || typeof flags.check !== 'string') {
          stderr.write('rule add needs --assertion and --check (or --prompt-file)\n');
          return 2;
        }
        const lines = [`Assertion: ${flags.assertion}`, `Check: ${flags.check}`];
        if (flags.rationale) lines.push(`Rationale: ${flags.rationale}`);
        body = lines.join('\n');
      }
      const result = await call('/api/memory', 'POST', { type: 'rule', name: flags.name, description: flags.description ?? '', body });
      if (result.code) return result.code;
      if (flags.json) return output(result.data.entry ?? result.data);
      stdout.write(`[memory] added rule ${result.data.entry?.id ?? flags.name}\n`);
      return 0;
    }
    if (action === 'suggest') {
      let annotations = [];
      if (typeof flags.note === 'string' && flags.note.trim()) annotations.push({
        note: flags.note,
        ...(typeof flags.target === 'string' ? { targetLabel: flags.target } : {}),
        ...(typeof flags.file === 'string' ? { filePath: flags.file } : {}),
        ...(typeof flags['current-text'] === 'string' ? { currentText: flags['current-text'] } : {}),
      });
      let raw;
      try { raw = await promptFile(flags, stdin); } catch (error) { stderr.write(`${error.message}\n`); return 2; }
      if (raw?.trim()) {
        let parsed;
        try { parsed = JSON.parse(raw.trim()); } catch { parsed = null; }
        if (Array.isArray(parsed)) annotations.push(...parsed.filter(item => typeof item?.note === 'string' && item.note.trim()).map(item => ({
          note: item.note,
          ...(['targetLabel', 'filePath', 'currentText', 'selectionKind', 'htmlHint'].reduce((out, key) => {
            if (typeof item[key] === 'string') out[key] = item[key];
            return out;
          }, {})),
        })));
        else if (parsed && typeof parsed.note === 'string') annotations.push({ note: parsed.note });
        else annotations.push(...raw.trim().split(/\r?\n/).filter(line => line.trim()).map(note => ({ note: note.trim() })));
      }
      if (!annotations.length) { stderr.write('rule suggest needs --note or --prompt-file\n'); return 2; }
      const result = await call('/api/memory/rules/suggest', 'POST', { annotations });
      if (result.code) return result.code;
      const data = result.data;
      if (flags.json) return output(data);
      else if (!(data.proposals ?? []).length) stdout.write('No rule proposals distilled from these annotations.\n');
      else {
        stdout.write(`[memory] ${data.proposals.length} rule proposal(s) (source: ${data.source}, llm: ${data.attemptedLLM ? 'yes' : 'no'})\n`);
        for (const proposal of data.proposals) {
          stdout.write(`\n${proposal.name}\n`);
          if (proposal.description) stdout.write(`  ${proposal.description}\n`);
          stdout.write(`  Assertion: ${proposal.assertion}\n  Check: ${proposal.check}\n`);
          if (proposal.rationale) stdout.write(`  Rationale: ${proposal.rationale}\n`);
        }
        stdout.write('\nTo keep one: koema-estudio memory rule add --name "<name>" --assertion "<...>" --check "<...>"\n');
      }
      return 0;
    }
    stderr.write(`unknown subcommand: koema-estudio memory rule ${action}\n${HELP}\n`);
    return 2;
  }

  if (topic === 'verify') {
    const action = parts[0] || 'list';
    const result = action === 'list'
      ? await call('/api/memory/verifications')
      : action === 'clear' ? await call('/api/memory/verifications', 'DELETE') : null;
    if (!result) { stderr.write(`unknown subcommand: koema-estudio memory verify ${action}\n${HELP}\n`); return 2; }
    if (result.code) return result.code;
    if (flags.json) return output(result.data);
    else if (action === 'clear') stdout.write(`[memory] cleared ${result.data.removed ?? 0} verification record(s)\n`);
    else if (!(result.data.verifications ?? []).length) stdout.write('No verification records yet.\n');
    else {
      stdout.write('# status\trules\tcovered\trowsFail\tat\trunId\n');
      for (const item of result.data.verifications) {
        const line = [item.status, item.rulesActive, item.rulesCovered, item.rowsFailed,
          new Date(item.at).toISOString(), item.runId ?? '-'].join('\t');
        stdout.write(`${line}\n`);
        if (item.uncoveredRules?.length) stdout.write(`  uncovered: ${item.uncoveredRules.join(', ')}\n`);
      }
    }
    return 0;
  }

  const patch = {};
  for (const [flag, field] of Object.entries(TOGGLE_MAP)) {
    if (!(flag in flags)) continue;
    if (flags[flag] === 'true') patch[field] = true;
    else if (flags[flag] === 'false') patch[field] = false;
    else { stderr.write(`--${flag} expects true or false\n`); return 2; }
  }
  const result = Object.keys(patch).length
    ? await call('/api/memory/config', 'PATCH', patch)
    : await call('/api/memory');
  if (result.code) return result.code;
  const data = result.data;
  const view = Object.fromEntries(['enabled', 'chatExtractionEnabled', 'profileEnabled', 'rewriteEnabled', 'verifyEnabled'].map(key => [key, data[key]]));
  if (flags.json) return output(Object.keys(patch).length ? data : view);
  for (const [key, label] of Object.entries({
    enabled: 'enabled', chatExtractionEnabled: 'chatExtractionEnabled', profileEnabled: 'profileEnabled',
    rewriteEnabled: 'rewriteEnabled', verifyEnabled: 'verifyEnabled',
  })) stdout.write(`${label.padEnd(22)} ${formatSwitch(data[key])}\n`);
  return 0;
}
