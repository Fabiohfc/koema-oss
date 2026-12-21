// Porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts (OpenDesign, Apache-2.0):
// Prompt Bundle v1 (legado, só leitura de linhas persistidas) e o Turn de continuação v1.

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:3
export const OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1 = 'open-design.od-next-prompt-bundle/v1';
// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:5
export const OD_NEXT_REQUEST_TURN_SCHEMA_V1 = 'open-design.od-next-request-turn/v1';
// porta de packages/contracts/src/prompts/od-next-production-marker.ts:4
// Identidade só do host para o texto incremental de retomada; nunca vai embrulhado ao modelo.
export const OD_NEXT_RESUME_REQUEST_SCHEMA = 'open-design.od-next-resume-request/v1';

const BUNDLE_BLOCKS = [
  ['system_prompt', 'systemPrompt'],
  ['user_prompt', 'userPrompt'],
  ['task_config', 'taskConfig'],
  ['context', 'context'],
];
const TURN_STAGES = new Set(['clarification', 'contract_repair', 'production']);
const XML_ATTRIBUTE_ENTITIES = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  quot: '"',
};

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:43
function assertXmlText(value, field) {
  if (typeof value !== 'string') {
    throw new TypeError(field + ' must be a string.');
  }
  const normalized = value.replace(/\r\n?/g, '\n');
  for (const character of normalized) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (
      codePoint === 0x09
      || codePoint === 0x0a
      || (codePoint >= 0x20 && codePoint <= 0xd7ff)
      || (codePoint >= 0xe000 && codePoint <= 0xfffd)
      || (codePoint >= 0x10000 && codePoint <= 0x10ffff)
    ) {
      continue;
    }
    throw new TypeError(field + ' contains a character forbidden by XML 1.0.');
  }
  return normalized;
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:64
function requireNonBlank(value, field) {
  const normalized = assertXmlText(value, field);
  if (!normalized.trim()) throw new TypeError(field + ' must not be empty.');
  return normalized;
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:70
function escapeXmlAttribute(value, field) {
  return assertXmlText(value, field)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:79
function unescapeXmlAttribute(value, field) {
  if (/&(?!amp;|apos;|gt;|lt;|quot;)/.test(value)) {
    throw new TypeError(field + ' contains an unsupported or unescaped XML entity.');
  }
  const decoded = value.replace(/&([a-z]+);/g, (_whole, entity) => {
    const replacement = XML_ATTRIBUTE_ENTITIES[entity];
    if (replacement === undefined) {
      throw new TypeError(field + ' contains an unsupported XML entity.');
    }
    return replacement;
  });
  return assertXmlText(decoded, field);
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:93
function cdata(value, field) {
  return '<![CDATA[' + assertXmlText(value, field).replaceAll(']]>', ']]]]><![CDATA[>') + ']]>';
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:97
function renderBlock(tag, value, field) {
  return '  <' + tag + '>\n    ' + cdata(value, field) + '\n  </' + tag + '>';
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:101
export function serializeOdNextPromptBundleV1(input) {
  requireNonBlank(input.systemPrompt, 'systemPrompt');
  return [
    '<open_design_prompt_bundle schema="' + OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1 + '">',
    ...BUNDLE_BLOCKS.map(([tag, field]) => renderBlock(tag, input[field], field)),
    '</open_design_prompt_bundle>',
  ].join('\n');
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:112
class CanonicalXmlCursor {
  constructor(source) {
    this.source = source;
    this.offset = 0;
  }

  consume(literal) {
    if (!this.source.startsWith(literal, this.offset)) {
      throw new TypeError(
        'Non-canonical XML at byte ' + this.offset + '; expected ' + literal + '.',
      );
    }
    this.offset += literal.length;
  }

  cdata(field) {
    const chunks = [];
    do {
      this.consume('<![CDATA[');
      const end = this.source.indexOf(']]>', this.offset);
      if (end < 0) throw new TypeError(field + ' has an unterminated CDATA section.');
      chunks.push(this.source.slice(this.offset, end));
      this.offset = end + 3;
    } while (this.source.startsWith('<![CDATA[', this.offset));
    return assertXmlText(chunks.join(''), field);
  }

  attributeUntil(suffix, field) {
    const end = this.source.indexOf(suffix, this.offset);
    if (end < 0) throw new TypeError(field + ' is missing its closing delimiter.');
    const encoded = this.source.slice(this.offset, end);
    this.offset = end + suffix.length;
    return unescapeXmlAttribute(encoded, field);
  }

  done() {
    return this.offset === this.source.length;
  }
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:151
export function parseOdNextPromptBundleV1(source) {
  const cursor = new CanonicalXmlCursor(assertXmlText(source, 'bundle'));
  cursor.consume(
    '<open_design_prompt_bundle schema="' + OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1 + '">\n',
  );
  const result = {};
  for (const [tag, field] of BUNDLE_BLOCKS) {
    cursor.consume('  <' + tag + '>\n    ');
    result[field] = cursor.cdata(field);
    cursor.consume('\n  </' + tag + '>\n');
  }
  cursor.consume('</open_design_prompt_bundle>');
  if (!cursor.done()) throw new TypeError('Prompt Bundle has bytes outside its root.');
  if (serializeOdNextPromptBundleV1(result) !== source) {
    throw new TypeError('Prompt Bundle is not in canonical form.');
  }
  return result;
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:171
export function serializeOdNextRequestTurnV1(input) {
  const taskExecutionId = requireNonBlank(input.taskExecutionId, 'taskExecutionId');
  if (!TURN_STAGES.has(input.stage)) {
    throw new TypeError('OD Next request Turn supports only existing continuation stages.');
  }
  if (!Number.isSafeInteger(input.taskRunIndex) || input.taskRunIndex <= 0) {
    throw new TypeError('taskRunIndex must be a positive safe integer.');
  }
  return [
    '<open_design_request_turn schema="' + OD_NEXT_REQUEST_TURN_SCHEMA_V1
      + '" task_execution_id="' + escapeXmlAttribute(taskExecutionId, 'taskExecutionId')
      + '" stage="' + input.stage + '" task_run_index="' + input.taskRunIndex + '">',
    '  <payload>\n    ' + cdata(input.payload, 'payload') + '\n  </payload>',
    '</open_design_request_turn>',
  ].join('\n');
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle.ts:190
export function parseOdNextRequestTurnV1(source) {
  const cursor = new CanonicalXmlCursor(assertXmlText(source, 'turn'));
  cursor.consume(
    '<open_design_request_turn schema="' + OD_NEXT_REQUEST_TURN_SCHEMA_V1
      + '" task_execution_id="',
  );
  const taskExecutionId = cursor.attributeUntil('" stage="', 'taskExecutionId');
  const stage = cursor.attributeUntil('" task_run_index="', 'stage');
  const taskRunIndexText = cursor.attributeUntil('">\n', 'taskRunIndex');
  if (!TURN_STAGES.has(stage)) {
    throw new TypeError('OD Next request Turn supports only existing continuation stages.');
  }
  if (!/^[1-9][0-9]*$/.test(taskRunIndexText)) {
    throw new TypeError('taskRunIndex must use canonical positive integer syntax.');
  }
  cursor.consume('  <payload>\n    ');
  const payload = cursor.cdata('payload');
  cursor.consume('\n  </payload>\n</open_design_request_turn>');
  if (!cursor.done()) throw new TypeError('Request Turn has bytes outside its root.');
  const parsed = {
    taskExecutionId,
    stage,
    taskRunIndex: Number(taskRunIndexText),
    payload,
  };
  if (serializeOdNextRequestTurnV1(parsed) !== source) {
    throw new TypeError('Request Turn is not in canonical form.');
  }
  return parsed;
}
