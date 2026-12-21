const WRITE_TOOLS = new Set(['Write', 'create_file', 'Edit', 'str_replace_edit', 'MultiEdit', 'multi_edit']);

// porta de apps/daemon/src/runtimes/run-artifacts.ts:54
function extractToolFilePath(input) {
  if (!input || typeof input !== 'object') return null;
  if (typeof input.file_path === 'string' && input.file_path) return input.file_path;
  if (typeof input.path === 'string' && input.path) return input.path;
  return null;
}

// porta de apps/daemon/src/runtimes/run-artifacts.ts:103
function isDesignSystemFile(filePath) {
  const lower = filePath.toLowerCase();
  return lower.endsWith('/design.md') || lower === 'design.md';
}

// porta de apps/daemon/src/runtimes/run-artifacts.ts:151
function collectWrittenPaths(events, predicate) {
  if (!events || events.length === 0) return new Set();
  const results = new Map();
  for (const record of events) {
    if (record?.event !== 'agent') continue;
    const data = record.data;
    if (data?.type !== 'tool_result' || typeof data.toolUseId !== 'string') continue;
    results.set(data.toolUseId, data.isError === true);
  }
  const paths = new Set();
  for (const record of events) {
    if (record?.event !== 'agent') continue;
    const data = record.data;
    if (data?.type !== 'tool_use' || !WRITE_TOOLS.has(data.name)) continue;
    const filePath = extractToolFilePath(data.input);
    if (!filePath || !predicate(filePath) || typeof data.id !== 'string') continue;
    if (!results.has(data.id) || results.get(data.id)) continue;
    paths.add(filePath);
  }
  return paths;
}

// porta de apps/daemon/src/runtimes/run-artifacts.ts:190
export function didRunCreateDesignSystemFile(events = []) {
  return collectWrittenPaths(events, isDesignSystemFile).size > 0;
}
