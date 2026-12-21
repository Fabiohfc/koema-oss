import test from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { executarCLI } from '../servidor/estudio/cli/index.mjs';
import { executarMemory } from '../servidor/estudio/cli/memory.mjs';

function output() {
  let value = '';
  const stream = new Writable({ write(chunk, _encoding, done) { value += chunk; done(); } });
  return { stream, read: () => value };
}

function response(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

function cli(fetchImpl, approvalPort = async () => true) {
  const stdout = output();
  const stderr = output();
  return {
    stdout, stderr,
    run: args => executarMemory(args, {
      endpoint: 'http://estudio.test', fetchImpl, approvalPort,
      stdout: stdout.stream, stderr: stderr.stream, stdin: '',
    }),
  };
}

test('OD196 · help, missing endpoint, bad topic, and bad flags keep exit codes', async () => {
  const help = cli(async () => response({}));
  assert.equal(await help.run(['--help']), 0);
  assert.match(help.stdout.read(), /memory <tree\|profile\|rule\|verify\|config>/);
  assert.equal(await help.run([]), 2);
  const unavailable = output();
  assert.equal(await executarMemory(['tree'], { env: {}, stdout: output().stream, stderr: unavailable.stream }), 2);
  assert.match(unavailable.read(), /KOEMA_ESTUDIO_API_URL/);
  const unknown = cli(async () => response({}));
  assert.equal(await unknown.run(['wat']), 2);
  assert.equal(await unknown.run(['tree', 'list', '--wat']), 2);
});

test('OD196 · empty tree, JSON views, missing profile, and unknown action branches', async () => {
  const emptyTree = cli(async url => url.endsWith('/tree')
    ? response({ tree: [] })
    : response({}, 404));
  assert.equal(await emptyTree.run(['tree', 'list']), 0);
  assert.match(emptyTree.stdout.read(), /No memory tree nodes/);
  assert.equal(await emptyTree.run(['tree', 'list', '--json']), true);
  assert.match(emptyTree.stdout.read(), /"tree": \[\]/);
  assert.equal(await emptyTree.run(['profile', 'show']), 0);
  assert.match(emptyTree.stdout.read(), /no profile yet/);
  assert.doesNotMatch(emptyTree.stderr.read(), /failed: 404/);
  assert.equal(await emptyTree.run(['tree', 'unknown']), 2);
  assert.equal(await emptyTree.run(['profile', 'unknown']), 2);
  assert.equal(await emptyTree.run(['rule', 'unknown']), 2);
});

test('OD196 · tree list/view render rows, folder details, entries, and missing ids', async () => {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    if (url.endsWith('/tree')) return response({ tree: [
      { id: 'folder:project', path: '/project', kind: 'folder', name: 'Project', childrenCount: 1 },
      { id: 'project_note', path: '/project/project_note', kind: 'entry', parentId: 'folder:project', scope: 'project', type: 'project', name: 'Note' },
    ] });
    return response({ entry: { id: 'project_note', name: 'Note', type: 'project', description: 'desc', body: '# Body' } });
  };
  const list = cli(fetchImpl);
  assert.equal(await list.run(['tree']), 0);
  assert.match(list.stdout.read(), /project_note\tfolder:project\t\/project\/project_note\tentry\tproject\tproject\tNote/);
  await list.run(['tree', 'view', 'folder:project']);
  assert.match(list.stdout.read(), /\/project\tProject\t1 children/);
  await list.run(['tree', 'view', 'project_note']);
  assert.match(list.stdout.read(), /# Note[\s\S]*# Body/);
  assert.equal(calls.filter(url => url.endsWith('/tree')).length, 3);
  const missing = cli(async () => response({ tree: [] }));
  assert.equal(await missing.run(['tree', 'view', 'absent']), 4);
});

test('OD196 · tree edit/move send only requested patches and require approval', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push([url, init]); return response({ entry: { id: 'n1', type: 'project' } }); };
  const gateCalls = [];
  const writable = cli(fetchImpl, async request => { gateCalls.push(request); return true; });
  assert.equal(await writable.run(['tree', 'edit', 'n1', '--name', 'New', '--body', '# Text']), 0);
  assert.deepEqual(JSON.parse(calls[0][1].body), { name: 'New', body: '# Text' });
  assert.equal(await writable.run(['tree', 'move', 'n1', '--type', 'project']), 0);
  assert.deepEqual(JSON.parse(calls[1][1].body), { type: 'project' });
  assert.equal(gateCalls.length, 2);
  const closedOut = output();
  const closedErr = output();
  const closed = await executarMemory(['tree', 'edit', 'n1', '--name', 'No'], {
    endpoint: 'http://estudio.test',
    fetchImpl: async () => { throw new Error('should not call'); },
    stdout: closedOut.stream,
    stderr: closedErr.stream,
  });
  assert.equal(closed, 4);
  assert.match(closedErr.read(), /portão de aprovação/);
  assert.equal(await writable.run(['tree', 'edit', 'n1']), 2);
  assert.equal(await writable.run(['tree', 'move']), 2);
});

test('OD196 · profile show/set merges repeated fields and preserves prose', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push([url, init]);
    if (init.method === 'PUT') return response({ entry: { id: 'user_profile', ...JSON.parse(init.body) } });
    return response({ entry: {
      id: 'user_profile', name: 'Profile', type: 'profile', description: 'old',
      body: 'Works remotely\n\n- Role: Analyst\n- **City:** SP',
    } });
  };
  const subject = cli(fetchImpl);
  assert.equal(await subject.run(['profile', 'set', '--field', 'Role=Lead', '--field', 'Team=Finance']), 0);
  assert.equal(calls[1][1].method, 'PUT');
  assert.equal(JSON.parse(calls[1][1].body).body, 'Works remotely\n\n- Role: Lead\n- City: SP\n- Team: Finance');
  assert.equal(await subject.run(['profile', 'set', '--prompt-file', '-', '--description', 'new']), 0);
  assert.equal(JSON.parse(calls[3][1].body).body, '');
  assert.equal(await subject.run(['profile', 'set']), 2);
  assert.equal(await subject.run(['profile', 'set', '--field', 'Role=Lead']), 0);
});

test('OD196 · rule list/add/suggest preserve payloads and never auto-commit suggestions', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push([url, init]);
    if (url.endsWith('/suggest')) return response({ source: 'heuristic', attemptedLLM: false, proposals: [{ name: 'Rule', assertion: 'A', check: 'B' }] });
    if (init.method === 'POST') return response({ entry: { id: 'r1' } });
    return response({ entries: [{ id: 'r1', type: 'rule', name: 'Rule', description: 'Desc' }] });
  };
  const subject = cli(fetchImpl);
  await subject.run(['rule', 'list']);
  assert.match(subject.stdout.read(), /r1\tRule\tDesc/);
  await subject.run(['rule', 'add', '--name', 'Rule', '--assertion', 'A', '--check', 'B', '--rationale', 'R']);
  assert.deepEqual(JSON.parse(calls[1][1].body), { type: 'rule', name: 'Rule', description: '', body: 'Assertion: A\nCheck: B\nRationale: R' });
  await subject.run(['rule', 'suggest', '--note', 'Keep concise', '--target', 'prompt', '--current-text', 'verbose']);
  assert.deepEqual(JSON.parse(calls[2][1].body), { annotations: [{ note: 'Keep concise', targetLabel: 'prompt', currentText: 'verbose' }] });
  assert.equal(calls.length, 3);
  assert.match(subject.stdout.read(), /To keep one:/);
  assert.equal(await subject.run(['rule', 'add', '--name', 'Missing']), 2);
  assert.equal(await subject.run(['rule', 'suggest']), 2);
});

test('OD196 · verify/config list and clear, boolean validation, and error branches', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push([url, init]);
    if (url.endsWith('/verifications')) return response(init.method === 'DELETE'
      ? { removed: 2 }
      : { verifications: [{ status: 'fail', rulesActive: 2, rulesCovered: 1, rowsFailed: 1,
        at: '2026-01-01T00:00:00Z', runId: 'run', uncoveredRules: ['r2'] }] });
    if (url.endsWith('/config')) return response({ enabled: false, profileEnabled: true });
    return response({ enabled: true, chatExtractionEnabled: false, profileEnabled: true, rewriteEnabled: false, verifyEnabled: true });
  };
  const subject = cli(fetchImpl);
  await subject.run(['verify']);
  assert.match(subject.stdout.read(), /uncovered: r2/);
  await subject.run(['verify', 'clear']);
  await subject.run(['config']);
  await subject.run(['config', '--enabled', 'false', '--profile=true']);
  assert.deepEqual(JSON.parse(calls[3][1].body), { enabled: false, profileEnabled: true });
  assert.equal(await subject.run(['config', '--enabled', 'maybe']), 2);
  assert.equal(await subject.run(['verify', 'wat']), 2);
  assert.equal(await subject.run(['verify', '--json']), true);
  assert.match(subject.stdout.read(), /"verifications"/);
});

test('OD196 · network and HTTP failures preserve nonzero CLI outcomes', async () => {
  const offline = cli(async () => { throw new Error('offline'); });
  assert.equal(await offline.run(['tree', 'list']), 3);
  assert.match(offline.stderr.read(), /offline/);
  const httpFailure = cli(async () => response({ error: 'bad' }, 500));
  assert.equal(await httpFailure.run(['tree', 'list']), 1);
  assert.match(httpFailure.stderr.read(), /GET \/api\/memory\/tree failed: 500/);
});

test('OD196 · CLI dispatches memory rather than forwarding it to the active-context tool', async () => {
  let requested;
  const stdout = output();
  const result = await executarCLI(['memory', 'tree', 'list'], {
    endpoint: 'http://estudio.test', stdout: stdout.stream, stderr: output().stream,
    fetchImpl: async url => { requested = url; return response({ tree: [] }); },
  });
  assert.equal(result, 0);
  assert.equal(requested, 'http://estudio.test/api/memory/tree');
  assert.doesNotMatch(stdout.read(), /get_active_context/);
});
