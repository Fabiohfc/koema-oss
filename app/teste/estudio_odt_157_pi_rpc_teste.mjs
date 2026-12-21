import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import {
  attachPiRpcSession,
  mapPiRpcEvent,
  parsePiModels,
  replyExtensionUi,
} from '../servidor/estudio/runtimes/protocolos/pi-rpc.mjs';
import { createJsonLineStream } from '../servidor/estudio/runtimes/protocolos/json-line-stream.mjs';

const defaultOption = { id: 'default', label: 'Default (CLI config)' };
const context = () => ({ runStartedAt: Date.now() - 12, sentFirstToken: { value: false } });
const map = (value) => {
  const events = [];
  const result = mapPiRpcEvent(value, (_channel, event) => events.push(event), context());
  return { events, result };
};
function fakeChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.killed = false;
  child.kill = () => { child.killed = true; return true; };
  return child;
}
function captureCommands(child) {
  const commands = [];
  child.stdin.on('data', (chunk) => {
    for (const line of chunk.toString().trim().split('\n')) {
      if (line) commands.push(JSON.parse(line));
    }
  });
  return commands;
}
function closeChild(child) {
  child.stdin.destroy();
  child.stdout.destroy();
}

test('OD157 · parsePiModels parses TSV table with default option prepended', () => {
  const input = 'provider model context max-out thinking images\n'
    + 'anthropic claude-sonnet-4-5 200K 64K yes yes\n'
    + 'openai gpt-5 128K 16K yes yes\n';
  const result = parsePiModels(input);
  assert.ok(result);
  assert.equal(result.length, 3);
  assert.deepEqual(result[0], defaultOption);
  assert.equal(result[1].id, 'anthropic/claude-sonnet-4-5');
  assert.equal(result[2].id, 'openai/gpt-5');
});

test('OD157 · parsePiModels deduplicates identical provider/model pairs', () => {
  const input = 'provider model context\nopenrouter claude-sonnet-4-5 200K\n'
    + 'openrouter claude-sonnet-4-5 200K\n';
  const result = parsePiModels(input);
  assert.ok(result);
  assert.equal(result.length, 2);
  assert.equal(result[1].id, 'openrouter/claude-sonnet-4-5');
});

test('OD157 · parsePiModels returns null for empty input', () => {
  assert.equal(parsePiModels(''), null);
  assert.equal(parsePiModels(null), null);
  assert.equal(parsePiModels(undefined), null);
});

test('OD157 · parsePiModels returns null for header-only input', () => {
  assert.equal(parsePiModels('provider model context\n'), null);
});

test('OD157 · parsePiModels skips lines with fewer than 2 columns', () => {
  const result = parsePiModels('provider model context\nsolo-field\n'
    + 'anthropic claude-sonnet-4-5 200K\n');
  assert.ok(result);
  assert.equal(result.length, 2);
  assert.equal(result[1].id, 'anthropic/claude-sonnet-4-5');
});

test('OD157 · parsePiModels handles comment lines', () => {
  const result = parsePiModels('# this is a comment\nprovider model context\n'
    + 'anthropic claude-sonnet-4-5 200K\n');
  assert.ok(result);
  assert.equal(result.length, 2);
  assert.equal(result[1].id, 'anthropic/claude-sonnet-4-5');
});

test('OD157 · parsePiModels handles large model lists', () => {
  const rows = Array.from({ length: 600 }, (_, index) =>
    `provider${index % 5} model-${index} 128K 16K yes no\n`).join('');
  const result = parsePiModels(`provider model context\n${rows}`);
  assert.ok(result);
  assert.equal(result[0].id, 'default');
  assert.equal(result.length, 601);
});

test('OD157 · parsePiModels skips duplicate default id', () => {
  const result = parsePiModels('provider model context\ndefault some-model 128K\n'
    + 'anthropic claude-sonnet-4-5 200K\n');
  assert.ok(result);
  assert.equal(result.length, 3);
  assert.equal(result[0].id, 'default');
  assert.equal(result[1].id, 'default/some-model');
});

test('OD157 · pi RPC text streaming from message_update events', () => {
  const events = [];
  const ctx = context();
  mapPiRpcEvent({ type: 'agent_start' }, (_channel, event) => events.push(event), ctx);
  mapPiRpcEvent({ type: 'turn_start' }, (_channel, event) => events.push(event), ctx);
  mapPiRpcEvent({ type: 'message_update', assistantMessageEvent: {
    type: 'text_delta', contentIndex: 0, delta: 'Hello ',
  } }, (_channel, event) => events.push(event), ctx);
  mapPiRpcEvent({ type: 'message_update', assistantMessageEvent: {
    type: 'text_delta', contentIndex: 0, delta: 'world!',
  } }, (_channel, event) => events.push(event), ctx);
  assert.equal(events[0].label, 'working');
  assert.equal(events[1].label, 'thinking');
  assert.equal(events[2].label, 'streaming');
  assert.deepEqual(events.filter((event) => event.type === 'text_delta')
    .map((event) => event.delta), ['Hello ', 'world!']);
});

test('OD157 · pi RPC thinking events are mapped correctly', () => {
  const events = [];
  for (const assistantMessageEvent of [
    { type: 'thinking_start' },
    { type: 'thinking_delta', contentIndex: 0, delta: 'Let me think...' },
    { type: 'thinking_end' },
  ]) {
    mapPiRpcEvent({ type: 'message_update', assistantMessageEvent },
      (_channel, event) => events.push(event), context());
  }
  assert.deepEqual(events.map((event) => event.type), [
    'thinking_start', 'thinking_delta', 'thinking_end',
  ]);
  assert.equal(events[1].delta, 'Let me think...');
});

test('OD157 · pi RPC usage extracted from turn_end', () => {
  const result = map({ type: 'turn_end', message: { usage: {
    input: 100, output: 50, cacheRead: 25, cacheWrite: 10, totalTokens: 185,
    cost: { total: 0.0042 },
  } } });
  assert.equal(result.events.length, 1);
  assert.deepEqual(result.events[0].usage, {
    input_tokens: 100, output_tokens: 50, cached_read_tokens: 25,
    cached_write_tokens: 10, total_tokens: 185,
  });
  assert.equal(result.events[0].costUsd, 0.0042);
  assert.ok(result.events[0].durationMs >= 0);
});

test('OD157 · pi RPC turn_end assistant error maps to visible error event', () => {
  const result = map({ type: 'turn_end', message: {
    stopReason: 'error', errorMessage: 'Context overflow',
  } });
  assert.equal(result.events[0].type, 'error');
  assert.equal(result.events[0].message, 'Context overflow');
});

test('OD157 · pi RPC tool execution events mapped correctly', () => {
  const started = map({ type: 'tool_execution_start', toolCallId: 'tc-1',
    toolName: 'read_file', args: { path: 'src/index.ts' } });
  assert.deepEqual(started.events[0], {
    type: 'tool_use', id: 'tc-1', name: 'read_file', input: { path: 'src/index.ts' },
  });
  const ended = map({ type: 'tool_execution_end', toolCallId: 'tc-1',
    result: { content: [{ type: 'text', text: 'file contents' }] } });
  assert.deepEqual(ended.events[0], {
    type: 'tool_result', toolUseId: 'tc-1', content: 'file contents', isError: false,
  });
});

test('OD157 · pi RPC tool error results flagged correctly', () => {
  const result = map({ type: 'tool_execution_end', toolCallId: 'tc-2', isError: true,
    result: { content: [{ type: 'text', text: 'permission denied' }] } });
  assert.equal(result.events[0].isError, true);
  assert.equal(result.events[0].content, 'permission denied');
});

test('OD157 · pi RPC compaction and retry status events', () => {
  const events = [];
  for (const type of ['compaction_start', 'auto_retry_start']) {
    mapPiRpcEvent({ type }, (_channel, event) => events.push(event), context());
  }
  const failure = map({ type: 'auto_retry_end', success: false, finalError: 'Retry limit reached' });
  assert.deepEqual(events.map((event) => event.label), ['compacting', 'retrying']);
  assert.equal(failure.events[0].message, 'Retry limit reached');
});

test('OD157 · pi RPC extension_error maps to visible error event', () => {
  const result = map({ type: 'extension_error', error: 'extension crashed' });
  assert.equal(result.events[0].type, 'error');
  assert.equal(result.events[0].message, 'extension crashed');
});

test('OD157 · pi RPC event end marker and response events', () => {
  assert.equal(map({ type: 'agent_end' }).result, 'agent_end');
  assert.deepEqual(map({ type: 'message_end', message: {} }).events, []);
  const frames = [];
  const parser = createJsonLineStream((frame) => frames.push(frame));
  parser.feed('{"type":"response","id":1}\n');
  parser.flush();
  assert.equal(frames[0].type, 'response');
  assert.deepEqual(map(frames[0]).events, []);
});

test('OD157 · pi RPC extension UI fire-and-forget events are silently consumed', () => {
  const writes = [];
  const writable = { write: (line) => writes.push(line) };
  replyExtensionUi(writable, { id: 1, method: 'setStatus' });
  replyExtensionUi(writable, { id: 2, method: 'confirm' });
  replyExtensionUi(writable, { id: 3, method: 'select', params: { options: ['first', 'second'] } });
  assert.equal(writes.length, 2);
  assert.deepEqual(JSON.parse(writes[0]), {
    type: 'extension_ui_response', id: 2, confirmed: true,
  });
  assert.deepEqual(JSON.parse(writes[1]), {
    type: 'extension_ui_response', id: 3, value: 'first',
  });
});

test('OD157 · pi RPC sends prompt on stdin and aborts with a command', () => {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.killed = false;
  child.kill = () => { child.killed = true; return true; };
  const commands = [];
  child.stdin.on('data', (chunk) => {
    for (const line of chunk.toString().trim().split('\n')) commands.push(JSON.parse(line));
  });
  const events = [];
  const session = attachPiRpcSession({ child, prompt: 'hello', model: 'pi/test',
    send: (_channel, event) => events.push(event) });
  assert.deepEqual(commands[0], { id: 1, type: 'prompt', message: 'hello' });
  assert.equal(events[0].label, 'initializing');
  assert.equal(events[0].model, 'pi/test');
  session.abort();
  assert.deepEqual(commands[1], { id: 2, type: 'abort' });
  child.stdin.destroy();
  child.stdout.destroy();
});

test('OD157 · pi RPC session completes events from newline-framed stdout', () => {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.killed = false;
  child.kill = () => { child.killed = true; return true; };
  const events = [];
  const session = attachPiRpcSession({ child, prompt: 'hello', send: (_channel, event) => events.push(event) });
  child.stdout.write('{"type":"agent_start"}\n{"type":"agent_end"}\n');
  assert.equal(session.completedSuccessfully(), true);
  assert.equal(events.some((event) => event.label === 'working'), true);
  child.stdin.destroy();
  child.stdout.destroy();
});

test('OD157 · pi RPC maps streamed events from a complete multi-turn frame sequence', () => {
  const events = [];
  const lines = [
    { type: 'agent_start' }, { type: 'turn_start' },
    { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'Let me ' } },
    { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'search.' } },
    { type: 'tool_execution_start', toolCallId: 'tc-1', toolName: 'search', args: { q: 'x' } },
    { type: 'tool_execution_end', toolCallId: 'tc-1', result: { content: [{ type: 'text', text: 'found' }] } },
    { type: 'turn_end', message: { usage: { input: 10, output: 5, totalTokens: 15 } } },
    { type: 'agent_end' },
  ];
  for (const line of lines) {
    mapPiRpcEvent(line, (_channel, event) => events.push(event), context());
  }
  assert.deepEqual(events.filter((event) => event.type === 'text_delta')
    .map((event) => event.delta), ['Let me ', 'search.']);
  assert.equal(events.findIndex((event) => event.type === 'tool_use')
    < events.findIndex((event) => event.type === 'tool_result'), true);
  assert.equal(events.find((event) => event.type === 'usage').usage.total_tokens, 15);
});

test('OD157 · pi RPC preserves tool event order', () => {
  const events = [];
  mapPiRpcEvent({ type: 'tool_execution_start', toolCallId: 'tc-1', toolName: 'read', args: {} },
    (_channel, event) => events.push(event), context());
  mapPiRpcEvent({ type: 'tool_execution_end', toolCallId: 'tc-1', result: { content: 'ok' } },
    (_channel, event) => events.push(event), context());
  assert.deepEqual(events.map((event) => event.type), ['tool_use', 'tool_result']);
});

test('OD157 · pi RPC propagates message update errors and retry exhaustion', () => {
  const failed = map({ type: 'message_update', assistantMessageEvent: {
    type: 'error', reason: 'rate limit', delta: 'raw detail',
  } });
  const fallback = map({ type: 'message_update', assistantMessageEvent: { type: 'error' } });
  const retry = map({ type: 'auto_retry_end', success: false });
  assert.equal(failed.events[0].message, 'rate limit');
  assert.equal(fallback.events[0].message, 'Agent error');
  assert.equal(retry.events[0].message, 'Auto-retry exhausted');
});

test('OD157 · pi RPC usage aliases and absent usage match source expectations', () => {
  const alias = map({ type: 'turn_end', message: { usage: {
    input: 3, output: 4, cacheRead: 2, cacheWrite: 1, totalTokens: 10,
    cost: { totalCost: 0.25 },
  } } });
  const empty = map({ type: 'turn_end', message: { usage: {} } });
  assert.equal(alias.events[0].costUsd, 0.25);
  assert.deepEqual(empty.events, []);
});

test('OD157 · pi RPC sends prompt with supported image payloads', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od157-images-'));
  try {
    const imagePath = path.join(root, 'sample.png');
    fs.writeFileSync(imagePath, Buffer.from('png data'));
    const child = fakeChild();
    const commands = captureCommands(child);
    attachPiRpcSession({ child, prompt: 'describe', imagePaths: [imagePath], uploadRoot: root,
      send: () => {} });
    assert.equal(commands[0].type, 'prompt');
    assert.equal(commands[0].message, 'describe');
    assert.deepEqual(commands[0].images, [{
      type: 'image', data: Buffer.from('png data').toString('base64'), mimeType: 'image/png',
    }]);
    closeChild(child);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD157 · pi RPC sends prompt without image field for empty image list', () => {
  const child = fakeChild();
  const commands = captureCommands(child);
  attachPiRpcSession({ child, prompt: 'hello', imagePaths: [], send: () => {} });
  assert.deepEqual(commands[0], { id: 1, type: 'prompt', message: 'hello' });
  closeChild(child);
});

test('OD157 · pi RPC reports null when the model is absent', () => {
  const child = fakeChild();
  const events = [];
  attachPiRpcSession({ child, prompt: 'hello', model: null,
    send: (_channel, event) => events.push(event) });
  assert.equal(events[0].label, 'initializing');
  assert.equal(events[0].model, null);
  closeChild(child);
});

test('OD157 · pi RPC abort is idempotent and no-op after stdin closes', () => {
  const child = fakeChild();
  const commands = captureCommands(child);
  const session = attachPiRpcSession({ child, prompt: 'hello', send: () => {} });
  session.abort();
  session.abort();
  child.stdin.end();
  child.stdin.emit('close');
  assert.equal(commands.filter((command) => command.type === 'abort').length, 1);
  closeChild(child);
});

test('OD157 · pi RPC skips unreadable image paths gracefully', () => {
  const child = fakeChild();
  const commands = captureCommands(child);
  attachPiRpcSession({ child, prompt: 'hello', imagePaths: ['/path/that/does/not/exist.png'],
    send: () => {} });
  assert.deepEqual(commands[0], { id: 1, type: 'prompt', message: 'hello' });
  closeChild(child);
});

test('OD157 · pi RPC rejects non-file image paths', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od157-dir-'));
  const child = fakeChild();
  try {
    const commands = captureCommands(child);
    attachPiRpcSession({ child, prompt: 'hello', imagePaths: [root], uploadRoot: root,
      send: () => {} });
    assert.deepEqual(commands[0], { id: 1, type: 'prompt', message: 'hello' });
  } finally {
    closeChild(child);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD157 · pi RPC rejects disallowed image extensions', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od157-ext-'));
  const child = fakeChild();
  try {
    const imagePath = path.join(root, 'document.txt');
    fs.writeFileSync(imagePath, 'not an image');
    const commands = captureCommands(child);
    attachPiRpcSession({ child, prompt: 'hello', imagePaths: [imagePath], uploadRoot: root,
      send: () => {} });
    assert.deepEqual(commands[0], { id: 1, type: 'prompt', message: 'hello' });
  } finally {
    closeChild(child);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD157 · pi RPC rejects symlink escapes outside upload root', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od157-root-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'od157-outside-'));
  const child = fakeChild();
  try {
    const imagePath = path.join(outside, 'secret.png');
    const linkPath = path.join(root, 'escape.png');
    fs.writeFileSync(imagePath, 'secret');
    fs.symlinkSync(imagePath, linkPath);
    const commands = captureCommands(child);
    attachPiRpcSession({ child, prompt: 'hello', imagePaths: [linkPath], uploadRoot: root,
      send: () => {} });
    assert.deepEqual(commands[0], { id: 1, type: 'prompt', message: 'hello' });
  } finally {
    closeChild(child);
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('OD157 · pi RPC permits symlink inside upload root', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od157-inside-'));
  const child = fakeChild();
  try {
    const imagePath = path.join(root, 'original.png');
    const linkPath = path.join(root, 'alias.png');
    fs.writeFileSync(imagePath, 'image');
    fs.symlinkSync(imagePath, linkPath);
    const commands = captureCommands(child);
    attachPiRpcSession({ child, prompt: 'hello', imagePaths: [linkPath], uploadRoot: root,
      send: () => {} });
    assert.equal(commands[0].images.length, 1);
    assert.equal(commands[0].images[0].data, Buffer.from('image').toString('base64'));
  } finally {
    closeChild(child);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD157 · pi RPC emits no agent events after abort', () => {
  const child = fakeChild();
  const events = [];
  const session = attachPiRpcSession({ child, prompt: 'hello', send: (_channel, event) => events.push(event) });
  session.abort();
  const countAfterAbort = events.length;
  child.stdout.write('{"type":"message_update","assistantMessageEvent":'
    + '{"type":"text_delta","delta":"late"}}\n');
  assert.equal(events.length, countAfterAbort);
  closeChild(child);
});

test('OD157 · pi RPC loads parent history before sending prompt', () => {
  const child = fakeChild();
  const commands = captureCommands(child);
  attachPiRpcSession({ child, prompt: 'latest turn', parentSession: '/sessions/parent.jsonl',
    send: () => {} });
  assert.deepEqual(commands[0], {
    id: 1, type: 'switch_session', sessionPath: '/sessions/parent.jsonl',
  });
  child.stdout.write('{"type":"response","id":1,"success":true}\n');
  assert.deepEqual(commands[1], { id: 2, type: 'prompt', message: 'latest turn' });
  closeChild(child);
});

test('OD157 · pi RPC fails when parent session is rejected', () => {
  const child = fakeChild();
  const commands = captureCommands(child);
  const events = [];
  const session = attachPiRpcSession({ child, prompt: 'latest turn', parentSession: '/missing.jsonl',
    send: (_channel, event) => events.push(event) });
  child.stdout.write('{"type":"response","id":1,"success":false,"error":"not found"}\n');
  assert.equal(commands.length, 1);
  assert.equal(session.hasFatalError(), true);
  assert.equal(events.at(-1).message, 'parent session rejected: not found');
  assert.equal(events.at(-1).code, 'PI_PARENT_SESSION_FAILED');
  closeChild(child);
});

test('OD157 · pi RPC does not switch sessions when parent session is omitted', () => {
  const child = fakeChild();
  const commands = captureCommands(child);
  attachPiRpcSession({ child, prompt: 'new conversation', send: () => {} });
  assert.equal(commands.length, 1);
  assert.equal(commands[0].type, 'prompt');
  closeChild(child);
});

test('OD157 · pi RPC cancels resumed prompt when extension cancels history load', () => {
  const child = fakeChild();
  const commands = captureCommands(child);
  const events = [];
  const session = attachPiRpcSession({ child, prompt: 'latest turn', parentSession: '/old.jsonl',
    send: (_channel, event) => events.push(event) });
  child.stdout.write('{"type":"response","id":1,"success":true,"data":{"cancelled":true}}\n');
  assert.equal(commands.length, 1);
  assert.equal(session.hasFatalError(), true);
  assert.equal(events.at(-1).message, 'Parent session loading was canceled by a Pi extension.');
  closeChild(child);
});

test('OD157 · pi RPC captures native session path reported by get_state response', () => {
  const child = fakeChild();
  const commands = captureCommands(child);
  const session = attachPiRpcSession({ child, prompt: 'hello', send: () => {} });
  child.stdout.write('{"type":"response","id":1,"success":true}\n');
  assert.deepEqual(commands[1], { id: 2, type: 'get_state' });
  child.stdout.write('{"type":"response","id":2,"success":true,'
    + '"data":{"sessionFile":"/native/session.jsonl"}}\n');
  child.stdout.write('{"type":"agent_end"}\n');
  assert.equal(session.getLastSessionPath(), '/native/session.jsonl');
  closeChild(child);
});

test('OD157 · pi RPC keeps generation non-blocking when get_state does not answer', () => {
  const child = fakeChild();
  const session = attachPiRpcSession({ child, prompt: 'hello', send: () => {} });
  child.stdout.write('{"type":"response","id":1,"success":true}\n');
  child.stdout.write('{"type":"agent_end"}\n');
  assert.equal(session.completedSuccessfully(), true);
  assert.equal(session.getLastSessionPath(), null);
  closeChild(child);
});

test('OD157 · pi RPC session-file resolver rejects ambiguous changes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od157-sessions-'));
  const child = fakeChild();
  try {
    const sessionDir = path.join(root, '.pi', 'sessions');
    fs.mkdirSync(sessionDir, { recursive: true });
    const session = attachPiRpcSession({ child, cwd: root, prompt: 'hello', send: () => {} });
    fs.writeFileSync(path.join(sessionDir, 'one.jsonl'), '{"session":1}\n');
    fs.writeFileSync(path.join(sessionDir, 'two.jsonl'), '{"session":2}\n');
    child.stdout.write('{"type":"agent_end"}\n');
    assert.equal(session.getLastSessionPath(), null);
  } finally {
    closeChild(child);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD157 · pi RPC extension_error uses fallback for non-string errors', () => {
  const result = map({ type: 'extension_error', error: { reason: 'failure' } });
  assert.equal(result.events[0].message, 'Extension error');
});

test('OD157 · pi RPC extension_error uses fallback when error is absent', () => {
  const result = map({ type: 'extension_error' });
  assert.equal(result.events[0].message, 'Extension error');
});

test('OD157 · pi RPC message_update error uses reason before delta', () => {
  const result = map({ type: 'message_update', assistantMessageEvent: {
    type: 'error', reason: 'cancelled', delta: 'details',
  } });
  assert.equal(result.events[0].message, 'cancelled');
});

test('OD157 · pi RPC message_update error falls back to delta text', () => {
  const result = map({ type: 'message_update', assistantMessageEvent: {
    type: 'error', delta: 'context overflow',
  } });
  assert.equal(result.events[0].message, 'context overflow');
});

test('OD157 · pi RPC message_update error uses fallback without reason or delta', () => {
  const result = map({ type: 'message_update', assistantMessageEvent: { type: 'error' } });
  assert.equal(result.events[0].message, 'Agent error');
});

test('OD157 · pi RPC message_update error remains visible after partial output', () => {
  const events = [];
  const ctx = context();
  mapPiRpcEvent({ type: 'message_update', assistantMessageEvent: {
    type: 'text_delta', delta: 'partial output',
  } }, (_channel, event) => events.push(event), ctx);
  mapPiRpcEvent({ type: 'message_update', assistantMessageEvent: {
    type: 'error', reason: 'model failed',
  } }, (_channel, event) => events.push(event), ctx);
  assert.equal(events.some((event) => event.type === 'text_delta'), true);
  assert.equal(events.some((event) => event.type === 'error' && event.message === 'model failed'), true);
});

test('OD157 · pi RPC auto_retry_end success emits no error', () => {
  const result = map({ type: 'auto_retry_end', success: true, finalError: 'old error' });
  assert.deepEqual(result.events, []);
});

test('OD157 · pi RPC auto_retry_end failure uses fallback without finalError', () => {
  const result = map({ type: 'auto_retry_end', success: false });
  assert.equal(result.events[0].message, 'Auto-retry exhausted');
});

test('OD157 · pi RPC emits usage once when message_end and turn_end both carry usage', () => {
  const events = [];
  const ctx = context();
  mapPiRpcEvent({ type: 'message_end', message: { usage: { input: 10, output: 5 } } },
    (_channel, event) => events.push(event), ctx);
  mapPiRpcEvent({ type: 'turn_end', message: { usage: { input: 10, output: 5 } } },
    (_channel, event) => events.push(event), ctx);
  assert.equal(events.filter((event) => event.type === 'usage').length, 1);
});

test('OD157 · pi RPC response for select without options returns cancelled', () => {
  const writes = [];
  replyExtensionUi({ write: (line) => writes.push(line) }, { id: 9, method: 'input' });
  assert.deepEqual(JSON.parse(writes[0]), {
    type: 'extension_ui_response', id: 9, cancelled: true,
  });
});

test('OD157 · pi RPC extension response supports object option labels', () => {
  const writes = [];
  replyExtensionUi({ write: (line) => writes.push(line) }, {
    id: 10, method: 'select', params: { options: [{ label: 'First', value: 'first' }] },
  });
  assert.deepEqual(JSON.parse(writes[0]), {
    type: 'extension_ui_response', id: 10, value: 'First',
  });
});

test('OD157 · pi RPC independent sessions start command ids at one', () => {
  const first = fakeChild();
  const second = fakeChild();
  const firstCommands = captureCommands(first);
  const secondCommands = captureCommands(second);
  attachPiRpcSession({ child: first, prompt: 'first', send: () => {} });
  attachPiRpcSession({ child: second, prompt: 'second', send: () => {} });
  assert.equal(firstCommands[0].id, 1);
  assert.equal(secondCommands[0].id, 1);
  closeChild(first);
  closeChild(second);
});

test('OD157 · pi RPC records a single new session file after agent_end', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od157-one-session-'));
  const child = fakeChild();
  try {
    const directory = path.join(root, '.pi', 'sessions');
    fs.mkdirSync(directory, { recursive: true });
    const session = attachPiRpcSession({ child, cwd: root, prompt: 'hello', send: () => {} });
    const filePath = path.join(directory, 'new.jsonl');
    fs.writeFileSync(filePath, '{"session":1}\n');
    child.stdout.write('{"type":"agent_end"}\n');
    assert.equal(session.getLastSessionPath(), filePath);
  } finally {
    closeChild(child);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD157 · pi RPC sends increasing ids for prompt and state commands', () => {
  const child = fakeChild();
  const commands = captureCommands(child);
  attachPiRpcSession({ child, prompt: 'hello', send: () => {} });
  child.stdout.write('{"type":"response","id":1,"success":true}\n');
  assert.deepEqual(commands.map((command) => command.id), [1, 2]);
  closeChild(child);
});

test('OD157 · pi RPC event mapper fills missing tool fields with null', () => {
  const result = map({ type: 'tool_execution_start' });
  assert.deepEqual(result.events[0], {
    type: 'tool_use', id: null, name: null, input: null,
  });
});

test('OD157 · pi RPC emits TodoWrite tool events from RPC execution frames', () => {
  const events = [];
  const ctx = context();
  mapPiRpcEvent({ type: 'tool_execution_start', toolCallId: 'pi-call-1',
    toolName: 'TodoWrite', args: { todos: [{ content: 'Run QA', status: 'pending' }] } },
  (_channel, event) => events.push(event), ctx);
  mapPiRpcEvent({ type: 'tool_execution_end', toolCallId: 'pi-call-1', toolName: 'TodoWrite',
    result: { content: [{ type: 'text', text: 'written' }] }, isError: false },
  (_channel, event) => events.push(event), ctx);
  assert.ok(events.some((event) => event.type === 'tool_use' && event.name === 'TodoWrite'));
  assert.ok(events.some((event) => event.type === 'tool_result'
    && event.toolUseId === 'pi-call-1' && event.content === 'written' && !event.isError));
});
