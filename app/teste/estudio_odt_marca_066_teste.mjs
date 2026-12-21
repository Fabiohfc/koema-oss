import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brandToMemoryEntries, reflowBrandToMemory } from '../servidor/estudio/marca/memoria.mjs';
import { criarMemoriaEstudio } from '../servidor/estudio/od/memoria.mjs';

const POMAR = {
  name: 'Pomar Sintetico',
  tagline: 'Ideias claras para dias melhores.',
  description: 'Uma marca sintética de produtos para jardim.',
  sourceUrl: 'designmd://pomar-ficticio',
  logo: {
    primary: 'logos/pomar.svg',
    alternates: [],
    notes: 'Símbolo de folha em fundo terracota; preservar contraste e proporções.',
  },
  colors: [
    { role: 'background', hex: '#fbf6ea', oklch: '', name: 'Creme', usage: 'fundo principal' },
    { role: 'surface', hex: '#f1e7d2', oklch: '', name: 'Palha', usage: 'superfícies' },
    { role: 'foreground', hex: '#26352b', oklch: '', name: 'Verde escuro', usage: 'texto' },
    { role: 'muted', hex: '#637064', oklch: '', name: 'Folha seca', usage: 'legendas' },
    { role: 'border', hex: '#d8cdb5', oklch: '', name: 'Fibra', usage: 'divisórias' },
    { role: 'accent', hex: '#c46645', oklch: '', name: 'Terracota', usage: 'destaques' },
    { role: 'accent-secondary', hex: '#56775b', oklch: '', name: 'Folha', usage: 'ações' },
  ],
  typography: {
    display: { family: 'Lora', fallbacks: ['Georgia', 'serif'], weights: [400, 700] },
    body: { family: 'Nunito Sans', fallbacks: ['Arial', 'sans-serif'], weights: [400, 700] },
  },
  voice: {
    adjectives: ['acolhedora', 'direta', 'curiosa'],
    tone: 'Uma voz leve que convida a cultivar com atenção.',
    messagingPillars: ['Cuidado simples', 'Natureza em casa'],
    vocabulary: { use: ['cultivar', 'canteiro', 'folhagem'], avoid: ['milagre', 'perfeito'] },
  },
  imagery: {
    style: 'Fotografia natural de plantas e pequenos jardins.',
    subjects: ['ervas', 'vasos'],
    treatment: 'Luz suave e materiais orgânicos.',
    avoid: ['plástico brilhante', 'ilustrações infantis'],
  },
  layout: {
    radius: '12px',
    borderWeight: '1px',
    spacing: '8px',
    postureRules: ['Manter respiro entre os grupos', 'Usar cantos suaves em cartões'],
  },
};

function tempDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'od-brand-memory-'));
}

function memoryDependencies(memory) {
  return {
    readMemoryConfig: directory => memory.lerConfiguracao(directory),
    upsertMemoryEntry: (directory, entry, options) =>
      memory.salvarEntrada(directory, entry, options),
  };
}

test('OD066 · brandToMemoryEntries deriva direção visual, voz e regras com slug estável', () => {
  const entries = brandToMemoryEntries(POMAR);
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  assert.ok(byId.has('user_brand_pomar_sintetico_visual'));
  assert.ok(byId.has('reference_brand_pomar_sintetico_voice'));
  assert.ok(byId.has('rule_brand_pomar_sintetico_palette'));
  assert.ok(byId.has('rule_brand_pomar_sintetico_type'));
  assert.ok(byId.has('rule_brand_pomar_sintetico_layout'));
  assert.ok(byId.has('rule_brand_pomar_sintetico_logo'));

  const visual = byId.get('user_brand_pomar_sintetico_visual');
  assert.equal(visual.type, 'user');
  assert.match(visual.body, /#c46645/);
  assert.match(visual.body, /Lora/);
  const palette = byId.get('rule_brand_pomar_sintetico_palette');
  assert.equal(palette.type, 'rule');
  assert.match(palette.body, /^Assertion:/);
  assert.match(palette.body, /Check:/);
  assert.match(palette.body, /#56775b/);
  assert.match(byId.get('rule_brand_pomar_sintetico_logo').body, /preservar contraste/);
});

test('OD066 · brandToMemoryEntries ignora facetas ausentes', () => {
  const bare = {
    ...POMAR,
    voice: { adjectives: [], tone: '', messagingPillars: [], vocabulary: { use: [], avoid: [] } },
    imagery: { style: '', subjects: [], treatment: '', avoid: [] },
    logo: { primary: null, alternates: [], notes: '' },
  };
  const ids = brandToMemoryEntries(bare).map(entry => entry.id);
  assert.ok(!ids.includes('reference_brand_pomar_sintetico_voice'));
  assert.ok(!ids.includes('rule_brand_pomar_sintetico_logo'));
  assert.ok(ids.includes('user_brand_pomar_sintetico_visual'));
  assert.ok(ids.includes('rule_brand_pomar_sintetico_palette'));
});

test('OD066 · reflowBrandToMemory grava entradas e atualiza o índice', async () => {
  const dataDir = tempDataDir();
  try {
    const memory = criarMemoriaEstudio();
    const result = await reflowBrandToMemory(dataDir, POMAR, memoryDependencies(memory));
    assert.ok(result.written.length >= 5);
    const stored = memory.listarEntradas(dataDir).map(entry => entry.id);
    assert.ok(stored.includes('user_brand_pomar_sintetico_visual'));
    assert.ok(stored.includes('rule_brand_pomar_sintetico_palette'));
    const index = memory.lerIndice(dataDir);
    assert.match(index, /\(rule_brand_pomar_sintetico_palette\.md\)/);
    assert.equal(memory.lerEntrada(dataDir, 'rule_brand_pomar_sintetico_palette').type, 'rule');

    const repeated = await reflowBrandToMemory(dataDir, POMAR, memoryDependencies(memory));
    assert.deepEqual(repeated.written, result.written);
    const repeatedIndex = memory.lerIndice(dataDir);
    assert.equal(repeatedIndex.match(/\(rule_brand_pomar_sintetico_palette\.md\)/g).length, 1);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('OD066 · reflowBrandToMemory não grava quando a memória está desativada', async () => {
  const dataDir = tempDataDir();
  try {
    const memory = criarMemoriaEstudio();
    memory.salvarConfiguracao(dataDir, { enabled: false });
    const result = await reflowBrandToMemory(dataDir, POMAR, memoryDependencies(memory));
    assert.equal(result.skipped, 'memory-disabled');
    assert.deepEqual(result.written, []);
    assert.deepEqual(memory.listarEntradas(dataDir), []);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
