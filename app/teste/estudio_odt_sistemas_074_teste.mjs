import test from 'node:test';
import assert from 'node:assert/strict';
import {
  designSystemIdFromPluginSnapshot,
  designSystemSnapshotFromActivePlugins,
} from '../servidor/estudio/sistemas-od.mjs';

test('OD074 · designSystemIdFromPluginSnapshot escolhe sistema principal, fallback e vazio', () => {
  assert.equal(designSystemIdFromPluginSnapshot({
    resolvedContext: {
      items: [
        { kind: 'skill', id: 'landing' },
        { kind: 'design-system', id: 'secondary' },
        { kind: 'design-system', id: 'primary', primary: true },
      ],
    },
  }), 'primary');

  assert.equal(designSystemIdFromPluginSnapshot({
    resolvedContext: {
      items: [
        { kind: 'design-system', id: 'fallback' },
      ],
    },
  }), 'fallback');

  assert.equal(designSystemIdFromPluginSnapshot({
    resolvedContext: { items: [] },
  }), null);
});

test('OD074 · entradas que não são registros ou não têm items em array retornam null', () => {
  for (const snapshot of [null, [], 'snapshot', { resolvedContext: null },
    { resolvedContext: [] }, { resolvedContext: { items: {} } }]) {
    assert.equal(designSystemIdFromPluginSnapshot(snapshot), null);
  }
});

test('OD074 · ignora itens incompatíveis e primary que não seja true', () => {
  assert.equal(designSystemIdFromPluginSnapshot({
    resolvedContext: {
      items: [
        null,
        [],
        { kind: 'skill', id: 'not-design-system', primary: true },
        { kind: 'design-system', id: 'first', primary: 1 },
        { kind: 'design-system', id: 'second', primary: true },
      ],
    },
  }), 'second');
});

test('OD074 · normaliza o id escolhido e converte id ausente ou vazio para null', () => {
  assert.equal(designSystemIdFromPluginSnapshot({
    resolvedContext: { items: [{ kind: 'design-system', id: '  brand  ' }] },
  }), 'brand');
  assert.equal(designSystemIdFromPluginSnapshot({
    resolvedContext: { items: [{ kind: 'design-system', id: '   ' }] },
  }), null);
  assert.equal(designSystemIdFromPluginSnapshot({
    resolvedContext: { items: [{ kind: 'design-system' }] },
  }), null);
});

test('OD074 · seleção de plugin pela tela resolve o contexto de sistema de design', () => {
  const plugins = [
    {
      id: 'design-systems/cafe',
      metadados: { od: { context: { designSystem: { ref: 'cafe', primary: true } } } },
    },
    {
      id: 'design-systems/artistic',
      metadados: { od: { context: { designSystem: { ref: 'artistic' } } } },
    },
  ];
  const snapshot = designSystemSnapshotFromActivePlugins(
    plugins,
    ['design-systems/artistic', 'design-systems/cafe'],
  );

  assert.equal(designSystemIdFromPluginSnapshot(snapshot), 'cafe');
  assert.equal(
    designSystemIdFromPluginSnapshot(
      designSystemSnapshotFromActivePlugins(plugins, ['design-systems/missing']),
    ),
    null,
  );
});
