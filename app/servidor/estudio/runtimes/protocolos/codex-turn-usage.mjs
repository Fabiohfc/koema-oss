// Porta de apps/daemon/src/observability/codex-turn-usage.ts:1
// Uso por chamada (`last`), deduplicado pelos contadores cumulativos do provedor dentro de um Turn explícito.

// porta de apps/daemon/src/observability/codex-turn-usage.ts:3
const row = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

// porta de apps/daemon/src/observability/codex-turn-usage.ts:6
export function createCodexTurnUsage() {
  let turnId = '';
  let invalid = false;
  let previousTotal = -1;
  let result = { input: 0, output: 0, total: 0, modelCalls: 0 };
  const seen = new Set();
  return {
    start(id) {
      turnId = id;
      invalid = !id;
      previousTotal = -1;
      seen.clear();
      result = { input: 0, output: 0, total: 0, modelCalls: 0 };
    },
    add(id, tokenUsage) {
      const usage = row(tokenUsage);
      const total = row(usage.total);
      const last = row(usage.last);
      const counters = [last.inputTokens, last.outputTokens, last.totalTokens, total.totalTokens];
      const badCounter = counters.some((v) => typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0);
      if (!turnId || id !== turnId || badCounter) invalid = true;
      if (Number(total.totalTokens) < previousTotal) invalid = true;
      if (invalid) return null;
      const fingerprint = JSON.stringify([total.inputTokens, total.outputTokens, total.totalTokens]);
      if (!seen.has(fingerprint)) {
        seen.add(fingerprint);
        result.input += Number(last.inputTokens);
        result.output += Number(last.outputTokens);
        result.total += Number(last.totalTokens);
        result.modelCalls += 1;
      }
      previousTotal = Number(total.totalTokens);
      return { ...result };
    },
  };
}

// porta de apps/daemon/src/observability/codex-turn-usage.ts:31
export function codexTurnUsageFromEvents(events) {
  let result = null;
  for (const event of events) {
    const data = row(event.data);
    if (event.event !== 'agent' || data.type !== 'usage' || !('evaluationTurnUsage' in data)) continue;
    const usage = row(data.evaluationTurnUsage);
    const valid = ['input', 'output', 'total', 'modelCalls'].every((key) =>
      typeof usage[key] === 'number' && Number.isSafeInteger(usage[key]) && Number(usage[key]) >= 0);
    result = valid ? usage : null;
  }
  return result;
}
