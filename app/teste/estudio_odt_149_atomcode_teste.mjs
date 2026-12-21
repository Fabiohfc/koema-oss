// Porta de apps/daemon/tests/runtimes/atomcode.test.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { describe, expect, it } from './estudio_odt_149_vitest.mjs';
import { atomcodeAgentDef } from '../servidor/estudio/runtimes/defs/atomcode.mjs';
import { DEFAULT_MODEL_OPTION } from '../servidor/estudio/runtimes/defs/shared.mjs';

// porta de apps/daemon/tests/runtimes/atomcode.test.ts:5
const promptFileContext = { promptFilePath: '/tmp/open-design/atomcode-prompt.md' };

// porta de apps/daemon/tests/runtimes/atomcode.test.ts:7
describe('atomcode buildArgs', () => {
  // porta de apps/daemon/tests/runtimes/atomcode.test.ts:8
  it('requires a staged prompt file', () => {
    expect(() => atomcodeAgentDef.buildArgs('prompt', [], [], {}, {})).toThrow(
      'atomcode requires runtimeContext.promptFilePath',
    );
  });

  // porta de apps/daemon/tests/runtimes/atomcode.test.ts:14
  it('emits the exact base argv without embedding the prompt', () => {
    const prompt = 'do not put this prompt in argv';
    const args = atomcodeAgentDef.buildArgs(prompt, [], [], {}, promptFileContext);

    expect(args).toEqual([
      '--prompt-file',
      promptFileContext.promptFilePath,
      '-y',
    ]);
    expect(args).not.toContain(prompt);
  });

  // porta de apps/daemon/tests/runtimes/atomcode.test.ts:26
  it('appends --model for a non-default model', () => {
    const args = atomcodeAgentDef.buildArgs(
      'prompt',
      [],
      [],
      { model: 'claude-sonnet-4-6' },
      promptFileContext,
    );

    expect(args).toEqual([
      '--prompt-file',
      promptFileContext.promptFilePath,
      '-y',
      '--model',
      'claude-sonnet-4-6',
    ]);
  });

  // porta de apps/daemon/tests/runtimes/atomcode.test.ts:44
  it('omits --model for the default sentinel', () => {
    const args = atomcodeAgentDef.buildArgs(
      'prompt',
      [],
      [],
      { model: DEFAULT_MODEL_OPTION.id },
      promptFileContext,
    );

    expect(args).not.toContain('--model');
  });
});

// porta de apps/daemon/tests/runtimes/atomcode.test.ts:57
describe('atomcode definition metadata', () => {
  // porta de apps/daemon/tests/runtimes/atomcode.test.ts:58
  it('declares the runtime identity', () => {
    expect(atomcodeAgentDef.id).toBe('atomcode');
    expect(atomcodeAgentDef.name).toBe('AtomCode CLI');
    expect(atomcodeAgentDef.bin).toBe('atomcode');
  });

  // porta de apps/daemon/tests/runtimes/atomcode.test.ts:64
  it('uses prompt-file transport and plain output', () => {
    expect(atomcodeAgentDef.promptViaFile).toBe(true);
    expect(atomcodeAgentDef.promptViaStdin).toBe(false);
    expect(atomcodeAgentDef.streamFormat).toBe('plain');
  });
});
