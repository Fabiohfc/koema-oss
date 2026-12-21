import test from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { Readable } from 'node:stream';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { executarAutomation, parseScheduleFlag } from '../servidor/estudio/cli/automation.mjs';
import { executarCLI } from '../servidor/estudio/cli/index.mjs';
import { criarAutomacoes, registrarRotasAutomacoes } from '../servidor/estudio/automation-routes.mjs';
import { registrarRotasAutomacaoDados } from '../servidor/estudio/automation-data-routes.mjs';

function output() {
  let value = '';
  const stream = new Writable({ write(chunk, _encoding, done) { value += chunk; done(); } });
  return { stream, read: () => value };
}

function response(data, { status = 200, ok = status >= 200 && status < 300 } = {}) {
  return { status, ok, json: async () => data };
}

function capture(fetchImpl, approvalPort = async () => true) {
  const stdout = output();
  const stderr = output();
  return { stdout, stderr, run: args => executarAutomation(args, {
    endpoint: 'http://estudio.test', fetchImpl, stdout: stdout.stream, stderr: stderr.stream,
    stdin: [],
    approvalPort,
  }) };
}

async function callDataRoute({ root, url, method = 'GET', body, token = 'synthetic-token' }) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  req.method = method;
  req.url = url;
  req.headers = { host: '127.0.0.1', origin: 'http://127.0.0.1',
    'x-koema-token': token, ...(body === undefined ? {} : { 'content-type': 'application/json' }) };
  const headers = new Map();
  let payload = '';
  const res = { statusCode: 200,
    getHeader: key => headers.get(key),
    setHeader: (key, value) => headers.set(key, value),
    status(code) { this.statusCode = code; return this; },
    end(value = '') { payload = String(value); },
  };
  const handler = registrarRotasAutomacaoDados({ dados: root,
    hosts: new Set(['127.0.0.1']), token: 'synthetic-token' });
  const matched = await handler(req, res);
  return { matched, status: res.statusCode, data: payload ? JSON.parse(payload) : null };
}

test('OD195 · parseScheduleFlag keeps OD schedule forms, zones, and validation', () => {
  assert.deepEqual(parseScheduleFlag('hourly:5'), { kind: 'hourly', minute: 5 });
  assert.deepEqual(parseScheduleFlag('daily:9:07:America/Sao_Paulo'), {
    kind: 'daily', time: '09:07', timezone: 'America/Sao_Paulo',
  });
  assert.deepEqual(parseScheduleFlag('weekdays:08:30'), {
    kind: 'weekdays', time: '08:30', timezone: 'UTC',
  });
  assert.deepEqual(parseScheduleFlag('weekly:mon:8:15:UTC'), {
    kind: 'weekly', weekday: 1, time: '08:15', timezone: 'UTC',
  });
  for (const invalid of ['hourly:60', 'daily:09:61', 'weekly:no:08:00', 'monthly:1']) {
    assert.throws(() => parseScheduleFlag(invalid));
  }
});

test('OD195 · list prints routine table, JSON, and empty state', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init]);
    return response({ routines: [{ id: 'r1', name: 'Daily', schedule: { kind: 'hourly', minute: 5 },
      target: { mode: 'reuse', projectId: 'p1' }, enabled: false }] });
  };
  const cli = capture(fetchImpl);
  assert.equal(await cli.run(['list']), 0);
  assert.match(cli.stdout.read(), /r1\tDaily\thourly:05\treuse=p1\tpaused/);
  assert.equal(calls[0][0], 'http://estudio.test/api/routines');
  const jsonCli = capture(async () => response({ routines: [] }));
  await jsonCli.run(['list', '--json']);
  assert.match(jsonCli.stdout.read(), /"routines": \[\]/);
  const emptyCli = capture(async () => response({ routines: [] }));
  await emptyCli.run(['list']);
  assert.match(emptyCli.stdout.read(), /No automations/);
});

test('OD195 · create validates prompt/name and posts schedule, target, context, and agent', async () => {
  const requests = [];
  const cli = capture(async (url, init) => {
    requests.push([url, init]);
    return response({ routine: { id: 'new', name: 'Report', schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' }, enabled: true } });
  });
  assert.equal(await cli.run(['create', '--name', ' ', '--prompt', 'x', '--schedule', 'daily:09:00']), 2);
  assert.equal(await cli.run(['create', '--name', 'Report', '--prompt', ' do work ', '--schedule', 'daily:9:00',
    '--target', 'reuse=p2', '--skill', 'a,b,a', '--plugin', 'p', '--mcp', 'm', '--connector', 'c', '--agent', 'agent-1']), 0);
  assert.equal(requests[0][0], 'http://estudio.test/api/routines');
  assert.equal(requests[0][1].method, 'POST');
  assert.deepEqual(JSON.parse(requests[0][1].body), {
    name: 'Report', prompt: 'do work', schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' },
    target: { mode: 'reuse', projectId: 'p2' }, enabled: true,
    context: { skillIds: ['a', 'b'], pluginIds: ['p'], mcpServerIds: ['m'], connectorIds: ['c'] },
    skillId: 'a', agentId: 'agent-1',
  });
  assert.match(cli.stdout.read(), /created new/);
});

test('OD195 · create supports disabled and rejects malformed targets and schedules', async () => {
  let requests = 0;
  let body;
  const cli = capture(async (_url, init) => {
    requests += 1;
    body = JSON.parse(init.body);
    return response({ routine: { id: 'r', enabled: false } });
  });
  assert.equal(await cli.run(['create', '--name', 'x', '--prompt', 'p', '--schedule', 'daily:09:00', '--disabled']), 0);
  assert.equal(body.enabled, false);
  assert.equal(requests, 1);
  const invalidTarget = capture(async () => { throw new Error('should not call'); });
  assert.equal(await invalidTarget.run(['create', '--name', 'x', '--prompt', 'p', '--schedule', 'hourly:1', '--target', 'bad']), 2);
  const invalidSchedule = capture(async () => { throw new Error('should not call'); });
  assert.equal(await invalidSchedule.run(['create', '--name', 'x', '--prompt', 'p', '--schedule', 'hourly:80']), 2);
});

test('OD195 · get and runs encode ids, apply limit default, and render data', async () => {
  const calls = [];
  const cli = capture(async (url, init) => {
    calls.push([url, init]);
    return url.includes('/runs?')
      ? response({ runs: [{ id: 'run1', status: 'succeeded', trigger: 'manual', startedAt: '2026-01-01T00:00:00Z', projectId: 'p', conversationId: 'c' }] })
      : response({ routine: { id: 'a/b', name: 'A' } });
  });
  await cli.run(['get', 'a/b']);
  await cli.run(['runs', 'a/b']);
  assert.equal(calls[0][0], 'http://estudio.test/api/routines/a%2Fb');
  assert.equal(calls[1][0], 'http://estudio.test/api/routines/a%2Fb/runs?limit=20');
  assert.match(cli.stdout.read(), /run1\tsucceeded\tmanual/);
  const empty = capture(async () => response({ runs: [] }));
  await empty.run(['runs', 'r', '--limit', '0']);
  assert.match(empty.stdout.read(), /No runs yet for r/);
});

test('OD195 · update builds patch and requires at least one field', async () => {
  const calls = [];
  const cli = capture(async (url, init) => {
    calls.push([url, init]);
    return response({ routine: { id: 'r1', name: 'Updated', enabled: true } });
  });
  assert.equal(await cli.run(['update', 'r1']), 2);
  assert.equal(await cli.run(['update', 'r1', '--name', ' Updated ', '--enabled', '--target', 'new-project']), 0);
  assert.equal(calls[0][0], 'http://estudio.test/api/routines/r1');
  assert.equal(calls[0][1].method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0][1].body), {
    name: 'Updated', enabled: true, target: { mode: 'create_each_run' },
  });
});

test('OD195 · pause, resume, manual run, and delete use the routine lifecycle endpoints', async () => {
  const calls = [];
  const cli = capture(async (url, init) => {
    calls.push([url, init]);
    return response({ projectId: 'p1', conversationId: 'c1', agentRunId: 'a1' });
  });
  await cli.run(['pause', 'r1']);
  await cli.run(['resume', 'r1']);
  await cli.run(['run', 'r1']);
  await cli.run(['delete', 'r1']);
  assert.deepEqual(calls.map(([, init]) => init.method), ['PATCH', 'PATCH', 'POST', 'DELETE']);
  assert.deepEqual(JSON.parse(calls[0][1].body), { enabled: false });
  assert.deepEqual(JSON.parse(calls[1][1].body), { enabled: true });
  assert.equal(calls[2][0], 'http://estudio.test/api/routines/r1/run');
  assert.match(cli.stdout.read(), /agentRunId\ta1/);
});

test('OD195 · errors preserve missing id, unknown command/flag, network and HTTP failures', async () => {
  const missing = capture(async () => response({}));
  assert.equal(await missing.run(['get']), 2);
  const unknown = capture(async () => response({}));
  assert.equal(await unknown.run(['wat']), 2);
  const badFlag = capture(async () => response({}));
  assert.equal(await badFlag.run(['list', '--wat']), 2);
  const network = capture(async () => { throw new Error('offline'); });
  assert.equal(await network.run(['list']), 3);
  assert.match(network.stderr.read(), /offline/);
  const http = capture(async () => response({ error: 'bad' }, { status: 500, ok: false }));
  assert.equal(await http.run(['list']), 1);
  assert.match(http.stderr.read(), /GET \/api\/routines failed: 500/);
});

test('OD195 · help and missing API endpoint have explicit exit codes', async () => {
  const help = capture(async () => response({}));
  assert.equal(await help.run([]), 2);
  assert.equal(await help.run(['create', '--help']), 0);
  const unavailable = output();
  assert.equal(await executarAutomation(['list'], {
    stdout: output().stream,
    stderr: unavailable.stream,
    env: {},
  }), 2);
  assert.match(unavailable.read(), /KOEMA_ESTUDIO_API_URL/);
});

test('OD195 · mutating requests fail closed without approval and honor a denied gate', async () => {
  let requests = 0;
  const fetchImpl = async () => { requests += 1; return response({ routine: { id: 'r1' } }); };
  const noGate = output();
  const result = await executarAutomation(['run', 'r1'], {
    endpoint: 'http://estudio.test', fetchImpl, stdout: output().stream, stderr: noGate.stream,
  });
  assert.equal(result, 4);
  assert.equal(requests, 0);
  assert.match(noGate.read(), /portão de aprovação/);
  const denied = capture(fetchImpl, async () => false);
  assert.equal(await denied.run(['delete', 'r1']), 4);
  assert.equal(requests, 0);
  assert.match(denied.stderr.read(), /recusada pelo portão/);
});

test('OD195 · CLI sends the Koema session token and local origin to its live API', async () => {
  let request;
  const stdout = output();
  const stderr = output();
  const result = await executarAutomation(['list'], {
    endpoint: 'http://127.0.0.1:8131',
    env: { KOEMA_ESTUDIO_API_TOKEN: 'synthetic-session-token' },
    fetchImpl: async (_url, init) => {
      request = init;
      return response({ routines: [] });
    },
    stdout: stdout.stream,
    stderr: stderr.stream,
  });
  assert.equal(result, 0);
  assert.equal(request.headers['x-koema-token'], 'synthetic-session-token');
  assert.equal(request.headers.origin, 'http://127.0.0.1:8131');
});

test('OD195 · templates, source packets, and proposals keep OD paths, bodies, and tables', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push([url, init]);
    if (url.endsWith('/api/automation-templates')) {
      return response({ templates: [{ id: 't1', title: 'Daily', triggerKinds: ['schedule'],
        sourceKinds: ['note'], outputSinks: ['memory'], tokenCompression: 'balanced', reviewPolicy: 'manual' }] });
    }
    if (url.endsWith('/api/automation-ingestions')) {
      return response({ packet: { id: 'packet-1' }, compressionReport: { status: 'ok', beforeTokens: 8, afterTokens: 4 }, proposals: [] });
    }
    if (url.includes('/api/automation-source-packets')) {
      return response({ packets: [{ id: 'packet-1', sourceKind: 'note', capturedAt: 'now', tokenStats: { originalTokens: 8 }, title: 'N' }] });
    }
    if (url.endsWith('/apply')) return response({ proposal: { id: 'prop-1' } });
    return response({ proposals: [{ id: 'prop-1', status: 'pending', targetKind: 'skill', action: 'create', updatedAt: 'now', title: 'P' }] });
  };
  const cli = capture(fetchImpl);
  await cli.run(['template', 'list']);
  assert.match(cli.stdout.read(), /t1\tDaily\tschedule\tnote\tmemory/);
  const ingest = capture(fetchImpl);
  await ingest.run(['source', 'ingest', '--source-kind', 'note', '--body', '# Memo', '--candidate-sinks', 'memory,skill']);
  assert.equal(calls[1][0], 'http://estudio.test/api/automation-ingestions');
  assert.deepEqual(JSON.parse(calls[1][1].body).candidateSinks, ['memory', 'skill']);
  assert.equal(JSON.parse(calls[1][1].body).bodyMarkdown, '# Memo');
  const sources = capture(fetchImpl);
  await sources.run(['source', 'list', '--limit', '7']);
  assert.equal(calls[2][0], 'http://estudio.test/api/automation-source-packets?limit=7');
  assert.match(sources.stdout.read(), /packet-1\tnote\tnow\t8\tN/);
  const proposals = capture(fetchImpl);
  await proposals.run(['proposal', 'list', '--status', 'pending-review']);
  assert.equal(calls[3][0], 'http://estudio.test/api/automation-proposals?status=pending-review');
  assert.match(proposals.stdout.read(), /prop-1\tpending\tskill\tcreate/);
  await proposals.run(['proposal', 'apply', 'prop-1']);
  assert.equal(calls[4][0], 'http://estudio.test/api/automation-proposals/prop-1/apply');
  assert.deepEqual(JSON.parse(calls[4][1].body), {});
});

test('OD195 · template, source, and proposal detail branches preserve aliases and validation', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init]);
    return response(url.includes('templates')
      ? { template: { id: 'daily/1', title: 'Daily' } }
      : url.includes('source-packets')
        ? { packet: { id: 'packet/1' } }
        : { proposal: { id: 'proposal/1' } });
  };
  const template = capture(fetchImpl);
  assert.equal(await template.run(['templates', 'get', 'daily/1']), 0);
  assert.match(template.stdout.read(), /daily\/1/);
  assert.equal(calls[0][0], 'http://estudio.test/api/automation-templates/daily%2F1');

  const source = capture(fetchImpl);
  assert.equal(await source.run(['sources', 'get', 'packet/1']), 0);
  assert.match(source.stdout.read(), /packet\/1/);
  assert.equal(calls[1][0], 'http://estudio.test/api/automation-source-packets/packet%2F1');

  const proposal = capture(fetchImpl);
  assert.equal(await proposal.run(['proposals', 'get', 'proposal/1']), 0);
  assert.match(proposal.stdout.read(), /proposal\/1/);
  assert.equal(calls[2][0], 'http://estudio.test/api/automation-proposals/proposal%2F1');

  const missingTemplateId = capture(fetchImpl);
  assert.equal(await missingTemplateId.run(['template', 'get']), 2);
  const unknownSource = capture(fetchImpl);
  assert.equal(await unknownSource.run(['source', 'wat']), 2);
  const missingProposalId = capture(fetchImpl);
  assert.equal(await missingProposalId.run(['proposal', 'reject']), 2);
  const unknownProposal = capture(fetchImpl);
  assert.equal(await unknownProposal.run(['proposal', 'wat']), 2);
});

test('OD195 · source ingestion accepts positional kinds and stdin while validating required inputs', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init]);
    return response({ packet: { id: 'packet-stdin' } });
  };
  const fromStdin = output();
  assert.equal(await executarAutomation(
    ['source', 'ingest', 'note', '--body-file', '-'],
    {
      endpoint: 'http://estudio.test', fetchImpl,
      stdout: fromStdin.stream, stderr: output().stream,
      stdin: ['# from stdin'], approvalPort: async () => true,
    },
  ), 0);
  assert.equal(JSON.parse(calls[0][1].body).sourceKind, 'note');
  assert.equal(JSON.parse(calls[0][1].body).bodyMarkdown, '# from stdin');

  const missingKind = capture(fetchImpl);
  assert.equal(await missingKind.run(['source', 'ingest', '--body', 'text']), 2);
  const missingBody = capture(fetchImpl);
  assert.equal(await missingBody.run(['source', 'ingest', '--source-kind', 'note']), 2);
});

test('OD195 · request gate, HTTP error bodies, JSON delete, and accepted 202 runs are preserved', async () => {
  const deniedByError = output();
  let requests = 0;
  const network = await executarAutomation(['proposal', 'reject', 'p1'], {
    endpoint: 'http://estudio.test',
    fetchImpl: async () => { requests += 1; return response({}); },
    approvalPort: async () => { throw new Error('gate offline'); },
    stdout: output().stream, stderr: deniedByError.stream,
  });
  assert.equal(network, 4);
  assert.equal(requests, 0);
  assert.match(deniedByError.read(), /gate offline/);

  const httpFailure = capture(async () => response({ error: 'invalid routine' }, {
    status: 422, ok: false,
  }));
  assert.equal(await httpFailure.run(['create', '--name', 'n', '--prompt', 'p',
    '--schedule', 'daily:09:00']), 1);
  assert.match(httpFailure.stderr.read(), /422.*invalid routine/);

  const jsonDelete = capture(async () => response({}), async () => true);
  assert.equal(await jsonDelete.run(['delete', 'r-1', '--json']), 0);
  assert.match(jsonDelete.stdout.read(), /"id": "r-1"/);

  const acceptedRun = capture(async () => response({ agentRunId: 'run-1' }, {
    status: 202, ok: false,
  }), async () => true);
  assert.equal(await acceptedRun.run(['run', 'r-1']), 0);
  assert.match(acceptedRun.stdout.read(), /agentRunId\trun-1/);
});

test('OD195 · crystallize-run posts both identifiers and formats packet/proposals', async () => {
  let call;
  const cli = capture(async (url, init) => {
    call = [url, init];
    return response({ packet: { id: 'packet-1' }, compressionReport: { status: 'ok', beforeTokens: 10, afterTokens: 5 }, proposals: [] });
  });
  assert.equal(await cli.run(['crystallize-run', 'routine/1', 'run 2']), 0);
  assert.equal(call[0], 'http://estudio.test/api/routines/routine%2F1/runs/run%202/crystallize');
  assert.equal(call[1].method, 'POST');
  assert.match(cli.stdout.read(), /sourcePacket\tpacket-1/);
  assert.match(cli.stdout.read(), /compression\tok\t10->5/);
});

test('OD195 · CLI dispatches automation arguments to the ported adapter', async () => {
  const stdout = output();
  const calls = [];
  const code = await executarCLI(['automation', 'list'], {
    endpoint: 'http://estudio.test',
    fetchImpl: async (url, init) => { calls.push([url, init]); return response({ routines: [] }); },
    stdout: stdout.stream,
    stderr: output().stream,
  });
  assert.equal(code, 0);
  assert.equal(calls[0][0], 'http://estudio.test/api/routines');
  assert.match(stdout.read(), /No automations/);
});

for (const [name, args] of [
  ['create', ['automation', 'create', '--name', 'synthetic-nightly', '--prompt', 'refresh synthetic board',
    '--schedule', 'daily:03:00', '--skill', 'alpha,beta', '--daemon-url', 'http://127.0.0.1:9']],
  ['update', ['automation', 'update', 'routine-synthetic-1', '--name', 'synthetic-nightly',
    '--skill', 'alpha,beta', '--daemon-url', 'http://127.0.0.1:9']],
]) test(`OD195 · CLI startup dispatch initializes automation ${name} without premature bindings`, async () => {
  const stderr = output();
  await executarCLI(args, {
    endpoint: 'http://127.0.0.1:9',
    fetchImpl: async () => response({}, { status: 404, ok: false }),
    stdout: output().stream,
    stderr: stderr.stream,
  });
  assert.doesNotMatch(stderr.read(), /ReferenceError|before initialization|splitAutomationIds/);
});

test('OD195 · Estúdio persists routines and dispatches through its project adapter', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-'));
  try {
    const sent = [];
    let createdProject;
    const service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: {
        criarProjetoAutomacao: input => {
          createdProject = input;
          return { id: 'project-1', sessao: 'session-1', nome: input.nome };
        },
        obter: () => ({ sessao: 'session-1', arquivos: ['index.html'] }),
        enviar: async input => {
          sent.push(input);
          return { sessao: 'session-1', turno: 1 };
        },
        aguardarTurno: async () => ({ reason: 'completed' }),
      },
      agora: () => 100,
    });
    const created = service.create({ name: 'Resumo sintético', prompt: 'Use apenas dados sintéticos.',
      schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' },
      target: { mode: 'create_each_run' }, enabled: true });
    assert.equal(service.list().length, 1);
    assert.equal(service.get(created.id).prompt, 'Use apenas dados sintéticos.');
    const result = await service.run(created.id);
    assert.equal(result.run.status, 'running');
    assert.equal(result.run.trigger, 'manual');
    await new Promise(setImmediate);
    assert.equal(service.runs(created.id)[0].status, 'succeeded');
    assert.equal(service.runs(created.id)[0].completedAt, 100);
    assert.equal(service.runs(created.id)[0].summary, 'Routine "Resumo sintético" succeeded.');
    assert.equal(result.projectId, 'project-1');
    assert.equal(result.agentRunId, 'session-1:1');
    assert.match(createdProject.nome, /^Resumo sintético · \d{4}-\d\d-\d\d \d\d:\d\d$/);
    assert.equal(createdProject.kind, 'other');
    assert.equal(createdProject.metadata.kind, 'other');
    assert.equal(createdProject.metadata.intent, 'automation');
    assert.equal(createdProject.metadata.routineId, created.id);
    // porta de apps/daemon/src/server.ts:18147-18170 — a rotina é uma sessão gravável do run interno.
    assert.equal(createdProject.modoSessao, 'escrita_aprovada');
    assert.equal(sent[0].texto, 'Use apenas dados sintéticos.');
    // porta de apps/daemon/src/server.ts:18147-18170 — execução manual inicia o pedido autônomo.
    assert.equal(sent[0].execucaoAutonoma, true);
    assert.equal(sent[0].instrucoesSistema, [
      'You are running an unattended scheduled routine named "Resumo sintético".',
      'Do not ask follow-up questions, do not emit <question-form>, and do not wait for user input. Pick reasonable defaults and finish the task.',
    ].join('\n'));
    assert.equal(service.runs(created.id)[0].agentRunId, 'session-1:1');
    service.remove(created.id);
    assert.deepEqual(service.list(), []);
    assert.throws(() => service.runs(created.id), /routine not found/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · reuse creates a new titled automation conversation in the bound project', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-reuse-'));
  try {
    const sent = [];
    let newSession = '';
    let sessionMode = '';
    const service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: {
        obter: id => ({ id, sessao: 'original-session', arquivos: ['index.html'] }),
        novaConversaAutomacao: (id, titulo, modo) => {
          newSession = `automation-${titulo}`;
          sessionMode = modo;
          return { id, sessao: newSession };
        },
        enviar: async input => {
          sent.push(input);
          return { sessao: newSession, turno: 1 };
        },
        aguardarTurno: async () => ({ reason: 'completed' }),
      },
      agora: () => Date.UTC(2026, 0, 2, 3, 4),
    });
    const routine = service.create({ name: 'Reuse synthetic', prompt: 'Synthetic prompt',
      schedule: { kind: 'hourly', minute: 5 },
      target: { mode: 'reuse', projectId: 'project-1' } });
    const result = await service.run(routine.id);
    assert.equal(result.projectId, 'project-1');
    assert.match(result.conversationId,
      /^automation-Reuse synthetic · 2026-01-02 \d\d:\d\d$/);
    assert.equal(sent[0].projeto, 'project-1');
    assert.equal(sessionMode, 'escrita_aprovada');
    assert.match(sent[0].instrucoesSistema, /Reuse synthetic/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · run completion patches fresh state without restoring deleted or paused routines', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-fresh-state-'));
  try {
    const completions = new Map();
    const service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: {
        criarProjetoAutomacao: ({ nome }) => ({ id: `project-${nome}`, sessao: `session-${nome}` }),
        obter: () => ({ arquivos: ['index.html'] }),
        enviar: async ({ projeto, instrucoesSistema }) => {
          assert.match(instrucoesSistema, /unattended scheduled routine named/);
          return { sessao: `session-${projeto}`, turno: 1 };
        },
        aguardarTurno: async sessao => new Promise(resolve => completions.set(sessao, resolve)),
      },
      agora: () => Date.UTC(2026, 0, 1),
    });
    const makeRoutine = name => service.create({ name, prompt: 'Synthetic prompt',
      schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'create_each_run' } });
    const paused = makeRoutine('Paused');
    const deleted = makeRoutine('Deleted');
    const left = makeRoutine('Concurrent left');
    const right = makeRoutine('Concurrent right');
    await Promise.all([paused, deleted, left, right].map(item => service.run(item.id)));

    service.update(paused.id, { enabled: false });
    service.remove(deleted.id);
    for (const item of [paused, left, right]) {
      const [session, finish] = [...completions.entries()]
        .find(([key]) => key.includes(item.name));
      assert.ok(session);
      finish({ reason: 'completed' });
    }
    await new Promise(setImmediate);

    assert.equal(service.get(paused.id).enabled, false);
    assert.equal(service.list().some(item => item.id === deleted.id), false);
    assert.equal(service.runs(left.id)[0].status, 'succeeded');
    assert.equal(service.runs(right.id)[0].status, 'succeeded');
    assert.equal(service.runs(paused.id)[0].status, 'succeeded');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · automation runs persist terminal failures and scheduled next-run time', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-fail-'));
  try {
    const service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: {
        criarProjetoAutomacao: () => ({ id: 'synthetic-project', sessao: 'synthetic-session' }),
        obter: () => ({ sessao: 'synthetic-session', arquivos: ['index.html'] }),
        enviar: async () => { throw new Error('synthetic engine failure'); },
      },
      agora: () => Date.UTC(2026, 0, 1, 0, 0),
    });
    const created = service.create({ name: 'Routine', prompt: 'Synthetic prompt',
      schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'create_each_run' } });
    assert.equal(created.nextRunAt, Date.UTC(2026, 0, 1, 0, 5));
    await assert.rejects(service.run(created.id), /synthetic engine failure/);
    const [run] = service.runs(created.id);
    assert.equal(run.status, 'failed');
    assert.equal(run.error, 'synthetic engine failure');
    assert.equal(run.summary, 'Routine "Routine" failed: synthetic engine failure');
    assert.equal(run.completedAt, Date.UTC(2026, 0, 1, 0, 0));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · due schedules dispatch once and retain the scheduled trigger', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-schedule-'));
  try {
    const sent = [];
    let conclude;
    const terminal = new Promise(resolve => { conclude = resolve; });
    let now = Date.UTC(2026, 0, 1, 0, 4, 59);
    const service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: {
        criarProjetoAutomacao: () => ({ id: 'synthetic-project', sessao: 'synthetic-session' }),
        obter: () => ({ sessao: 'synthetic-session', arquivos: ['index.html'] }),
        enviar: async input => { sent.push(input); return { sessao: 'synthetic-session', turno: 1 }; },
        aguardarTurno: async () => terminal,
      },
      agora: () => now,
    });
    const routine = service.create({ name: 'Hourly synthetic', prompt: 'Synthetic scheduled prompt',
      schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'create_each_run' }, enabled: true });
    now = Date.UTC(2026, 0, 1, 0, 5, 15);
    assert.equal(await service.tick(), 1);
    assert.equal(await service.tick(), 0);
    assert.equal(service.runs(routine.id)[0].trigger, 'scheduled');
    assert.equal(service.runs(routine.id)[0].status, 'running');
    conclude({ reason: 'completed' });
    await new Promise(setImmediate);
    assert.equal(service.runs(routine.id)[0].status, 'succeeded');
    // porta de packages/contracts/src/api/routines.ts:116-129 — campos terminais do contrato.
    assert.ok(service.runs(routine.id)[0].completedAt);
    assert.equal(service.runs(routine.id)[0].errorCode, null);
    assert.equal(service.runs(routine.id)[0].summary, 'Routine "Hourly synthetic" succeeded.');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].execucaoAutonoma, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · completed turn succeeds without imposing a local file requirement', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-empty-delivery-'));
  try {
    const service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: {
        criarProjetoAutomacao: () => ({ id: 'empty-project', sessao: 'empty-session' }),
        obter: () => ({ sessao: 'empty-session', arquivos: [] }),
        enviar: async () => ({ sessao: 'empty-session', turno: 1 }),
        aguardarTurno: async () => ({ reason: 'completed' }),
      },
      agora: () => Date.UTC(2026, 0, 1),
    });
    const routine = service.create({ name: 'Synthetic empty', prompt: 'Synthetic request',
      schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'create_each_run' } });
    await service.run(routine.id);
    await new Promise(setImmediate);
    const [run] = service.runs(routine.id);
    assert.equal(run.status, 'succeeded');
    assert.equal(run.error, null);
    assert.equal(run.summary, 'Routine "Synthetic empty" succeeded.');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · automation route forwards the server injected turn waiter', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-injected-waiter-'));
  try {
    let waited = false;
    let files = [];
    const app = registrarRotasAutomacoes({
      arquivo: path.join(root, 'routines.json'), hosts: new Set(['127.0.0.1']), token: 'synthetic-token',
      aguardarTurno: async (session, turn) => {
        waited = session === 'injected-session' && turn === 1;
        files.push('resultado.txt');
        return { reason: 'completed' };
      },
      estudio: {
        criarProjetoAutomacao: () => ({ id: 'injected-project', sessao: 'injected-session' }),
        obter: () => ({ sessao: 'injected-session', fase: 'producao', arquivos: files }),
        enviar: async () => ({ sessao: 'injected-session', turno: 1 }),
      },
    });
    const req = (method, url, body) => Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    const invoke = async (method, url, body) => {
      let status = 200, payload;
      const res = { status(code) { status = code; return this; }, json(value) { payload = value; return this; },
        end(value) { if (value) payload = JSON.parse(value); } };
      const request = req(method, url, body);
      Object.assign(request, { method, url, headers: { host: '127.0.0.1', origin: 'http://127.0.0.1',
        'x-koema-token': 'synthetic-token', 'content-type': 'application/json' } });
      res.getHeader = () => null;
      res.setHeader = () => {};
      await app(request, res);
      return { status: res.statusCode || status, payload };
    };
    const created = await invoke('POST', '/api/routines', { name: 'Espera injetada', prompt: 'Pedido sintético.',
      schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'create_each_run' } });
    const result = await invoke('POST', `/api/routines/${created.payload.routine.id}/run`, {});
    assert.equal(result.status, 202);
    await new Promise(setImmediate);
    assert.equal(waited, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · koema-ui injects its harness waiter into the registered automation routes', async () => {
  const source = await readFile(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  const wiring = source.match(/registrarRotasAutomacoes\(\{([\s\S]*?)\n\}\);/);
  assert.ok(wiring);
  assert.match(wiring[1], /aguardarTurno:\s*async\s*\(sessao,\s*turno\)\s*=>/);
  assert.match(wiring[1], /await HARNESS\.espera\(sessao\)/);
  assert.match(wiring[1], /return \{ reason: atual\?\.estado \|\| 'unknown' \}/);
});

test('OD195 · terminal failure without error text uses the OD fallback summary', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-terminal-error-'));
  try {
    const service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: {
        criarProjetoAutomacao: () => ({ id: 'failed-project', sessao: 'failed-session' }),
        obter: () => ({ sessao: 'failed-session', arquivos: [] }),
        enviar: async () => ({ sessao: 'failed-session', turno: 1 }),
        aguardarTurno: async () => ({ reason: 'failed' }),
      },
      agora: () => Date.UTC(2026, 0, 1),
    });
    const routine = service.create({ name: 'Synthetic failure', prompt: 'Synthetic request',
      schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'create_each_run' } });
    await service.run(routine.id);
    await new Promise(setImmediate);
    const [run] = service.runs(routine.id);
    assert.equal(run.status, 'failed');
    assert.equal(run.error, 'automation turn ended: failed');
    assert.equal(run.errorCode, null);
    assert.equal(run.summary, 'Routine "Synthetic failure" failed.');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · two scheduler instances claim one persisted slot', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-slot-claim-'));
  try {
    let now = Date.UTC(2026, 0, 1, 0, 4);
    let sends = 0;
    const arquivo = path.join(root, 'routines.json');
    const makeService = () => criarAutomacoes({
      arquivo,
      estudio: {
        criarProjetoAutomacao: () => ({ id: 'synthetic-project', sessao: 'synthetic-session' }),
        enviar: async () => ({ sessao: 'synthetic-session', turno: ++sends }),
        aguardarTurno: async () => ({ reason: 'completed' }),
      },
      agora: () => now,
    });
    const first = makeService();
    const second = makeService();
    const routine = first.create({ name: 'Claimed routine', prompt: 'Synthetic prompt',
      schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'create_each_run' } });
    now = Date.UTC(2026, 0, 1, 0, 5, 15);
    assert.equal(await first.tick(), 1);
    assert.equal(await second.tick(), 0);
    await new Promise(setImmediate);
    assert.equal(first.runs(routine.id).length, 1);
    assert.equal(first.runs(routine.id)[0].scheduledSlotAt, Date.UTC(2026, 0, 1, 0, 5));
    assert.equal(sends, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · concurrent routine runs share the in-flight dispatch', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-concurrent-'));
  try {
    let finishSend;
    let finishTurn;
    let dispatches = 0;
    let projects = 0;
    const sendGate = new Promise(resolve => { finishSend = resolve; });
    const turnGate = new Promise(resolve => { finishTurn = resolve; });
    const service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: {
        criarProjetoAutomacao: () => {
          projects += 1;
          return { id: 'synthetic-project', sessao: 'synthetic-session' };
        },
        obter: () => ({ arquivos: ['index.html'] }),
        enviar: async () => { dispatches += 1; return sendGate; },
        aguardarTurno: async () => turnGate,
      },
      agora: () => Date.UTC(2026, 0, 1),
    });
    const routine = service.create({ name: 'Routine', prompt: 'Synthetic prompt',
      schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'create_each_run' } });
    const first = service.run(routine.id);
    const second = service.run(routine.id);
    assert.equal(dispatches, 1);
    assert.equal(projects, 1);
    finishSend({ sessao: 'synthetic-session', turno: 1 });
    const [left, right] = await Promise.all([first, second]);
    assert.equal(left.run.id, right.run.id);
    finishTurn({ reason: 'completed' });
    await new Promise(setImmediate);
    assert.equal(service.runs(routine.id)[0].status, 'succeeded');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · a second manual run starts after the first run is accepted', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-second-run-'));
  try {
    const completions = [];
    let sends = 0;
    const service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: {
        criarProjetoAutomacao: () => ({ id: `project-${sends}`, sessao: `session-${sends}` }),
        obter: () => ({ arquivos: ['index.html'] }),
        enviar: async () => ({ sessao: `session-${++sends}`, turno: sends }),
        aguardarTurno: async () => new Promise(resolve => completions.push(resolve)),
      },
      agora: () => Date.UTC(2026, 0, 1),
    });
    const routine = service.create({ name: 'Routine', prompt: 'Synthetic prompt',
      schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'create_each_run' } });
    const first = await service.run(routine.id);
    const second = await service.run(routine.id);
    assert.notEqual(first.run.id, second.run.id);
    assert.equal(service.runs(routine.id).length, 2);
    completions.forEach(resolve => resolve({ reason: 'completed' }));
    await new Promise(setImmediate);
    assert.equal(service.runs(routine.id).filter(run => run.status === 'succeeded').length, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · nextRunAt ports OD timezone cases including DST and delayed ticks', async t => {
  const cases = [
    ['spring gap fallback', '2026-03-08T05:00:00Z',
      { kind: 'daily', time: '02:30', timezone: 'America/New_York' },
      '2026-03-08T07:30:00.000Z'],
    ['fall repeated second occurrence', '2026-11-01T05:45:00Z',
      { kind: 'daily', time: '01:30', timezone: 'America/New_York' },
      '2026-11-01T06:30:00.000Z'],
    ['fall first occurrence', '2026-11-01T05:00:00Z',
      { kind: 'daily', time: '01:30', timezone: 'America/New_York' },
      '2026-11-01T05:30:00.000Z'],
    ['fall unambiguous time', '2026-11-01T05:00:00Z',
      { kind: 'daily', time: '02:30', timezone: 'America/New_York' },
      '2026-11-01T07:30:00.000Z'],
    ['regular day', '2026-05-01T00:00:00Z',
      { kind: 'daily', time: '02:30', timezone: 'America/New_York' },
      '2026-05-01T06:30:00.000Z'],
    ['hourly boundary', '2026-05-13T10:45:30Z',
      { kind: 'hourly', minute: 15 }, '2026-05-13T11:15:00.000Z'],
    ['weekdays skip weekend', '2026-05-16T00:00:00Z',
      { kind: 'weekdays', time: '09:00', timezone: 'UTC' },
      '2026-05-18T09:00:00.000Z'],
    ['weekly Friday', '2026-05-13T10:00:00Z',
      { kind: 'weekly', weekday: 5, time: '08:30', timezone: 'UTC' },
      '2026-05-15T08:30:00.000Z'],
  ];
  for (const [label, nowText, schedule, expected] of cases) {
    await t.test(label, async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-dst-'));
      try {
        const service = criarAutomacoes({
          arquivo: path.join(root, 'routines.json'),
          estudio: { criarProjetoAutomacao: () => ({ id: 'p', sessao: 's' }) },
          agora: () => Date.parse(nowText),
        });
        const routine = service.create({ name: 'Synthetic', prompt: 'Synthetic',
          schedule, target: { mode: 'create_each_run' } });
        assert.equal(new Date(routine.nextRunAt).toISOString(), expected);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});

test('OD195 · routine validation keeps the OD shapes and error messages', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-validation-'));
  try {
    const service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: { obter: () => ({ sessao: 'synthetic-session' }) },
      agora: () => Date.UTC(2026, 0, 1),
    });
    const base = { name: 'Synthetic routine', prompt: 'Synthetic request',
      target: { mode: 'create_each_run' } };
    const valid = [
      { kind: 'weekly', weekday: 1, time: '09:00', timezone: 'UTC' },
      { kind: 'daily', time: '09:00', timezone: 'America/Sao_Paulo' },
      { kind: 'weekdays', time: '08:30', timezone: 'UTC' },
      { kind: 'hourly', minute: 5 },
    ];
    for (const schedule of valid) {
      await t.test('accepts ' + schedule.kind + ' schedule', () => {
        assert.doesNotThrow(() => service.create({ ...base, schedule }));
      });
    }
    await t.test('accepts both target shapes', () => {
      assert.doesNotThrow(() => service.create({ ...base,
        schedule: valid[0], target: { mode: 'reuse', projectId: 'synthetic-project' } }));
    });
    await t.test('rejects invalid wall time and timezone', () => {
      assert.throws(() => service.create({ ...base, schedule: {
        kind: 'daily', time: '25:00', timezone: 'UTC' } }), /Invalid time/);
      assert.throws(() => service.create({ ...base, schedule: {
        kind: 'daily', time: '09:00', timezone: 'Mars\/Olympus' } }), /Invalid timezone/);
      assert.throws(() => service.create({ ...base, schedule: {
        kind: 'daily', time: '09:00' } }), /Invalid timezone/);
    });
    await t.test('rejects invalid weekday and unsupported target mode', () => {
      assert.throws(() => service.create({ ...base, schedule: {
        kind: 'weekly', weekday: 9, time: '09:00', timezone: 'UTC' } }), /weekly\.weekday/);
      assert.throws(() => service.create({ ...base, schedule: valid[0],
        target: { mode: 'teleport' } }), /Unsupported routine target mode/);
    });
    await t.test('rejects reuse target without project id', () => {
      assert.throws(() => service.create({ ...base, schedule: valid[0],
        target: { mode: 'reuse', projectId: '' } }), /projectId/);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · scheduler discards expired slots after daemon restart', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-restart-'));
  let service;
  try {
    let now = Date.UTC(2026, 0, 1, 0, 4);
    service = criarAutomacoes({
      arquivo: path.join(root, 'routines.json'),
      estudio: { obter: () => ({ sessao: 'synthetic-session' }) },
      agora: () => now,
    });
    const routine = service.create({ name: 'Synthetic restart', prompt: 'Synthetic',
      schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'create_each_run' } });
    assert.equal(routine.nextRunAt, Date.UTC(2026, 0, 1, 0, 5));
    now = Date.UTC(2026, 0, 1, 0, 10);
    service.iniciarAgenda();
    assert.equal(service.get(routine.id).nextRunAt, Date.UTC(2026, 0, 1, 1, 5));
  } finally {
    service?.pararAgenda();
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · automation template, ingestion, and proposal OD cases', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-data-od-'));
  try {
    await t.test('templates exposes catalog and one detail', async () => {
      const listed = await callDataRoute({ root, url: '/api/automation-templates' });
      assert.equal(listed.status, 200);
      assert.equal(listed.data.templates.length, 6);
      const detail = await callDataRoute({ root,
        url: '/api/automation-templates/extract-design-system' });
      assert.equal(detail.data.template.id, 'extract-design-system');
    });

    await t.test('template proposals become visible after review', async () => {
      const after = JSON.stringify({ id: 'rotina-sintetica', title: 'Rotina sintética',
        description: 'Proposta sintética de automação.', purpose: 'Validar revisão.',
        triggerKinds: ['manual'], sourceKinds: ['chat'],
        stages: [{ id: 'review', kind: 'propose', title: 'Revisar' }],
        outputSinks: ['memory'], reviewPolicy: 'always',
        tokenCompression: 'balanced', tags: ['ensaio'] });
      const created = await callDataRoute({ root, url: '/api/automation-proposals',
        method: 'POST', body: { title: 'Modelo sintético', summary: 'Modelo de ensaio.',
          targetKind: 'automation-template', action: 'create',
          patch: { format: 'json', after } } });
      const applied = await callDataRoute({ root,
        url: '/api/automation-proposals/' + created.data.proposal.id + '/apply',
        method: 'POST', body: {} });
      assert.equal(applied.data.result.automationTemplateId, 'rotina-sintetica');
      const catalog = await callDataRoute({ root, url: '/api/automation-templates' });
      assert.ok(catalog.data.templates.some(item => item.id === 'rotina-sintetica'));
    });

    await t.test('ingestion preserves connector source and applies its memory proposal', async () => {
      const result = await callDataRoute({ root, url: '/api/automation-ingestions',
        method: 'POST', body: { templateId: 'connector-digest-design-context',
          sourceKind: 'connector', sourceRef: 'conector-sintetico://evento-001',
          connectorId: 'conector-sintetico', accountLabel: 'Conta de ensaio',
          title: 'Decisão de ensaio',
          bodyMarkdown: 'Decisão: revisar toda direção antes de promover.',
          tokenCompression: 'off' } });
      assert.equal(result.status, 200);
      assert.equal(result.data.packet.candidateSinks.includes('artifact'), true);
      assert.deepEqual(result.data.packet.capabilityHints, ['connector:conector-sintetico']);
      assert.equal(result.data.compressionReport.status, 'skipped');
      const proposals = await callDataRoute({ root,
        url: '/api/automation-proposals?status=pending-review' });
      assert.equal(proposals.data.proposals.length, 1);
      const proposal = proposals.data.proposals[0];
      const applied = await callDataRoute({ root,
        url: '/api/automation-proposals/' + proposal.id + '/apply',
        method: 'POST', body: {} });
      assert.equal(applied.data.proposal.status, 'applied');
      const memory = JSON.parse(await (await import('node:fs/promises')).readFile(
        path.join(root, 'memory', 'entries', applied.data.result.memoryId + '.md'), 'utf8'));
      assert.match(memory.body, /revisar toda direção/);
    });

    await t.test('ingestion compresses design context and creates both review proposals', async () => {
      const longBody = '# Regras sintéticas\n\n'
        + 'Use hierarquia clara e cores acessíveis. '.repeat(400);
      const result = await callDataRoute({ root, url: '/api/automation-ingestions',
        method: 'POST', body: { templateId: 'extract-design-system',
          sourceKind: 'repo', sourceRef: 'repo://ensaio/sistema-ficticio',
          title: 'Notas visuais sintéticas', bodyMarkdown: longBody,
          tokenCompression: 'aggressive' } });
      assert.equal(result.data.compressionReport.status, 'applied');
      assert.ok(result.data.compressionReport.afterTokens
        < result.data.compressionReport.beforeTokens);
      assert.deepEqual(result.data.proposals.map(item => item.targetKind).sort(),
        ['design-system', 'memory-node']);
      assert.ok(result.data.proposals.some(item =>
        item.patch.after.includes('Notas visuais sintéticas Design System')));
    });

    await t.test('memory proposal applies reviewable content and stores result', async () => {
      const created = await callDataRoute({ root, url: '/api/automation-proposals',
        method: 'POST', body: { title: 'Nota sintética', summary: 'Fato de ensaio.',
          targetKind: 'memory-node', action: 'create',
          patch: { format: 'json', after: JSON.stringify({ name: 'Fato sintético',
            description: 'Descrição de ensaio.', type: 'project',
            body: 'Manter proveniência da proposta.' }) } } });
      const applied = await callDataRoute({ root,
        url: '/api/automation-proposals/' + created.data.proposal.id + '/apply',
        method: 'POST', body: {} });
      assert.equal(applied.data.proposal.status, 'applied');
      assert.equal(applied.data.result.action, 'create');
      assert.ok(applied.data.result.memoryId);
    });

    await t.test('reject keeps reason and removes proposal from pending list', async () => {
      const before = await callDataRoute({ root,
        url: '/api/automation-proposals?status=pending-review' });
      const pendingBefore = before.data.proposals.length;
      const created = await callDataRoute({ root, url: '/api/automation-proposals',
        method: 'POST', body: { title: 'Proposta sintética', summary: 'Só para teste.',
          targetKind: 'memory-node', action: 'create',
          patch: { format: 'markdown', after: 'Conteúdo de ensaio.' } } });
      const rejected = await callDataRoute({ root,
        url: '/api/automation-proposals/' + created.data.proposal.id + '/reject',
        method: 'POST', body: { reason: 'não é durável' } });
      assert.equal(rejected.data.proposal.status, 'rejected');
      assert.equal(rejected.data.proposal.metadata.rejectedReason, 'não é durável');
      const pending = await callDataRoute({ root,
        url: '/api/automation-proposals?status=pending-review' });
      assert.equal(pending.data.proposals.length, pendingBefore);
    });

    await t.test('design system proposal honors the safe target reference', async () => {
      const created = await callDataRoute({ root, url: '/api/automation-proposals',
        method: 'POST', body: { title: 'Sistema visual sintético',
          summary: 'Rascunho de ensaio.', targetKind: 'design-system',
          action: 'create', targetRef: 'design-systems/sistema-sintetico/DESIGN.md',
          patch: { format: 'markdown', after: '# Sistema visual sintético\n' } } });
      const applied = await callDataRoute({ root,
        url: '/api/automation-proposals/' + created.data.proposal.id + '/apply',
        method: 'POST', body: {} });
      assert.deepEqual(applied.data.result, { designSystemId: 'sistema-sintetico',
        action: 'create', path: 'design-systems/sistema-sintetico/DESIGN.md' });
      assert.match(await (await import('node:fs/promises')).readFile(
        path.join(root, 'design-systems', 'sistema-sintetico', 'DESIGN.md'), 'utf8'),
      /Sistema visual sintético/);
    });

    await t.test('skill proposal honors its safe target reference', async () => {
      const created = await callDataRoute({ root, url: '/api/automation-proposals',
        method: 'POST', body: { title: 'Habilidade sintética',
          summary: 'Rascunho de ensaio.', targetKind: 'skill', action: 'create',
          targetRef: 'skills/fluxo-sintetico/SKILL.md',
          patch: { format: 'markdown', after: '# Fluxo sintético\n' } } });
      const applied = await callDataRoute({ root,
        url: '/api/automation-proposals/' + created.data.proposal.id + '/apply',
        method: 'POST', body: {} });
      assert.deepEqual(applied.data.result, { skillSlug: 'fluxo-sintetico',
        action: 'create', path: 'skills/fluxo-sintetico/SKILL.md' });
      assert.match(await (await import('node:fs/promises')).readFile(
        path.join(root, 'skills', 'fluxo-sintetico', 'SKILL.md'), 'utf8'),
      /Fluxo sintético/);
    });

    await t.test('built-in template cannot be overwritten by proposal', async () => {
      const after = JSON.stringify({ id: 'extract-design-system', title: 'Alterado',
        description: 'Alterado.', purpose: 'Alterado.', triggerKinds: ['manual'],
        sourceKinds: ['chat'], stages: [{ id: 'review', kind: 'propose', title: 'Review' }],
        outputSinks: ['memory'], reviewPolicy: 'always', tokenCompression: 'off' });
      const created = await callDataRoute({ root, url: '/api/automation-proposals',
        method: 'POST', body: { title: 'Sobrescrita sintética',
          summary: 'A guarda precisa recusar.', targetKind: 'automation-template',
          action: 'update', patch: { format: 'json', after } } });
      const result = await callDataRoute({ root,
        url: '/api/automation-proposals/' + created.data.proposal.id + '/apply',
        method: 'POST', body: {} });
      assert.equal(result.status, 400);
      assert.match(result.data.error, /cannot overwrite built-in automation template/);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('OD195 · automation templates, source packets, and review proposals persist in the Estúdio store', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'koema-od195-assets-'));
  try {
    const templates = await callDataRoute({ root, url: '/api/automation-templates' });
    assert.equal(templates.status, 200);
    const catalog = templates.data.templates;
    assert.deepEqual(catalog.map(item => item.id), [
      'ingest-source-memory-tree', 'extract-design-system', 'crystallize-run-into-skill',
      'connector-digest-design-context', 'compress-project-context', 'promote-artifact-style',
    ]);
    assert.ok(catalog.some(item => item.outputSinks.includes('memory')));
    assert.ok(catalog.some(item => item.outputSinks.includes('design-system')));
    assert.ok(catalog.some(item => item.outputSinks.includes('skill')));
    assert.ok(catalog.some(item => item.sourceKinds.includes('connector')));
    assert.ok(catalog.some(item => item.tokenCompression === 'aggressive'));
    assert.deepEqual(catalog.find(item => item.id === 'extract-design-system'), {
      id: 'extract-design-system', title: 'Extract design system',
      description: 'Draft a DESIGN.md from brand docs, screenshots, repos, connectors, websites, or strong artifacts.',
      purpose: 'Make the design-system tree evolve from real source material and successful outputs.',
      triggerKinds: ['manual', 'connector', 'project-event'],
      sourceKinds: ['upload', 'url', 'repo', 'connector', 'artifact'],
      stages: [{ id: 'ingest', kind: 'ingest', title: 'Capture design source' },
        { id: 'compress', kind: 'compress', title: 'Compact source context' },
        { id: 'agent-run', kind: 'agent-run', title: 'Draft DESIGN.md' },
        { id: 'propose', kind: 'propose', title: 'Create design-system proposal' }],
      outputSinks: ['design-system', 'memory'], reviewPolicy: 'always',
      tokenCompression: 'balanced', tags: ['design-system', 'self-evolution'],
    });

    const ingested = await callDataRoute({ root, url: '/api/automation-ingestions', method: 'POST',
      body: { templateId: 'extract-design-system', sourceKind: 'repo', sourceRef: 'repo://synthetic/design',
        title: 'Synthetic design notes', bodyMarkdown: '# Synthetic design notes\n\nPalette: amber and slate.',
        tokenCompression: 'off' } });
    assert.equal(ingested.matched, true);
    assert.equal(ingested.status, 200);
    assert.equal(ingested.status, 200);
    assert.equal(ingested.data.compressionReport.status, 'skipped');
    assert.equal(ingested.data.packet.bodyMarkdown.includes('Synthetic design notes'), true);
    assert.deepEqual(ingested.data.proposals.map(item => item.targetKind).sort(), ['design-system', 'memory-node']);

    const listed = await callDataRoute({ root, url: '/api/automation-source-packets?limit=1' });
    assert.equal(listed.data.packets[0].id, ingested.data.packet.id);
    const proposals = await callDataRoute({ root, url: '/api/automation-proposals?status=pending-review' });
    assert.equal(proposals.data.proposals.length, 2);
    const applied = await callDataRoute({ root,
      url: `/api/automation-proposals/${ingested.data.proposals[0].id}/apply`, method: 'POST', body: {} });
    assert.equal(applied.status, 200);
    assert.equal(applied.data.proposal.status, 'applied');
    const missing = await callDataRoute({ root, url: '/api/automation-source-packets/missing' });
    assert.equal(missing.status, 404);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
