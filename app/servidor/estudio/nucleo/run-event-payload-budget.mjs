// Porta de apps/daemon/src/runtimes/run-event-payload-budget.ts (Open Design @ac476788b, Apache-2.0).
// Recorte: só boundPersistedAgentEvent e o que essas funções usam do mesmo arquivo.
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { createHash } from 'node:crypto';

/** Maximum UTF-8 size of one stored run event's JSON. */
export const RUN_EVENT_JSON_BUDGET_BYTES = 64 * 1024;

/** Size a string payload is shortened to when its event exceeds the budget. */
export const RUN_EVENT_STRING_PAYLOAD_BUDGET_BYTES = 16 * 1024;

/** Floor for the adaptive per-string budget (shapes with many large strings). */
const MIN_STRING_PAYLOAD_BYTES = 256;

/** Largest scalar kept verbatim when an input has to be summarized. */
const SUMMARY_SCALAR_MAX_BYTES = 1024;

/** Values smaller than this are never worth replacing with a marker. */
const OMIT_FIELD_MIN_BYTES = 512;

/** Nesting depth beyond which structured payloads are summarized instead. */
const MAX_WALK_DEPTH = 64;

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:69
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:73
function utf8Bytes(value) {
  return Buffer.byteLength(value, 'utf8');
}

/**
 * True when `json` fits `budget` UTF-8 bytes. A UTF-16 code unit encodes to
 * 1–3 bytes, so the character count brackets the byte count and the exact
 * (linear) byte count is only taken when the bracket is inconclusive.
 */
// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:82
function jsonFitsBudget(json, budget = RUN_EVENT_JSON_BUDGET_BYTES) {
  if (json.length * 3 <= budget) return true;
  if (json.length > budget) return false;
  return utf8Bytes(json) <= budget;
}

/**
 * True when `value`'s JSON is certainly within `limit` bytes, decided without
 * serializing it: every UTF-16 unit of a string or key encodes to at most 6
 * bytes of JSON (``), a scalar to at most 24. Walks iteratively and stops
 * as soon as the bound passes `limit`, so a typical small event costs a few
 * property reads. `false` only means "measure exactly".
 */
// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:95
function jsonCertainlyWithin(value, limit) {
  let total = 0;
  const pending = [value];
  while (pending.length > 0) {
    const next = pending.pop();
    if (typeof next === 'string') {
      total += next.length * 6 + 2;
    } else if (next === null || typeof next !== 'object') {
      total += 24;
    } else if (typeof (next).toJSON === 'function') {
      return false;
    } else if (Array.isArray(next)) {
      total += 2 + next.length;
      for (const entry of next) pending.push(entry);
    } else {
      for (const [key, entry] of Object.entries(next)) {
        total += key.length * 6 + 4;
        pending.push(entry);
      }
      total += 2;
    }
    if (total > limit) return false;
  }
  return true;
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:121
function eventFitsBudget(event) {
  if (jsonCertainlyWithin(event, RUN_EVENT_JSON_BUDGET_BYTES)) return true;
  return jsonFitsBudget(JSON.stringify(event) ?? 'null');
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:126
function payloadDigest(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 12);
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:130
function truncationMarker(originalBytes, omittedBytes, digest) {
  return `\n…[open-design: truncated ${omittedBytes} of ${originalBytes} bytes, sha256 ${digest}]…\n`;
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:134
function omittedFieldMarker(value) {
  return `[open-design: omitted ${utf8Bytes(value)} bytes of full content, sha256 ${payloadDigest(value)}]`;
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:138
function isUtf8Continuation(byte) {
  return byte !== undefined && (byte & 0xc0) === 0x80;
}

/**
 * `value` cut to at most `budgetBytes` UTF-8 bytes: its head, an explicit
 * marker (bytes omitted, original size, a digest of the original), its tail.
 * Cuts land on code-point boundaries. The digest makes two different originals
 * that share a head and tail shorten to different strings, so downstream
 * adjacent-duplicate folding can never merge them.
 */
// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:149
export function truncateTextToUtf8Budget(value, budgetBytes) {
  const originalBytes = utf8Bytes(value);
  if (originalBytes <= budgetBytes) return value;
  const digest = payloadDigest(value);
  const reserve = utf8Bytes(truncationMarker(originalBytes, originalBytes, digest));
  const keep = Math.max(0, budgetBytes - reserve);
  const buffer = Buffer.from(value, 'utf8');
  let headEnd = Math.ceil(keep / 2);
  while (headEnd > 0 && isUtf8Continuation(buffer[headEnd])) headEnd -= 1;
  let tailStart = buffer.length - (keep - Math.ceil(keep / 2));
  while (tailStart < buffer.length && isUtf8Continuation(buffer[tailStart])) tailStart += 1;
  if (tailStart < headEnd) tailStart = headEnd;
  return (
    buffer.toString('utf8', 0, headEnd)
    + truncationMarker(originalBytes, tailStart - headEnd, digest)
    + buffer.toString('utf8', tailStart)
  );
}

/**
 * Every string inside `value` longer than `leafBudget` bytes, shortened. The
 * structure — and every untouched branch, by reference — is preserved, so the
 * result stays valid JSON of the same shape.
 */
// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:173
function capStringLeaves(value, leafBudget, depth = 0) {
  if (typeof value === 'string') {
    if (value.length * 3 <= leafBudget) return value;
    return utf8Bytes(value) > leafBudget ? truncateTextToUtf8Budget(value, leafBudget) : value;
  }
  if (depth >= MAX_WALK_DEPTH) return value;
  if (Array.isArray(value)) {
    let copy = null;
    for (let index = 0; index < value.length; index += 1) {
      const next = capStringLeaves(value[index], leafBudget, depth + 1);
      if (next !== value[index]) {
        copy ??= value.slice();
        copy[index] = next;
      }
    }
    return copy ?? value;
  }
  if (isRecord(value)) {
    let copy = null;
    for (const [key, entry] of Object.entries(value)) {
      const next = capStringLeaves(entry, leafBudget, depth + 1);
      if (next !== entry) {
        copy ??= { ...value };
        copy[key] = next;
      }
    }
    return copy ?? value;
  }
  return value;
}

/** Halving per-string budgets, largest first. */
// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:205
function* stringBudgets() {
  for (
    let budget = RUN_EVENT_STRING_PAYLOAD_BUDGET_BYTES;
    budget >= MIN_STRING_PAYLOAD_BYTES;
    budget = Math.floor(budget / 2)
  ) {
    yield budget;
  }
}

// ---------------------------------------------------------------------------
// raw lines
// ---------------------------------------------------------------------------

/**
 * Fields of a cursor-agent `tool_call` result that hold a full copy of a file:
 * `editToolCall` returns the file before AND after the edit (the ~1.2 MB of
 * the incident), `readToolCall` returns what it read. The diff summary, path,
 * line counts and outcome sit beside them and are what a reader needs, so an
 * oversized line drops these first and only then shortens what is left.
 */
const CURSOR_FULL_CONTENT_FIELDS_ANY_TOOL = ['beforeFullFileContent', 'afterFullFileContent'];
const CURSOR_FULL_CONTENT_FIELDS_BY_TOOL = {
  readToolCall: ['content'],
};

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:231
function omitCursorFullContentFields(line) {
  if (line.type !== 'tool_call' || !isRecord(line.tool_call)) return line;
  let toolCall = null;
  for (const [toolName, call] of Object.entries(line.tool_call)) {
    if (!isRecord(call) || !isRecord(call.result) || !isRecord(call.result.success)) continue;
    const success = call.result.success;
    const fields = [
      ...CURSOR_FULL_CONTENT_FIELDS_ANY_TOOL,
      ...(CURSOR_FULL_CONTENT_FIELDS_BY_TOOL[toolName] ?? []),
    ];
    let nextSuccess = null;
    for (const field of fields) {
      const value = success[field];
      if (typeof value !== 'string' || utf8Bytes(value) < OMIT_FIELD_MIN_BYTES) continue;
      nextSuccess ??= { ...success };
      nextSuccess[field] = omittedFieldMarker(value);
    }
    if (!nextSuccess) continue;
    toolCall ??= { ...line.tool_call };
    toolCall[toolName] = { ...call, result: { ...call.result, success: nextSuccess } };
  }
  return toolCall ? { ...line, tool_call: toolCall } : line;
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:255
function parseJsonLine(line) {
  const first = line.trimStart()[0];
  if (first !== '{' && first !== '[') return undefined;
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:265
function rawEventFits(line, truncated) {
  return eventFitsBudget(truncated ? { kind: 'raw', line, truncated } : { kind: 'raw', line });
}

/**
 * A stdout line no parser recognised, bounded so that the `raw` event carrying
 * it fits the per-event budget. `parsed` is the line's already-parsed JSON when
 * the caller has it (the stream parsers do), so it is not parsed twice.
 *
 * A JSON line stays valid JSON: known full-content fields are replaced by a
 * marker first, then long strings are shortened. Only a line that is not JSON
 * (or whose structure alone is too large) is cut as plain text.
 */
// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:278
export function boundRawAgentLine(
  line,
  parsed,
) {
  if (rawEventFits(line)) return { line };
  const truncated = { originalBytes: utf8Bytes(line) };
  const structured = parsed !== undefined ? parsed : parseJsonLine(line);
  if (isRecord(structured) || Array.isArray(structured)) {
    const slim = isRecord(structured) ? omitCursorFullContentFields(structured) : structured;
    for (const budget of stringBudgets()) {
      const candidate = JSON.stringify(capStringLeaves(slim, budget));
      if (rawEventFits(candidate, truncated)) return { line: candidate, truncated };
    }
  }
  for (const budget of stringBudgets()) {
    const candidate = truncateTextToUtf8Budget(line, budget);
    if (rawEventFits(candidate, truncated) || budget === MIN_STRING_PAYLOAD_BYTES) {
      return { line: candidate, truncated };
    }
  }
  return { line: truncateTextToUtf8Budget(line, MIN_STRING_PAYLOAD_BYTES), truncated };
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:316
function lineCount(value) {
  let count = 1;
  for (let index = value.indexOf('\n'); index !== -1; index = value.indexOf('\n', index + 1)) {
    count += 1;
  }
  return count;
}

/**
 * The `+N −M` a Write/Edit row shows, computed from the ORIGINAL input before
 * its text is shortened, and carried as `od_diff_stat` — the field
 * `diffStat` in `apps/web/src/runtime/chat/format.ts` already prefers (codex
 * patches use it the same way). Mirrors that function's two branches exactly
 * (same tool names, same `split('\n').length` count) so a shortened row shows
 * the same numbers it showed before; tools it never counted get nothing.
 */
// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:332
function withOriginalDiffStat(name, original, shortened) {
  if (!isRecord(original) || !isRecord(shortened) || original.od_diff_stat !== undefined) {
    return shortened;
  }
  const tool = String(name ?? '').toLowerCase();
  if ((tool === 'write' || tool === 'write_file') && typeof original.content === 'string') {
    if (shortened.content === original.content) return shortened;
    return { ...shortened, od_diff_stat: { added: lineCount(original.content), removed: 0 } };
  }
  if (tool === 'edit' && typeof original.old_string === 'string') {
    if (shortened.old_string === original.old_string && shortened.new_string === original.new_string) {
      return shortened;
    }
    const next = typeof original.new_string === 'string' ? original.new_string : '';
    return {
      ...shortened,
      od_diff_stat: { added: lineCount(next), removed: lineCount(original.old_string) },
    };
  }
  return shortened;
}

/**
 * Last resort for a record whose STRUCTURE (not its strings) exceeds the
 * budget: keep, in order, the small scalar fields a reader identifies it by
 * (paths, commands, ids, flags) until half the budget is used.
 */
// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:359
function summarizeRecord(value, keep = {}) {
  const summary = { ...keep };
  let bytes = utf8Bytes(JSON.stringify(summary));
  if (!isRecord(value)) return summary;
  for (const [key, entry] of Object.entries(value)) {
    if (key in summary) continue;
    const small =
      (typeof entry === 'string' && utf8Bytes(entry) <= SUMMARY_SCALAR_MAX_BYTES)
      || typeof entry === 'number'
      || typeof entry === 'boolean'
      || entry === null;
    if (!small) continue;
    const entryBytes = utf8Bytes(JSON.stringify({ [key]: entry }));
    if (bytes + entryBytes > RUN_EVENT_JSON_BUDGET_BYTES / 2) break;
    summary[key] = entry;
    bytes += entryBytes;
  }
  return summary;
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:379
function withTruncation(event, originalBytes) {
  const previous = isRecord(event.truncated) && typeof event.truncated.originalBytes === 'number'
    ? event.truncated.originalBytes
    : 0;
  return { ...event, truncated: { originalBytes: Math.max(previous, originalBytes) } };
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:386
function boundToolUse(event) {
  const input = event.input;
  const inputJson = JSON.stringify(input) ?? 'null';
  const originalBytes = utf8Bytes(inputJson);
  for (const budget of stringBudgets()) {
    const shortened = withOriginalDiffStat(event.name, input, capStringLeaves(input, budget));
    const candidate = withTruncation({ ...event, input: shortened }, originalBytes);
    if (eventFitsBudget(candidate)) return candidate;
  }
  const diffStat = withOriginalDiffStat(event.name, input, {});
  const summary = summarizeRecord(input, {
    ...(isRecord(diffStat) && diffStat.od_diff_stat ? { od_diff_stat: diffStat.od_diff_stat } : {}),
    od_truncated_input: omittedFieldMarker(inputJson),
  });
  return withTruncation({ ...event, input: summary }, originalBytes);
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:403
function boundToolResult(event) {
  const content = typeof event.content === 'string' ? event.content : String(event.content ?? '');
  const originalBytes = utf8Bytes(content);
  let candidate = event;
  for (const budget of stringBudgets()) {
    candidate = withTruncation({ ...event, content: truncateTextToUtf8Budget(content, budget) }, originalBytes);
    if (eventFitsBudget(candidate)) return candidate;
  }
  return candidate;
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:414
function boundRaw(event) {
  const line = typeof event.line === 'string' ? event.line : String(event.line ?? '');
  const bounded = boundRawAgentLine(line);
  const originalBytes = bounded.truncated?.originalBytes ?? utf8Bytes(line);
  return withTruncation({ ...event, line: bounded.line }, originalBytes);
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:421
function boundGeneric(event) {
  const originalBytes = utf8Bytes(JSON.stringify(event));
  for (const budget of stringBudgets()) {
    const shortened = capStringLeaves(event, budget);
    const candidate = withTruncation({ ...shortened, kind: event.kind }, originalBytes);
    if (eventFitsBudget(candidate)) return candidate;
  }
  return withTruncation(summarizeRecord(event, { kind: event.kind }), originalBytes);
}

/**
 * `event` as it may be stored: returned unchanged (same reference) when it
 * fits the per-event budget or is a `text`/`thinking` event; otherwise a copy
 * whose payload is shortened until it fits (see the module comment).
 */
// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:436
export function boundPersistedAgentEvent(event) {
  if (!isRecord(event)) return event;
  if (event.kind === 'text' || event.kind === 'thinking') return event;
  if (eventFitsBudget(event)) return event;
  let bounded;
  try {
    switch (event.kind) {
      case 'raw':
        bounded = boundRaw(event);
        break;
      case 'tool_result':
        bounded = boundToolResult(event);
        break;
      case 'tool_use':
        bounded = boundToolUse(event);
        break;
      default:
        bounded = boundGeneric(event);
    }
  } catch {
    // Pathological input (e.g. nesting deeper than the engine's stack) must
    // still come out bounded rather than stored whole.
    bounded = summarizedEvent(event);
  }
  // The per-kind strategies cover every shape the runtimes produce; this is
  // the guarantee for anything else (an oversized identity field, extra
  // fields on a client-written event).
  return (eventFitsBudget(bounded) ? bounded : summarizedEvent(event));
}

// porta de apps/daemon/src/runtimes/run-event-payload-budget.ts:466
function summarizedEvent(event) {
  let originalBytes = 0;
  try {
    originalBytes = utf8Bytes(JSON.stringify(event) ?? '');
  } catch {
    originalBytes = 0;
  }
  return withTruncation(summarizeRecord(event, { kind: event.kind }), originalBytes);
}
