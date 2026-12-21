// Porta de apps/daemon/src/mcp.ts:68-69,221-288.
const DEFAULT_MCP_STDIO_IDLE_EXIT_MS = 30 * 60 * 1000;
const MAX_MCP_STDIO_IDLE_EXIT_MS = 24 * 60 * 60 * 1000;

export function _resolveMcpStdioIdleExitMs(env = process.env) {
  const raw = env.OD_MCP_STDIO_IDLE_EXIT_MS?.trim();
  const parsed = Number(raw);

  if (!raw || !Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_MCP_STDIO_IDLE_EXIT_MS;
  }

  return Math.min(MAX_MCP_STDIO_IDLE_EXIT_MS, Math.floor(parsed));
}

export function _createMcpIdleExitController({
  idleMs,
  onIdle,
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout,
}) {
  let timer = null;
  let inFlight = 0;
  let disposed = false;

  const clear = () => {
    if (timer) {
      clearTimeoutImpl(timer);
      timer = null;
    }
  };

  const schedule = () => {
    if (disposed || idleMs <= 0) return;
    clear();
    timer = setTimeoutImpl(() => {
      timer = null;
      if (disposed) return;
      if (inFlight > 0) {
        schedule();
        return;
      }
      disposed = true;
      onIdle();
    }, idleMs);
    timer.unref?.();
  };

  schedule();

  return {
    noteActivity() {
      schedule();
    },
    async trackRequest(fn) {
      if (disposed) return fn();

      inFlight += 1;
      schedule();
      try {
        return await fn();
      } finally {
        inFlight -= 1;
        if (inFlight === 0) schedule();
      }
    },
    dispose() {
      disposed = true;
      clear();
    },
  };
}
