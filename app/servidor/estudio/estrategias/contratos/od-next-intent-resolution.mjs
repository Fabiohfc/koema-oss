// Porta de packages/contracts/src/prompts/od-next-intent-resolution.ts (OpenDesign, Apache-2.0).
// Leitor histórico da identidade de Turn persistido; o schema zod virou validação explícita.
import {
  indexCanonicalXmlChildren,
  parseCanonicalXml,
  requireCanonicalXmlAttribute,
  requireCanonicalXmlElement,
  requireCanonicalXmlText,
  serializeCanonicalXml,
} from './canonical-xml.mjs';

// porta de packages/contracts/src/prompts/od-next-intent-resolution.ts:14
export const OD_NEXT_INTENT_RESOLUTION_TURN_SCHEMA = 'open-design.od-next-intent-resolution-turn/v1';

const SHA256 = /^[a-f0-9]{64}$/;
const TURN_KEYS = [
  'taskExecutionId', 'stage', 'taskRunIndex', 'sourceRunId',
  'promptBundleSha256', 'sourceResultSha256', 'payload',
];

// porta de packages/contracts/src/prompts/od-next-intent-resolution.ts:17 (OdNextIntentResolutionTurnV1Schema.parse)
function parseTurnShape(value) {
  const valid = value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every((key) => TURN_KEYS.includes(key))
    && typeof value.taskExecutionId === 'string' && value.taskExecutionId.length > 0
    && (value.stage === 'request' || value.stage === 'clarification')
    && Number.isSafeInteger(value.taskRunIndex) && value.taskRunIndex > 0
    && typeof value.sourceRunId === 'string' && value.sourceRunId.length > 0
    && typeof value.promptBundleSha256 === 'string' && SHA256.test(value.promptBundleSha256)
    && typeof value.sourceResultSha256 === 'string' && SHA256.test(value.sourceResultSha256)
    && typeof value.payload === 'string' && value.payload.length > 0;
  if (!valid) throw new TypeError('Invalid OD Next intent resolution Turn.');
  return Object.fromEntries(TURN_KEYS.map((key) => [key, value[key]]));
}

// porta de packages/contracts/src/prompts/od-next-intent-resolution.ts:30
export function serializeOdNextIntentResolutionTurnV1(value) {
  const input = parseTurnShape(value);
  return serializeCanonicalXml({
    kind: 'element',
    tag: 'open_design_intent_resolution_turn',
    attributes: [
      ['schema', OD_NEXT_INTENT_RESOLUTION_TURN_SCHEMA],
      ['purpose', 'intent_resolution'],
      ['task_execution_id', input.taskExecutionId],
      ['stage', input.stage],
      ['task_run_index', String(input.taskRunIndex)],
      ['source_run_id', input.sourceRunId],
      ['prompt_bundle_sha256', input.promptBundleSha256],
      ['source_result_sha256', input.sourceResultSha256],
    ],
    children: [{ kind: 'text', tag: 'payload', text: input.payload }],
  });
}

// porta de packages/contracts/src/prompts/od-next-intent-resolution.ts:49
export function parseOdNextIntentResolutionTurnV1(source) {
  const root = requireCanonicalXmlElement(parseCanonicalXml(source), 'intent resolution turn');
  const attribute = (name) => requireCanonicalXmlAttribute(root, name, 'intent resolution turn');
  const children = indexCanonicalXmlChildren(root, ['payload'], 'intent resolution turn');
  const input = parseTurnShape({
    taskExecutionId: attribute('task_execution_id'),
    stage: attribute('stage'),
    taskRunIndex: Number(attribute('task_run_index')),
    sourceRunId: attribute('source_run_id'),
    promptBundleSha256: attribute('prompt_bundle_sha256'),
    sourceResultSha256: attribute('source_result_sha256'),
    payload: requireCanonicalXmlText(children.get('payload'), 'payload').text,
  });
  if (serializeOdNextIntentResolutionTurnV1(input) !== source) {
    throw new TypeError('Continuation final text identity does not match its task Run mapping.');
  }
  return input;
}
