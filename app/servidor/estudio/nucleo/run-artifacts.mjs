// Porta de apps/daemon/src/runtimes/run-artifacts.ts (Open Design @ac476788b, Apache-2.0).
// Recorte: só countNewArtifacts e o que essas funções usam do mesmo arquivo.
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.

// Tool names cover Claude-style, Codex-style, and the ACP/MCP shapes
// the daemon proxies. Keep aligned with the web-side `WRITE_NAMES` /
// `EDIT_NAMES` sets in `apps/web/src/runtime/file-ops.ts`.
// Exported so the incremental side-effect ledger
// (`run-lifecycle-analytics.ts`) pairs write/edit tool calls by the same
// tool-name set the batch counter uses, keeping the two in lock-step.
export const WRITE_OR_EDIT_TOOL_NAMES = new Set([
  'Write',
  'create_file',
  'Edit',
  'str_replace_edit',
  'MultiEdit',
  'multi_edit',
]);

// Exported so the incremental ledger extracts the written path identically.
// porta de apps/daemon/src/runtimes/run-artifacts.ts:54
export function extractToolFilePath(input) {
  if (!input || typeof input !== 'object') return null;
  const obj = input;
  if (typeof obj.file_path === 'string' && obj.file_path) return obj.file_path;
  if (typeof obj.path === 'string' && obj.path) return obj.path;
  return null;
}

// Artifact-output file extensions. HTML covers prototypes / live artifacts /
// slide decks; the media sets mirror the canonical kind classifier in
// `projects.ts` (`.image` / `.video` / `.audio` buckets) so the counter agrees
// with how the rest of the app classifies generated files.
const ARTIFACT_EXTENSIONS = new Set([
  '.html',
  '.htm',
  // image
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  // SVG renders as a user-facing artifact (`kindFor` buckets it as `sketch`,
  // and the daemon / web artifact manifests treat `image/svg+xml` as a
  // renderable output), so a run that writes only `logo.svg` must not report
  // artifact_count: 0.
  '.svg',
  // video
  '.mp4',
  '.mov',
  '.webm',
  // audio
  '.mp3',
  '.wav',
  '.m4a',
]);

// Exported so the agent-agnostic filesystem artifact counter
// (`run-artifact-fs.ts`) classifies files by the exact same extension set the
// tool-stream counter uses, keeping the two definitions of "artifact" aligned.
// porta de apps/daemon/src/runtimes/run-artifacts.ts:94
export function isArtifactPath(path) {
  const lower = path.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return false;
  return ARTIFACT_EXTENSIONS.has(lower.slice(dot));
}

// Join key the daemon-stream uses for tool_use → tool_result pairing.
// Claude / Codex / ACP all stamp the same `id` onto the `tool_use`
// event and reference it via `toolUseId` on the subsequent
// `tool_result`; see `apps/daemon/src/langfuse-bridge.ts#collectToolCalls`
// for the canonical implementation.
// porta de apps/daemon/src/runtimes/run-artifacts.ts:128
export function readToolUseId(data) {
  if (!data || typeof data !== 'object') return null;
  const obj = data;
  return typeof obj.id === 'string' && obj.id ? obj.id : null;
}

// porta de apps/daemon/src/runtimes/run-artifacts.ts:134
export function readToolResultId(data) {
  if (!data || typeof data !== 'object') return null;
  const obj = data;
  return typeof obj.toolUseId === 'string' && obj.toolUseId
    ? obj.toolUseId
    : null;
}

// porta de apps/daemon/src/runtimes/run-artifacts.ts:142
export function readToolResultIsError(data) {
  if (!data || typeof data !== 'object') return false;
  return (data).isError === true;
}

// Generic write counter shared by all three predicates. Returns the
// set of distinct paths the run successfully wrote / edited that
// match `predicate`. Failure-pairing semantics match
// `countNewArtifacts` so the counters stay aligned.
// porta de apps/daemon/src/runtimes/run-artifacts.ts:151
function collectWrittenPathsMatching(
  events,
  predicate,
) {
  if (!events || events.length === 0) return new Set();
  const resultByToolUseId = new Map();
  for (const rec of events) {
    if (rec?.event !== 'agent') continue;
    const data = rec.data;
    if (data?.type !== 'tool_result') continue;
    const id = readToolResultId(rec.data);
    if (!id) continue;
    resultByToolUseId.set(id, { isError: readToolResultIsError(rec.data) });
  }
  const writtenPaths = new Set();
  for (const rec of events) {
    if (rec?.event !== 'agent') continue;
    const data = rec.data;
    if (data?.type !== 'tool_use') continue;
    if (typeof data.name !== 'string') continue;
    if (!WRITE_OR_EDIT_TOOL_NAMES.has(data.name)) continue;
    const path = extractToolFilePath(data.input);
    if (!path) continue;
    if (!predicate(path)) continue;
    const toolUseId = readToolUseId(rec.data);
    if (!toolUseId) continue;
    const outcome = resultByToolUseId.get(toolUseId);
    if (!outcome) continue;
    if (outcome.isError) continue;
    writtenPaths.add(path);
  }
  return writtenPaths;
}

// Count of distinct artifact files (HTML + image/video/audio) the run
// successfully wrote or edited. Fed into `run_finished.artifact_count`.
// Failure-pairing + path-dedup semantics come from the shared
// `collectWrittenPathsMatching` helper (a tool_use whose tool_result reports
// `isError` does not count; a file written then edited counts once).
// porta de apps/daemon/src/runtimes/run-artifacts.ts:211
export function countNewArtifacts(events) {
  return collectWrittenPathsMatching(events, isArtifactPath).size;
}
