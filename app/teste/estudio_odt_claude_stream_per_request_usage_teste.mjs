// Porta de apps/daemon/tests/runtimes/claude-stream-per-request-usage.test.ts (Open Design @ac476788b, Apache-2.0).
// Evidência de fidelidade de createClaudeStreamHandler (runtimes/protocolos/claude-stream.mjs).
// Mesmos casos, entradas e expectativas; só muda import e o runner (vitest -> node:test via od_vitest_compat).
import { describe, expect, it } from './fixtures/od_vitest_compat.mjs';
import { createClaudeStreamHandler } from '../servidor/estudio/runtimes/protocolos/claude-stream.mjs';
import { renderAsClaude } from './fixtures/od_format_claude.mjs';

function collect() {
  const events = [];
  return { events, sink: (ev) => events.push(ev) };
}

function feed(handler, objs) {
  for (const obj of objs) handler.feed(JSON.stringify(obj) + '\n');
}

function requestUsages(events) {
  return events.filter((e) => e.type === 'request_usage');
}

// Casos cujo sujeito não é o handler: exercitam run-analytics-observability.ts (scanner/ledger
// por request) e chat-run-messages.ts:524 (daemonAgentPayloadToPersistedAgentEvent), que não têm
// porta na Koema e não pertencem a esta linha. Não são contados como passou.
const FORA_DO_SUJEITO = 'motivo: sujeito é run-analytics-observability.ts / chat-run-messages.ts, sem porta na Koema;'
  + ' fora do escopo do handler claude-stream';

describe('claude-stream per-request usage capture', () => {
  // porta de apps/daemon/tests/runtimes/claude-stream-per-request-usage.test.ts:55
  it('emits one request_usage per assistant message keyed by message.id', () => {
    const { events, sink } = collect();
    const handler = createClaudeStreamHandler(sink);

    feed(handler, [
      {
        type: 'assistant',
        message: {
          id: 'msg_req_1',
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tu_1', name: 'Read', input: {} }],
          stop_reason: 'tool_use',
          usage: {
            input_tokens: 100,
            output_tokens: 20,
            cache_creation_input_tokens: 5,
            cache_read_input_tokens: 7,
          },
        },
      },
      {
        type: 'assistant',
        message: {
          id: 'msg_req_2',
          role: 'assistant',
          content: [{ type: 'text', text: 'done' }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 50, output_tokens: 10 },
        },
      },
    ]);

    const usages = requestUsages(events);
    expect(usages).toHaveLength(2);
    expect(usages[0]).toMatchObject({
      type: 'request_usage',
      requestId: 'msg_req_1',
      usage: {
        input_tokens: 100,
        output_tokens: 20,
        cache_creation_input_tokens: 5,
        cache_read_input_tokens: 7,
      },
    });
    expect(usages[1]).toMatchObject({
      type: 'request_usage',
      requestId: 'msg_req_2',
      usage: { input_tokens: 50, output_tokens: 10 },
    });
  });

  // porta de apps/daemon/tests/runtimes/claude-stream-per-request-usage.test.ts:106
  it('does not emit request_usage when message.usage is absent', () => {
    const { events, sink } = collect();
    const handler = createClaudeStreamHandler(sink);
    feed(handler, [
      {
        type: 'assistant',
        message: {
          id: 'msg_no_usage',
          role: 'assistant',
          content: [{ type: 'text', text: 'hi' }],
          stop_reason: 'end_turn',
        },
      },
    ]);
    expect(requestUsages(events)).toHaveLength(0);
  });

  // porta de apps/daemon/tests/runtimes/claude-stream-per-request-usage.test.ts:123
  it('reconciles per-request token sum against the run-level result.usage', () => {
    const { events, sink } = collect();
    const handler = createClaudeStreamHandler(sink);

    feed(handler, [
      {
        type: 'assistant',
        message: {
          id: 'msg_a',
          content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }],
          stop_reason: 'tool_use',
          usage: { input_tokens: 30, output_tokens: 4, cache_read_input_tokens: 1 },
        },
      },
      {
        type: 'assistant',
        message: {
          id: 'msg_b',
          content: [{ type: 'text', text: 'ok' }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 12, output_tokens: 6, cache_read_input_tokens: 2 },
        },
      },
      {
        type: 'result',
        subtype: 'success',
        usage: {
          input_tokens: 42,
          output_tokens: 10,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 3,
        },
      },
    ]);

    const usages = requestUsages(events);
    const sum = (k) =>
      usages.reduce((acc, e) => acc + (e.usage[k] ?? 0), 0);

    const runLevel = events.find((e) => e.type === 'usage').usage;
    expect(sum('input_tokens')).toBe(runLevel.input_tokens);
    expect(sum('output_tokens')).toBe(runLevel.output_tokens);
    expect(sum('cache_read_input_tokens')).toBe(runLevel.cache_read_input_tokens);
  });

  // porta de apps/daemon/tests/runtimes/claude-stream-per-request-usage.test.ts:168
  it('reconciles per-request usage end-to-end through the replay mock', async () => {
    const out = [];
    await renderAsClaude(
      [
        { type: 'meta', model: 'claude', total_tokens: 100, duration_ms: 0 },
        { type: 'tool_call', obs_id: 'o1', name: 'Read', input: {} },
        { type: 'tool_result', obs_id: 'o1', output: 'x', status: 'ok' },
        { type: 'tool_call', obs_id: 'o2', name: 'Write', input: {} },
        { type: 'tool_result', obs_id: 'o2', output: 'y', status: 'ok' },
        { type: 'report', content: 'all done' },
      ],
      { emit: (s) => out.push(s), noDelay: true, sessionId: 'sess' },
    );

    const { events, sink } = collect();
    const handler = createClaudeStreamHandler(sink);
    handler.feed(out.join(''));

    const usages = requestUsages(events);
    // 2 tool_call messages + 1 report message = 3 assistant messages.
    expect(usages).toHaveLength(3);
    for (const u of usages) {
      expect(typeof u.requestId).toBe('string');
      expect(u.requestId.startsWith('msg_')).toBe(true);
    }

    const sum = (k) =>
      usages.reduce((acc, e) => acc + (e.usage[k] ?? 0), 0);
    const runLevel = events.find((e) => e.type === 'usage').usage;
    expect(sum('input_tokens')).toBe(runLevel.input_tokens);
    expect(sum('output_tokens')).toBe(runLevel.output_tokens);
    expect(sum('output_tokens')).toBe(100);
    expect(sum('cache_read_input_tokens')).toBe(runLevel.cache_read_input_tokens);
  });

  // porta de apps/daemon/tests/runtimes/claude-stream-per-request-usage.test.ts:203
  it.skip(`rolls per-request records into run telemetry keyed by request_id, reconciling with result.usage — ${FORA_DO_SUJEITO}`);
  // porta de apps/daemon/tests/runtimes/claude-stream-per-request-usage.test.ts:243
  it.skip(`flags non-reconciling per-request sums — ${FORA_DO_SUJEITO}`);
  // porta de apps/daemon/tests/runtimes/claude-stream-per-request-usage.test.ts:252
  it.skip(`does NOT certify reconciliation when only cache tokens drift — ${FORA_DO_SUJEITO}`);
  // porta de apps/daemon/tests/runtimes/claude-stream-per-request-usage.test.ts:292
  it.skip(`persists request_usage into durable PersistedAgentEvent through daemonAgentPayloadToPersistedAgentEvent — ${FORA_DO_SUJEITO}`);
  // porta de apps/daemon/tests/runtimes/claude-stream-per-request-usage.test.ts:314
  it.skip(`preserves early per-request usage and reconciles aggregate when run.events is truncated past 2,000 events — ${FORA_DO_SUJEITO}`);
});
