import test from 'node:test';
import assert from 'node:assert/strict';
import {
  atribuirLotesTarefasMidia,
  resolverArquivoTarefaMidia,
  resolverArquivosMovidosTarefaMidia,
} from '../servidor/estudio/mcp/media-task-index.mjs';

function tarefa(input) {
  return { runId: 'run-1', surface: 'image', startedAt: 0, endedAt: null, ...input };
}

test('OD192 · groups parallel fan-out and numbers creation order', () => {
  const result = atribuirLotesTarefasMidia([
    tarefa({ id: 'a', sequence: 1, startedAt: 1000, endedAt: 5000 }),
    tarefa({ id: 'b', sequence: 2, startedAt: 1000, endedAt: 6000 }),
    tarefa({ id: 'c', sequence: 3, startedAt: 1000 }),
  ]);
  assert.deepEqual(result.get('a'), { batchId: 'a', batchIndex: 1, batchSize: 3 });
  assert.deepEqual(result.get('b'), { batchId: 'a', batchIndex: 2, batchSize: 3 });
  assert.deepEqual(result.get('c'), { batchId: 'a', batchIndex: 3, batchSize: 3 });
});

test('OD192 · orders same-millisecond siblings by creation sequence', () => {
  const result = atribuirLotesTarefasMidia([
    tarefa({ id: 'second', sequence: 9, startedAt: 1000 }),
    tarefa({ id: 'first', sequence: 4, startedAt: 1000 }),
  ]);
  assert.equal(result.get('first').batchIndex, 1);
  assert.equal(result.get('second').batchIndex, 2);
  assert.equal(result.get('second').batchId, 'first');
});

test('OD192 · keeps sequential generations in separate singleton batches', () => {
  const result = atribuirLotesTarefasMidia([
    tarefa({ id: 'a', sequence: 1, startedAt: 1000, endedAt: 2000 }),
    tarefa({ id: 'b', sequence: 2, startedAt: 2500, endedAt: 3000 }),
    tarefa({ id: 'c', sequence: 3, startedAt: 3500 }),
  ]);
  assert.deepEqual(result.get('a'), { batchId: 'a', batchIndex: 1, batchSize: 1 });
  assert.deepEqual(result.get('b'), { batchId: 'b', batchIndex: 1, batchSize: 1 });
  assert.deepEqual(result.get('c'), { batchId: 'c', batchIndex: 1, batchSize: 1 });
});

test('OD192 · reopens a batch while any earlier member still overlaps', () => {
  const result = atribuirLotesTarefasMidia([
    tarefa({ id: 'a', sequence: 1, startedAt: 1000, endedAt: 4000 }),
    tarefa({ id: 'b', sequence: 2, startedAt: 3000, endedAt: 9000 }),
    tarefa({ id: 'c', sequence: 3, startedAt: 5000, endedAt: 6000 }),
    tarefa({ id: 'd', sequence: 4, startedAt: 20000 }),
  ]);
  assert.equal(result.get('a').batchSize, 3);
  assert.deepEqual(result.get('c'), { batchId: 'a', batchIndex: 3, batchSize: 3 });
  assert.deepEqual(result.get('d'), { batchId: 'd', batchIndex: 1, batchSize: 1 });
});

test('OD192 · never merges across runs or surfaces', () => {
  const result = atribuirLotesTarefasMidia([
    tarefa({ id: 'image', sequence: 1, startedAt: 1000 }),
    tarefa({ id: 'video', sequence: 2, startedAt: 1000, surface: 'video' }),
    tarefa({ id: 'other-run', sequence: 3, startedAt: 1000, runId: 'run-2' }),
  ]);
  for (const id of ['image', 'video', 'other-run']) {
    assert.deepEqual(result.get(id), { batchId: id, batchIndex: 1, batchSize: 1 });
  }
});

test('OD192 · run-less tasks remain separate batches', () => {
  const result = atribuirLotesTarefasMidia([
    tarefa({ id: 'a', sequence: 1, startedAt: 1000, runId: undefined }),
    tarefa({ id: 'b', sequence: 2, startedAt: 1000, runId: undefined }),
  ]);
  assert.equal(result.get('a').batchSize, 1);
  assert.equal(result.get('b').batchSize, 1);
});

test('OD192 · batch membership does not shrink after a member ends', () => {
  const result = atribuirLotesTarefasMidia([
    tarefa({ id: 'a', sequence: 1, startedAt: 1000, endedAt: 2400 }),
    tarefa({ id: 'b', sequence: 2, startedAt: 2000, endedAt: 3000 }),
  ]);
  assert.deepEqual(result.get('b'), { batchId: 'a', batchIndex: 2, batchSize: 2 });
});

test('OD192 · batch coordinates preserve creation order and stable newest-first listing', () => {
  const rows = [
    tarefa({ id: 'first', sequence: 1, startedAt: 1000 }),
    tarefa({ id: 'second', sequence: 2, startedAt: 1000 }),
    tarefa({ id: 'third', sequence: 3, startedAt: 1000 }),
  ];
  const membership = atribuirLotesTarefasMidia(rows);
  assert.deepEqual(rows.map(row => membership.get(row.id).batchIndex), [1, 2, 3]);
  assert.deepEqual(rows.map(row => row.id).reverse(), ['third', 'second', 'first']);
  assert.equal(membership.get('first').batchSize, 3);
});

test('OD192 · sequential route batches report separate singleton coordinates', () => {
  const membership = atribuirLotesTarefasMidia([
    tarefa({ id: 'done', sequence: 1, startedAt: 1000, endedAt: 2000 }),
    tarefa({ id: 'live', sequence: 2, startedAt: 3000 }),
  ]);
  assert.deepEqual(membership.get('done'), { batchId: 'done', batchIndex: 1, batchSize: 1 });
  assert.deepEqual(membership.get('live'), { batchId: 'live', batchIndex: 1, batchSize: 1 });
});

const arquivo = (input = {}) => ({
  name: 'moved.png', size: 3, mtime: 1000, kind: 'image', mime: 'image/png', ...input,
});

test('OD192 · tolerates sub-millisecond mtime truncation only', () => {
  const witness = { name: 'gone.png', size: 3, mtime: 1000.456, kind: 'image' };
  assert.equal(resolverArquivoTarefaMidia(witness, [arquivo()]).name, 'moved.png');
  assert.equal(resolverArquivoTarefaMidia(witness, [arquivo({ mtime: 3000 })]), null);
});

test('OD192 · rejects a witness whose matching file has a different kind', () => {
  assert.equal(resolverArquivoTarefaMidia(
    { name: 'gone.png', size: 3, mtime: 1000, kind: 'image' },
    [arquivo({ name: 'notes.txt', kind: 'text', mime: 'text/plain' })],
  ), null);
});

test('OD192 · does not reuse a file claimed by another task', () => {
  const files = [arquivo({ name: 'kept.png' })];
  const witness = { name: 'gone.png', size: 3, mtime: 1000 };
  assert.equal(resolverArquivoTarefaMidia(witness, files).name, 'kept.png');
  assert.equal(resolverArquivoTarefaMidia(witness, files, new Set(['kept.png'])), null);
});

test('OD192 · one surviving file cannot be assigned to two moved tasks', () => {
  const files = [arquivo({ name: 'survivor.png' })];
  const result = resolverArquivosMovidosTarefaMidia([
    { taskId: 'a', file: { name: 'first.png', size: 3, mtime: 1000, kind: 'image' } },
    { taskId: 'b', file: { name: 'second.png', size: 3, mtime: 1000, kind: 'image' } },
  ], files);
  assert.equal(result.size, 0);
});
