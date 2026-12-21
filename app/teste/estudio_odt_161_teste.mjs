import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BYOK_AIHUBMIX_TOOLS } from '../servidor/estudio/runtimes/byok.mjs';

describe('OD161 · BYOK_AIHUBMIX_TOOLS', () => {
  test('exposes image, speech, and video tools', () => {
    const names = BYOK_AIHUBMIX_TOOLS
      .map((tool) => tool.function.name)
      .sort();
    assert.deepEqual(names, ['generate_image', 'generate_speech', 'generate_video']);
  });

  test('exports an OpenAI-shaped generate_video tool definition', () => {
    const tool = BYOK_AIHUBMIX_TOOLS.find(
      (candidate) => candidate.function.name === 'generate_video',
    );
    assert.ok(tool);
    assert.equal(tool.type, 'function');
    assert.deepEqual(tool.function.parameters.required, ['prompt']);
    assert.deepEqual(
      tool.function.parameters.properties.aspect_ratio.enum,
      ['16:9', '9:16', '1:1', '4:3', '3:4'],
    );
  });
});
