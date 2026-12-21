import test from 'node:test';
import assert from 'node:assert/strict';
import { digestDesignSystemContext } from '../servidor/estudio/sistemas-od.mjs';

test('OD073 · digests the actual design-system prompt context', () => {
  const base = digestDesignSystemContext({
    id: 'sample',
    title: 'Sample',
    body: '# Sample',
    tokensCss: ':root { --accent: #111; }',
  });
  const changed = digestDesignSystemContext({
    id: 'sample',
    title: 'Sample',
    body: '# Sample',
    tokensCss: ':root { --accent: #222; }',
  });

  assert.match(base, /^[a-f0-9]{64}$/);
  assert.match(changed, /^[a-f0-9]{64}$/);
  assert.notEqual(changed, base);
  assert.equal(digestDesignSystemContext({ id: 'empty' }), null);
});
