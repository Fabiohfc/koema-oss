// Porta de apps/daemon/src/agent-protocol/codex-app-server/thread-cleanup.ts:7
export function codexHistoryCapabilities(userAgent) {
  const version = typeof userAgent === 'string'
    ? /^[^/\s]+\/(\d+)\.(\d+)\.(\d+)(?:\s|$)/u.exec(userAgent)
    : null;
  if (!version) return { paginated: false, legacy: false };

  const [, major, minor, patch] = version;
  return {
    paginated: Number(major) > 0 || Number(minor) >= 146,
    legacy: Number(major) > 0
      || Number(minor) > 153
      || (Number(minor) === 153 && Number(patch) >= 4),
  };
}
