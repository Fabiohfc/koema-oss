// Recorte de packages/contracts/src (Open Design @ac476788b, Apache-2.0): só as constantes e
// funções que os módulos ACP portados importam de '@open-design/contracts'. Lógica igual à do OD.

// porta de packages/contracts/src/api/amr-continuation.ts:2
export const AMR_CONTINUATION_CAPABILITY = 'com.open-design.nativeSessionContinue';
export const AMR_CONTINUATION_ERROR_CODE = 'OPENCODE_COMPACTION_CONTINUATION_INCOMPLETE';

// porta de packages/contracts/src/api/amr-continuation.ts:17
const object = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value : null;
// porta de packages/contracts/src/api/amr-continuation.ts:20
const identifier = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 256;

// porta de packages/contracts/src/api/amr-continuation.ts:23
export function supportsAmrNativeContinuation(initializeResult) {
  const capabilities = object(object(initializeResult)?.agentCapabilities);
  return capabilities?.loadSession === true &&
    object(object(capabilities._meta)?.[AMR_CONTINUATION_CAPABILITY])?.version === 1;
}

/** Call only on the RPC failure channel, never on assistant prose. */
// porta de packages/contracts/src/api/amr-continuation.ts:30
export function isAmrContinuationIncomplete(message, data) {
  const details = object(data);
  return details?.code === AMR_CONTINUATION_ERROR_CODE ||
    /^(?:json-rpc id \d+: )?(?:opencode event stream: )?opencode compaction continuation ended before prompt completion\s*$/i
      .test(message);
}

// porta de packages/contracts/src/api/amr-continuation.ts:36
export function parseAmrContinuationRecovery(data) {
  const details = object(data);
  const cursor = object(details?.continuation);
  if (details?.code !== AMR_CONTINUATION_ERROR_CODE ||
      details.kind !== 'opencode_continuation_incomplete' || details.runtime !== 'opencode' ||
      details.phase !== 'post_tool_resume' || !identifier(details.openCodeSessionId) ||
      cursor?.version !== 1 || cursor.toolResultsCommitted !== true ||
      !identifier(cursor.userMessageId) || !identifier(cursor.assistantMessageId)) return null;
  return {
    sessionId: details.openCodeSessionId,
    cursor: { version: 1, userMessageId: cursor.userMessageId,
      assistantMessageId: cursor.assistantMessageId, toolResultsCommitted: true },
  };
}

// porta de packages/contracts/src/api/run-completeness.ts:282
const TODO_TOOL_NAME_RE = /^(?:todowrite|todo_write|update_plan|write_todos)$|(?:^|__)todo_?write$/i;

// porta de packages/contracts/src/api/run-completeness.ts:284
export function isTodoWriteToolName(name) {
  return typeof name === 'string' && TODO_TOOL_NAME_RE.test(name);
}

/** Whether vela rejected the request because the membership's concurrency policy is full. */
// porta de packages/contracts/src/runtime/membership-concurrency-limit.ts:2
export function isMembershipConcurrencyLimitFailure(text) {
  if (!text) return false;
  return /\btier_limit_exceeded\b/i.test(text)
    && /\bmembership concurrency limit exceeded\b/i.test(text);
}

// porta de packages/contracts/src/runtime/model-window-limit.ts:31
export function isModelWindowLimitFailure(text) {
  if (!text) return false;
  return /\bmodel_limit_exceeded\b/i.test(text)
    || /\b\d+\s*-?\s*hour usage limit\b/i.test(text);
}

// porta de packages/contracts/src/api/artifact-focus-marker.ts:111
export const MAX_ARTIFACT_FOCUS_SHOW = 8;
// porta de packages/contracts/src/api/next-step-marker.ts:75
export const MAX_NEXT_STEP_SUGGESTIONS = 3;

// porta de packages/contracts/src/observability/normalized-agent-observation-v1.ts:10
export const NORMALIZED_AGENT_OBSERVATION_V1_SCHEMA = 'open-design.normalized-agent-observation/v1';

// porta de packages/contracts/src/observability/normalized-agent-observation-v1.ts:758
// shortcut: o OD valida com zod (dependência que a Koema não declara); aqui só os campos de topo
// obrigatórios e as regras do superRefine (linhas 772-810). Trocar por validador completo se
// observações Vela-child passarem a ser persistidas pela Koema.
export const NormalizedAgentObservationV1Schema = {
  parse(observation) {
    const issues = [];
    const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
    if (!isObj(observation)) throw new TypeError('Normalized observation must be an object.');
    if (observation.schema !== NORMALIZED_AGENT_OBSERVATION_V1_SCHEMA) issues.push('schema');
    for (const key of ['identity', 'prompt', 'usage', 'timing']) {
      if (!isObj(observation[key])) issues.push(key);
    }
    for (const key of ['kind', 'stage', 'status']) {
      if (typeof observation[key] !== 'string' || !observation[key]) issues.push(key);
    }
    if (!Array.isArray(observation.limitations)
      || observation.limitations.some((item) => typeof item !== 'string' || !item.trim())) {
      issues.push('limitations');
    }
    if (observation.childEvidenceCoverage && observation.kind !== 'task_run') {
      issues.push('Child evidence coverage belongs only on physical task Run observations.');
    }
    if (observation.kind !== 'task_run' && observation.identity?.parentObservationId === undefined) {
      issues.push(`${observation.kind} observations require a parentObservationId.`);
    }
    if (observation.turnAccounting?.disposition === 'owner'
      && observation.turnAccounting.ownerObservationId !== observation.identity?.observationId) {
      issues.push('A Turn accounting owner must bind its own observationId.');
    }
    if (observation.turnAccounting?.disposition === 'exclude_inherited'
      && observation.turnAccounting.ownerObservationId === observation.identity?.observationId) {
      issues.push('An excluded inherited Turn copy must bind a distinct owner observation.');
    }
    if (issues.length) throw new TypeError(`Invalid normalized observation: ${issues.join('; ')}`);
    return observation;
  },
};
