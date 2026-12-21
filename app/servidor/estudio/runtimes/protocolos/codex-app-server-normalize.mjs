// Porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:1
//
// Traduz as notificações JSON-RPC do `codex app-server` para o fluxo de eventos de agente.
// Regra do OD: "one mapping, not two". Tudo o que o daemon já sabe renderizar de um turno codex
// (comando, arquivo, MCP, busca, todo, aviso, erro fatal) volta ao formato de frame do
// `exec --json` e passa pelo ramo codex (`codex-frames.mjs`). Ficam aqui só o que esse formato
// não tem: deltas de texto e de reasoning, uso de tokens, saída ao vivo de comando e alvos de patch.
// Método, tipo de item ou campo desconhecido é ignorado (e contado), nunca derruba a corrida.
import { resolve } from 'node:path';
import { createCodexFrameHandler } from './codex-frames.mjs';
import { createCodexTurnUsage } from './codex-turn-usage.mjs';

// porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:45
function isRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

// porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:49
function str(value) {
  return typeof value === 'string' ? value : '';
}

// porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:53
function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:74
// app-server manda o tipo do patch como objeto (`{"type":"update"}`); `exec --json` usa a string.
function execPatchKind(kind) {
  if (typeof kind === 'string') return kind;
  return isRecord(kind) ? str(kind.type) : '';
}

// porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:95
// Limites copiados da ponte ACP (ACP_IN_FLIGHT_TOOL_OUTPUT_LIMIT / _MIN_INTERVAL_MS).
const COMMAND_OUTPUT_LIMIT = 2_000;
const COMMAND_OUTPUT_MIN_INTERVAL_MS = 250;

// porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:99
/** Tipos de item cujo ramo `exec --json` encerra uma sequência de mensagens do assistente. */
const BOUNDARY_CLEARING_ITEM_TYPES = new Set([
  'command_execution',
  'file_change',
  'mcp_tool_call',
  'web_search',
  'todo_list',
]);

// porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:114
// agentMessage e reasoning devolvem null de propósito: o texto deles é dirigido por deltas.
function toExecItem(item) {
  const id = str(item.id);
  switch (item.type) {
    case 'commandExecution':
      if (!id) return null;
      return {
        id,
        type: 'command_execution',
        command: str(item.command),
        aggregated_output: str(item.aggregatedOutput),
        exit_code: num(item.exitCode) ?? null,
        status: str(item.status),
      };
    case 'fileChange': {
      if (!id || !Array.isArray(item.changes)) return null;
      return {
        id,
        type: 'file_change',
        changes: item.changes.map((change) =>
          isRecord(change)
            ? {
                path: str(change.path),
                kind: execPatchKind(change.kind),
                // `diff` só existe no app-server; repassado só quando presente (vira `+N −M`).
                ...(typeof change.diff === 'string' && change.diff.length > 0
                  ? { diff: change.diff }
                  : {}),
              }
            : {},
        ),
        status: str(item.status),
      };
    }
    case 'mcpToolCall':
      if (!id) return null;
      return {
        id,
        type: 'mcp_tool_call',
        server: str(item.server),
        tool: str(item.tool),
        arguments: isRecord(item.arguments) ? item.arguments : {},
        result: item.result ?? null,
        error: isRecord(item.error) ? item.error : null,
        status: str(item.status),
      };
    case 'webSearch':
      if (!id) return null;
      return {
        id,
        type: 'web_search',
        query: str(item.query),
        action: isRecord(item.action) ? item.action : null,
      };
    default:
      return null;
  }
}

// porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:186
// `now` injetável só para o limitador de publicação; `cwd` resolve caminhos de patch.
export function createCodexAppServerNormalizer(onEvent, now = Date.now, cwd) {
  const evaluationUsage = createCodexTurnUsage();
  let emittedCount = 0;
  const emit = (event) => {
    emittedCount += 1;
    onEvent(event);
  };
  const codex = createCodexFrameHandler(emit);

  let unknownNotifications = 0;
  let unknownItems = 0;
  let planFrameSeq = 0;
  let warningSeq = 0;
  // Marca d'água do contador de thinking tokens ao vivo; ver emitThinkingTokens.
  let highestReasoningTokens = 0;

  // Continuidade das mensagens do assistente, igual à regra do `exec --json`: duas mensagens
  // seguidas são separadas por "\n", mas uma chamada de ferramenta entre elas encerra a sequência.
  const messageEmittedChars = new Map();
  let previousEventWasMessage = false;
  let lastMessageEndedWithNewline = false;

  // Resumo de reasoning acumulado por item, indexado pela parte do resumo.
  const reasoningParts = new Map();
  // Modelos locais podem pôr o reasoning em `content`; fica sob um id derivado para não truncar o outro.
  const reasoningContentParts = new Map();

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:229
  /** Encaminha um frame `exec --json` sintetizado; diz se algo foi emitido. */
  function routeFrame(frame) {
    const before = emittedCount;
    const consumed = codex.handleFrame(frame);
    return consumed && emittedCount > before;
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:248
  // Comandos com item/started recebido e item/completed pendente.
  const runningCommands = new Map();

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:252
  // Id por caminho mantém cada prévia de patch pareada com a linha final mesmo se a ordem mudar.
  const patchFiles = new Map();
  const completedPatches = new Set();
  let patchTurnEnded = false;

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:256
  function patchFileItemId(itemId, path) {
    return `${itemId}#${JSON.stringify(cwd ? resolve(cwd, path) : path)}`;
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:260
  function handlePatchUpdated(params) {
    const itemId = str(params.itemId);
    if (!itemId || patchTurnEnded || completedPatches.has(itemId) || !Array.isArray(params.changes)) return;
    for (const change of params.changes) {
      if (!isRecord(change)) continue;
      const rawPath = str(change.path);
      const path = rawPath && cwd ? resolve(cwd, rawPath) : rawPath;
      const kind = execPatchKind(change.kind);
      if (!path || (kind !== 'add' && kind !== 'update')) continue;
      const paths = patchFiles.get(itemId) ?? new Set();
      if (paths.has(path)) continue;
      paths.add(path);
      patchFiles.set(itemId, paths);
      // Um evento pequeno por arquivo, independente do tamanho do patch.
      emit({
        type: 'tool_in_flight',
        id: `${patchFileItemId(itemId, path)}#0`,
        name: kind === 'add' ? 'Write' : 'Edit',
        input: { file_path: path },
        startedAt: now(),
      });
      previousEventWasMessage = false;
      lastMessageEndedWithNewline = false;
    }
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:310
  // Publica a forma inicial (`tool_in_flight`) da linha do comando: um `tool_use` assentado agora
  // faria o cliente descartar toda atualização posterior. A primeira publicação nunca é limitada;
  // as seguintes só saem se disserem algo novo e respeitarem o intervalo mínimo.
  function publishRunningCommand(id, run) {
    const output = run.output.slice(0, COMMAND_OUTPUT_LIMIT);
    const signature = output;
    if (run.published) {
      if (signature === run.lastSignature) return;
      if (now() - run.lastPublishedAt < COMMAND_OUTPUT_MIN_INTERVAL_MS) return;
    }
    run.published = true;
    run.lastSignature = signature;
    run.lastPublishedAt = now();
    emit({
      type: 'tool_in_flight',
      id,
      name: 'Bash',
      input: { command: run.command },
      startedAt: run.startedAt,
      ...(output ? { output } : {}),
    });
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:339
  // Frame que não nomeia comando em execução conhecido é descartado (custa uma linha, nunca a corrida).
  function handleCommandOutputDelta(params) {
    const id = str(params.itemId);
    if (!id) return;
    const run = runningCommands.get(id);
    if (!run) return;
    const delta = params.delta;
    if (typeof delta !== 'string' || delta.length === 0) return;
    // Para de crescer o buffer quando ele já não muda o que é publicado.
    if (run.output.length < COMMAND_OUTPUT_LIMIT) run.output += delta;
    publishRunningCommand(id, run);
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:351
  function emitMessageText(itemId, text) {
    if (!text) return;
    const alreadyEmitted = messageEmittedChars.get(itemId) ?? 0;
    const needsBoundary = alreadyEmitted === 0
      && previousEventWasMessage
      && !lastMessageEndedWithNewline
      && !text.startsWith('\n');
    emit({ type: 'text_delta', delta: needsBoundary ? `\n${text}` : text });
    messageEmittedChars.set(itemId, alreadyEmitted + text.length);
    previousEventWasMessage = true;
    lastMessageEndedWithNewline = text.endsWith('\n');
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:365
  function handleAgentMessageDelta(params) {
    emitMessageText(str(params.itemId), str(params.delta));
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:369
  function handleAgentMessageCompleted(item) {
    const itemId = str(item.id);
    const full = str(item.text);
    const alreadyEmitted = messageEmittedChars.get(itemId) ?? 0;
    if (full.length > alreadyEmitted) {
      emitMessageText(itemId, full.slice(alreadyEmitted));
      return;
    }
    // Nada novo a mostrar, mas a mensagem ainda encerrou uma sequência do assistente.
    if (full.length > 0) {
      previousEventWasMessage = true;
      lastMessageEndedWithNewline = full.endsWith('\n');
    }
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:385
  /** Passa o resumo acumulado de um item de reasoning pelo parser. */
  function flushReasoning(itemId) {
    if (!itemId) return;
    const parts = reasoningParts.get(itemId) ?? [];
    const text = parts.join('\n');
    if (!text) return;
    codex.handleFrame({
      type: 'item.updated',
      item: { id: itemId, type: 'reasoning', text },
    });
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:396
  function handleReasoningDelta(params) {
    const itemId = str(params.itemId);
    if (!itemId) return;
    const index = num(params.summaryIndex) ?? 0;
    const parts = reasoningParts.get(itemId) ?? [];
    while (parts.length <= index) parts.push('');
    parts[index] = `${parts[index] ?? ''}${str(params.delta)}`;
    reasoningParts.set(itemId, parts);
    flushReasoning(itemId);
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:407
  function handleReasoningPartAdded(params) {
    const itemId = str(params.itemId);
    if (!itemId) return;
    const index = num(params.summaryIndex) ?? 0;
    const parts = reasoningParts.get(itemId) ?? [];
    while (parts.length <= index) parts.push('');
    reasoningParts.set(itemId, parts);
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:417
  /** Passa o reasoning bruto pela mesma lógica de sufixo/fronteira. */
  function flushReasoningContent(itemId) {
    if (!itemId) return;
    const parts = reasoningContentParts.get(itemId) ?? [];
    const text = parts.join('\n');
    if (!text) return;
    codex.handleFrame({
      type: 'item.updated',
      item: { id: `${itemId}:content`, type: 'reasoning', text },
    });
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:428
  function handleReasoningTextDelta(params) {
    const itemId = str(params.itemId);
    if (!itemId) return;
    const index = num(params.contentIndex) ?? 0;
    const parts = reasoningContentParts.get(itemId) ?? [];
    while (parts.length <= index) parts.push('');
    parts[index] = `${parts[index] ?? ''}${str(params.delta)}`;
    reasoningContentParts.set(itemId, parts);
    flushReasoningContent(itemId);
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:439
  function handleReasoningCompleted(item) {
    const itemId = str(item.id);
    if (!itemId) return;
    const summary = Array.isArray(item.summary) ? item.summary.map(str) : [];
    const existing = reasoningParts.get(itemId) ?? [];
    // O item completo só manda quando é mais longo que os deltas: replay menor não rebobina.
    if (summary.join('\n').length >= existing.join('\n').length) {
      reasoningParts.set(itemId, summary);
    }
    flushReasoning(itemId);

    const content = Array.isArray(item.content) ? item.content.map(str) : [];
    const existingContent = reasoningContentParts.get(itemId) ?? [];
    if (content.join('\n').length >= existingContent.join('\n').length) {
      reasoningContentParts.set(itemId, content);
    }
    flushReasoningContent(itemId);
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:459
  function handleItem(params, lifecycle) {
    const item = isRecord(params.item) ? params.item : null;
    if (!item) return;
    if (item.type === 'agentMessage') {
      if (lifecycle === 'item.completed') handleAgentMessageCompleted(item);
      return;
    }
    if (item.type === 'reasoning') {
      if (lifecycle === 'item.completed') handleReasoningCompleted(item);
      return;
    }
    // A linha do comando pertence a este módulo durante a execução (só aqui há outputDelta);
    // o par assentado continua vindo do frame completed abaixo.
    if (item.type === 'commandExecution' && lifecycle === 'item.started') {
      const id = str(item.id);
      if (id) {
        runningCommands.set(id, {
          command: str(item.command),
          startedAt: num(params.startedAtMs) ?? now(),
          output: '',
          published: false,
          lastPublishedAt: 0,
          lastSignature: '',
        });
        publishRunningCommand(id, runningCommands.get(id));
        previousEventWasMessage = false;
        lastMessageEndedWithNewline = false;
        return;
      }
    }
    if (item.type === 'commandExecution' && lifecycle === 'item.completed') {
      runningCommands.delete(str(item.id));
    }

    if (item.type === 'fileChange') {
      const id = str(item.id);
      if (completedPatches.has(id)) return;
      if (patchFiles.has(id)) {
        // Prévias ficam vivas até a execução terminar; depois o parser existente faz contagens e
        // resultados, dividido por caminho para um arquivo novo não aposentar a linha de outro.
        if (lifecycle === 'item.started') return;
        if (!Array.isArray(item.changes)) return;
        completedPatches.add(id);
        patchFiles.delete(id);
        for (const change of item.changes) {
          if (!isRecord(change) || !str(change.path)) continue;
          const execItem = toExecItem({ ...item, id: patchFileItemId(id, str(change.path)), changes: [change] });
          if (execItem) routeFrame({ type: lifecycle, item: execItem });
        }
        previousEventWasMessage = false;
        lastMessageEndedWithNewline = false;
        return;
      }
      if (lifecycle === 'item.completed') completedPatches.add(id);
    }

    const execItem = toExecItem(item);
    if (!execItem) {
      unknownItems += 1;
      return;
    }
    const emittedSomething = routeFrame({ type: lifecycle, item: execItem });
    if (emittedSomething && BOUNDARY_CLEARING_ITEM_TYPES.has(str(execItem.type))) {
      previousEventWasMessage = false;
      lastMessageEndedWithNewline = false;
    }
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:534
  // `total` é o contador cumulativo da thread (mesma semântica do `exec --json` em turn.completed).
  function handleTokenUsage(params) {
    const tokenUsage = isRecord(params.tokenUsage) ? params.tokenUsage : null;
    const total = tokenUsage && isRecord(tokenUsage.total) ? tokenUsage.total : null;
    if (!total) return;
    const usage = {};
    const input = num(total.inputTokens);
    const output = num(total.outputTokens);
    const reasoning = num(total.reasoningOutputTokens);
    const cachedRead = num(total.cachedInputTokens);
    const cacheWrite = num(total.cacheWriteInputTokens);
    const totalTokens = num(total.totalTokens);
    if (input !== undefined) usage.input_tokens = input;
    if (output !== undefined) usage.output_tokens = output;
    if (reasoning !== undefined) usage.thought_tokens = reasoning;
    if (cachedRead !== undefined) usage.cached_read_tokens = cachedRead;
    // Escrita em cache: o parser do `exec --json` nunca leu o campo; aqui é superconjunto estrito.
    if (cacheWrite !== undefined) usage.cached_write_tokens = cacheWrite;
    if (totalTokens !== undefined) usage.total_tokens = totalTokens;
    if (Object.keys(usage).length === 0) return;
    emit({
      type: 'usage',
      usage,
      usageScope: 'sessionCumulative',
      evaluationTurnUsage: evaluationUsage.add(str(params.turnId), tokenUsage),
    });
    emitThinkingTokens(reasoning);
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:585
  // Leitura ao vivo de "pensando": só de `total.reasoningOutputTokens` (o `last` é por chamada e
  // regrediria), com marca d'água para nunca voltar e zero retido.
  function emitThinkingTokens(reasoningTokens) {
    if (reasoningTokens === undefined || reasoningTokens <= 0) return;
    if (reasoningTokens <= highestReasoningTokens) return;
    highestReasoningTokens = reasoningTokens;
    emit({ type: 'thinking_tokens', tokens: reasoningTokens });
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:592
  function handleTurnPlan(params) {
    if (!Array.isArray(params.plan)) return;
    planFrameSeq += 1;
    const items = params.plan
      .filter(isRecord)
      .map((step) => ({ text: str(step.step), status: str(step.status) }));
    if (items.length === 0) return;
    const emitted = routeFrame({
      type: 'item.updated',
      item: { id: `turn_plan_${planFrameSeq}`, type: 'todo_list', items },
    });
    if (emitted) {
      previousEventWasMessage = false;
      lastMessageEndedWithNewline = false;
    }
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:609
  function handleError(params) {
    const error = isRecord(params.error) ? params.error : null;
    const message = str(error?.message) || 'Codex error';
    // `willRetry` é o codex dizendo que o turno segue vivo: pílula de status, não falha da corrida.
    if (params.willRetry === true) {
      emit({ type: 'status', label: message });
      return;
    }
    routeFrame({ type: 'error', message });
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:622
  function handleTurnCompleted(params) {
    patchTurnEnded = true;
    patchFiles.clear();
    const turn = isRecord(params.turn) ? params.turn : null;
    if (!turn || turn.status !== 'failed') return;
    const error = isRecord(turn.error) ? turn.error : null;
    routeFrame({ type: 'turn.failed', error: { message: str(error?.message) } });
  }

  // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:631
  function handleWarning(params) {
    const message = str(params.message);
    if (!message) return;
    warningSeq += 1;
    // O `exec --json` entrega o mesmo aviso como ITEM `error`, que o ramo codex vira pílula de aviso.
    codex.handleFrame({
      type: 'item.completed',
      item: { id: `warning_${warningSeq}`, type: 'error', message },
    });
  }

  return {
    // porta de apps/daemon/src/agent-protocol/codex-app-server/normalize.ts:644
    /** Roteia uma notificação servidor->cliente. Nunca lança com entrada ruim. */
    handleNotification(method, rawParams) {
      const params = isRecord(rawParams) ? rawParams : {};
      switch (method) {
        case 'thread/started': {
          const thread = isRecord(params.thread) ? params.thread : null;
          const threadId = str(thread?.id);
          if (!threadId) return;
          routeFrame({ type: 'thread.started', thread_id: threadId });
          return;
        }
        case 'turn/started':
          evaluationUsage.start(str(isRecord(params.turn) ? params.turn.id : params.turnId));
          patchTurnEnded = false;
          completedPatches.clear();
          previousEventWasMessage = false;
          lastMessageEndedWithNewline = false;
          routeFrame({ type: 'turn.started' });
          return;
        case 'item/started':
          handleItem(params, 'item.started');
          return;
        case 'item/completed':
          handleItem(params, 'item.completed');
          return;
        case 'item/agentMessage/delta':
          handleAgentMessageDelta(params);
          return;
        case 'item/reasoning/summaryTextDelta':
          handleReasoningDelta(params);
          return;
        case 'item/reasoning/summaryPartAdded':
          handleReasoningPartAdded(params);
          return;
        case 'item/reasoning/textDelta':
          handleReasoningTextDelta(params);
          return;
        case 'item/commandExecution/outputDelta':
          handleCommandOutputDelta(params);
          return;
        case 'item/fileChange/patchUpdated':
          handlePatchUpdated(params);
          return;
        case 'thread/tokenUsage/updated':
          handleTokenUsage(params);
          return;
        case 'turn/plan/updated':
          handleTurnPlan(params);
          return;
        case 'turn/completed':
          handleTurnCompleted(params);
          return;
        case 'error':
          handleError(params);
          return;
        case 'warning':
          handleWarning(params);
          return;
        default:
          unknownNotifications += 1;
      }
    },
    /** Contadores de notificações/itens sem mapeamento nesta versão. */
    stats() {
      return { unknownNotifications, unknownItems };
    },
  };
}
