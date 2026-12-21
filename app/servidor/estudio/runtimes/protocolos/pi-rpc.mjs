// Porta de apps/daemon/src/agent-protocol/pi-rpc/{models,events,session}.ts.
import fs from 'node:fs';
import path from 'node:path';
import { createJsonLineStream } from './json-line-stream.mjs';

export const MAX_IMAGE_COUNT = 10;
export const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
export const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
export const FIRE_AND_FORGET_METHODS = new Set([
  'setStatus', 'setWidget', 'notify', 'setTitle', 'set_editor_text',
]);

const isRecord = (value) => typeof value === 'object' && value !== null;
const getRecord = (value) => isRecord(value) ? value : undefined;
const errorMessage = (error) => error instanceof Error ? error.message : String(error);
const errorCode = (error) => isRecord(error) && typeof error.code === 'string'
  ? error.code
  : undefined;

export function parsePiModels(stdout) {
  const lines = String(stdout || '').split('\n').map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  if (lines.length === 0) return null;

  const entries = [{ id: 'default', label: 'Default (CLI config)' }];
  const seen = new Set(['default']);
  for (let index = 1; index < lines.length; index += 1) {
    const parts = lines[index].split(/\s+/);
    if (parts.length < 2) continue;
    const fullId = `${parts[0]}/${parts[1]}`;
    if (seen.has(fullId)) continue;
    seen.add(fullId);
    entries.push({ id: fullId, label: fullId });
  }
  return entries.length > 1 ? entries : null;
}

export function mapPiRpcEvent(raw, send, ctx) {
  if (raw.type === 'agent_start') {
    send('agent', { type: 'status', label: 'working' });
    return null;
  }
  if (raw.type === 'agent_end') return 'agent_end';
  if (raw.type === 'turn_start') {
    send('agent', { type: 'status', label: 'thinking' });
    return null;
  }
  if (raw.type === 'turn_end') {
    const usage = getRecord(getRecord(raw.message)?.usage);
    if (usage) {
      const tokens = {};
      if (typeof usage.input === 'number') tokens.input_tokens = usage.input;
      if (typeof usage.output === 'number') tokens.output_tokens = usage.output;
      if (typeof usage.cacheRead === 'number') tokens.cached_read_tokens = usage.cacheRead;
      if (typeof usage.cacheWrite === 'number') tokens.cached_write_tokens = usage.cacheWrite;
      if (typeof usage.totalTokens === 'number') tokens.total_tokens = usage.totalTokens;
      if (Object.keys(tokens).length) {
        const cost = getRecord(usage.cost);
        send('agent', {
          type: 'usage', usage: tokens,
          costUsd: cost?.total ?? cost?.totalCost ?? null,
          durationMs: Date.now() - ctx.runStartedAt,
        });
      }
    }
    const message = getRecord(raw.message);
    if (message?.stopReason === 'error') {
      const text = typeof message.errorMessage === 'string' && message.errorMessage.length
        ? message.errorMessage : 'Pi agent error';
      send('agent', { type: 'error', message: text, raw });
    }
    return null;
  }

  const event = getRecord(raw.assistantMessageEvent);
  if (raw.type === 'message_update' && event) {
    if (event.type === 'text_delta' && typeof event.delta === 'string') {
      if (!ctx.sentFirstToken.value) {
        ctx.sentFirstToken.value = true;
        send('agent', {
          type: 'status', label: 'streaming', ttftMs: Date.now() - ctx.runStartedAt,
        });
      }
      send('agent', { type: 'text_delta', delta: event.delta });
      return null;
    }
    if (event.type === 'thinking_delta' && typeof event.delta === 'string') {
      send('agent', { type: 'thinking_delta', delta: event.delta });
      return null;
    }
    if (event.type === 'thinking_start' || event.type === 'thinking_end') {
      send('agent', { type: event.type });
      return null;
    }
    if (event.type === 'error') {
      const message = typeof event.reason === 'string' && event.reason.length
        ? event.reason
        : typeof event.delta === 'string' && event.delta.length
          ? event.delta : 'Agent error';
      send('agent', { type: 'error', message, raw });
    }
    return null;
  }
  if (raw.type === 'message_end') return null;
  if (raw.type === 'tool_execution_start') {
    send('agent', {
      type: 'tool_use', id: raw.toolCallId ?? null,
      name: raw.toolName ?? null, input: raw.args ?? null,
    });
    return null;
  }
  if (raw.type === 'tool_execution_end') {
    const content = getRecord(raw.result)?.content;
    const text = Array.isArray(content)
      ? content.map((item) => {
        const record = getRecord(item);
        return record?.type === 'text' ? String(record.text ?? '') : JSON.stringify(item);
      }).join('\n')
      : typeof content === 'string' ? content : '';
    send('agent', {
      type: 'tool_result', toolUseId: raw.toolCallId ?? null,
      content: text, isError: raw.isError === true,
    });
    return null;
  }
  if (raw.type === 'extension_error') {
    const message = typeof raw.error === 'string' && raw.error.length
      ? raw.error : 'Extension error';
    send('agent', { type: 'error', message, raw });
    return null;
  }
  if (raw.type === 'compaction_start') {
    send('agent', { type: 'status', label: 'compacting' });
    return null;
  }
  if (raw.type === 'auto_retry_start') {
    send('agent', { type: 'status', label: 'retrying' });
    return null;
  }
  if (raw.type === 'auto_retry_end' && raw.success === false) {
    const message = typeof raw.finalError === 'string' && raw.finalError.length
      ? raw.finalError : 'Auto-retry exhausted';
    send('agent', { type: 'error', message, raw });
  }
  return null;
}

export function replyExtensionUi(writable, raw) {
  if (raw?.id == null) return;
  if (typeof raw.method === 'string' && FIRE_AND_FORGET_METHODS.has(raw.method)) return;
  let result;
  if (raw.method === 'confirm') {
    result = { confirmed: true };
  } else {
    const params = getRecord(raw.params);
    const options = params?.options ?? raw.options;
    if (Array.isArray(options) && options.length) {
      const first = options[0];
      result = { value: typeof first === 'string' ? first : getRecord(first)?.label
        ?? getRecord(first)?.value ?? '' };
    } else {
      result = { cancelled: true };
    }
  }
  writable.write(`${JSON.stringify({ type: 'extension_ui_response', id: raw.id, ...result })}\n`);
}

export function readPiSessionFiles(cwd) {
  if (typeof cwd !== 'string' || !cwd.length) return [];
  const directory = path.join(cwd, '.pi', 'sessions');
  let entries;
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return []; }
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
    try {
      const fullPath = path.join(directory, entry.name);
      const stat = fs.statSync(fullPath);
      files.push({ path: fullPath, mtimeMs: stat.mtimeMs, size: stat.size });
    } catch {}
  }
  return files;
}

export function snapshotPiSessionFiles(cwd) {
  return new Map(readPiSessionFiles(cwd).map((file) => [
    file.path, { mtimeMs: file.mtimeMs, size: file.size },
  ]));
}

export function resolveSessionPathChangedSince(cwd, before) {
  const changed = readPiSessionFiles(cwd).filter((file) => {
    const previous = before.get(file.path);
    return !previous || file.mtimeMs > previous.mtimeMs || file.size !== previous.size;
  });
  return changed.length === 1 ? changed[0]?.path ?? null : null;
}

export function attachPiRpcSession({
  child, prompt, cwd, model, send, imagePaths, uploadRoot, parentSession,
}) {
  const stdin = child.stdin;
  const stdout = child.stdout;
  if (stdin === null) throw new Error('pi RPC child process is missing stdin');
  if (stdout === null) throw new Error('pi RPC child process is missing stdout');
  const runStartedAt = Date.now();
  const sessionFilesBeforePrompt = snapshotPiSessionFiles(cwd);
  let finished = false;
  let fatal = false;
  const sentFirstToken = { value: false };
  let capturedSessionPath = null;
  let reportedSessionPath = null;
  let promptCompleted = false;
  let agentErrorObserved = false;
  let completionShutdownRequested = false;
  let nextRpcId = 1;
  let stdinOpen = true;
  const sendCommand = (type, params = {}) => {
    if (!stdinOpen) return null;
    const id = nextRpcId++;
    stdin.write(`${JSON.stringify({ id, type, ...params })}\n`);
    return id;
  };
  let parentSessionRpcId = null;
  let promptRpcId = null;
  let sessionStateRpcId = null;
  const fail = (message, code) => {
    if (finished) return;
    finished = true;
    fatal = true;
    send('error', { message, ...(code ? { code } : {}) });
    if (!child.killed) child.kill('SIGTERM');
  };
  send('agent', {
    type: 'status', label: 'initializing',
    model: typeof model === 'string' && model ? model : null,
  });
  stdin.on('error', (error) => {
    if (errorCode(error) !== 'EPIPE') fail(`stdin: ${errorMessage(error)}`);
  });
  stdin.on('close', () => { stdinOpen = false; });

  const images = [];
  if (Array.isArray(imagePaths)) {
    let totalBytes = 0;
    for (const imagePath of imagePaths) {
      if (images.length >= MAX_IMAGE_COUNT) break;
      if (typeof imagePath !== 'string' || !imagePath.length) continue;
      try {
        const realPath = fs.realpathSync(imagePath);
        const stat = fs.statSync(realPath);
        if (!stat.isFile()) continue;
        if (uploadRoot) {
          const realRoot = fs.realpathSync(uploadRoot);
          if (realPath !== realRoot && !realPath.startsWith(realRoot + path.sep)) continue;
        }
        const extension = path.extname(realPath).toLowerCase();
        if (!ALLOWED_IMAGE_EXTENSIONS.has(extension)) continue;
        if (totalBytes + stat.size > MAX_TOTAL_IMAGE_BYTES) continue;
        const buffer = fs.readFileSync(realPath);
        const mimeType = extension === '.png' ? 'image/png'
          : extension === '.gif' ? 'image/gif'
            : extension === '.webp' ? 'image/webp' : 'image/jpeg';
        images.push({ type: 'image', data: buffer.toString('base64'), mimeType });
        totalBytes += stat.size;
      } catch {}
    }
  }
  const sendPromptCommand = () => {
    promptRpcId = sendCommand('prompt', {
      message: prompt, ...(images.length ? { images } : {}),
    });
  };
  if (parentSession) {
    parentSessionRpcId = sendCommand('switch_session', { sessionPath: parentSession });
  } else {
    sendPromptCommand();
  }

  const parser = createJsonLineStream((raw) => {
    if (!isRecord(raw)) return;
    if (raw.type === 'response' && sessionStateRpcId !== null && raw.id === sessionStateRpcId) {
      sessionStateRpcId = null;
      const sessionFile = getRecord(raw.data)?.sessionFile;
      if (raw.success === true && typeof sessionFile === 'string' && sessionFile.trim()) {
        reportedSessionPath = sessionFile;
        if (promptCompleted) capturedSessionPath = sessionFile;
      }
      return;
    }
    if (finished) return;
    if (raw.type === 'extension_ui_request') {
      replyExtensionUi(stdin, raw);
      return;
    }
    if (raw.type === 'response') {
      if (parentSessionRpcId !== null && raw.id === parentSessionRpcId) {
        parentSessionRpcId = null;
        if (getRecord(raw.data)?.cancelled === true) {
          fail('Parent session loading was canceled by a Pi extension.', 'PI_PARENT_SESSION_FAILED');
        } else if (raw.success === false) {
          fail(`parent session rejected: ${String(raw.error ?? 'unknown')}`,
            'PI_PARENT_SESSION_FAILED');
        } else {
          sendPromptCommand();
        }
        return;
      }
      if (promptRpcId !== null && raw.id === promptRpcId && raw.success === false) {
        fail(`prompt rejected: ${String(raw.error ?? 'unknown')}`);
      } else if (promptRpcId !== null && raw.id === promptRpcId && raw.success === true) {
        promptRpcId = null;
        try { sessionStateRpcId = sendCommand('get_state'); } catch {}
      }
      return;
    }
    const result = mapPiRpcEvent(raw, (channel, data) => {
      if (channel === 'error' || (channel === 'agent' && data.type === 'error')) {
        agentErrorObserved = true;
      }
      send(channel, data);
    }, { runStartedAt, sentFirstToken });
    if (result === 'agent_end') {
      finished = true;
      promptCompleted = true;
      capturedSessionPath = reportedSessionPath
        ?? resolveSessionPathChangedSince(cwd, sessionFilesBeforePrompt);
      try { stdin.end(); } catch (error) { fail(`stdin close: ${errorMessage(error)}`); }
      const shutdownMs = Number(process.env.PI_GRACEFUL_SHUTDOWN_MS) || 5000;
      setTimeout(() => {
        if (!child.killed && child.exitCode == null && child.signalCode == null) {
          completionShutdownRequested = child.kill('SIGTERM');
        }
      }, shutdownMs);
    }
  });
  stdout.on('data', (chunk) => {
    try { parser.feed(typeof chunk === 'string' ? chunk : chunk.toString('utf8')); }
    catch (error) { fail(`parser: ${errorMessage(error)}`); }
  });
  stdout.on('close', () => parser.flush());
  child.on('error', (error) => fail(errorMessage(error)));
  return {
    hasFatalError: () => fatal,
    completedSuccessfully: () => promptCompleted && !fatal && !agentErrorObserved,
    completionShutdownRequested: () => completionShutdownRequested,
    getLastSessionPath: () => capturedSessionPath,
    abort() {
      if (finished || child.killed) return;
      finished = true;
      sendCommand('abort');
    },
  };
}
