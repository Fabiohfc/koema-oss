// Porta de packages/contracts/src/api/question-form-markup.ts — detector de `<question-form>` renderizável que o
// `listProjectsAwaitingInput` do OD (db.ts:2029) usa para o latch reversível `needs_input` da marca (OD067).
// shortcut: sem `chatProtocolSkipRanges` (forms dentro de cerca de código/protocolo do chat também contam);
// portar `artifacts/chat-protocol-context.ts` quando o Estúdio renderizar o protocolo do chat do OD.

// porta de packages/contracts/src/api/question-form-markup.ts:36
export const QUESTION_FORM_OPEN_RE = /<(question-form|ask-question)\b[^>]*>/i;

// porta de packages/contracts/src/api/question-form-markup.ts:51
export function questionFormBodyIsRenderable(body) {
  const trimmed = typeof body === 'string' ? body.trim() : '';
  if (!trimmed) return false;
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  let data;
  try {
    data = JSON.parse(stripped);
  } catch {
    return legacyQuestionFormBodyIsRenderable(body);
  }
  if (!data || typeof data !== 'object') return false;
  const questions = Array.isArray(data) ? data : data.questions;
  return Array.isArray(questions) && questions.some(q => q && typeof q === 'object');
}

// porta de packages/contracts/src/api/question-form-markup.ts:77
function legacyQuestionFormBodyIsRenderable(body) {
  const childRe = /<(question-select|question-text)\b([^>]*?)(\/?)>/gi;
  let cursor = 0;
  let questionCount = 0;
  let match;
  while ((match = childRe.exec(body)) !== null) {
    if (body.slice(cursor, match.index).trim()) return false;
    const tagName = (match[1] ?? '').toLowerCase();
    const selfClosing = match[3] === '/';
    const openEnd = match.index + match[0].length;
    let inner = '';
    let nextCursor = openEnd;
    if (!selfClosing) {
      const closeTag = `</${tagName}>`;
      const closeIdx = findQuestionFormCloseTag(body, openEnd, closeTag);
      if (closeIdx === -1) return false;
      inner = body.slice(openEnd, closeIdx);
      nextCursor = closeIdx + closeTag.length;
    }
    if (tagName === 'question-select') {
      if (!legacySelectOptionsAreRenderable(inner)) return false;
    } else if (/<[^>]+>/.test(inner)) {
      return false;
    }
    questionCount += 1;
    cursor = nextCursor;
    childRe.lastIndex = nextCursor;
  }
  return questionCount > 0 && !body.slice(cursor).trim();
}

// porta de packages/contracts/src/api/question-form-markup.ts:108
function legacySelectOptionsAreRenderable(inner) {
  const optionRe = /<option\b([^>]*)>([\s\S]*?)<\/option\s*>/gi;
  let cursor = 0;
  let optionCount = 0;
  let sawLeadingText = false;
  let match;
  while ((match = optionRe.exec(inner)) !== null) {
    const rawBetween = inner.slice(cursor, match.index);
    if (/<[^>]+>/.test(rawBetween)) return false;
    const between = rawBetween.trim();
    if (between) {
      if (optionCount > 0 || sawLeadingText) return false;
      sawLeadingText = true;
    }
    const label = (match[2] ?? '').trim();
    if (!label || /<[^>]+>/.test(label)) return false;
    optionCount += 1;
    cursor = match.index + match[0].length;
  }
  const trailing = inner.slice(cursor);
  return optionCount > 0 && !/<[^>]+>/.test(trailing) && !trailing.trim();
}

// porta de packages/contracts/src/api/question-form-markup.ts:138
export function findQuestionFormCloseTag(text, from, closeTag) {
  const closeLower = closeTag.toLowerCase();
  const tagLen = closeTag.length;
  const maxStart = text.length - tagLen;
  for (let i = from; i <= maxStart; i++) {
    if (text.slice(i, i + tagLen).toLowerCase() === closeLower) return i;
  }
  return -1;
}

// porta de packages/contracts/src/api/question-form-markup.ts:159
function findNestedQuestionFormOpen(text, from, until) {
  if (until <= from) return -1;
  const nested = QUESTION_FORM_OPEN_RE.exec(text.slice(from, until));
  return nested ? from + nested.index : -1;
}

// porta de packages/contracts/src/api/question-form-markup.ts:182
export function emittedRenderableQuestionForm(text) {
  return countRenderableQuestionForms(text) > 0;
}

// porta de packages/contracts/src/api/question-form-markup.ts:225 (sem as faixas protegidas — ver shortcut no topo)
export function scanQuestionForms(text) {
  const scan = { renderable: 0, unrenderable: 0, unterminated: false };
  if (typeof text !== 'string' || !text) return scan;
  let cursor = 0;
  while (cursor < text.length) {
    const m = QUESTION_FORM_OPEN_RE.exec(text.slice(cursor));
    if (!m) return scan;
    const tagName = (m[1] ?? 'question-form').toLowerCase();
    const closeTag = `</${tagName}>`;
    const openStart = cursor + m.index;
    const openEnd = openStart + m[0].length;
    const closeIdx = findQuestionFormCloseTag(text, openEnd, closeTag);
    if (closeIdx === -1) {
      const resumeAt = findNestedQuestionFormOpen(text, openEnd, text.length);
      if (resumeAt === -1) {
        scan.unterminated = true;
        return scan;
      }
      cursor = resumeAt;
      continue;
    }
    if (questionFormBodyIsRenderable(text.slice(openEnd, closeIdx))) {
      scan.renderable += 1;
      cursor = closeIdx + closeTag.length;
      continue;
    }
    const resumeAt = findNestedQuestionFormOpen(text, openEnd, closeIdx);
    if (resumeAt === -1) {
      scan.unrenderable += 1;
      cursor = closeIdx + closeTag.length;
      continue;
    }
    cursor = resumeAt;
  }
  return scan;
}

// porta de packages/contracts/src/api/question-form-markup.ts:275
export function countRenderableQuestionForms(text) {
  return scanQuestionForms(text).renderable;
}
