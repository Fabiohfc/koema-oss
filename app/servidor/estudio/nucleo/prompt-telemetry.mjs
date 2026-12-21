// Porta de apps/daemon/src/prompt-telemetry.ts (Open Design @ac476788b, Apache-2.0).
// Recorte: só buildSafeChildPromptTelemetry e o que essas funções usam do mesmo arquivo.
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { redactSecrets } from './redact.mjs';

export const PROMPT_STACK_REDACTION_VERSION = 'prompt-stack-redaction-v1';
export const PROMPT_STACK_PATH_MARKER = '[REDACTED:path]';

const KIB = 1024;
const CHILD_PROMPT_MESSAGE_MAX_BYTES = 16 * KIB;
const CHILD_PROMPT_TOTAL_MAX_BYTES = 64 * KIB;
const CHILD_PROMPT_MAX_MESSAGES = 16;

const FILE_LOCAL_PATH =
  /(^|[\s([{"'`@])file:\/\/(?:localhost)?\/[^\s)\]}"'`,;<>]+/gi;
const POSIX_LOCAL_PATH =
  new RegExp(
    '(^|[\\s([{"\'`@])\\/(?:Users|home|root|tmp|private\\/tmp|private\\/var\\/folders|priva'
    + 'te\\/var\\/tmp|var\\/folders|var\\/tmp|usr\\/local|opt|Volumes|mnt|media|srv|workspac'
    + 'e|workspaces|app)\\/[^\\s)\\]}"\'`,;<>]+',
    'g',
  );
const WINDOWS_LOCAL_PATH =
  /(^|[\s([{"'`@])(?:[A-Za-z]:\\|\\\\)[^\s)\]}"'`,;<>]+/g;

// porta de apps/daemon/src/prompt-telemetry.ts:180
function sha256(value) {
  return `sha256:${createHash('sha256').update(value, 'utf8').digest('hex')}`;
}

// porta de apps/daemon/src/prompt-telemetry.ts:184
function byteLength(value) {
  return Buffer.byteLength(value, 'utf8');
}

// porta de apps/daemon/src/prompt-telemetry.ts:188
function truncateUtf8(value, maxBytes) {
  const buf = Buffer.from(value, 'utf8');
  if (buf.length <= maxBytes) return value;
  let cut = maxBytes;
  while (cut > 0 && (buf[cut] & 0xc0) === 0x80) cut -= 1;
  return buf.subarray(0, cut).toString('utf8');
}

// porta de apps/daemon/src/prompt-telemetry.ts:196
export function redactLocalPaths(input) {
  if (!input) return input;
  return input
    .replace(FILE_LOCAL_PATH, (_match, prefix) => {
      return `${prefix}${PROMPT_STACK_PATH_MARKER}`;
    })
    .replace(POSIX_LOCAL_PATH, (_match, prefix) => {
      return `${prefix}${PROMPT_STACK_PATH_MARKER}`;
    })
    .replace(WINDOWS_LOCAL_PATH, (_match, prefix) => {
      return `${prefix}${PROMPT_STACK_PATH_MARKER}`;
    });
}

// porta de apps/daemon/src/prompt-telemetry.ts:210
export function redactPromptText(input) {
  return redactLocalPaths(redactSecrets(input));
}

/**
 * Capture the runtime-visible Child task text without retaining its raw body.
 * The same secret/path redaction used for host-composed Prompt telemetry runs
 * before bounded content enters a Normalized observation. Callers may persist
 * the returned object; they must never persist the input strings separately.
 */
// porta de apps/daemon/src/prompt-telemetry.ts:220
export function buildSafeChildPromptTelemetry(
  messages,
) {
  const rawBytes = messages.reduce((total, message) => total + byteLength(message), 0);
  let remaining = CHILD_PROMPT_TOTAL_MAX_BYTES;
  let truncated = messages.length > CHILD_PROMPT_MAX_MESSAGES;
  const safeMessages = messages.slice(0, CHILD_PROMPT_MAX_MESSAGES).map((message, ordinal) => {
    const redacted = redactPromptText(message);
    const messageRawBytes = byteLength(message);
    const redactedBytes = byteLength(redacted);
    const limit = Math.min(CHILD_PROMPT_MESSAGE_MAX_BYTES, remaining);
    const redactedContent = truncateUtf8(redacted, Math.max(0, limit));
    const contentBytes = byteLength(redactedContent);
    remaining -= contentBytes;
    const messageTruncated = contentBytes < redactedBytes;
    truncated ||= messageTruncated;
    return {
      ordinal,
      rawBytes: messageRawBytes,
      redactedBytes,
      fingerprint: sha256(redacted),
      truncated: messageTruncated,
      redactedContent,
    };
  });
  return {
    hash: sha256(JSON.stringify(messages)),
    bytes: rawBytes,
    safePayload: {
      type: 'open-design.child-injected-prompt',
      redactionVersion: PROMPT_STACK_REDACTION_VERSION,
      messageCount: messages.length,
      capturedMessageCount: safeMessages.length,
      rawBytes,
      redactedContentBytes: safeMessages.reduce(
        (total, message) => total + byteLength(message.redactedContent),
        0,
      ),
      redactedContentlimitBytes: CHILD_PROMPT_TOTAL_MAX_BYTES,
      truncated,
      messages: safeMessages,
    },
    truncated,
  };
}
