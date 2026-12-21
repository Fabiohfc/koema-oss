// Porta de apps/daemon/src/runtimes/defs/deepseek-harness.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { DEFAULT_MODEL_OPTION } from './shared.mjs';
import {
  parseDshProfileModelsOutput,
  parseDshProfileProbeOutput,
} from '../protocolos/dsh-profile.mjs';

// porta de apps/daemon/src/runtimes/defs/deepseek-harness.ts:11
function parseModels(stdout) {
  const catalog = parseDshProfileModelsOutput(stdout);
  if (!catalog) return null;
  return [
    DEFAULT_MODEL_OPTION,
    ...catalog.map((model) => ({
      id: `${model.provider}/${model.id}`,
      label: `${model.name} · ${model.provider_name}`,
      ...(model.reasoning_options?.length
        ? {
            reasoningOptions: model.reasoning_options.map((effort) => ({
              id: effort.id,
              label: effort.name,
              ...(effort.default === true ? { default: true } : {}),
            })),
          }
        : {}),
    })),
  ];
}

// porta de apps/daemon/src/runtimes/defs/deepseek-harness.ts:32
export function hasOpenDesignProfile(env) {
  return existsSync(path.join(resolveOpenDesignProfileDir(env), 'package.json'));
}

// porta de apps/daemon/src/runtimes/defs/deepseek-harness.ts:36
export function resolveOpenDesignProfileDir(env) {
  const configuredHome = env.DSH_HOME?.trim();
  const dshHome = configuredHome
    ? path.resolve(configuredHome)
    : path.join(homedir(), '.dsh');
  return path.join(dshHome, 'profiles', 'open-design');
}

// porta de apps/daemon/src/runtimes/defs/deepseek-harness.ts:44
const DSH_VERSION_RE = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/u;

// porta de apps/daemon/src/runtimes/defs/deepseek-harness.ts:46
export function parseDeepSeekHarnessVersion(raw) {
  return DSH_VERSION_RE.exec(raw.trim())?.[1] ?? null;
}

// porta de apps/daemon/src/runtimes/defs/deepseek-harness.ts:50
export const deepseekHarnessAgentDef = {
  id: 'deepseek-harness',
  name: 'DeepSeek Harness',
  bin: 'dsh',
  versionArgs: ['--version'],
  versionPolicy: {
    // `dsh` is published as a stream of release candidates whose sibling
    // packages peer-require each other, so the version our own installer
    // hands the user moves with upstream. Naming one of them made every user
    // who followed our instructions land on an "untested version" warning the
    // week after we bumped the installer. Accept the release line; a version
    // off it still warns.
    supportedVersions: ['0.1.0-rc.8', '0.1.1-rc.2', '0.1.2-rc.1'],
    // The line, not one point on it. Scoping this to `0.1.0-rc.N` was still a
    // pin: upstream shipped `0.1.1-rc.1` two days later and every user on it
    // was told their CLI was untested. `0.1.2-rc.1` then became npm's `latest`,
    // and the same warning came back for everyone who installed without naming
    // a version — the widening has to happen per patch line, every time.
    //
    // Prerelease acceptance may never exceed what `packages/dsh-runtime`'s peer
    // ranges can install, or this suppresses the warning for a version whose
    // companion cannot resolve — a worse failure than the warning, and silent.
    // semver admits a prerelease only against a comparator sharing its exact
    // major.minor.patch AND carrying a prerelease, so the accepted release
    // candidates are precisely the peers' tuples and floors: `0.1.0-rc.6+`, any
    // `0.1.1-rc.N`, any `0.1.2-rc.N`. One alternative per peer comparator, on
    // purpose — a new upstream patch line needs an edit in both files or in
    // neither. Stable releases on the line need no such comparator.
    // `e2e/tests/dsh-installer-version-policy.test.ts` holds the two together.
    supportedVersionPattern:
      /^0\.1\.\d+$|^0\.1\.0-rc\.(?:[6-9]|[1-9]\d+)$|^0\.1\.1-rc\.\d+$|^0\.1\.2-rc\.\d+$/u,
    requireVersion: true,
    parse: parseDeepSeekHarnessVersion,
  },
  compatibilityProbe: {
    args: ['--profile', 'open-design', '--probe'],
    timeoutMs: 10_000,
    // rc.6 auto-initializes a missing profile before booting it, so avoid
    // invoking --probe until the user-installed profile already exists.
    preflight: hasOpenDesignProfile,
    parse: (stdout) => parseDshProfileProbeOutput(stdout).plugin_version,
  },
  listModels: {
    args: ['--profile', 'open-design', '--models'],
    parse: parseModels,
    timeoutMs: 10_000,
  },
  fallbackModels: [DEFAULT_MODEL_OPTION],
  buildArgs: () => ['--profile', 'open-design', '--stdio'],
  promptViaStdin: true,
  streamFormat: 'dsh-profile-jsonl',
  resumesSessionViaProfileStdio: true,
  capturesSessionIdFromStream: true,
  supportsCustomModel: false,
};
