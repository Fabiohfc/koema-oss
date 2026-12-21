import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMemoriaEstudio } from '../servidor/estudio/od/memoria.mjs';
import { criarEstudio } from '../servidor/estudio/estudio.mjs';

const GARBAGE = [
  {
    id: 'user_n19fd1zz', name: '用户所在地', type: 'user',
    description: '用户所在地：开做：',
    body: '- 所在地：开做：\n\n何时适用：在时区、货币、文化语境相关的回答里把这一点纳入考虑。',
  },
  {
    id: 'user_hero', name: '用户所在地', type: 'user',
    description: '用户所在地：补一张决定性 hero 图',
    body: '- 所在地：补一张决定性 hero 图\n\n何时适用：在时区、货币、文化语境相关的回答里把这一点纳入考虑。',
  },
  {
    id: 'project_n1ckt8ze', name: '用户目标', type: 'project',
    description: '用户希望：先和你确认，避免返工：',
    body: '- 目标：先和你确认，避免返工：\n\n何时适用：当对话靠近这一目标时主动呼应它，并把建议与目标对齐。',
  },
  {
    id: 'project_ship_course', name: 'User goal', type: 'project',
    description: 'User wants to ship a course',
    body: '- Goal: ship a course\n\nWhen to apply: surface relevance to this goal whenever the conversation drifts close to it.',
  },
  {
    id: 'reference_scratch', name: '速记备忘', type: 'reference',
    description: '发布窗口是周四', body: '- 发布窗口是周四',
  },
];

const KEEP = [
  {
    id: 'project_meridian_launch_deck', name: 'Meridian launch deck',
    description: '10-slide product launch deck for Meridian sleep-tracking ring.',
    type: 'project',
    body: 'The user is creating a 10-slide product launch/pitch deck for Meridian, a sleep-tracking ring. Audience is tech press.',
  },
  {
    id: 'rule_brand_ai_palette', name: '钉钉 palette only',
    description: "Only 钉钉's registered palette is used for color.",
    type: 'rule', body: '- Palette: Background #000000, Accent #007fff.',
  },
  {
    id: 'feedback_n1q6pme', name: '体制内材料风格偏好',
    description: '做体制内演讲/PPT时偏好说人话、逻辑清楚。',
    type: 'feedback',
    body: '用户在制作档案工作会议演讲配套PPT时明确偏好：说人话、逻辑清楚，突出基层真实感。',
  },
];

const PROFILE = {
  id: 'user_profile', name: 'Work profile',
  description: 'Role, audience, domain, and delivery defaults captured at onboarding.',
  type: 'profile',
};
const MIXED_PROFILE = [
  '- Role: 产品经理', '- Domain: design tools', '- 要做什么？: Prototype',
  '- 目标用户是谁？: 宝可梦粉丝', '- 目标平台: iOS App',
  '- What should I build?: Prototype',
].join('\n');

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'od-memory-cleanup-'));
  const memory = criarMemoriaEstudio();
  for (const entry of [...GARBAGE, ...KEEP]) memory.salvarEntrada(base, entry);
  memory.salvarEntrada(base, { ...PROFILE, body: MIXED_PROFILE });
  return { base, memory };
}

function teardown(base) {
  fs.rmSync(base, { recursive: true, force: true });
}

test('OD214 · deletes heuristic artifacts and keeps LLM / brand / manual entries', async () => {
  const { base, memory } = setup();
  try {
    const result = await memory.limparAutoExtracao(base);
    assert.equal(result.ran, true);
    assert.deepEqual([...result.deletedIds].sort(), GARBAGE.map(e => e.id).sort());
    const remaining = memory.listarEntradas(base).map(e => e.id).sort();
    assert.deepEqual(remaining, [...KEEP.map(e => e.id), 'user_profile'].sort());
  } finally { teardown(base); }
});

test('OD214 · prunes user_profile to canonical labels and keeps their values', async () => {
  const { base, memory } = setup();
  try {
    await memory.limparAutoExtracao(base);
    const profile = memory.lerEntrada(base, 'user_profile');
    assert.ok(profile);
    assert.match(profile.body, /- Role: 产品经理/);
    assert.match(profile.body, /- Domain: design tools/);
    assert.doesNotMatch(profile.body, /要做什么？|宝可梦粉丝|What should I build\?/);
  } finally { teardown(base); }
});

test('OD214 · deletes user_profile when no canonical field survives', async () => {
  const { base, memory } = setup();
  try {
    memory.salvarEntrada(base, {
      ...PROFILE,
      body: '- 要做什么？: Prototype\n- 目标平台: iOS App',
    });
    await memory.limparAutoExtracao(base);
    assert.equal(memory.lerEntrada(base, 'user_profile'), null);
  } finally { teardown(base); }
});

test('OD214 · removes index bullets for deleted entries and keeps survivors', async () => {
  const { base, memory } = setup();
  try {
    await memory.limparAutoExtracao(base);
    const index = memory.lerIndice(base);
    for (const entry of GARBAGE) assert.doesNotMatch(index, new RegExp(`\\(${entry.id}\\.md\\)`));
    for (const entry of KEEP) assert.match(index, new RegExp(`\\(${entry.id}\\.md\\)`));
  } finally { teardown(base); }
});

test('OD214 · disables extraction once and preserves later user opt-in', async () => {
  const { base, memory } = setup();
  try {
    memory.salvarConfiguracao(base, { chatExtractionEnabled: true });
    await memory.limparAutoExtracao(base);
    assert.equal(memory.lerConfiguracao(base).chatExtractionEnabled, false);
    memory.salvarConfiguracao(base, { chatExtractionEnabled: true });
    const second = await memory.limparAutoExtracao(base);
    assert.equal(second.ran, false);
    assert.equal(memory.lerConfiguracao(base).chatExtractionEnabled, true);
  } finally { teardown(base); }
});

test('OD214 · is idempotent and does not remove entries recreated after migration', async () => {
  const { base, memory } = setup();
  try {
    assert.equal((await memory.limparAutoExtracao(base)).ran, true);
    memory.salvarEntrada(base, GARBAGE[0]);
    assert.equal((await memory.limparAutoExtracao(base)).ran, false);
    assert.ok(memory.lerEntrada(base, GARBAGE[0].id));
  } finally { teardown(base); }
});

test('OD214 · records a marker in the project memory profile', async () => {
  const { base, memory } = setup();
  try {
    const result = await memory.limparAutoExtracao(base);
    const marker = JSON.parse(fs.readFileSync(
      path.join(base, '.cleanup_auto_extracted_v1.json'), 'utf8',
    ));
    assert.deepEqual(marker.deletedIds.sort(), [...result.deletedIds].sort());
    assert.equal(typeof marker.ranAt, 'number');
  } finally { teardown(base); }
});

test('OD214 · persists the writer source so future audits are precise', () => {
  const { base, memory } = setup();
  try {
    const entry = memory.salvarEntrada(base, {
      id: 'feedback_from_llm',
      name: 'LLM extracted preference',
      description: 'prefers dark noir palettes',
      type: 'feedback',
      body: 'Prefers dark noir palettes.',
    }, { silent: true, source: 'llm' });
    assert.equal(entry.source, 'llm');
    assert.equal(memory.lerEntrada(base, 'feedback_from_llm').source, 'llm');
  } finally { teardown(base); }
});

test('OD214 · defaults source to manual for direct API writes', () => {
  const { base, memory } = setup();
  try {
    memory.salvarEntrada(base, {
      id: 'user_hand_written',
      name: 'Hand written fact',
      description: 'typed in settings',
      type: 'user',
      body: 'I ship decks on Fridays.',
    }, undefined);
    assert.equal(memory.lerEntrada(base, 'user_hand_written').source, 'manual');
  } finally { teardown(base); }
});

test('OD214 · runs the one-time cleanup for existing profiles when Estúdio boots', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od-memory-cleanup-boot-'));
  const id = '12345678-1234-4234-8234-123456789abc';
  const projetoDir = path.join(root, 'projetos', id);
  fs.mkdirSync(projetoDir, { recursive: true });
  fs.writeFileSync(path.join(root, 'estado.json'), JSON.stringify({
    projetos: { [id]: { id, sessao: 'sessao-teste' } },
  }));
  const memory = criarMemoriaEstudio();
  memory.salvarEntrada(projetoDir, GARBAGE[0]);
  memory.salvarConfiguracao(projetoDir, { chatExtractionEnabled: true });
  try {
    criarEstudio({ raiz: root, harness: () => ({}) });
    const marker = path.join(projetoDir, '.cleanup_auto_extracted_v1.json');
    assert.equal(fs.existsSync(marker), true);
    assert.deepEqual(memory.listarEntradas(projetoDir), []);
    assert.equal(memory.lerConfiguracao(projetoDir).chatExtractionEnabled, false);
  } finally { teardown(root); }
});
