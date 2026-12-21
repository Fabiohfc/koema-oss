// Porta do razão incremental de efeitos colaterais de
// apps/daemon/src/runtimes/run-lifecycle-analytics.ts:142-366 (OpenDesign, Apache-2.0).
// O razão dobra cada evento NO MOMENTO da emissão, antes que o buffer limitado de
// `run.events` o descarte, para que a contagem de arquivos escritos sobreviva à Run inteira.
// As propriedades de analytics (PostHog) do mesmo arquivo não entram: a Koema não envia telemetria.
import {
  extractToolFilePath,
  isArtifactPath,
  readToolResultId,
  readToolResultIsError,
  readToolUseId,
  WRITE_OR_EDIT_TOOL_NAMES,
} from '../nucleo/run-artifacts.mjs';

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// porta de apps/daemon/src/runtimes/run-artifacts.ts:103
function isDesignSystemFile(path) {
  const lower = path.toLowerCase();
  return lower.endsWith('/design.md') || lower === 'design.md';
}

// porta de apps/daemon/src/runtimes/run-artifacts.ts:110
function isPreviewModulePath(path) {
  return /(^|\/)preview\/[^/]+\.html$/i.test(path.toLowerCase());
}

// porta de apps/daemon/src/runtimes/run-artifacts.ts:221 (countWrittenFiles sobre collectWrittenPathsMatching:155)
// Duplicado aqui porque nucleo/run-artifacts.mjs não exporta o coletor; mesma semântica de pareamento.
function countWrittenFiles(events) {
  if (!events || events.length === 0) return 0;
  const resultByToolUseId = new Map();
  for (const rec of events) {
    if (rec?.event !== 'agent' || rec.data?.type !== 'tool_result') continue;
    const id = readToolResultId(rec.data);
    if (!id) continue;
    resultByToolUseId.set(id, { isError: readToolResultIsError(rec.data) });
  }
  const writtenPaths = new Set();
  for (const rec of events) {
    if (rec?.event !== 'agent') continue;
    const data = rec.data;
    if (data?.type !== 'tool_use' || typeof data.name !== 'string') continue;
    if (!WRITE_OR_EDIT_TOOL_NAMES.has(data.name)) continue;
    const path = extractToolFilePath(data.input);
    const toolUseId = readToolUseId(rec.data);
    if (!path || !toolUseId) continue;
    const outcome = resultByToolUseId.get(toolUseId);
    if (!outcome || outcome.isError) continue;
    writtenPaths.add(path);
  }
  return writtenPaths.size;
}

// porta de apps/daemon/src/runtimes/run-lifecycle-analytics.ts:173
function emptyRunAdmissionEvidence() {
  return {
    attemptStarted: false,
    acp: false,
    promptSent: false,
    executionEvidenceSeen: false,
    terminalSeen: false,
  };
}

// porta de apps/daemon/src/runtimes/run-lifecycle-analytics.ts:183
export function createRunSideEffectLedger() {
  return {
    userVisibleOutputSeen: false,
    toolCallSeen: false,
    directArtifactEventSeen: false,
    liveArtifactSeen: false,
    artifactPaths: new Set(),
    writtenFilePaths: new Set(),
    designSystemFileWritten: false,
    previewModulePaths: new Set(),
    pendingWritePathById: new Map(),
    admissionEvidence: emptyRunAdmissionEvidence(),
  };
}

// porta de apps/daemon/src/runtimes/run-lifecycle-analytics.ts:198
function foldEventIntoRunAdmissionEvidence(ledger, record) {
  const event = record.event;
  const data = isRecord(record.data) ? record.data : null;
  if (event === 'run_retry_attempted' || event === 'run_resume_attempted') {
    ledger.admissionEvidence = emptyRunAdmissionEvidence();
    return;
  }
  if (event === 'start') {
    const acp = data?.agentId === 'amr' || data?.streamFormat === 'acp-json-rpc';
    ledger.admissionEvidence = {
      attemptStarted: true,
      acp,
      promptSent: !acp,
      executionEvidenceSeen: false,
      terminalSeen: false,
    };
    return;
  }
  const evidence = ledger.admissionEvidence;
  if (!evidence.attemptStarted || evidence.terminalSeen) return;
  if (event === 'error' || event === 'end') {
    evidence.terminalSeen = true;
    return;
  }
  if (data?.hostSynthesized === true) return;
  if (event === 'stdout') {
    if (evidence.promptSent && typeof data?.chunk === 'string' && data.chunk.length > 0) {
      evidence.executionEvidenceSeen = true;
    }
    return;
  }
  if (event === 'live_artifact') {
    if (evidence.promptSent) evidence.executionEvidenceSeen = true;
    return;
  }
  if (event !== 'agent' || !data) return;
  if (data.type === 'error') {
    evidence.terminalSeen = true;
    return;
  }
  if (data.type === 'status' && data.label === 'waiting_for_first_output') {
    evidence.promptSent = true;
    return;
  }
  if (!evidence.promptSent) return;
  if ((data.type === 'text_delta' || data.type === 'thinking_delta')
    && typeof data.delta === 'string' && data.delta.trim().length > 0) {
    evidence.executionEvidenceSeen = true;
  }
  if (data.type === 'status'
    && (data.label === 'tool_call' || data.label === 'tool_call_update')) {
    evidence.executionEvidenceSeen = true;
  }
  if (data.type === 'artifact' || data.type === 'live_artifact') {
    evidence.executionEvidenceSeen = true;
  }
  if (!evidence.acp && data.type === 'tool_use') evidence.executionEvidenceSeen = true;
}

// porta de apps/daemon/src/runtimes/run-lifecycle-analytics.ts:260
// Um tool_use de escrita pareado com tool_result SEM erro conta uma vez por caminho distinto.
export function foldEventIntoRunSideEffectLedger(ledger, record) {
  foldEventIntoRunAdmissionEvidence(ledger, record);
  const event = record?.event;
  const data = isRecord(record?.data) ? record.data : null;
  if (event === 'stdout') {
    const chunk = data?.chunk;
    if (typeof chunk === 'string' ? chunk.length > 0 : chunk !== undefined) {
      ledger.userVisibleOutputSeen = true;
    }
  }
  if (event === 'live_artifact') ledger.liveArtifactSeen = true;
  if (!data) return;
  if (data.type === 'text_delta' || data.type === 'thinking_delta') {
    if (typeof data.delta === 'string' && data.delta.length > 0) {
      ledger.userVisibleOutputSeen = true;
    }
  }
  if (data.type === 'live_artifact') ledger.liveArtifactSeen = true;
  if (data.type === 'artifact') ledger.directArtifactEventSeen = true;
  if (data.type === 'tool_use') {
    ledger.toolCallSeen = true;
    if (event !== 'agent') return;
    if (typeof data.name !== 'string') return;
    if (!WRITE_OR_EDIT_TOOL_NAMES.has(data.name)) return;
    const path = extractToolFilePath(data.input);
    const id = readToolUseId(data);
    if (!path || !id) return;
    ledger.pendingWritePathById.set(id, path);
  } else if (data.type === 'tool_result' && event === 'agent') {
    const id = readToolResultId(data);
    if (!id) return;
    const path = ledger.pendingWritePathById.get(id);
    // tool_result sem escrita pendente (Read/Bash/…) é descartado: mantém o razão limitado.
    if (path === undefined) return;
    ledger.pendingWritePathById.delete(id);
    if (readToolResultIsError(data)) return;
    ledger.writtenFilePaths.add(path);
    if (isArtifactPath(path)) ledger.artifactPaths.add(path);
    if (isDesignSystemFile(path)) ledger.designSystemFileWritten = true;
    if (isPreviewModulePath(path)) ledger.previewModulePaths.add(path);
  }
}

// porta de apps/daemon/src/runtimes/run-lifecycle-analytics.ts:358
// Contagem de arquivos escritos que sobrevive ao corte do buffer; sem razão, varre os eventos.
export function runFilesWrittenForRun(run) {
  if (run?.sideEffectLedger) return run.sideEffectLedger.writtenFilePaths.size;
  return countWrittenFiles(Array.isArray(run?.events) ? run.events : []);
}
