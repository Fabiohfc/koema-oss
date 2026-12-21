// Porta de apps/daemon/tests/runtimes/trae-cli.test.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from './estudio_odt_149_vitest.mjs';

await vi.mock(new URL('../servidor/estudio/runtimes/defs/shared.mjs', import.meta.url).href, async (importOriginal) => {
  const actual =
    await importOriginal();
  return {
    ...actual,
    detectAcpModels: vi.fn(async () => [
      { id: 'live-trae-model', label: 'Live Trae model' },
    ]),
  };
});

const {
  DEFAULT_MODEL_OPTION,
  detectAcpModels,
} = await import('../servidor/estudio/runtimes/defs/shared.mjs');
const { traeCliAgentDef } = await import('../servidor/estudio/runtimes/defs/trae-cli.mjs');
const { installMetaForAgent } = await import('../servidor/estudio/runtimes/metadata.mjs');
const { getAgentDef } = await import('../servidor/estudio/runtimes/registry.mjs');

// porta de apps/daemon/tests/runtimes/trae-cli.test.ts:24
// Raiz da worktree da Koema (o OD lia a raiz do monorepo).
const rootUrl = new URL('../../', import.meta.url);

// porta de apps/daemon/tests/runtimes/trae-cli.test.ts:26
async function readRepoFile(path) {
  return readFile(new URL(path, rootUrl), 'utf8');
}

// porta de apps/daemon/tests/runtimes/trae-cli.test.ts:30
describe('Trae CLI runtime adapter', () => {
  // porta de apps/daemon/tests/runtimes/trae-cli.test.ts:31
  it('defines Trae CLI as a public ACP adapter', () => {
    const runtimeDef = traeCliAgentDef;

    expect(traeCliAgentDef.id).toBe('trae-cli');
    expect(traeCliAgentDef.name).toBe('Trae CLI');
    expect(traeCliAgentDef.bin).toBe('traecli');
    expect(runtimeDef.fallbackBins).toBeUndefined();
    expect(traeCliAgentDef.versionArgs).toEqual(['--version']);
    expect(traeCliAgentDef.versionProbeTimeoutMs).toBeGreaterThan(3000);
    expect(traeCliAgentDef.streamFormat).toBe('acp-json-rpc');
  });

  // porta de apps/daemon/tests/runtimes/trae-cli.test.ts:43
  it('launches the ACP server with yolo mode for headless runs', () => {
    const runtimeDef = traeCliAgentDef;

    expect(runtimeDef.buildArgs('', [], [], {})).toEqual([
      'acp',
      'serve',
      '--yolo',
    ]);
  });

  // porta de apps/daemon/tests/runtimes/trae-cli.test.ts:53
  it('fetches live models from traecli acp serve', async () => {
    const env = { PATH: '/opt/bin' };

    await expect(
      traeCliAgentDef.fetchModels?.('/opt/bin/traecli', env),
    ).resolves.toEqual([{ id: 'live-trae-model', label: 'Live Trae model' }]);

    expect(detectAcpModels).toHaveBeenCalledWith(
      expect.objectContaining({
        bin: '/opt/bin/traecli',
        args: ['acp', 'serve'],
        env,
        timeoutMs: 15_000,
        defaultModelOption: DEFAULT_MODEL_OPTION,
      }),
    );
  });

  // porta de apps/daemon/tests/runtimes/trae-cli.test.ts:71
  it('registers Trae CLI in the agent registry', () => {
    expect(getAgentDef('trae-cli')).toBe(traeCliAgentDef);
  });

  // porta de apps/daemon/tests/runtimes/trae-cli.test.ts:75
  it('exposes public install metadata and docs without internal COCO leakage', async () => {
    const meta = installMetaForAgent('trae-cli');
    expect(meta.installUrl).toBe(
      'https://www.volcengine.com/docs/86677/2227861?lang=zh',
    );
    expect(meta.docsUrl).toBe(
      'https://www.volcengine.com/docs/86677/2227861?lang=zh',
    );

    const publicSurface = [
      // Portes Koema de defs/trae-cli.ts e metadata.ts; docs/agent-adapters.md → LEIAME do Estúdio.
      await readRepoFile('app/servidor/estudio/runtimes/defs/trae-cli.mjs'),
      await readRepoFile('app/servidor/estudio/runtimes/metadata.mjs'),
      await readRepoFile('app/servidor/estudio/LEIAME.md'),
    ].join('\n');

// \bcoco\b evita falso positivo de "conformance"/"conformidade" (LEIAME.md:234).
    expect(publicSurface.toLowerCase()).not.toMatch(/\bcoco\b/);

    for (const forbidden of [
      'code.byted.org',
      'codebase-api.byted.org',
      'bytedance',
      '/Users/bytedance',
      'ByteDance SSO',
      'install_coco',
      'GPT-5.4',
    ]) {
      expect(publicSurface.toLowerCase()).not.toContain(forbidden.toLowerCase());
    }
  });
});
