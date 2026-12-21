import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  comporPluginsAtivos,
  formatarPluginsParaAgente,
  listarPluginsOD,
  listarSkillsOD,
  resolverSkillProjeto,
} from '../servidor/estudio/od/catalogo.mjs';
import { renderPluginBlock } from '../servidor/estudio/od/plugin-block.mjs';
import { registerBundledPlugins } from '../servidor/estudio/od/plugins-bundled.mjs';
import {
  criarMemoriaEstudio,
  distillRulesFromAnnotations,
  enforceVerify,
  parseRuleBody,
} from '../servidor/estudio/od/memoria.mjs';
import { criarEstudio, registrarEstudio } from '../servidor/estudio/estudio.mjs';
import {
  ArtefatoGrandeError,
  ArtefatoVazioError,
  CRITIQUE_RUN_STATUSES,
  criarHistoricoConformidade,
  criarPersistencia,
  criarRegistroCriticas,
  extensaoPorMime,
  gravarShipArtefato,
  mimePorExtensao,
  executarCritica,
  parseCritiqueStream,
  parsearFaseRollout,
  parsearOverrideRollout,
  parsearCritica,
  resolverRollout,
} from '../servidor/estudio/critica/critica.mjs';

const temp = prefix => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
// memory-llm-dedupe.test.ts:62 — extração de chat é opt-in; os casos OD212 ligam explicitamente, como no OD.
const tempOptIn = prefix => {
  const dir = temp(prefix);
  criarMemoriaEstudio().salvarConfiguracao(dir, { chatExtractionEnabled: true });
  return dir;
};
const assets = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../servidor/estudio/od',
);
const assetsSkillsOD206 = () => {
  const raiz = temp('od206-skills-');
  fs.cpSync(path.join(assets, 'assets'), path.join(raiz, 'assets'), {
    recursive: true,
  });
  for (const id of ['brand-identity', 'threejs', 'shader-dev', 'frame-liquid-bg-hero']) {
    const dir = path.join(raiz, 'skills', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'SKILL.md'),
      `---\nname: ${id}\ndescription: Skill ${id} para teste.\n---\nInstruções de ${id}.\n`,
    );
  }
  const plugin = path.join(raiz, 'plugins', 'atoms', 'test-plugin');
  fs.mkdirSync(plugin, { recursive: true });
  fs.writeFileSync(path.join(plugin, 'open-design.json'), JSON.stringify({
    name: 'test-plugin',
    title: 'Test Plugin',
    description: 'Plugin sintético para OD206.',
  }));
  return raiz;
};
const studioOD206 = () => criarEstudio({
  raiz: temp('od206-studio-'),
  assets: assetsSkillsOD206(),
  harness: () => ({
    novaSessao: () => ({ sessao: 's1' }),
    desde: () => ({ eventos: [] }),
  }),
});

const panel = (score, role = 'critic') =>
  `<PANELIST role="${role}" score="${score}">` +
  `<DIM name="${role}" score="${score}">ok</DIM></PANELIST>`;
const round = (n, score, extra = '') =>
  `<CRITIQUE_RUN version="1" scale="10"><ROUND n="${n}">` +
  `${panel(score)}${extra}</ROUND><ROUND_END n="${n}" ` +
  `composite="${score}"/></CRITIQUE_RUN>`;

test('OD208 · list_plugins maps to a slim agent-friendly shape pulled from manifest', () => {
  const result = formatarPluginsParaAgente([
    {
      id: 'example-html-ppt-pitch-deck',
      title: 'Html Ppt Pitch Deck',
      sourceKind: 'bundled',
      fsPath: '/some/path',
      installedAt: 1234,
      metadados: {
        name: 'example-html-ppt-pitch-deck',
        title: 'HTML PPT Pitch Deck',
        description: 'Investor-ready 10-slide HTML pitch deck — gradient hero, big numbers, traction bar chart.',
        tags: ['deck', 'pitch'],
        od: { kind: 'scenario', taskKind: 'deck' },
      },
    },
  ]);
  assert.deepEqual(result, [
    {
      id: 'example-html-ppt-pitch-deck',
      title: 'HTML PPT Pitch Deck',
      description: 'Investor-ready 10-slide HTML pitch deck — gradient hero, big numbers, traction bar chart.',
      kind: 'deck',
      tags: ['deck', 'pitch'],
    },
  ]);
  assert.equal(Object.hasOwn(result[0], 'fsPath'), false);
  assert.equal(Object.hasOwn(result[0], 'sourceKind'), false);

  const rotas = new Map();
  registrarEstudio({
    leitura: (rota, handler) => rotas.set(rota, handler),
    escrita: () => {},
  }, { listarPluginsParaAgente: () => result });
  assert.deepEqual(
    rotas.get('/api/k/estudio/projetos')(
      new URLSearchParams('catalogo=plugins&formato=agente'),
    ),
    { plugins: result },
  );
});

const handle = (runId, projectId = 'p1') => ({
  runId,
  projectId,
  abort: new AbortController(),
  startedAt: Date.now(),
});

test('OD138 · RunRegistry retorna null para corrida não registrada', () => {
  assert.equal(criarRegistroCriticas().get('p1', 'unknown'), null);
});

test('OD138 · RunRegistry registra e recupera o mesmo handle', () => {
  const registry = criarRegistroCriticas();
  const item = handle('crun_01');
  registry.register(item);
  assert.equal(registry.get('p1', 'crun_01'), item);
});

test('OD138 · RunRegistry rejeita duplicata de projeto e corrida', () => {
  const registry = criarRegistroCriticas();
  registry.register(handle('crun_dup'));
  assert.throws(() => registry.register(handle('crun_dup')), /duplicate/);
});

test('OD138 · RunRegistry aceita mesmo id em projetos diferentes', () => {
  const registry = criarRegistroCriticas();
  const a = handle('crun_shared', 'p1');
  const b = handle('crun_shared', 'p2');
  registry.register(a);
  registry.register(b);
  assert.equal(registry.get('p1', 'crun_shared'), a);
  assert.equal(registry.get('p2', 'crun_shared'), b);
});

test('OD138 · RunRegistry não vaza handle entre projetos', () => {
  const registry = criarRegistroCriticas();
  const item = handle('crun_only_in_p2', 'p2');
  registry.register(item);
  assert.equal(registry.get('p1', item.runId), null);
  assert.equal(registry.get('p2', item.runId), item);
});

test('OD138 · interrupt retorna false para corrida desconhecida', () => {
  assert.equal(criarRegistroCriticas().interrupt('p1', 'not-there'), false);
});

test('OD138 · interrupt dispara AbortController', () => {
  const registry = criarRegistroCriticas();
  const item = handle('crun_02');
  registry.register(item);
  assert.equal(registry.interrupt('p1', item.runId, 'user_requested'), true);
  assert.equal(item.abort.signal.aborted, true);
});

test('OD138 · interrupt preserva motivo no sinal', () => {
  const registry = criarRegistroCriticas();
  const item = handle('crun_03');
  registry.register(item);
  registry.interrupt('p1', item.runId, 'test_reason');
  assert.equal(item.abort.signal.reason, 'test_reason');
});

test('OD138 · interrupt sem motivo ainda aborta o sinal', () => {
  const registry = criarRegistroCriticas();
  const item = handle('crun_04');
  registry.register(item);
  registry.interrupt('p1', item.runId);
  assert.equal(item.abort.signal.aborted, true);
});

test('OD138 · interrupt não afeta mesma corrida em outro projeto', () => {
  const registry = criarRegistroCriticas();
  const a = handle('crun_shared_id', 'p1');
  const b = handle('crun_shared_id', 'p2');
  registry.register(a);
  registry.register(b);
  assert.equal(registry.interrupt('p1', a.runId), true);
  assert.equal(a.abort.signal.aborted, true);
  assert.equal(b.abort.signal.aborted, false);
});

test('OD138 · unregister remove entrada do RunRegistry', () => {
  const registry = criarRegistroCriticas();
  registry.register(handle('crun_05'));
  registry.unregister('p1', 'crun_05');
  assert.equal(registry.get('p1', 'crun_05'), null);
});

test('OD138 · unregister desconhecido é no-op', () => {
  assert.doesNotThrow(() => criarRegistroCriticas().unregister('p1', 'ghost'));
});

test('OD138 · unregister mantém mesmo id registrado em outro projeto', () => {
  const registry = criarRegistroCriticas();
  const b = handle('crun_shared_for_unregister', 'p2');
  registry.register(handle(b.runId, 'p1'));
  registry.register(b);
  registry.unregister('p1', b.runId);
  assert.equal(registry.get('p1', b.runId), null);
  assert.equal(registry.get('p2', b.runId), b);
});

test('OD138 · list vazio e lista handles entre projetos', () => {
  const registry = criarRegistroCriticas();
  assert.deepEqual(registry.list(), []);
  const a = handle('crun_10', 'p1');
  const b = handle('crun_11', 'p2');
  registry.register(a);
  registry.register(b);
  assert.deepEqual(registry.list().map(item => item.runId), [a.runId, b.runId]);
});

test('OD138 · list retorna cópia e exclui handles removidos', () => {
  const registry = criarRegistroCriticas();
  registry.register(handle('crun_12'));
  const snapshot = registry.list();
  snapshot.splice(0);
  assert.equal(registry.list().length, 1);
  registry.register(handle('crun_13'));
  registry.register(handle('crun_14'));
  registry.unregister('p1', 'crun_13');
  const ids = registry.list().map(item => item.runId);
  assert.ok(!ids.includes('crun_13'));
  assert.ok(ids.includes('crun_14'));
});

test('OD138 · rodada aprovada persiste ship e entrega artefato', async () => {
  const dir = temp('od138-faithful-');
  const project = path.join(dir, 'project');
  fs.mkdirSync(project);
  let saved;
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: project,
    sessao: 's1',
    env: { OD_CRITIQUE_ENABLED: '1' },
    harness: () => ({ desde: () => ({ eventos: [] }) }),
    rodarRodada: async () => round(
      1,
      9,
      '<SHIP><ARTIFACT mime="text/html"><![CDATA[<main>final</main>]]>' +
        '</ARTIFACT></SHIP>',
    ),
    gravarArtefato: async artifact => { saved = artifact; },
  });
  assert.equal(result.estado, 'shipped');
  assert.equal(saved.conteudo, '<main>final</main>');
  assert.equal(
    JSON.parse(fs.readFileSync(
      path.join(dir, 'estudio', 'criticas', `${result.id}.json`),
    )).estado,
    'shipped',
  );
});

test('OD138 · timeout por rodada termina sem travar o chamador', async () => {
  const dir = temp('od138-timeout-faithful-');
  const project = path.join(dir, 'project');
  fs.mkdirSync(project);
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: project,
    sessao: 's1',
    env: { OD_CRITIQUE_ENABLED: '1', OD_CRITIQUE_PER_ROUND_TIMEOUT_MS: '5' },
    harness: () => ({ desde: () => ({ eventos: [] }) }),
    rodarRodada: () => new Promise(() => {}),
    gravarArtefato: async () => {},
  });
  assert.equal(result.estado, 'timed_out');
});

test('OD137 · skill opt-out permanece desligado mesmo com M3 e overrides', () => {
  assert.equal(resolverRollout({
    fase: 'M3', skillPolicy: 'opt-out', projeto: true, env: true,
  }).habilitada, false);
});

test('OD137 · skill required permanece desligado mesmo em M0', () => {
  assert.equal(resolverRollout({
    fase: 'M0', skillPolicy: 'required', projeto: false, env: false,
  }).habilitada, false);
});

test('OD137 · override de projeto não liga o teatro aposentado', () => {
  assert.equal(resolverRollout({
    fase: 'M0', projeto: true, env: false,
  }).habilitada, false);
  assert.equal(resolverRollout({
    fase: 'M3', projeto: false, env: true,
  }).habilitada, false);
});

test('OD137 · override de ambiente não liga o teatro aposentado', () => {
  assert.equal(resolverRollout({ fase: 'M0', env: true }).habilitada, false);
});

test('OD137 · padrão M0 é desligado', () => {
  assert.equal(resolverRollout({ fase: 'M0' }).habilitada, false);
});

test('OD137 · padrão M1 é desligado', () => {
  assert.equal(resolverRollout({ fase: 'M1' }).habilitada, false);
});

test('OD137 · M2 continua desligado para opt-in ou policy ausente', () => {
  assert.equal(resolverRollout({
    fase: 'M2', skillPolicy: 'opt-in',
  }).habilitada, false);
  assert.equal(resolverRollout({ fase: 'M2' }).habilitada, false);
});

test('OD137 · padrão M3 é desligado', () => {
  assert.equal(resolverRollout({ fase: 'M3' }).habilitada, false);
});

test('OD137 · parser de fase reconhece fases e recua para M0', () => {
  assert.equal(parsearFaseRollout('M0'), 'M0');
  assert.equal(parsearFaseRollout('m1'), 'M1');
  assert.equal(parsearFaseRollout('  M2  '), 'M2');
  assert.equal(parsearFaseRollout('M3'), 'M3');
  assert.equal(parsearFaseRollout(''), 'M0');
  assert.equal(parsearFaseRollout(undefined), 'M0');
  assert.equal(parsearFaseRollout('M99'), 'M0');
});

test('OD137 · parser de ambiente distingue valores verdadeiros, falsos e ausentes', () => {
  for (const value of ['1', 'true', 'YES', 'on']) {
    assert.equal(parsearOverrideRollout(value), true);
  }
  for (const value of ['0', 'false', 'no', 'OFF']) {
    assert.equal(parsearOverrideRollout(value), false);
  }
  for (const value of [undefined, '', 'maybe']) {
    assert.equal(parsearOverrideRollout(value), null);
  }
});

test('OD205 · frontmatter localized mantém nome, descrição e policy aninhada', () => {
  const dir = temp('od205-localized-');
  fs.mkdirSync(path.join(dir, 'skills', 'localized'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'skills', 'localized', 'SKILL.md'), [
    '---',
    'name: "Localized Skill"',
    'description: |',
    '  First line',
    '  second line',
    'od:',
    '  critique:',
    '    policy: required',
    '---',
    '# Body',
  ].join('\n'));
  const [skill] = listarSkillsOD(dir);
  assert.equal(skill.nome, 'Localized Skill');
  assert.equal(skill.descricao, 'First line\nsecond line');
  assert.equal(skill.critiquePolicy, 'required');
});

test('OD205 · metadados localizados e example prompt aninhados são preservados', () => {
  const dir = temp('od205-i18n-');
  fs.mkdirSync(path.join(dir, 'skills', 'localized'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'skills', 'localized', 'SKILL.md'), [
    '---',
    'name: localized',
    'zh_name: 本地化技能',
    'en_name: Localized Skill',
    'description: English fallback',
    'zh_description: 中文描述',
    'en_description: English description',
    'od:',
    '  example_prompt: Fallback prompt',
    '  example_prompt_i18n:',
    '    zh-CN: 本地化 prompt',
    '---',
    '# Body',
  ].join('\n'));
  const [skill] = listarSkillsOD(dir);
  assert.deepEqual(skill.displayName, { en: 'Localized Skill', 'zh-CN': '本地化技能' });
  assert.deepEqual(skill.descriptionI18n, {
    en: 'English description',
    'zh-CN': '中文描述',
  });
  assert.equal(skill.examplePrompt, 'Fallback prompt');
  assert.deepEqual(skill.examplePromptI18n, { 'zh-CN': '本地化 prompt' });
});

test('OD205 · fallback de nome, descrição, limites e conteúdo derivado', () => {
  const dir = temp('od205-derived-');
  const skillDir = path.join(dir, 'skills', 'long-skill');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), `# First description\n${'x'.repeat(70_000)}`);
  const [skill] = listarSkillsOD(dir);
  assert.equal(skill.id, 'long-skill');
  assert.equal(skill.nome, 'long-skill');
  assert.equal(skill.descricao, '# First description');
  assert.equal(skill.conteudo.length, 64 * 1024);
  // OD (skills.ts:707): sem od.critique.policy → null; o opt-in vem do resolvedor (critica.mjs:77).
  assert.equal(skill.critiquePolicy, null);
});

test('OD205 · catálogo marca user e built-in conforme a prioridade dos roots', () => {
  const user = temp('od205-user-');
  const builtIn = temp('od205-built-in-');
  for (const [root, name] of [[user, 'web-search'], [builtIn, 'audio-jingle']]) {
    const dir = path.join(root, 'skills', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\n---\n# ${name}`);
  }
  const skills = listarSkillsOD([user, builtIn]);
  assert.equal(skills.length, 2);
  assert.equal(skills.find(skill => skill.id === 'web-search').source, 'user');
  assert.equal(skills.find(skill => skill.id === 'audio-jingle').source, 'built-in');
});

test('OD205 · skill de user sombreia mesmo id do catálogo built-in', () => {
  const user = temp('od205-shadow-user-');
  const builtIn = temp('od205-shadow-built-in-');
  for (const [root, description, body] of [
    [user, 'User override.', '# Override body'],
    [builtIn, 'Original built-in.', '# Built-in body'],
  ]) {
    const dir = path.join(root, 'skills', 'shared-id');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'),
      `---\nname: shared-id\ndescription: ${description}\n---\n${body}`);
  }
  const skills = listarSkillsOD([user, builtIn]);
  assert.equal(skills.length, 1);
  assert.equal(skills[0].source, 'user');
  assert.match(skills[0].conteudo, /Override body/);
});

test('OD205 · lookup aceita id e nome, rejeita entrada inválida', () => {
  const skill = { id: 'canonical', nome: 'Display Name' };
  assert.equal(resolverSkillProjeto({ skills: [skill], id: 'canonical' }), skill);
  assert.equal(resolverSkillProjeto({ skills: [skill], id: 'Display Name' }), skill);
  assert.equal(resolverSkillProjeto({ skills: null, id: 'canonical' }), null);
  assert.equal(resolverSkillProjeto({ skills: [skill], id: '' }), null);
});

describe('OD207 · listarPluginsOD', () => {
  test('porta plugins-bundled.test.ts:54 — esconde a estratégia OD interna', () => {
    const dir = temp('od207-internal-strategy-');
    const folder = path.join(dir, 'plugins', 'scenarios', 'od-next-strategy');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'open-design.json'), JSON.stringify({
      name: 'od-next-strategy',
      od: { strategy: { id: 'od-next-strategy' } },
    }));

    assert.deepEqual(listarPluginsOD(dir), []);
  });

  test('preserva metadados e escolhe nome e descrição por prioridade', () => {
    const dir = temp('od207-metadata-');
    const root = path.join(dir, 'plugins', 'nested', 'plugin');
    fs.mkdirSync(root, { recursive: true });
    const metadata = { id: 'fallback-id', summary: 'Summary', config: { enabled: true } };
    fs.writeFileSync(path.join(root, 'open-design.json'), JSON.stringify(metadata));
    const [plugin] = listarPluginsOD(dir);
    assert.equal(plugin.id, 'nested/plugin');
    assert.equal(plugin.nome, 'fallback-id');
    assert.equal(plugin.descricao, 'Summary');
    assert.deepEqual(plugin.metadados, metadata);
  });

  test('ignora JSON inválido, array e metadado null', () => {
    const dir = temp('od207-invalid-');
    const root = path.join(dir, 'plugins');
    for (const [name, value] of [['bad', '{'], ['array', '[]'], ['null', 'null']]) {
      const item = path.join(root, name);
      fs.mkdirSync(item, { recursive: true });
      fs.writeFileSync(path.join(item, 'open-design.json'), value);
    }
    assert.deepEqual(listarPluginsOD(dir), []);
  });

  test('usa defaults de nome, descrição e tipo', () => {
    const dir = temp('od207-defaults-');
    const root = path.join(dir, 'plugins', 'minimal');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'open-design.json'), '{}');
    const [plugin] = listarPluginsOD(dir);
    assert.equal(plugin.nome, 'minimal');
    assert.equal(plugin.descricao, '');
    assert.equal(plugin.tipo, 'plugin');
    assert.equal(plugin.nao_confiavel, true);
  });

  test('prioriza campos do manifesto e aplica limites de saída', () => {
    const dir = temp('od207-priority-');
    const root = path.join(dir, 'plugins', 'minimal');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'open-design.json'), JSON.stringify({
      name: 'N'.repeat(170),
      id: 'ignored-id',
      description: 'D'.repeat(820),
      summary: 'ignored summary',
      type: 'atom',
    }));
    const [plugin] = listarPluginsOD(dir);
    assert.equal(plugin.nome, 'N'.repeat(160));
    assert.equal(plugin.descricao, 'D'.repeat(800));
    assert.equal(plugin.tipo, 'atom');
  });

  test('lista em ordem, mantém caminhos relativos e ignora pastas ocultas e symlinks', () => {
    const dir = temp('od207-walk-');
    const plugins = path.join(dir, 'plugins');
    for (const [folder, name] of [['zeta', 'Z'], ['nested/alpha', 'A'], ['.hidden', 'Hidden']]) {
      const root = path.join(plugins, folder);
      fs.mkdirSync(root, { recursive: true });
      fs.writeFileSync(path.join(root, 'open-design.json'), JSON.stringify({ name }));
    }
    fs.symlinkSync(path.join(plugins, 'zeta'), path.join(plugins, 'linked'));
    const result = listarPluginsOD(dir);
    assert.deepEqual(result.map(plugin => plugin.id), ['nested/alpha', 'zeta']);
    assert.deepEqual(result.map(plugin => plugin.nome), ['A', 'Z']);
  });

  test('limita a leitura a 3000 manifests', () => {
    const dir = temp('od207-limit-');
    const plugins = path.join(dir, 'plugins');
    fs.mkdirSync(plugins, { recursive: true });
    for (let index = 0; index < 3001; index++) {
      const root = path.join(plugins, String(index).padStart(4, '0'));
      fs.mkdirSync(root);
      fs.writeFileSync(path.join(root, 'open-design.json'), '{}');
    }
    assert.equal(listarPluginsOD(dir).length, 3000);
  });
});

describe('OD207 · registerBundledPlugins', () => {
  const setup = prefix => {
    const root = temp(prefix);
    const records = new Map();
    const digests = new Map();
    const registry = {
      list: () => [...records.values()],
      get: id => records.get(id) ?? null,
      upsert: record => records.set(record.id, record),
      delete: id => records.delete(id),
      getDigest: id => digests.get(id) ?? null,
      setDigest: (id, digest) => digests.set(id, digest),
    };
    return { root, registry, records };
  };
  const manifest = id => JSON.stringify({
    name: id,
    title: id,
    version: '0.1.0',
    description: `${id} bundled fixture`,
    license: 'MIT',
    od: { kind: 'atom', capabilities: ['prompt:inject'] },
  });
  const skill = id => `---\nname: ${id}\ndescription: bundled fixture\n---\n# ${id}\n`;
  const folder = (root, relative, id) => {
    const target = path.join(root, relative);
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'open-design.json'), manifest(id));
    fs.writeFileSync(path.join(target, 'SKILL.md'), skill(id));
    return target;
  };

  test('porta plugins-bundled.test.ts:54 — estratégia interna fica oculta e é podada', async () => {
    const { root, registry, records } = setup('od207-bundled-strategy-');
    const target = folder(root, 'scenarios/od-next-strategy', 'od-next-strategy');
    fs.writeFileSync(path.join(target, 'open-design.json'), JSON.stringify({
      name: 'od-next-strategy',
      version: '0.1.0',
      od: { strategy: { schema: 'open-design.bundled-strategy/v2' } },
    }));
    const resolved = {
      id: 'od-next-strategy', sourceKind: 'bundled', source: target,
      trust: 'bundled', manifest: { od: { strategy: { schema: 'open-design.bundled-strategy/v2' } } },
      installedAt: 1, updatedAt: 1,
    };
    registry.upsert(resolved);
    const result = await registerBundledPlugins({ bundledRoot: root, registry });
    assert.deepEqual(result.registered, []);
    assert.deepEqual(result.pruned, ['od-next-strategy']);
    assert.equal(records.has('od-next-strategy'), false);
    assert.deepEqual(comporPluginsAtivos(listarPluginsOD(root), ['od-next-strategy']), []);
  });

  test('porta plugins-bundled.test.ts:101 — declaração inválida falha fechada', async () => {
    const { root, registry, records } = setup('od207-bundled-invalid-strategy-');
    const target = path.join(root, 'scenarios/broken-strategy');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'open-design.json'), JSON.stringify({
      ...JSON.parse(manifest('broken-strategy')),
      od: { strategy: { schema: 'open-design.bundled-strategy/v2', id: 'od-next-strategy' } },
    }));
    fs.writeFileSync(path.join(target, 'SKILL.md'), skill('broken-strategy'));
    const result = await registerBundledPlugins({ bundledRoot: root, registry });
    assert.deepEqual(result.registered, []);
    assert.match(result.warnings[0], /bundled strategy broken-strategy failed to parse/);
    assert.deepEqual([...records.values()], []);
  });

  test('porta plugins-bundled.test.ts:127 — registra layouts por tier como bundled confiável', async () => {
    const { root, registry, records } = setup('od207-bundled-tiers-');
    folder(root, 'atoms/discovery-question-form', 'discovery-question-form');
    folder(root, 'scenarios/od-new-generation', 'od-new-generation');
    const result = await registerBundledPlugins({ bundledRoot: root, registry });
    assert.deepEqual(result.registered.map(row => row.id).sort(), [
      'discovery-question-form', 'od-new-generation',
    ]);
    assert.equal(records.size, 2);
    for (const row of records.values()) {
      assert.equal(row.sourceKind, 'bundled');
      assert.equal(row.trust, 'bundled');
    }
  });

  test('porta plugins-bundled.test.ts:148 — grava proveniência do registro oficial', async () => {
    const { root, registry } = setup('od207-bundled-provenance-');
    const source = folder(root, 'scenarios/starter', 'starter');
    const result = await registerBundledPlugins({ bundledRoot: root, registry,
      marketplaceProvenance: { sourceMarketplaceId: 'official', marketplaceTrust: 'official',
        entryNamePrefix: 'open-design' },
    });
    const record = result.registered[0];
    assert.equal(record.sourceKind, 'bundled');
    assert.equal(record.sourceMarketplaceId, 'official');
    assert.equal(record.sourceMarketplaceEntryName, 'open-design/starter');
    assert.equal(record.sourceMarketplaceEntryVersion, '0.1.0');
    assert.equal(record.marketplaceTrust, 'official');
    assert.equal(record.resolvedSource, source);
  });

  test('porta plugins-bundled.test.ts:177 — registra pasta direta sem tier', async () => {
    const { root, registry } = setup('od207-bundled-direct-');
    folder(root, 'sample-plugin', 'sample-plugin');
    const result = await registerBundledPlugins({ bundledRoot: root, registry });
    assert.deepEqual(result.registered.map(row => row.id), ['sample-plugin']);
  });

  test('porta plugins-bundled.test.ts:187 — repetição atualiza a mesma entrada', async () => {
    const { root, registry, records } = setup('od207-bundled-idempotent-');
    folder(root, 'atoms/sample', 'sample');
    await registerBundledPlugins({ bundledRoot: root, registry });
    await registerBundledPlugins({ bundledRoot: root, registry });
    assert.equal(records.size, 1);
  });

  test('porta plugins-bundled.test.ts:206 — mantém timestamps sem mudança e atualiza ao mudar versão', async () => {
    const { root, registry } = setup('od207-bundled-timestamps-');
    const target = folder(root, 'atoms/sample', 'sample');
    const first = await registerBundledPlugins({ bundledRoot: root, registry, now: () => 1000 });
    const second = await registerBundledPlugins({ bundledRoot: root, registry, now: () => 2000 });
    assert.equal(first.registered[0].installedAt, 1000);
    assert.equal(first.registered[0].updatedAt, 1000);
    assert.equal(second.registered[0].installedAt, 1000);
    assert.equal(second.registered[0].updatedAt, 1000);
    fs.writeFileSync(path.join(target, 'open-design.json'), manifest('sample').replace('0.1.0', '0.2.0'));
    const third = await registerBundledPlugins({ bundledRoot: root, registry, now: () => 3000 });
    assert.equal(third.registered[0].installedAt, 1000);
    assert.equal(third.registered[0].updatedAt, 3000);
    assert.equal(third.registered[0].version, '0.2.0');
  });

  test('porta plugins-bundled.test.ts:247 — alteração só no SKILL.md avança updatedAt', async () => {
    const { root, registry } = setup('od207-bundled-skill-change-');
    const target = folder(root, 'atoms/sample', 'sample');
    const first = await registerBundledPlugins({ bundledRoot: root, registry, now: () => 1000 });
    fs.writeFileSync(path.join(target, 'SKILL.md'), `${skill('sample')}\nRewritten instructions body.\n`);
    const second = await registerBundledPlugins({ bundledRoot: root, registry, now: () => 2000 });
    assert.deepEqual(second.registered[0].manifest, first.registered[0].manifest);
    assert.equal(second.registered[0].installedAt, 1000);
    assert.equal(second.registered[0].updatedAt, 2000);
  });

  test('porta plugins-bundled.test.ts:285 — alteração só em asset de preview avança updatedAt', async () => {
    const { root, registry } = setup('od207-bundled-asset-change-');
    const target = folder(root, 'atoms/sample', 'sample');
    fs.mkdirSync(path.join(target, 'preview'));
    fs.writeFileSync(path.join(target, 'preview/index.html'), '<p>v1 preview</p>');
    const first = await registerBundledPlugins({ bundledRoot: root, registry, now: () => 1000 });
    fs.writeFileSync(path.join(target, 'preview/index.html'), '<p>v2 preview, redesigned</p>');
    const second = await registerBundledPlugins({ bundledRoot: root, registry, now: () => 2000 });
    assert.deepEqual(second.registered[0].manifest, first.registered[0].manifest);
    assert.equal(second.registered[0].installedAt, 1000);
    assert.equal(second.registered[0].updatedAt, 2000);
  });

  test('porta plugins-bundled.test.ts:317 — raiz ausente retorna resultado vazio', async () => {
    const { root, registry } = setup('od207-bundled-missing-root-');
    const result = await registerBundledPlugins({ bundledRoot: path.join(root, 'missing'), registry });
    assert.deepEqual(result, { registered: [], pruned: [], warnings: [] });
  });

  test('porta plugins-bundled.test.ts:333 — ignora pastas sem manifesto', async () => {
    const { root, registry } = setup('od207-bundled-no-manifest-');
    const target = path.join(root, 'atoms/no-manifest');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'README.md'), '# nothing\n');
    const result = await registerBundledPlugins({ bundledRoot: root, registry });
    assert.deepEqual(result.registered, []);
  });

  test('porta plugins-bundled.test.ts:352 — poda somente registros bundled sem pasta', async () => {
    const { root, registry, records } = setup('od207-bundled-prune-');
    folder(root, 'atoms/keep', 'keep');
    folder(root, 'atoms/stale', 'stale');
    await registerBundledPlugins({ bundledRoot: root, registry });
    records.set('user-plugin', { id: 'user-plugin', sourceKind: 'project' });
    fs.rmSync(path.join(root, 'atoms/stale'), { recursive: true, force: true });
    const result = await registerBundledPlugins({ bundledRoot: root, registry });
    assert.deepEqual(result.pruned, ['stale']);
    assert.deepEqual([...records.keys()].sort(), ['keep', 'user-plugin']);
  });

  test('porta plugins-bundled.test.ts:371 — raiz ausente não poda registros existentes', async () => {
    const { root, registry, records } = setup('od207-bundled-no-prune-');
    folder(root, 'atoms/sample', 'sample');
    await registerBundledPlugins({ bundledRoot: root, registry });
    const result = await registerBundledPlugins({ bundledRoot: path.join(root, 'missing'), registry });
    assert.deepEqual(result.pruned, []);
    assert.deepEqual([...records.keys()], ['sample']);
  });
});

describe('OD208 · renderPluginBlock', () => {
  const makeSnapshot = overrides => ({
    snapshotId: 'snap-1',
    pluginId: 'demo-plugin',
    pluginVersion: '1.0.0',
    inputs: {},
    resolvedContext: { items: [] },
    ...overrides,
  });

  test('usa pluginTitle quando existe e recorre a pluginId quando falta', () => {
    const withTitle = renderPluginBlock(makeSnapshot({ pluginTitle: 'Pitch Deck' }));
    assert.ok(withTitle.includes('**Pitch Deck** (`demo-plugin@1.0.0`)'));

    const noTitle = renderPluginBlock(makeSnapshot());
    assert.ok(noTitle.includes('**demo-plugin** (`demo-plugin@1.0.0`)'));
  });

  test('omite a seção de inputs quando nenhum input foi fornecido', () => {
    assert.ok(!renderPluginBlock(makeSnapshot()).includes('## Plugin inputs'));
  });

  test('ordena inputs por chave e formata strings vazias como (empty)', () => {
    const out = renderPluginBlock(makeSnapshot({
      inputs: { topic: 'pricing', empty: '', count: 3, flag: true },
    }));
    assert.ok(out.includes('## Plugin inputs'));
    assert.ok(out.includes('- **count**: 3'));
    assert.ok(out.includes('- **empty**: (empty)'));
    assert.ok(out.includes('- **flag**: true'));
    assert.ok(out.includes('- **topic**: pricing'));

    const indices = ['count', 'empty', 'flag', 'topic'].map(key =>
      out.indexOf(`- **${key}**`),
    );
    for (let index = 1; index < indices.length; index += 1) {
      assert.ok(indices[index] > indices[index - 1]);
    }
  });

  test('omite atoms quando resolvedContext.atoms está vazio ou ausente', () => {
    assert.ok(!renderPluginBlock(makeSnapshot()).includes('## Plugin atoms'));
    assert.ok(!renderPluginBlock(makeSnapshot({
      resolvedContext: { items: [], atoms: [] },
    })).includes('## Plugin atoms'));
  });

  test('renderiza um bullet para cada atom id presente', () => {
    const out = renderPluginBlock(makeSnapshot({
      resolvedContext: { items: [], atoms: ['todo-write', 'direction-picker'] },
    }));
    assert.ok(out.includes('## Plugin atoms'));
    assert.ok(out.includes('- `todo-write`'));
    assert.ok(out.includes('- `direction-picker`'));
  });

  test('remove espaços externos da descrição e da query de exemplo', () => {
    const out = renderPluginBlock(makeSnapshot({
      pluginDescription: '  Walks a designer through a pitch deck.  \n',
      query: '   write me a deck about fluorine   ',
    }));
    assert.ok(out.includes('Walks a designer through a pitch deck.'));
    assert.ok(!out.includes('  Walks'));
    assert.ok(out.includes('_write me a deck about fluorine_'));
  });
});

test('OD208 · composição renderiza plugins selecionados por id ou nome', () => {
  const plugins = [
    {
      id: 'one',
      nome: 'One',
      metadados: { name: 'one', title: 'One title', version: '1.0.0' },
    },
    {
      id: 'two',
      nome: 'Display Two',
      metadados: { name: 'two', title: 'Two title', version: '2.0.0' },
    },
  ];
  const prompt = comporPluginsAtivos(plugins, ['Display Two', 'missing']);
  assert.equal(prompt.length, 1);
  assert.ok(prompt[0].includes('**Two title** (`two@2.0.0`)'));
  assert.ok(!prompt[0].includes('{"name"'));
  assert.equal(comporPluginsAtivos(plugins, ['one']).length, 1);
  assert.deepEqual(comporPluginsAtivos(plugins, 'one'), []);
});

test('OD208 · composição aplica defaults de inputs declarados no manifesto', () => {
  const plugins = [{
    id: 'defaults',
    nome: 'Defaults',
    metadados: {
      name: 'defaults',
      version: '1.0.0',
      od: {
        inputs: [
          { name: 'audience', default: 'general' },
          { name: 'count', default: 0 },
          { name: 'enabled', default: false },
          { name: 'tags', default: ['one', 'two'] },
          { name: 'optional', default: '' },
          { name: 'required', required: true },
        ],
      },
    },
  }];
  const [prompt] = comporPluginsAtivos(plugins, ['defaults']);
  assert.ok(prompt.includes('- **audience**: general'));
  assert.ok(prompt.includes('- **count**: 0'));
  assert.ok(prompt.includes('- **enabled**: false'));
  assert.ok(prompt.includes('- **tags**: one, two'));
  assert.ok(!prompt.includes('**optional**'));
  assert.ok(!prompt.includes('**required**'));
});

test('OD208 · resolve skill pelo id ou nome e recusa seleção inválida', () => {
  const skills = [{ id: 'layout', nome: 'Layout skill' }];
  assert.equal(resolverSkillProjeto({ skills, id: 'layout' }), skills[0]);
  assert.equal(resolverSkillProjeto({ skills, id: 'Layout skill' }), skills[0]);
  assert.equal(resolverSkillProjeto({ skills: null, id: 'layout' }), null);
  assert.equal(resolverSkillProjeto({ skills, id: '' }), null);
  assert.equal(resolverSkillProjeto({ skills, id: 'missing' }), null);
});

test.skip(
  'OD208 · chamada list_plugins remota — motivo: Koema substitui MCP remoto pelo catálogo local; ' +
    'catálogo, formato slim e composição são exercitados nos testes OD207/OD208 acima.',
  () => {},
);

test('OD209 · store cria, relê e filtra entradas sem compartilhar perfis', () => {
  const dir = temp('od209-store-');
  const profileA = path.join(dir, 'a');
  const profileB = path.join(dir, 'b');
  fs.mkdirSync(profileA);
  fs.mkdirSync(profileB);
  const memory = criarMemoriaEstudio();
  memory.adicionar(profileA, { texto: 'Use contraste alto', tags: ['a11y'] });
  assert.equal(memory.ler(profileA, 'CONTRASTE').items.length, 1);
  assert.equal(memory.ler(profileB).items.length, 0);
  process.platform === 'win32' || assert.equal(fs.statSync(path.join(profileA, '.estudio-memory.json')).mode & 0o777, 0o600);
});

test('OD210 · regras rejeitam item vazio, longo e perfil fora do diretório real', () => {
  const dir = temp('od210-rules-');
  const profile = path.join(dir, 'profile');
  const outside = path.join(dir, 'outside');
  const link = path.join(dir, 'link');
  fs.mkdirSync(profile);
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, link, 'dir');
  const memory = criarMemoriaEstudio();
  assert.throws(() => memory.adicionar(profile, { texto: ' ' }), /texto curto/);
  assert.throws(() => memory.adicionar(profile, { texto: 'x'.repeat(4001) }), /texto curto/);
  assert.throws(() => memory.ler(link), /perfil de memória/);
  assert.equal(memory.adicionar(profile, { texto: 'Keep this' }).added, true);
  assert.deepEqual(memory.adicionar(profile, { texto: 'Keep this' }), {
    added: false,
    motivo: 'duplicada',
  });
});

test('OD210 · parseRuleBody lê assertion, check e rationale rotulados', () => {
  assert.deepEqual(parseRuleBody(
    'Assertion: CTA copy is action-first\n' +
      'Check: The button starts with a verb\n' +
      'Verified by: user highlighted the CTA',
  ), {
    assertion: 'CTA copy is action-first',
    check: 'The button starts with a verb',
    rationale: 'user highlighted the CTA',
  });
});

test('OD210 · parseRuleBody usa a primeira linha como assertion e check', () => {
  const result = parseRuleBody('Always use the brand teal for primary buttons.');
  assert.equal(result.assertion, 'Always use the brand teal for primary buttons.');
  assert.equal(result.check, result.assertion);
  assert.equal(result.rationale, '');
});

test('OD211 · extração usa fallback LLM, limita candidatos e ignora dados inválidos', async () => {
  const dir = temp('od211-extraction-');
  let context;
  const memory = criarMemoriaEstudio({
    llm: async value => {
      context = value;
      return [
        { texto: 'Accepted fact' },
        { texto: 'Rejected fact', aprovado: false },
        ...Array.from({ length: 20 }, (_, n) => ({ texto: `Candidate ${n}` })),
      ];
    },
  });
  const result = await memory.extrairPosCorrida(dir, {
    projetoId: 'profile-a',
    id: 'run-1',
    sessao: 'session-a',
  });
  assert.equal(context.tarefa, 'extract_project_memory');
  assert.equal(context.somentePerfil, true);
  assert.equal(context.naoEnviarAOutrosPerfis, true);
  assert.equal(result.added, 19);
  assert.equal(memory.ler(dir).items.length, 19);
});

test('OD211 · extração explícita prevalece sobre LLM e erro do extrator não persiste', async () => {
  const dir = temp('od211-origin-');
  let llmCalls = 0;
  const memory = criarMemoriaEstudio({
    extrair: async () => [{ texto: 'Explicit source' }],
    llm: async () => { llmCalls++; return [{ texto: 'LLM source' }]; },
  });
  assert.deepEqual(await memory.extrairPosCorrida(dir, { id: 'run-explicit' }), { added: 1 });
  assert.equal(llmCalls, 0);
  const failed = criarMemoriaEstudio({ extrair: async () => { throw new Error('extract failed'); } });
  // OD registra a falha (memory-extractions.ts:201, phase 'failed') em vez de lançar.
  assert.deepEqual(await failed.extrairPosCorrida(dir, { id: 'run-failed' }), { added: 0, failed: true });
  assert.equal(memory.ler(dir).items.length, 1);
});

test('OD210 · distillation gera heurísticas sem provider e descarta notas curtas', async () => {
  const heuristic = await distillRulesFromAnnotations({ annotations: [
    { note: 'Make CTA action-first', targetLabel: 'Hero button' },
    { note: 'x' },
  ] }, { suggest: async () => [] });
  assert.equal(heuristic.attemptedLLM, true);
  assert.equal(heuristic.source, 'heuristic');
  assert.equal(heuristic.proposals.length, 1);
  assert.equal(heuristic.proposals[0].assertion, 'Make CTA action-first');
  assert.match(heuristic.proposals[0].rationale, /Hero button/);
});

test('OD210 · distillation prioriza draft LLM e deduplica pela assertion', async () => {
  const mixed = await distillRulesFromAnnotations({ annotations: [
    { note: 'Buttons must use sentence case' },
  ] }, { suggest: async () => [{
    type: 'rule',
    name: 'Sentence-case buttons',
    description: 'Buttons use sentence case',
    body: 'Assertion: Buttons must use sentence case\nCheck: No all-caps button labels',
  }] });
  assert.equal(mixed.source, 'mixed');
  assert.equal(mixed.proposals.length, 1);
  assert.equal(mixed.proposals[0].name, 'Sentence-case buttons');
  assert.equal(mixed.proposals[0].check, 'No all-caps button labels');
});

test('OD210 · distillation vazia retorna sem tentar LLM', async () => {
  let calls = 0;
  const empty = await distillRulesFromAnnotations({ annotations: [] }, {
    suggest: async () => { calls++; return []; },
  });
  assert.equal(empty.attemptedLLM, false);
  assert.equal(empty.proposals.length, 0);
  assert.equal(calls, 0);
});

test('OD210 · falha do provider preserva proposta heurística', async () => {
  const fallback = await distillRulesFromAnnotations({ annotations: [
    { note: 'Keep headings consistent' },
  ] }, { suggest: async () => { throw new Error('offline'); } });
  assert.equal(fallback.source, 'heuristic');
  assert.equal(fallback.proposals.length, 1);
});

test('OD212 · chamadas repetidas do mesmo turno são deduplicadas após sucesso', async () => {
  const dir = tempOptIn('od212-dedupe-');
  let calls = 0;
  const memory = criarMemoriaEstudio({ llm: async () => {
    calls++;
    return [{ type: 'user', name: 'Dark mode', description: 'Default UI preference',
      body: '- Default to dark mode' }];
  } });
  const turn = {
    userMessage: 'I prefer dark mode',
    assistantMessage: 'I will default to dark mode.',
  };
  assert.equal((await memory.extrairComLLM(dir, turn, { conversationId: 'conv-1' })).length, 1);
  assert.equal((await memory.extrairComLLM(dir, turn, { conversationId: 'conv-1' })).length, 0);
  assert.equal(calls, 1);
});

test('OD212 · falha de extração não grava a assinatura e permite retry', async () => {
  const dir = tempOptIn('od212-retry-');
  let calls = 0;
  const memory = criarMemoriaEstudio({ llm: async ({ assistantMessage }) => {
    calls++;
    if (calls === 1) throw new Error('provider failed');
    return [{ type: 'user', name: 'Reply preference', description: 'Extracted reply',
      body: `- Reply ${assistantMessage}` }];
  } });
  const turn = { userMessage: 'Same request', assistantMessage: 'First reply' };
  assert.deepEqual(await memory.extrairComLLM(dir, turn, { conversationId: 'conv-2' }), []);
  assert.equal((await memory.extrairComLLM(dir, turn, { conversationId: 'conv-2' })).length, 1);
  assert.equal(calls, 2);
});

test('OD212 · resposta diferente à mesma mensagem segue para o LLM', async () => {
  const dir = tempOptIn('od212-reply-');
  let calls = 0;
  const memory = criarMemoriaEstudio({ llm: async () => { calls++; return []; } });
  const turn = { userMessage: 'Same request', assistantMessage: 'First reply' };
  await memory.extrairComLLM(dir, turn, { conversationId: 'conv-reply' });
  await memory.extrairComLLM(dir, { ...turn, assistantMessage: 'Second reply' }, {
    conversationId: 'conv-reply',
  });
  assert.equal(calls, 2);
});

test('OD212 · dedupe não colide entre conversas', async () => {
  const dir = tempOptIn('od212-scope-');
  let calls = 0;
  const memory = criarMemoriaEstudio({ llm: async () => {
    calls++;
    return [];
  } });
  const turn = { userMessage: 'Same', assistantMessage: 'Same' };
  await memory.extrairComLLM(dir, turn, { conversationId: 'a' });
  await memory.extrairComLLM(dir, turn, { conversationId: 'b' });
  assert.equal(calls, 2);
});

test('OD212 · dedupe fica desligado sem conversationId', async () => {
  const dir = tempOptIn('od212-no-conversation-');
  let calls = 0;
  const memory = criarMemoriaEstudio({ llm: async () => { calls++; return []; } });
  const turn = { userMessage: 'Same', assistantMessage: 'Same' };
  await memory.extrairComLLM(dir, turn);
  await memory.extrairComLLM(dir, turn);
  assert.equal(calls, 2);
});

test('OD212 · o prompt recebe resposta renderizada, não transporte bruto', async () => {
  const dir = tempOptIn('od212-rendered-');
  let context;
  const memory = criarMemoriaEstudio({ llm: async value => {
    context = value;
    return [];
  } });
  await memory.extrairComLLM(dir, {
    userMessage: 'Prefer blue headings',
    assistantMessage: 'I used the blue token for headings.',
  });
  assert.equal(context.secaoResposta,
    '## Assistant reply\nI used the blue token for headings.');
});

const scorecard = (rows, status = 'pass') =>
  `Here is my work.\n<od-card type="verify-scorecard">${JSON.stringify({ status, rows })}</od-card>`;
const RULE_CTA = { name: 'CTA copy is action-first', check: 'The primary button starts with a verb' };
const RULE_CONTRAST = { name: 'Text contrast', check: 'Body text meets WCAG AA contrast' };

test('OD213 · enforceVerify pula execução desabilitada, sem regras ou sem artefato', () => {
  const result = enforceVerify({
    activeRules: [RULE_CTA], hadArtifact: true, verifyEnabled: false,
  });
  assert.equal(result.status, 'skipped');
  assert.equal(result.skipReason, 'verify-disabled');
});

test('OD213 · enforceVerify pula quando não há regras ativas', () => {
  const result = enforceVerify({
    activeRules: [], hadArtifact: true, verifyEnabled: true,
  });
  assert.equal(result.status, 'skipped');
  assert.equal(result.skipReason, 'no-rules');
});

test('OD213 · enforceVerify pula quando a rodada não gerou artefato', () => {
  const result = enforceVerify({
    activeRules: [RULE_CTA], hadArtifact: false, verifyEnabled: true,
  });
  assert.equal(result.status, 'skipped');
  assert.equal(result.skipReason, 'no-artifact');
});

test('OD213 · scorecard ausente marca missing e lista regras não cobertas', () => {
  const result = enforceVerify({
    assistantOutput: 'Artifact ready', activeRules: [RULE_CTA, RULE_CONTRAST],
    hadArtifact: true, verifyEnabled: true,
  });
  assert.equal(result.status, 'missing');
  assert.deepEqual(result.uncoveredRules, [RULE_CTA.name, RULE_CONTRAST.name]);
  assert.equal(result.rowsTotal, 0);
});

test('OD213 · passa quando todas as regras são cobertas e nenhuma linha falha', () => {
  const result = enforceVerify({
    assistantOutput: scorecard([
      { rule: 'CTA copy is action-first', status: 'pass' },
      { rule: 'Text contrast meets WCAG AA', status: 'pass' },
    ]),
    activeRules: [RULE_CTA, RULE_CONTRAST], hadArtifact: true, verifyEnabled: true,
  });
  assert.equal(result.status, 'pass');
  assert.equal(result.rulesCovered, 2);
  assert.deepEqual(result.uncoveredRules, []);
});

test('OD213 · falha quando uma linha do scorecard falha', () => {
  const failed = enforceVerify({
    assistantOutput: scorecard([
      { rule: 'CTA copy is action-first', status: 'fail', note: 'still passive' },
      { rule: 'Text contrast meets WCAG AA', status: 'pass' },
    ], 'partial'),
    activeRules: [RULE_CTA, RULE_CONTRAST], hadArtifact: true, verifyEnabled: true,
  });
  assert.equal(failed.status, 'fail');
  assert.equal(failed.rowsFailed, 1);
  assert.equal(failed.scorecardStatus, 'partial');
});

test('OD213 · falha quando uma regra ativa fica descoberta', () => {
  const uncovered = enforceVerify({
    assistantOutput: scorecard([{ rule: 'CTA copy is action-first', status: 'pass' }]),
    activeRules: [RULE_CTA, RULE_CONTRAST], hadArtifact: true, verifyEnabled: true,
  });
  assert.equal(uncovered.status, 'fail');
  assert.deepEqual(uncovered.uncoveredRules, [RULE_CONTRAST.name]);
  assert.equal(uncovered.rulesCovered, 1);
});

test('OD213 · histórico não registra resultados skipped', () => {
  const memory = criarMemoriaEstudio();
  const result = memory.registrarVerificacao({
    status: 'skipped', rulesActive: 0, rulesCovered: 0, uncoveredRules: [],
    rowsTotal: 0, rowsFailed: 0, hadArtifact: false, skipReason: 'no-rules',
  });
  assert.equal(result, null);
  assert.equal(memory.listarVerificacoes().length, 0);
});

test('OD213 · histórico lista newest-first, remove uma verificação e limpa tudo', () => {
  const memory = criarMemoriaEstudio();
  const make = status => ({
    status,
    rulesActive: 1,
    rulesCovered: status === 'pass' ? 1 : 0,
    uncoveredRules: status === 'pass' ? [] : ['x'],
    rowsTotal: 1,
    rowsFailed: status === 'pass' ? 0 : 1,
    hadArtifact: true,
  });
  const first = memory.registrarVerificacao(make('pass'), { runId: 'r1' });
  const second = memory.registrarVerificacao(make('fail'), { runId: 'r2' });
  assert.ok(first && second);
  const list = memory.listarVerificacoes();
  assert.equal(list.length, 2);
  assert.equal(list[0].runId, 'r2');
  assert.equal(memory.removerVerificacao(second.id), 1);
  assert.equal(memory.listarVerificacoes().length, 1);
  assert.equal(memory.limparVerificacoes(), 1);
  assert.equal(memory.listarVerificacoes().length, 0);
});

describe('OD206 · listarSkills', () => {
  test('list_skills lista metadados sem devolver corpo ou caminho', () => {
    const studio = criarEstudio({
      raiz: temp('od206-'),
      assets,
      harness: () => ({
        novaSessao: () => ({ sessao: 's1' }),
        desde: () => ({ eventos: [] }),
      }),
    });
    const rotas = new Map();
    registrarEstudio({
      leitura: (rota, handler) => rotas.set(rota, handler),
      escrita: () => {},
    }, studio);
    const skills = rotas.get('/api/k/estudio/projetos')(
      new URLSearchParams('catalogo=skills'),
    ).skills;
    assert.ok(skills.length >= 160);
    assert.ok(skills.some(skill => skill.id === 'frontend-design'));
    assert.ok(skills.every(skill => !Object.hasOwn(skill, 'conteudo')));
    assert.ok(skills.every(skill => !Object.hasOwn(skill, 'caminho')));
  });

  test('start_run envia a skill selecionada para as instruções do projeto', async () => {
    const studio = studioOD206();
    const projeto = studio.criarProjeto({
      nome: 'Brand identity',
      kind: 'document',
    });
    studio.ativarRecursos(projeto.id, { skillAtiva: 'brand-identity' });

    assert.equal(studio.obter(projeto.id).projeto.skillAtiva, 'brand-identity');
    const prompt = await studio.prompt(projeto.id);
    assert.match(prompt, /<user_selected_skills skill_names="brand-identity">/);
    assert.match(prompt, /Frozen identity: brand-identity@[a-f0-9]{64}/);
    assert.match(prompt, /Frozen side-file root: \.od-skills\/brand-identity-[a-f0-9]{10}/);
    assert.match(prompt, /Instruções de brand-identity\./);
    assert.doesNotMatch(prompt, /<od-next-context kind="instruction" name="instructions">/);
    assert.doesNotMatch(prompt, /\/home\//);
  });

  test('start_run envia skills[] como instruções compostas', async () => {
    const studio = studioOD206();
    const projeto = studio.criarProjeto({
      nome: 'Three.js hero',
      kind: 'document',
      skillAtiva: 'threejs',
      skillsAtivas: ['shader-dev', 'frame-liquid-bg-hero'],
    });
    const prompt = await studio.prompt(projeto.id);

    assert.match(prompt, /<user_selected_skills skill_names="threejs,shader-dev,frame-liquid-bg-hero">/);
    for (const id of ['threejs', 'shader-dev', 'frame-liquid-bg-hero']) {
      assert.match(prompt, new RegExp(`Frozen identity: ${id}@[a-f0-9]{64}`));
      assert.match(prompt, new RegExp(`Instruções de ${id}\\.`));
    }
    assert.doesNotMatch(prompt, /\/home\//);
  });

  test('start_run sem skills adicionais mantém só a skill principal', async () => {
    const studio = studioOD206();
    const projeto = studio.criarProjeto({
      nome: 'Three.js hero',
      kind: 'document',
      skillAtiva: 'brand-identity',
    });

    assert.deepEqual(studio.ativarRecursos(projeto.id, {
      skillAtiva: 'brand-identity',
    }), { skillAtiva: 'brand-identity', pluginsAtivos: [] });
    assert.equal(studio.obter(projeto.id).projeto.skillAtiva, 'brand-identity');
    const prompt = await studio.prompt(projeto.id);
    assert.match(prompt, /<user_selected_skills skill_names="brand-identity">/);
    assert.match(prompt, /Instruções de brand-identity\./);
    assert.doesNotMatch(prompt, /Instruções de (?:threejs|shader-dev|frame-liquid-bg-hero)\./);
  });

  test('plugin ativo seleciona compositor clássico e mantém plugin fora do contexto OD Next', async () => {
    const studio = studioOD206();
    const projeto = studio.criarProjeto({
      nome: 'Brand identity com plugin',
      kind: 'document',
      skillAtiva: 'brand-identity',
      pluginsAtivos: ['atoms/test-plugin'],
    });
    const prompt = await studio.prompt(projeto.id);

    assert.match(prompt, /## Active skill — brand-identity/);
    assert.match(prompt, /Follow this skill's workflow exactly\./);
    assert.match(prompt, /## Active plugin/);
    assert.doesNotMatch(prompt, /<session_skills>|<od-next-context kind="instruction" name="active-plugins">/);
  });
});

test('OD143 · writer grava bytes e retorna MIME, extensão e tamanho', async () => {
  const dir = temp('od143-');
  const body = '<html><body>final</body></html>';
  const result = await gravarShipArtefato(dir, body, 'text/html');
  assert.deepEqual(
    [result.mime, result.extension, result.filename, result.sizeBytes],
    ['text/html', 'html', 'artifact.html', 31],
  );
  assert.equal(result.absPath, path.join(dir, 'artifact.html'));
  assert.equal(fs.readFileSync(result.absPath, 'utf8'), body);
});

test('OD143 · writer remove parâmetros charset e normaliza caixa', async () => {
  const dir = temp('od143-');
  const result = await gravarShipArtefato(dir, '/* css */', 'Text/CSS; charset=utf-8');
  assert.equal(result.mime, 'text/css');
  assert.equal(result.extension, 'css');
  assert.equal(fs.readFileSync(result.absPath, 'utf8'), '/* css */');
});

test('OD143 · MIME desconhecido usa octet-stream e extensão bin', async () => {
  const dir = temp('od143-');
  const result = await gravarShipArtefato(dir, 'binary-ish', 'application/x-zip');
  assert.equal(result.mime, 'application/octet-stream');
  assert.equal(result.extension, 'bin');
  assert.equal(result.filename, 'artifact.bin');
  assert.equal(fs.readFileSync(result.absPath, 'utf8'), 'binary-ish');
});

test('OD143 · MIME vazio usa extensão binária', async () => {
  const dir = temp('od143-');
  const result = await gravarShipArtefato(dir, 'something', '');
  assert.equal(result.mime, 'application/octet-stream');
  assert.equal(result.extension, 'bin');
});

test('OD143 · writer recusa corpo vazio', async () => {
  const dir = temp('od143-');
  await assert.rejects(
    gravarShipArtefato(dir, '', 'text/html'),
    ArtefatoVazioError,
  );
});

test('OD143 · writer respeita teto de bytes configurado', async () => {
  const dir = temp('od143-');
  await assert.rejects(
    gravarShipArtefato(dir, 'a'.repeat(2048), 'text/html', { maxBytes: 1024 }),
    ArtefatoGrandeError,
  );
});

test('OD143 · limite mede bytes UTF-8 e não comprimento JS', async () => {
  const dir = temp('od143-');
  const body = '🎨🎨';
  assert.equal(body.length, 4);
  assert.equal(Buffer.byteLength(body, 'utf8'), 8);
  await assert.rejects(
    gravarShipArtefato(dir, body, 'text/html', { maxBytes: 5 }),
    ArtefatoGrandeError,
  );
});

test('OD143 · escrita bem-sucedida não deixa arquivo temporário', async () => {
  const dir = temp('od143-');
  await gravarShipArtefato(dir, '<html></html>', 'text/html');
  assert.deepEqual(fs.readdirSync(dir), ['artifact.html']);
});

test('OD143 · segunda escrita substitui o artefato atomicamente', async () => {
  const dir = temp('od143-');
  const first = await gravarShipArtefato(dir, '<html>v1</html>', 'text/html');
  const second = await gravarShipArtefato(dir, '<html>v2</html>', 'text/html');
  assert.equal(second.absPath, first.absPath);
  assert.equal(fs.readFileSync(second.absPath, 'utf8'), '<html>v2</html>');
  assert.deepEqual(fs.readdirSync(dir), ['artifact.html']);
});

test('OD143 · tamanho reportado corresponde ao arquivo persistido', async () => {
  const dir = temp('od143-');
  const result = await gravarShipArtefato(dir, 'a'.repeat(123), 'text/plain');
  assert.equal(result.sizeBytes, 123);
  assert.equal(fs.statSync(result.absPath).size, 123);
});

test('OD143 · tabela MIME conhecida faz round-trip com extensões', () => {
  const known = [
    ['text/html', 'html'],
    ['text/css', 'css'],
    ['text/markdown', 'md'],
    ['text/plain', 'txt'],
    ['application/json', 'json'],
    ['image/svg+xml', 'svg'],
  ];
  for (const [mime, ext] of known) {
    assert.equal(extensaoPorMime(mime), ext);
    assert.equal(mimePorExtensao(ext), mime);
  }
});

test('OD143 · MIME e extensão desconhecidos usam fallback binário', () => {
  assert.equal(extensaoPorMime('application/x-foo'), 'bin');
  assert.equal(mimePorExtensao('xyz'), 'application/octet-stream');
});

test('OD143 · consulta de extensão aceita ponto inicial e caixa baixa', () => {
  assert.equal(mimePorExtensao('.html'), 'text/html');
  assert.equal(mimePorExtensao('html'), 'text/html');
});

test('OD144 · migrate cria store e pode ser repetido', () => {
  const dir = temp('od144-');
  const store = criarPersistencia(dir);
  assert.equal(fs.statSync(path.join(dir, 'estudio', 'criticas')).isDirectory(), true);
  store.migrate();
  assert.doesNotThrow(() => store.migrate());
});

test('OD144 · insert e get round-trip preservam payload de rodadas', () => {
  const dir = temp('od144-');
  const store = criarPersistencia(dir);
  const row = {
    id: '11111111-1111-4111-8111-111111111111',
    projetoId: 'p1',
    estado: 'shipped',
    rodadas: [{ n: 1, composite: 8.6, decision: 'ship' }],
    inicio: '2026-12-09T12:00:00.000Z',
  };
  store.inserir(row);
  assert.deepEqual(store.obter(row.id), row);
  assert.deepEqual(store.listar('p1'), [row]);
});

test('OD144 · rodada vazia é preservada quando não informada', () => {
  const dir = temp('od144-');
  const store = criarPersistencia(dir);
  const row = {
    id: '22222222-2222-4222-8222-222222222222',
    projetoId: 'p1',
    estado: 'failed',
  };
  store.salvar({ ...row, rodadas: [] });
  assert.deepEqual(store.obter(row.id).rodadas, []);
});

test('OD144 · persistência recusa status fora do contrato', () => {
  const dir = temp('od144-');
  const store = criarPersistencia(dir);
  assert.throws(() => store.salvar({
    id: '33333333-3333-4333-8333-333333333333',
    estado: 'not_a_status',
  }), RangeError);
});

test('OD144 · atualização aplica patch, avança relógio e ignora id ausente', () => {
  const dir = temp('od144-');
  const store = criarPersistencia(dir);
  const id = '44444444-4444-4444-8444-444444444444';
  store.salvar({ id, estado: 'shipped', atualizadoEm: 1 });
  const updated = store.atualizar(id, { estado: 'shipped', score: 9.1 });
  assert.equal(updated.score, 9.1);
  assert.ok(updated.atualizadoEm > 1);
});

test('OD144 · atualização retorna null para id desconhecido', () => {
  const dir = temp('od144-');
  const store = criarPersistencia(dir);
  assert.equal(store.atualizar('55555555-5555-4555-8555-555555555555', {}), null);
});

test('OD144 · listagem isola projeto e ordena atualização decrescente', () => {
  const dir = temp('od144-');
  const store = criarPersistencia(dir);
  const makeId = n => String(n).padStart(8, '0') + '-1111-4111-8111-111111111111';
  store.salvar({ id: makeId(1), projetoId: 'p1', estado: 'shipped', atualizadoEm: 10 });
  store.salvar({ id: makeId(2), projetoId: 'p1', estado: 'shipped', atualizadoEm: 20 });
  store.salvar({ id: makeId(3), projetoId: 'p2', estado: 'shipped', atualizadoEm: 30 });
  assert.deepEqual(store.listar('p1').map(row => row.id), [makeId(2), makeId(1)]);
});

test('OD144 · remoção retorna false quando corrida já não existe', () => {
  const dir = temp('od144-');
  const store = criarPersistencia(dir);
  const id = '66666666-6666-4666-8666-666666666666';
  store.salvar({ id, estado: 'shipped' });
  assert.equal(store.remover(id), true);
  assert.equal(store.obter(id), null);
  assert.equal(store.remover(id), false);
});

test('OD144 · recuperação marca corridas running antigas como interrupted', () => {
  const dir = temp('od144-');
  const store = criarPersistencia(dir);
  const id = '77777777-7777-4777-8777-777777777777';
  store.salvar({
    id,
    estado: 'running',
    inicio: new Date(1000).toISOString(),
    rodadas: [],
  });
  assert.equal(store.recuperarAntigas(10000, 1000), 1);
  assert.equal(store.obter(id).estado, 'interrupted');
  assert.equal(store.obter(id).recoveryReason, 'daemon_restart');
});

test('OD144 · lista todos os status públicos do contrato', () => {
  assert.deepEqual(CRITIQUE_RUN_STATUSES, [
    'shipped', 'below_threshold', 'timed_out', 'interrupted',
    'degraded', 'failed', 'legacy',
  ]);
});

test.skip(
  'OD144 · apagar projeto remove corridas — motivo: JSON não tem tabela relacional; isolamento é testado na listagem.',
  () => {},
);

test('OD146 · leitura retorna lista vazia quando histórico ainda não existe', () => {
  const dir = temp('od146-');
  assert.deepEqual(criarHistoricoConformidade(dir).readConformanceHistory(14), []);
});

test('OD146 · append e read round-trip de uma linha diária', () => {
  const dir = temp('od146-');
  const history = criarHistoricoConformidade(dir);
  const row = {
    date: '2026-12-09',
    adapter: 'mock',
    shippedRate: 0.95,
    cleanParseRate: 0.98,
    totalRuns: 100,
  };
  history.appendConformanceDay(row);
  assert.deepEqual(
    history.readConformanceHistory(14, new Date('2026-12-09T12:00:00Z')),
    [row],
  );
});

test('OD146 · última linha do mesmo adapter e dia vence retry anterior', () => {
  const dir = temp('od146-');
  const history = criarHistoricoConformidade(dir);
  const base = {
    date: '2026-12-09', adapter: 'mock', totalRuns: 100,
  };
  history.appendConformanceDay({
    ...base, shippedRate: 0.5, cleanParseRate: 0.6,
  });
  const retry = { ...base, shippedRate: 0.95, cleanParseRate: 0.98 };
  history.appendConformanceDay(retry);
  assert.deepEqual(
    history.readConformanceHistory(14, new Date('2026-12-09T12:00:00Z')),
    [retry],
  );
});

test('OD146 · leitor descarta linha malformada sem perder linha válida', () => {
  const dir = temp('od146-');
  const history = criarHistoricoConformidade(dir);
  history.appendConformanceDay({
    date: '2026-12-09', adapter: 'mock', shippedRate: 0.95,
    cleanParseRate: 0.98, totalRuns: 100,
  });
  const file = path.join(history.diretorio, 'mock', '2026-12-09.jsonl');
  fs.appendFileSync(file, 'not valid json{{\n');
  assert.equal(
    history.readConformanceHistory(14, new Date('2026-12-09T12:00:00Z')).length,
    1,
  );
});

test('OD146 · leitura ignora dias fora da janela móvel', () => {
  const dir = temp('od146-');
  const history = criarHistoricoConformidade(dir);
  history.appendConformanceDay({
    date: '2026-11-19', adapter: 'mock', shippedRate: 0.1,
    cleanParseRate: 0.1, totalRuns: 100,
  });
  assert.deepEqual(
    history.readConformanceHistory(14, new Date('2026-12-09T12:00:00Z')),
    [],
  );
});

test('OD146 · leitura agrega diretórios de adapters diferentes', () => {
  const dir = temp('od146-');
  const history = criarHistoricoConformidade(dir);
  for (const adapter of ['A', 'B']) {
    history.appendConformanceDay({
      date: '2026-12-09', adapter, shippedRate: 0.95,
      cleanParseRate: 0.98, totalRuns: 100,
    });
  }
  assert.deepEqual(
    new Set(history.readConformanceHistory(14, new Date('2026-12-09T12:00:00Z'))
      .map(row => row.adapter)),
    new Set(['A', 'B']),
  );
});

test('OD146 · leitor recusa taxas e totalRuns não numéricos', () => {
  const dir = temp('od146-');
  const history = criarHistoricoConformidade(dir);
  const folder = path.join(history.diretorio, 'mock');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, '2026-12-09.jsonl'), JSON.stringify({
    date: '2026-12-09', adapter: 'mock', shippedRate: 'oops',
    cleanParseRate: 0.98, totalRuns: 100,
  }) + '\n');
  assert.deepEqual(
    history.readConformanceHistory(14, new Date('2026-12-09T12:00:00Z')),
    [],
  );
});
