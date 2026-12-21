// Porta de apps/daemon/src/runtimes/opencode-permissions.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { agentCapabilities } from './capabilities.mjs';

// porta de apps/daemon/src/runtimes/opencode-permissions.ts:4
export const OPENCODE_SKIP_PERMISSIONS_FLAG = '--dangerously-skip-permissions';
// porta de apps/daemon/src/runtimes/opencode-permissions.ts:5
export const OPENCODE_WORKSPACE_DIR_FLAG = '--dir';

// porta de apps/daemon/src/runtimes/opencode-permissions.ts:7
export const OPENCODE_PERMISSION_CAPABILITY = {
  helpArgs: ['run', '--help'],
  capabilityFlags: {
    [OPENCODE_SKIP_PERMISSIONS_FLAG]: 'skipPermissions',
  },
};

// porta de apps/daemon/src/runtimes/opencode-permissions.ts:14
export function appendOpenCodePermissionBypass(args, agentId) {
  if (agentCapabilities.get(agentId)?.skipPermissions) {
    args.push(OPENCODE_SKIP_PERMISSIONS_FLAG);
  }
}

/**
 * Pin OpenCode's workspace to the resolved project directory.
 *
 * OpenCode does not treat its process cwd as the project: it walks up to the
 * nearest enclosing git root and adopts THAT as the worktree (verified with
 * `opencode debug scrap`, whose every registered project is a git root). A
 * managed project directory is not a git repository, and a development install
 * keeps the daemon data directory under the repository root — so OpenCode walks
 * past the project and adopts the whole Open Design checkout.
 *
 * The consequences are all silent: the agent names the repository root as its
 * workspace and writes the deliverable there, the project directory stays
 * empty, `snapshotProjectArtifactsAsync(cwd)` sees nothing, and the Run reports
 * `no_artifact`. `permission.external_directory` cannot catch it either — once
 * the repository is the worktree, writing inside it is an in-project write.
 *
 * Sent unconditionally, matching the BYOK OpenCode definition that already
 * carried this workaround. Gating it on the `--help` capability probe would
 * turn a missing flag back into the silent data-loss bug; an OpenCode build
 * without `--dir` should fail loudly at spawn instead.
 */
// porta de apps/daemon/src/runtimes/opencode-permissions.ts:41
export function appendOpenCodeWorkspaceDir(
  args,
  cwd,
) {
  if (typeof cwd !== 'string' || cwd.length === 0) return;
  args.push(OPENCODE_WORKSPACE_DIR_FLAG, cwd);
}
