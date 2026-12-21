// Porta de apps/daemon/src/agent-protocol/dsh-profile/index.ts:1-13.
import { StringDecoder } from 'node:string_decoder';

export const DSH_PROFILE_PROTOCOL_VERSION = 1;
export const DSH_PROFILE_RUNTIME = 'open-design';
export const DEFAULT_DSH_PROFILE_MAX_FRAME_BYTES = 1024 * 1024;

const objectValue = (value, label) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value;
};

const stringField = (value, field, optional = false) => {
  const found = value[field];
  if (found === undefined && optional) return undefined;
  if (typeof found !== 'string' || found.length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
  return found;
};

const booleanField = (value, field) => {
  if (typeof value[field] !== 'boolean') throw new Error(`${field} must be a boolean`);
};

const nonNegativeNumber = (value, field, optional = false) => {
  const found = value[field];
  if (found === undefined && optional) return;
  if (typeof found !== 'number' || !Number.isFinite(found) || found < 0) {
    throw new Error(`${field} must be a finite non-negative number`);
  }
};

function assertVersion(frame) {
  if (frame.v !== DSH_PROFILE_PROTOCOL_VERSION) throw new Error('v must equal 1');
}

function assertIdentity(frame) {
  if (frame.runtime !== DSH_PROFILE_RUNTIME) throw new Error('runtime must equal open-design');
  if (frame.protocol_version !== DSH_PROFILE_PROTOCOL_VERSION) {
    throw new Error('protocol_version must equal 1');
  }
  stringField(frame, 'plugin_version');
  const caps = objectValue(frame.capabilities, 'capabilities');
  if (caps.session_resume !== true || caps.session_cancel !== true || caps.structured_events !== true) {
    throw new Error('capabilities must include required generation-1 features');
  }
}

// Porta de apps/daemon/src/agent-protocol/dsh-profile/frames.ts:85-150.
export function parseDshProfileRuntimeFrame(value) {
  const frame = objectValue(value, 'frame');
  assertVersion(frame);
  const type = stringField(frame, 'type');
  switch (type) {
    case 'probe':
    case 'ready':
      assertIdentity(frame);
      break;
    case 'session':
      stringField(frame, 'request_id');
      stringField(frame, 'session_id');
      booleanField(frame, 'resumed');
      break;
    case 'thinking':
    case 'text':
      stringField(frame, 'request_id');
      if (typeof frame.content !== 'string') throw new Error('content must be a string');
      break;
    case 'tool_call':
      stringField(frame, 'request_id');
      stringField(frame, 'call_id');
      stringField(frame, 'name');
      if (typeof frame.arguments !== 'string') throw new Error('arguments must be a string');
      break;
    case 'tool_result':
      stringField(frame, 'request_id');
      stringField(frame, 'call_id');
      stringField(frame, 'name');
      if (typeof frame.output !== 'string') throw new Error('output must be a string');
      booleanField(frame, 'is_error');
      break;
    case 'usage':
      stringField(frame, 'request_id');
      stringField(frame, 'provider');
      stringField(frame, 'model');
      nonNegativeNumber(frame, 'input_tokens');
      nonNegativeNumber(frame, 'output_tokens');
      nonNegativeNumber(frame, 'cache_read_tokens', true);
      nonNegativeNumber(frame, 'cache_write_tokens', true);
      break;
    case 'result':
      stringField(frame, 'request_id');
      if (!['completed', 'cancelled', 'failed'].includes(String(frame.status))) {
        throw new Error('status must be completed, cancelled, or failed');
      }
      stringField(frame, 'session_id');
      stringField(frame, 'output', true);
      stringField(frame, 'stop_reason', true);
      booleanField(frame, 'resume_rejected');
      if (frame.error !== undefined) {
        const error = objectValue(frame.error, 'error');
        stringField(error, 'code');
        stringField(error, 'message');
      }
      if (frame.status === 'failed' && frame.error === undefined) {
        throw new Error('failed result must include error');
      }
      break;
    case 'protocol_error':
      stringField(frame, 'request_id', true);
      stringField(frame, 'code');
      stringField(frame, 'message');
      break;
    default:
      throw new Error('type is not supported by protocol generation 1');
  }
  return frame;
}

// Porta de apps/daemon/src/agent-protocol/dsh-profile/frames.ts:152-172.
export function parseDshProfileHostCommand(value) {
  const command = objectValue(value, 'command');
  assertVersion(command);
  const type = stringField(command, 'type');
  stringField(command, 'request_id');
  if (type === 'cancel') return command;
  if (type !== 'execute') throw new Error('type is not a supported host command');
  stringField(command, 'cwd');
  if (typeof command.prompt !== 'string') throw new Error('prompt must be a string');
  stringField(command, 'resume_session_id', true);
  stringField(command, 'reasoning_effort', true);
  if (!Array.isArray(command.mcp_servers)) throw new Error('mcp_servers must be an array');
  if (command.model !== undefined) {
    const model = objectValue(command.model, 'model');
    stringField(model, 'provider');
    stringField(model, 'id');
  }
  return command;
}

// Porta de apps/daemon/src/agent-protocol/dsh-profile/probe.ts:8-24.
export function parseDshProfileProbeOutput(stdout) {
  const lines = stdout.split(/\r?\n/u).filter((line) => line.trim());
  if (lines.length !== 1) throw new Error('DeepSeek Harness profile probe must emit exactly one frame.');
  let value;
  try { value = JSON.parse(lines[0]); } catch {
    throw new Error('DeepSeek Harness profile probe emitted malformed JSON.');
  }
  const frame = parseDshProfileRuntimeFrame(value);
  if (frame.type !== 'probe') throw new Error('DeepSeek Harness profile probe emitted the wrong frame type.');
  return frame;
}

// Porta de apps/daemon/src/agent-protocol/dsh-profile/probe.ts:26-89.
export function parseDshProfileModelsOutput(stdout) {
  const lines = stdout.split(/\r?\n/u).filter((line) => line.trim());
  if (lines.length !== 1) return null;
  let frame;
  try {
    frame = JSON.parse(lines[0]);
  } catch {
    return null;
  }
  if (!frame || typeof frame !== 'object' || Array.isArray(frame) || frame.v !== 1
    || frame.type !== 'models' || frame.runtime !== DSH_PROFILE_RUNTIME || !Array.isArray(frame.models)) {
    return null;
  }
  const seen = new Set();
  const models = [];
  for (const value of frame.models) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const model = value;
    if (![model.provider, model.provider_name, model.id, model.name].every(
      (item) => typeof item === 'string' && item.length > 0,
    )) return null;
    let reasoningOptions;
    if (model.reasoning_options !== undefined) {
      if (!Array.isArray(model.reasoning_options)) return null;
      reasoningOptions = [];
      const efforts = new Set();
      for (const item of model.reasoning_options) {
        if (!item || typeof item !== 'object' || Array.isArray(item)
          || typeof item.id !== 'string' || !item.id
          || typeof item.name !== 'string' || !item.name
          || (item.default !== undefined && typeof item.default !== 'boolean')) return null;
        if (efforts.has(item.id)) continue;
        efforts.add(item.id);
        reasoningOptions.push({ id: item.id, name: item.name, ...(item.default ? { default: true } : {}) });
      }
    }
    const key = `${model.provider}/${model.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    models.push({
      provider: model.provider,
      provider_name: model.provider_name,
      id: model.id,
      name: model.name,
      ...(reasoningOptions?.length ? { reasoning_options: reasoningOptions } : {}),
    });
  }
  return models.length ? models : null;
}

// Porta de apps/daemon/src/agent-protocol/dsh-profile/stream.ts:26-111.
export function createDshProfileJsonlStream({ onFrame, onError, maxFrameBytes = DEFAULT_DSH_PROFILE_MAX_FRAME_BYTES }) {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  let line = 0;
  let failed = false;
  const fail = (code, message, errorLine) => {
    if (failed) return;
    failed = true;
    buffer = '';
    onError({ code, message, line: errorLine });
  };
  const handleLine = (rawLine) => {
    line += 1;
    const candidate = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (!candidate.trim()) return;
    if (Buffer.byteLength(candidate, 'utf8') > maxFrameBytes) {
      fail('DSH_PROFILE_FRAME_TOO_LARGE', 'DeepSeek Harness profile emitted an oversized frame.', line);
      return;
    }
    let parsed;
    try { parsed = JSON.parse(candidate); } catch {
      fail('DSH_PROFILE_MALFORMED_FRAME', 'DeepSeek Harness profile emitted malformed JSON.', line);
      return;
    }
    try { onFrame(parseDshProfileRuntimeFrame(parsed)); } catch (error) {
      const detail = error instanceof Error ? error.message : 'frame validation failed';
      fail('DSH_PROFILE_INVALID_FRAME', `DeepSeek Harness profile emitted an invalid frame: ${detail}.`, line);
    }
  };
  const drain = () => {
    let newline = buffer.indexOf('\n');
    while (!failed && newline >= 0) {
      const current = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      handleLine(current);
      newline = buffer.indexOf('\n');
    }
    if (!failed && Buffer.byteLength(buffer, 'utf8') > maxFrameBytes) {
      fail('DSH_PROFILE_FRAME_TOO_LARGE', 'DeepSeek Harness profile emitted an oversized frame.', line + 1);
    }
  };
  return {
    feed(chunk) {
      if (failed) return;
      buffer += typeof chunk === 'string' ? chunk : decoder.write(Buffer.from(chunk));
      drain();
    },
    flush() {
      if (failed) return;
      buffer += decoder.end();
      if (!buffer.length) return;
      if (!buffer.trim()) {
        buffer = '';
        return;
      }
      const residual = buffer;
      buffer = '';
      handleLine(residual);
    },
    failIfIncomplete() {
      if (!failed && buffer.length && buffer.trim()) {
        fail('DSH_PROFILE_TRUNCATED_FRAME', 'DeepSeek Harness profile ended with a truncated frame.', line + 1);
      }
    },
    hasFailed() { return failed; },
  };
}

const modelSelection = (value) => {
  const normalized = value?.trim();
  if (!normalized || normalized === 'default') return undefined;
  const slash = normalized.indexOf('/');
  if (slash <= 0 || slash === normalized.length - 1) {
    throw new Error('DeepSeek Harness model must use provider/model format.');
  }
  return { provider: normalized.slice(0, slash), id: normalized.slice(slash + 1) };
};

const toolInput = (raw) => {
  try {
    const value = JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* Keep opaque input without leaking it into protocol errors. */ }
  return { raw };
};

// Porta de apps/daemon/src/agent-protocol/dsh-profile/session.ts:51-257.
export function attachDshProfileSession({
  child, requestId, prompt, cwd, model, reasoningEffort, resumeSessionId, send,
  onReady, onSession, onComplete,
}) {
  if (!child.stdin || !child.stdout) throw new Error('DeepSeek Harness profile child must expose stdin and stdout.');
  const { stdin, stdout } = child;
  const selectedModel = modelSelection(model);
  let ready = false;
  let executeSent = false;
  let sessionId = null;
  let terminalStatus = null;
  let fatal = false;
  let aborted = false;
  let finished = false;
  let thinkingStarted = false;
  let ignoredRequestFrames = 0;
  const sendCommand = (command) => !stdin.destroyed && stdin.writable
    ? stdin.write(`${JSON.stringify(command)}\n`) : false;
  const fail = (message, code = 'DSH_PROFILE_PROTOCOL_ERROR') => {
    if (finished) return;
    fatal = true;
    finished = true;
    terminalStatus = 'failed';
    send('error', { message, error: { code, message, retryable: false } });
    stdin.end();
  };
  const finish = (status) => {
    if (finished) {
      fatal = true;
      return;
    }
    finished = true;
    terminalStatus = status;
    if (thinkingStarted) send('agent', { type: 'thinking_end' });
    stdin.end();
    if (status === 'completed') onComplete?.();
  };
  const sendExecute = () => {
    const command = {
      v: 1, type: 'execute', request_id: requestId, cwd, prompt,
      ...(resumeSessionId ? { resume_session_id: resumeSessionId } : {}),
      ...(selectedModel ? { model: selectedModel } : {}),
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      mcp_servers: [],
    };
    executeSent = true;
    sendCommand(command);
  };
  const requireSession = () => {
    if (sessionId) return true;
    fail('DeepSeek Harness profile emitted run content before establishing a session.');
    return false;
  };
  const handleFrame = (frame) => {
    if (frame.request_id && frame.request_id !== requestId) {
      ignoredRequestFrames += 1;
      return;
    }
    switch (frame.type) {
      case 'session':
        if (sessionId) return fail('DeepSeek Harness profile emitted more than one session frame.');
        if (resumeSessionId && (!frame.resumed || frame.session_id !== resumeSessionId)) {
          return fail('DeepSeek Harness profile resumed a different session.', 'DSH_PROFILE_RESUME_MISMATCH');
        }
        if (!resumeSessionId && frame.resumed) return fail('DeepSeek Harness profile reported an unexpected resumed session.');
        sessionId = frame.session_id;
        send('agent', { type: 'status', label: 'working', sessionId });
        onSession?.();
        return;
      case 'thinking':
        if (!requireSession()) return;
        if (!thinkingStarted) {
          thinkingStarted = true;
          send('agent', { type: 'thinking_start' });
        }
        if (frame.content) send('agent', { type: 'thinking_delta', delta: frame.content });
        return;
      case 'text':
        if (!requireSession()) return;
        if (frame.content) send('agent', { type: 'text_delta', delta: frame.content });
        return;
      case 'tool_call':
        if (!requireSession()) return;
        send('agent', { type: 'tool_use', id: frame.call_id, name: frame.name, input: toolInput(frame.arguments) });
        return;
      case 'tool_result':
        if (!requireSession()) return;
        send('agent', { type: 'tool_result', toolUseId: frame.call_id, content: frame.output, isError: frame.is_error });
        return;
      case 'usage':
        if (!requireSession()) return;
        send('agent', { type: 'usage', provider: frame.provider, model: frame.model, usage: {
          input_tokens: frame.input_tokens,
          output_tokens: frame.output_tokens,
          cached_read_tokens: frame.cache_read_tokens ?? 0,
          cached_write_tokens: frame.cache_write_tokens ?? 0,
          total_tokens: frame.input_tokens + frame.output_tokens,
        } });
        return;
      case 'protocol_error':
        return fail('DeepSeek Harness profile reported a protocol error.', frame.code);
      case 'result':
        if (resumeSessionId && frame.resume_rejected) {
          if (frame.session_id !== resumeSessionId) return fail(
            'DeepSeek Harness profile rejected a different session.', 'DSH_PROFILE_RESUME_MISMATCH',
          );
          return fail('DeepSeek Harness could not resume the saved session.', frame.error?.code ?? 'DSH_PROFILE_RESUME_REJECTED');
        }
        if (!sessionId && frame.status === 'failed') {
          return fail(frame.error?.message ?? 'DeepSeek Harness profile could not start a session.', frame.error?.code);
        }
        if (!requireSession()) return;
        if (frame.session_id !== sessionId) return fail(
          'DeepSeek Harness profile terminal result changed the session id.', 'DSH_PROFILE_SESSION_MISMATCH',
        );
        if (frame.status === 'failed') return fail(frame.error?.message ?? 'DeepSeek Harness profile run failed.', frame.error?.code);
        if (frame.status === 'cancelled' && !aborted) return fail(
          'DeepSeek Harness profile cancelled a run that OpenDesign did not cancel.',
        );
        finish(frame.status);
    }
  };
  const parser = createDshProfileJsonlStream({
    onFrame(frame) {
      if (finished) {
        fatal = true;
        return;
      }
      if (!ready) {
        if (frame.type !== 'ready') return fail('DeepSeek Harness profile did not begin with a ready frame.');
        ready = true;
        onReady?.();
        if (aborted) return finish('cancelled');
        return sendExecute();
      }
      if (frame.type === 'ready' || frame.type === 'probe') {
        return fail('DeepSeek Harness profile emitted an unexpected identity frame.');
      }
      handleFrame(frame);
    },
    onError(error) { fail(error.message, error.code); },
  });
  stdout.on('data', (chunk) => parser.feed(chunk));
  stdout.on('end', () => {
    parser.flush();
    if (!finished) fail('DeepSeek Harness profile exited without a terminal result.', 'DSH_PROFILE_MISSING_RESULT');
  });
  return {
    abort() {
      if (finished || aborted) return;
      aborted = true;
      sendCommand({ v: 1, type: 'cancel', request_id: requestId });
    },
    hasFatalError: () => fatal,
    completedSuccessfully: () => terminalStatus === 'completed' && !fatal,
    getDurableSessionId: () => sessionId,
    getTerminalStatus: () => terminalStatus,
    ignoredRequestFrameCount: () => ignoredRequestFrames,
    executeWasSent: () => executeSent,
  };
}

export const deepseekHarnessProfile = Object.freeze({
  resumesSessionViaProfileStdio: true,
  listModels: { parse(stdout) {
    const catalog = parseDshProfileModelsOutput(stdout);
    if (!catalog) return null;
    return [
      { id: 'default', label: 'Default (CLI config)' },
      ...catalog.map((model) => ({
        id: `${model.provider}/${model.id}`,
        label: `${model.name} · ${model.provider_name}`,
        ...(model.reasoning_options?.length ? { reasoningOptions: model.reasoning_options.map((effort) => ({
          id: effort.id,
          label: effort.name,
          ...(effort.default === true ? { default: true } : {}),
        })) } : {}),
      })),
    ];
  } },
});
