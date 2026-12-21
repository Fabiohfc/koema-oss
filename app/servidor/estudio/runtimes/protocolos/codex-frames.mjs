// Porta do ramo codex de apps/daemon/src/runtimes/json-event-stream.ts (createCodexFrameHandler).
//
// O normalizador do app-server traduz cada notificação JSON-RPC para o formato de frame do
// `codex exec --json` e passa por este ramo, para que as duas transportes compartilhem UM
// mapeamento item -> tool_use/tool_result/thinking (regra "one mapping, not two" do OD).
// Só o ramo codex foi portado; os ramos opencode/gemini/cursor/kimi/antigravity não pertencem à OD159.

// porta de apps/daemon/src/runtimes/json-event-stream.ts:48
function isRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:52
function safeParseJson(value) {
  if (value == null) return null;
  if (typeof value === 'object') return value;
  if (typeof value !== 'string') return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:63
function stringifyContent(value) {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:73
function parseJsonObjectsFromContent(value) {
  const trimmed = value.trim();
  if (!trimmed) return [];
  const direct = safeParseJson(trimmed);
  if (isRecord(direct)) return [direct];
  const objects = [];
  for (const line of trimmed.split(/\r?\n/u)) {
    const parsedLine = safeParseJson(line.trim());
    if (isRecord(parsedLine)) objects.push(parsedLine);
  }
  return objects;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:86
function extractConnectorApiError(value) {
  if (isRecord(value.error)) {
    if (typeof value.error.code === 'string') return value.error;
    if (isRecord(value.error.data) && isRecord(value.error.data.error)) {
      const wrappedError = value.error.data.error;
      if (typeof wrappedError.code === 'string') return wrappedError;
    }
  }
  return null;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:97
function connectorToolSelectionErrorMessage(content) {
  if (!content.includes('CONNECTOR_TOOL_NOT_FOUND')) return null;
  let error = null;
  for (const parsed of parseJsonObjectsFromContent(content)) {
    const parsedError = extractConnectorApiError(parsed);
    if (parsedError?.code === 'CONNECTOR_TOOL_NOT_FOUND') {
      error = parsedError;
      break;
    }
  }
  if (!error) return null;
  const details = isRecord(error.details) ? error.details : {};
  const connectorId = typeof details.connectorId === 'string' && details.connectorId
    ? details.connectorId
    : undefined;
  const toolName = typeof details.toolName === 'string' && details.toolName
    ? details.toolName
    : 'the requested connector tool';
  const target = connectorId
    ? `Connector tool ${toolName} is not allowed for connector ${connectorId}.`
    : `Connector tool ${toolName} is not allowed.`;
  return `${target} Re-list the connector catalog and choose one of the currently allowed read-only tools.`;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:121
function extractErrorMessage(value, fallback) {
  if (typeof value === 'string') {
    const parsed = safeParseJson(value);
    if (parsed && typeof parsed === 'object') {
      return extractErrorMessage(parsed, value);
    }
    return value;
  }
  if (isRecord(value)) {
    if (typeof value.detail === 'string' && value.detail) return value.detail;
    if (typeof value.message === 'string' && value.message) {
      return extractErrorMessage(value.message, value.message);
    }
    if (typeof value.error === 'string' && value.error) return value.error;
    if (value.error && typeof value.error === 'object') {
      return extractErrorMessage(value.error, fallback);
    }
    if (value.data && typeof value.data === 'object') {
      const dataMessage = extractErrorMessage(value.data, '');
      if (dataMessage) return dataMessage;
    }
    if (typeof value.name === 'string' && value.name) return value.name;
  }
  return fallback;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:147
function recoverableCodexReconnectProgress(message) {
  if (
    !message.includes('timeout waiting for child process to exit')
    && !message.includes('stream disconnected before completion')
  ) {
    return null;
  }
  const match = /^Reconnecting\.\.\.\s+(\d+)\/(\d+)\b/u.exec(message);
  if (!match) return null;
  const attempt = Number(match[1]);
  const max = Number(match[2]);
  if (!Number.isFinite(attempt) || attempt <= 0 || !Number.isFinite(max) || max <= 0) {
    return null;
  }
  return { attempt, max };
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:587
function normalizeTodoStatus(value) {
  const status = typeof value === 'string'
    ? value.trim().toLowerCase().replace(/[-\s]+/g, '_')
    : '';
  if (status === 'completed' || status === 'complete' || status === 'done' || status.startsWith('completed')) {
    return 'completed';
  }
  if (status === 'in_progress' || status === 'doing' || status === 'active' || status.startsWith('in_progress')) {
    return 'in_progress';
  }
  if (
    status === 'stopped'
    || status === 'failed'
    || status === 'blocked'
    || status === 'canceled'
    || status === 'cancelled'
    || status.startsWith('stopped')
    || status.startsWith('failed')
    || status.startsWith('blocked')
    || status.startsWith('canceled')
    || status.startsWith('cancelled')
  ) {
    return 'stopped';
  }
  return 'pending';
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:614
function todoWriteInputFromItems(items) {
  if (!Array.isArray(items)) return null;
  const todos = items
    .map((raw) => {
      if (!isRecord(raw)) return null;
      const content = typeof raw.content === 'string'
        ? raw.content
        : typeof raw.label === 'string'
          ? raw.label
          : typeof raw.description === 'string'
            ? raw.description
            : typeof raw.text === 'string'
              ? raw.text
              : '';
      if (!content) return null;
      return {
        content,
        status: raw.completed === true
          ? 'completed'
          : normalizeTodoStatus(raw.status),
      };
    })
    .filter((todo) => todo !== null);
  return todos.length > 0 ? { todos } : null;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:719
function codexTodoListInput(item) {
  if (item.type !== 'todo_list' || !Array.isArray(item.items)) return null;
  return todoWriteInputFromItems(item.items);
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:724
function emitCodexTodoList(item, onEvent) {
  if (typeof item.id !== 'string') return false;
  const input = codexTodoListInput(item);
  if (!input) return false;
  onEvent({
    type: 'tool_use',
    id: item.id,
    name: 'TodoWrite',
    input,
  });
  return true;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:844
// Codex reenvia o resumo acumulado a cada evento do mesmo item: só o sufixo inédito sai;
// itens distintos são separados por linha em branco.
function emitCodexReasoningItem(obj, onEvent, state) {
  if (
    obj.type !== 'item.started'
    && obj.type !== 'item.updated'
    && obj.type !== 'item.completed'
  ) {
    return false;
  }
  if (!isRecord(obj.item) || obj.item.type !== 'reasoning') return false;
  const key = typeof obj.item.id === 'string' ? obj.item.id : '';
  const text = typeof obj.item.text === 'string' ? obj.item.text : '';
  const emitted = state.codexReasoningEmittedByItem.get(key) ?? 0;
  if (text.length > emitted) {
    const suffix = text.slice(emitted);
    const delta = emitted === 0 && state.codexReasoningEmittedAny ? `\n\n${suffix}` : suffix;
    onEvent({ type: 'thinking_delta', delta });
    state.codexReasoningEmittedByItem.set(key, text.length);
    state.codexReasoningEmittedAny = true;
  }
  return true;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:922
// Só add/update viram linha; delete fica `raw` de propósito (não há verbo honesto para ele).
const CODEX_FILE_CHANGE_TOOL_BY_KIND = {
  add: 'Write',
  update: 'Edit',
};

// porta de apps/daemon/src/runtimes/json-event-stream.ts:968
// Mesma conta do diffStat do Claude: add = linhas do conteúdo; update = linhas +/- do diff unificado.
function codexChangeDiffStat(kind, diff) {
  if (typeof diff !== 'string' || diff.length === 0) return null;
  if (kind === 'add') return { added: diff.split('\n').length, removed: 0 };
  if (kind !== 'update') return null;
  let added = 0;
  let removed = 0;
  for (const line of diff.split('\n')) {
    // `+++`/`---` são cabeçalhos de arquivo, não conteúdo.
    if (line.startsWith('+') && !line.startsWith('+++')) added += 1;
    else if (line.startsWith('-') && !line.startsWith('---')) removed += 1;
  }
  return added === 0 && removed === 0 ? null : { added, removed };
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:996
// Null quando qualquer mudança é irreconhecível: o item inteiro fica `raw` em vez de meio emitido.
function codexFileChanges(item) {
  if (item.type !== 'file_change') return null;
  const itemId = typeof item.id === 'string' ? item.id : '';
  if (!itemId) return null;
  if (!Array.isArray(item.changes) || item.changes.length === 0) return null;
  const changes = item.changes;
  const out = [];
  for (let index = 0; index < changes.length; index += 1) {
    const change = changes[index];
    if (!isRecord(change)) return null;
    const filePath = typeof change.path === 'string' ? change.path : '';
    const kind = typeof change.kind === 'string' ? change.kind : '';
    const name = kind ? CODEX_FILE_CHANGE_TOOL_BY_KIND[kind] : undefined;
    if (!filePath || !name) return null;
    out.push({
      id: `${itemId}#${index}`,
      name,
      path: filePath,
      stat: codexChangeDiffStat(kind, change.diff),
    });
  }
  return out;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:1029
function emitCodexFileChangeToolUses(changes, onEvent, state) {
  for (const change of changes) {
    if (state.codexToolUses.has(change.id)) continue;
    state.codexToolUses.add(change.id);
    onEvent({
      type: 'tool_use',
      id: change.id,
      name: change.name,
      // Ausente (não null) sem patch: input idêntico ao do `exec --json`.
      input: change.stat
        ? { file_path: change.path, od_diff_stat: change.stat }
        : { file_path: change.path },
    });
  }
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:1074
function codexMcpToolName(item) {
  if (item.type !== 'mcp_tool_call') return null;
  const server = typeof item.server === 'string' ? item.server : '';
  const tool = typeof item.tool === 'string' ? item.tool : '';
  if (!server || !tool) return null;
  return `mcp__${server}__${tool}`;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:1092
function emitCodexMcpToolUse(item, id, name, onEvent, state) {
  if (state.codexToolUses.has(id)) return;
  state.codexToolUses.add(id);
  onEvent({
    type: 'tool_use',
    id,
    name,
    input: isRecord(item.arguments) ? item.arguments : {},
  });
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:1120
function codexMcpToolResult(item) {
  const error = isRecord(item.error) ? item.error : null;
  const isError = item.status === 'failed' || error !== null;
  const message = error && typeof error.message === 'string' ? error.message : '';
  return { content: message || stringifyContent(item.result ?? ''), isError };
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:1153
// Só `action.type === 'search'` é reconhecida; o resto fica `raw`.
function codexWebSearchQuery(item) {
  if (item.type !== 'web_search') return null;
  const action = isRecord(item.action) ? item.action : null;
  if (!action || action.type !== 'search') return null;
  const query = typeof item.query === 'string' ? item.query : '';
  return query.length > 0 ? query : null;
}

function clearMessageBoundary(state) {
  state.codexPreviousEventWasAgentMessage = false;
  state.codexLastAgentMessageEndedWithNewline = false;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:1161
export function handleCodexEvent(obj, onEvent, state) {
  if (!isRecord(obj)) return false;

  if (obj.type === 'error') {
    const message = extractErrorMessage(obj.message ?? obj.error, 'Codex error');
    // O loop de reconexão do codex vira status efêmero, nunca texto no histórico.
    const reconnect = recoverableCodexReconnectProgress(message);
    if (reconnect) {
      onEvent({
        type: 'status',
        label: 'agent_reconnecting',
        detail: `${reconnect.attempt}/${reconnect.max}`,
      });
      return true;
    }
    if (!state.codexErrorEmitted) {
      state.codexErrorEmitted = true;
      onEvent({ type: 'error', message });
    }
    return true;
  }

  if (obj.type === 'turn.failed') {
    if (!state.codexErrorEmitted) {
      state.codexErrorEmitted = true;
      onEvent({
        type: 'error',
        message: extractErrorMessage(obj.error ?? obj.message, 'Codex turn failed'),
      });
    }
    return true;
  }

  if (obj.type === 'thread.started') {
    // `thread_id` é o handle de sessão do codex, publicado no canal `sessionId` (retomada + rollout).
    const threadId = typeof obj.thread_id === 'string' && obj.thread_id.length > 0
      ? obj.thread_id
      : null;
    onEvent({ type: 'status', label: 'initializing', sessionId: threadId });
    return true;
  }

  if (obj.type === 'turn.started') {
    clearMessageBoundary(state);
    onEvent({ type: 'status', label: 'thinking' });
    return true;
  }

  if (emitCodexReasoningItem(obj, onEvent, state)) return true;

  if (obj.type === 'item.started' && isRecord(obj.item)) {
    const item = obj.item;
    if (emitCodexTodoList(item, onEvent)) {
      clearMessageBoundary(state);
      return true;
    }
    if (item.type === 'command_execution' && typeof item.id === 'string') {
      clearMessageBoundary(state);
      if (!state.codexToolUses.has(item.id)) {
        state.codexToolUses.add(item.id);
        onEvent({
          type: 'tool_use',
          id: item.id,
          name: 'Bash',
          input: {
            command: typeof item.command === 'string' ? item.command : '',
          },
        });
      }
      return true;
    }
    const startedFileChanges = codexFileChanges(item);
    if (startedFileChanges) {
      clearMessageBoundary(state);
      emitCodexFileChangeToolUses(startedFileChanges, onEvent, state);
      return true;
    }
    const startedMcpToolName = codexMcpToolName(item);
    if (startedMcpToolName && typeof item.id === 'string' && item.id) {
      clearMessageBoundary(state);
      emitCodexMcpToolUse(item, item.id, startedMcpToolName, onEvent, state);
      return true;
    }
    if (item.type === 'web_search') {
      // O frame inicial não tem termo, mas a linha precisa aparecer (e começar o relógio) quando a
      // chamada é feita; o cliente aposenta este `tool_in_flight` no `tool_use` de mesmo id.
      if (typeof item.id === 'string' && item.id) {
        clearMessageBoundary(state);
        onEvent({ type: 'tool_in_flight', id: item.id, name: 'web_search', input: {} });
      }
      return true;
    }
  }

  if (obj.type === 'item.updated' && isRecord(obj.item)) {
    const item = obj.item;
    if (emitCodexTodoList(item, onEvent)) {
      clearMessageBoundary(state);
      return true;
    }
  }

  if (obj.type === 'item.completed' && isRecord(obj.item)) {
    const item = obj.item;
    if (emitCodexTodoList(item, onEvent)) {
      clearMessageBoundary(state);
      return true;
    }
    // Avisos não fatais do codex chegam como ITEM `error`; viram pílula de aviso.
    if (item.type === 'error' && typeof item.message === 'string' && item.message.length > 0) {
      onEvent({ type: 'status', label: 'warning', detail: item.message });
      return true;
    }
    if (item.type === 'command_execution' && typeof item.id === 'string') {
      clearMessageBoundary(state);
      if (!state.codexToolUses.has(item.id)) {
        state.codexToolUses.add(item.id);
        onEvent({
          type: 'tool_use',
          id: item.id,
          name: 'Bash',
          input: {
            command: typeof item.command === 'string' ? item.command : '',
          },
        });
      }
      const content = stringifyContent(item.aggregated_output ?? '');
      onEvent({
        type: 'tool_result',
        toolUseId: item.id,
        content,
        isError: typeof item.exit_code === 'number' ? item.exit_code !== 0 : item.status === 'failed',
      });
      const connectorToolError = connectorToolSelectionErrorMessage(content);
      if (connectorToolError && !state.codexErrorEmitted) {
        state.codexErrorEmitted = true;
        onEvent({ type: 'error', message: connectorToolError });
      }
      return true;
    }
    const completedFileChanges = codexFileChanges(item);
    if (completedFileChanges) {
      clearMessageBoundary(state);
      emitCodexFileChangeToolUses(completedFileChanges, onEvent, state);
      // Resultado sem conteúdo de propósito: o patch vira `+N −M` na linha, não saída de terminal.
      const isError = item.status === 'failed';
      for (const change of completedFileChanges) {
        onEvent({ type: 'tool_result', toolUseId: change.id, content: '', isError });
      }
      return true;
    }
    const completedMcpToolName = codexMcpToolName(item);
    if (completedMcpToolName && typeof item.id === 'string' && item.id) {
      clearMessageBoundary(state);
      emitCodexMcpToolUse(item, item.id, completedMcpToolName, onEvent, state);
      const { content, isError } = codexMcpToolResult(item);
      onEvent({ type: 'tool_result', toolUseId: item.id, content, isError });
      return true;
    }
    const completedSearchQuery = codexWebSearchQuery(item);
    if (completedSearchQuery && typeof item.id === 'string' && item.id) {
      clearMessageBoundary(state);
      if (!state.codexToolUses.has(item.id)) {
        state.codexToolUses.add(item.id);
        onEvent({
          type: 'tool_use',
          id: item.id,
          name: 'web_search',
          input: { query: completedSearchQuery },
        });
      }
      // Sem contagem de resultados: o OD não mede `results` neste wire, então não inventa "N 处".
      onEvent({ type: 'tool_result', toolUseId: item.id, content: '', isError: false });
      return true;
    }
  }

  if (
    obj.type === 'item.completed'
    && isRecord(obj.item)
    && obj.item.type === 'agent_message'
    && typeof obj.item.text === 'string'
    && obj.item.text.length > 0
  ) {
    const text = obj.item.text;
    const needsBoundary = state.codexPreviousEventWasAgentMessage
      && !state.codexLastAgentMessageEndedWithNewline
      && !text.startsWith('\n');
    const delta = needsBoundary ? `\n${text}` : text;
    onEvent({ type: 'text_delta', delta });
    state.codexPreviousEventWasAgentMessage = true;
    state.codexLastAgentMessageEndedWithNewline = text.endsWith('\n');
    return true;
  }

  if (obj.type === 'turn.completed' && isRecord(obj.usage)) {
    const usage = {};
    if (typeof obj.usage.input_tokens === 'number') usage.input_tokens = obj.usage.input_tokens;
    if (typeof obj.usage.output_tokens === 'number') usage.output_tokens = obj.usage.output_tokens;
    if (typeof obj.usage.reasoning_output_tokens === 'number') {
      usage.thought_tokens = obj.usage.reasoning_output_tokens;
    }
    if (typeof obj.usage.cached_input_tokens === 'number') {
      usage.cached_read_tokens = obj.usage.cached_input_tokens;
    }
    onEvent({ type: 'usage', usage });
    return true;
  }

  return false;
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:1443 (só os campos do ramo codex)
export function createCodexParserState() {
  return {
    codexToolUses: new Set(),
    codexErrorEmitted: false,
    codexPreviousEventWasAgentMessage: false,
    codexLastAgentMessageEndedWithNewline: false,
    codexReasoningEmittedByItem: new Map(),
    codexReasoningEmittedAny: false,
  };
}

// porta de apps/daemon/src/runtimes/json-event-stream.ts:1476
export function createCodexFrameHandler(onEvent) {
  const state = createCodexParserState();
  return {
    /** Verdadeiro quando o ramo codex consumiu o frame. */
    handleFrame(frame) {
      return handleCodexEvent(frame, onEvent, state);
    },
  };
}
