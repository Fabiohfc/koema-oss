import catalogData from './brief_catalog.json' with { type: 'json' };

function freezeCatalog(catalog) {
  for (const questions of Object.values(catalog)) {
    for (const question of questions) {
      for (const option of question.options) Object.freeze(option);
      Object.freeze(question.options);
      Object.freeze(question);
    }
    Object.freeze(questions);
  }
  return Object.freeze(catalog);
}

export const openDesignBriefCatalog = freezeCatalog(catalogData);

function answerSummary(artifactType, answers) {
  const lines = openDesignBriefCatalog[artifactType]
    .map((question) => {
      const selected = answers[question.id]?.[0];
      const label = question.options.find((option) => option.id === selected)?.label;
      return label ? `${question.label}: ${label}` : null;
    })
    .filter(Boolean);
  return lines.length > 0
    ? lines.join('\n')
    : 'No Brief decisions have been confirmed yet.';
}

function normalizeAnswer(question, value) {
  const answer = typeof value === 'string'
    ? [value]
    : Array.isArray(value) && value.every((entry) => typeof entry === 'string')
      ? value
      : null;
  if (!answer || answer.length !== 1) return null;
  return question.options.some((option) => option.id === answer[0])
    ? Object.freeze([...answer])
    : null;
}

export function collectOpenDesignBrief(input) {
  const definitions = openDesignBriefCatalog[input.artifactType];
  if (!definitions) throw new Error('artifactType inválido');
  const source = input.knownAnswers ?? {};
  const answers = {};
  for (const question of definitions) {
    const answer = normalizeAnswer(question, source[question.id]);
    if (answer) answers[question.id] = answer;
  }
  if (input.skip) {
    for (const question of definitions) {
      answers[question.id] ??= Object.freeze([question.defaultOptionId]);
    }
  }
  const questions = definitions.filter((question) => answers[question.id] === undefined);
  return Object.freeze({
    artifactType: input.artifactType,
    decisionSource: 'open-design-shared-brief-v1',
    questions: Object.freeze([...questions]),
    answers: Object.freeze({ ...answers }),
    summary: answerSummary(input.artifactType, answers),
    complete: questions.length === 0,
  });
}
