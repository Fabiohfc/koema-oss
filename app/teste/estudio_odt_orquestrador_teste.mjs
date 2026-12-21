import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  criarRegistroCriticas,
  criarRegistroDegradado,
  executarCritica,
} from '../servidor/estudio/critica/critica.mjs';

const temp = prefix => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const handle = (runId, projectId = 'p1') => ({
  runId,
  projectId,
  abort: new AbortController(),
  startedAt: Date.now(),
});
const harness = () => ({ desde: () => ({ eventos: [] }) });
const fixture = prefix => {
  const dir = temp(prefix);
  const projectDir = path.join(dir, 'project');
  fs.mkdirSync(projectDir);
  return { dir, projectDir };
};
const capturarCorrida = () => {
  const base = criarRegistroCriticas();
  let ativa;
  return {
    registro: {
      iniciar(id, meta) {
        ativa = base.iniciar(id, meta);
        return ativa;
      },
      encerrar: (...args) => base.encerrar(...args),
    },
    abortar: () => ativa.abort.abort(),
  };
};
const panel = (role, score, extra = '') =>
  `<PANELIST role="${role}" score="${score}"><DIM name="${role}" ` +
  `score="${score}">ok</DIM>${extra}</PANELIST>`;
const round = (n, score, extra = '') =>
  `<CRITIQUE_RUN version="1"><ROUND n="${n}">` +
  `${panel('critic', score, extra)}</ROUND><ROUND_END n="${n}" ` +
  `composite="${score}"/></CRITIQUE_RUN>`;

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
  assert.throws(() => registry.register(handle('crun_dup')),
    /duplicate \(projectId="p1", runId="crun_dup"\)/);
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

test('OD138 · RunRegistry não retorna handle de outro projeto', () => {
  const registry = criarRegistroCriticas();
  const item = handle('crun_only_in_p2', 'p2');
  registry.register(item);
  assert.equal(registry.get('p1', item.runId), null);
  assert.equal(registry.get('p2', item.runId), item);
});

test('OD138 · interrupt retorna false para corrida desconhecida', () => {
  assert.equal(criarRegistroCriticas().interrupt('p1', 'not-there'), false);
});

test('OD138 · interrupt dispara AbortController e retorna true', () => {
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

test('OD138 · list retorna array vazio sem corridas', () => {
  assert.deepEqual(criarRegistroCriticas().list(), []);
});

test('OD138 · list contém handles de todos os projetos', () => {
  const registry = criarRegistroCriticas();
  const a = handle('crun_10', 'p1');
  const b = handle('crun_11', 'p2');
  registry.register(a);
  registry.register(b);
  assert.deepEqual(registry.list(), [a, b]);
});

test('OD138 · list retorna cópia defensiva', () => {
  const registry = criarRegistroCriticas();
  registry.register(handle('crun_12'));
  registry.list().splice(0);
  assert.equal(registry.list().length, 1);
});

test('OD138 · list exclui handles removidos', () => {
  const registry = criarRegistroCriticas();
  registry.register(handle('crun_13'));
  registry.register(handle('crun_14'));
  registry.unregister('p1', 'crun_13');
  const ids = registry.list().map(item => item.runId);
  assert.ok(!ids.includes('crun_13'));
  assert.ok(ids.includes('crun_14'));
});

test('OD138 · 3 rodadas aprovadas persistem ship, composite e artefato', async () => {
  const { dir, projectDir } = fixture('od138-happy-');
  const inputs = [round(1, 6), round(2, 7), round(3, 9,
    '<SHIP><ARTIFACT mime="text/html"><![CDATA[<html>final</html>]]>' +
    '</ARTIFACT></SHIP>')];
  let saved;
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    env: { OD_CRITIQUE_ENABLED: '1', OD_CRITIQUE_MAX_ROUNDS: '3' },
    harness,
    rodarRodada: async ({ numero }) => inputs[numero - 1],
    gravarArtefato: async value => { saved = value; },
  });
  assert.equal(result.estado, 'shipped');
  assert.equal(result.rodadas.length, 3);
  assert.equal(result.placar.composite, 9);
  assert.equal(saved.conteudo, '<html>final</html>');
  assert.ok(fs.existsSync(path.join(projectDir, result.artefato)));
  const row = JSON.parse(fs.readFileSync(
    path.join(dir, 'estudio', 'criticas', `${result.id}.json`), 'utf8'));
  assert.equal(row.estado, 'shipped');
});

test.skip(
  'OD138 · eventos SSE são emitidos na ordem da fonte — motivo: Koema substitui o ' +
    'barramento SSE por retorno persistido e callback de artefato, exercitados no ' +
    'caso OD138 de persistência e artefato deste arquivo.',
  () => {},
);

test('OD142 · stream da produção alimenta o parser sem segundo turno', async () => {
  const dir = temp('od142-same-turn-');
  const projectDir = path.join(dir, 'project');
  fs.mkdirSync(projectDir);
  const response = [
    '<CRITIQUE_RUN version="1" maxRounds="1" threshold="8" scale="10">',
    '<ROUND n="1">',
    '<PANELIST role="designer"><ARTIFACT mime="text/html"><![CDATA[<main>Ensaio</main>]]>' +
      '</ARTIFACT></PANELIST>',
    '<PANELIST role="critic" score="9"><DIM name="hierarchy" score="9">Claro.</DIM></PANELIST>',
    '<PANELIST role="brand" score="9"><DIM name="palette" score="9">Coeso.</DIM></PANELIST>',
    '<PANELIST role="a11y" score="9"><DIM name="focus" score="9">Visível.</DIM></PANELIST>',
    '<PANELIST role="copy" score="9"><DIM name="voice" score="9">Direto.</DIM></PANELIST>',
    '<ROUND_END n="1" composite="9" must_fix="0" decision="ship">' +
      '<REASON>Concluído.</REASON></ROUND_END>',
    '</ROUND>',
    '<SHIP round="1" composite="9" status="shipped">' +
      '<ARTIFACT mime="text/html"><![CDATA[<main>Peça final sintética</main>]]>' +
      '</ARTIFACT><SUMMARY>Ensaio.</SUMMARY></SHIP></CRITIQUE_RUN>',
  ].join('\n');
  try {
    const result = await executarCritica({
      raizDados: dir,
      projetoId: 'p-sintetico',
      projetoDir: projectDir,
      sessao: 's-sintetica',
      harness,
      respostaProducao: response.match(/[\s\S]{1,40}/g),
      env: { OD_CRITIQUE_ENABLED: '1' },
      gravarArtefato: async () => {},
    });
    assert.equal(result.estado, 'shipped');
    assert.equal(result.rodadas.length, 1);
    assert.equal(result.rodadas[0].composite, 9);
    assert.equal(result.rodadas[0].mustFix, 0);
    assert.equal(result.rodadas[0].tipo, 'SHIP');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('OD138 · artefato é gravado antes do callback de entrega', async () => {
  const { dir, projectDir } = fixture('od138-order-');
  let observedExists = false;
  let artifactPath;
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    env: { OD_CRITIQUE_ENABLED: '1' },
    harness,
    rodarRodada: async () => round(1, 9,
      '<SHIP><ARTIFACT mime="text/html"><![CDATA[<p>final</p>]]>' +
      '</ARTIFACT></SHIP>'),
    gravarArtefato: async value => {
      artifactPath = path.join(projectDir, value.caminho);
      observedExists = fs.existsSync(artifactPath);
    },
  });
  assert.equal(observedExists, true);
  assert.equal(fs.readFileSync(artifactPath, 'utf8'), '<p>final</p>');
  assert.equal(result.artefato, path.relative(projectDir, artifactPath));
});

test('OD138 · entrada malformed degrada a corrida', async () => {
  const { dir, projectDir } = fixture('od138-malformed-');
  const degradados = criarRegistroDegradado();
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    env: { OD_CRITIQUE_ENABLED: '1' },
    harness,
    degradados,
    adapter: 'malformed-test',
    rodarRodada: async () => '<ROUND n="1"><PANELIST></PANELIST></ROUND>',
  });
  assert.equal(result.estado, 'degraded');
  assert.equal(result.degradedReason, 'malformed_block');
  assert.equal(degradados.getDegradedEntry('malformed-test').reason, 'malformed_block');
});

test('OD138 · fallback ship_best escolhe maior composite abaixo do limiar', async () => {
  const { dir, projectDir } = fixture('od138-best-');
  const inputs = [round(1, 6, '<MUST_FIX>Corrigir hierarquia</MUST_FIX>'), round(2, 7)];
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    env: { OD_CRITIQUE_ENABLED: '1', OD_CRITIQUE_MAX_ROUNDS: '2' },
    projeto: { critica: { fallbackPolicy: 'ship_best' } },
    harness,
    rodarRodada: async ({ numero }) => inputs[numero - 1],
  });
  assert.equal(result.estado, 'below_threshold');
  assert.equal(result.rodadaEscolhida, 2);
  assert.equal(result.placar.composite, 7);
});

test('OD142 · below_threshold grava o artefato sem ship_rejected', async () => {
  const { dir, projectDir } = fixture('od142-below-threshold-');
  const resposta = [
    '<CRITIQUE_RUN version="1" maxRounds="1" threshold="8" scale="10">',
    '<ROUND n="1">',
    '<PANELIST role="designer"><ARTIFACT mime="text/html">' +
      '<![CDATA[<main>Rascunho sintético</main>]]></ARTIFACT></PANELIST>',
    panel('critic', 7),
    panel('brand', 7),
    panel('a11y', 7),
    panel('copy', 7),
    '<ROUND_END n="1" composite="7" must_fix="0" decision="continue">',
    '<REASON>Ensaio abaixo do limiar.</REASON></ROUND_END></ROUND>',
    '<SHIP round="1" composite="7" status="below_threshold">',
    '<ARTIFACT mime="text/html"><![CDATA[<main>Ensaio sintético</main>]]></ARTIFACT>',
    '</SHIP></CRITIQUE_RUN>',
  ].join('');
  try {
    const result = await executarCritica({
      raizDados: dir,
      projetoId: 'p-sintetico',
      projetoDir: projectDir,
      sessao: 's-sintetica',
      harness,
      respostaProducao: resposta,
      env: { OD_CRITIQUE_ENABLED: '1' },
      degradados: criarRegistroDegradado(),
      gravarArtefato: async () => {},
    });
    assert.equal(result.estado, 'below_threshold');
    assert.ok(result.artefato);
    assert.ok(fs.existsSync(path.join(projectDir, result.artefato)));
    assert.doesNotMatch(JSON.stringify(result.avisos || []), /ship_rejected/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('OD142 · SHIP abaixo do limiar grava o artefato da rodada enviada', async () => {
  const { dir, projectDir } = fixture('od142-ship-not-best-');
  const resposta = [
    '<CRITIQUE_RUN version="1" maxRounds="2" threshold="8" scale="10">',
    '<ROUND n="1"><PANELIST role="designer"><ARTIFACT mime="text/html">' +
      '<![CDATA[<main>Rascunho 1</main>]]></ARTIFACT></PANELIST>',
    panel('critic', 7), panel('brand', 7), panel('a11y', 7),
    panel('copy', 7), '<ROUND_END n="1" composite="7" must_fix="0" decision="continue">',
    '<REASON>Continua.</REASON></ROUND_END></ROUND>',
    '<ROUND n="2"><PANELIST role="designer"><ARTIFACT mime="text/html">' +
      '<![CDATA[<main>Rascunho 2</main>]]></ARTIFACT></PANELIST>',
    panel('critic', 5), panel('brand', 5), panel('a11y', 5),
    panel('copy', 5), '<ROUND_END n="2" composite="5" must_fix="0" decision="continue">',
    '<REASON>Abaixo do limiar.</REASON></ROUND_END></ROUND>',
    '<SHIP round="2" composite="5" status="below_threshold">',
    '<ARTIFACT mime="text/html"><![CDATA[<main>SHIP da rodada 2</main>]]></ARTIFACT>',
    '</SHIP></CRITIQUE_RUN>',
  ].join('');
  try {
    const result = await executarCritica({
      raizDados: dir,
      projetoId: 'p-sintetico',
      projetoDir: projectDir,
      sessao: 's-sintetica',
      harness,
      respostaProducao: resposta,
      env: { OD_CRITIQUE_ENABLED: '1' },
      degradados: criarRegistroDegradado(),
      gravarArtefato: async () => {},
    });
    assert.equal(result.estado, 'below_threshold');
    assert.equal(result.rodadaEscolhida, 2);
    assert.equal(fs.readFileSync(path.join(projectDir, result.artefato), 'utf8'),
      '<main>SHIP da rodada 2</main>');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// porta de apps/daemon/tests/critique-orchestrator.test.ts:296, 330, 389
const desfechosOD142 = [
  {
    nome: 'bloco malformado',
    resposta: '<ROUND n="1"><PANELIST role="critic" score="9"></PANELIST></ROUND>',
    estado: 'degraded',
  },
  {
    nome: 'SHIP sem artefato',
    motivo: 'missing_artifact',
    resposta: '<CRITIQUE_RUN version="1"><ROUND n="1">' +
      '<PANELIST role="designer"><ARTIFACT mime="text/html"><![CDATA[x]]></ARTIFACT>' +
      '</PANELIST>' + panel('critic', 9) + panel('brand', 9) + panel('a11y', 9) +
      panel('copy', 9) + '<ROUND_END n="1" composite="9" must_fix="0" decision="ship">' +
      '<REASON>Pronto.</REASON></ROUND_END></ROUND><SHIP round="1" composite="9" ' +
      'status="shipped"><SUMMARY>Pronto.</SUMMARY></SHIP></CRITIQUE_RUN>',
    estado: 'degraded',
  },
  { nome: 'resposta somente em texto', resposta: 'Somente prosa sintética.', estado: 'failed' },
];

for (const caso of desfechosOD142) {
  test(`OD142 · desfecho de produção: ${caso.nome}`, async () => {
    const { dir, projectDir } = fixture('od142-outcome-');
    try {
      const result = await executarCritica({
        raizDados: dir,
        projetoId: 'p-sintetico',
        projetoDir: projectDir,
        sessao: 's-sintetica',
        harness,
        respostaProducao: caso.resposta,
        env: { OD_CRITIQUE_ENABLED: '1' },
        degradados: criarRegistroDegradado(),
        gravarArtefato: async () => {},
      });
      assert.equal(result.estado, caso.estado);
      if (caso.nome === 'SHIP sem artefato') {
        assert.equal(result.degradedReason, caso.motivo);
        assert.equal(result.artefato, null);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

// porta de apps/daemon/tests/critique-orchestrator.test.ts:681-707
// Duas respostas no mesmo registro provam que falha de protocolo não bloqueia produção futura.
test('OD142 · malformado não degrada o adaptador na corrida seguinte', async () => {
  const { dir, projectDir: diretorioProjeto } = fixture('od142-sequencia-');
  const degradados = criarRegistroDegradado();
  const comum = {
    raizDados: dir,
    projetoId: 'p-sintetico',
    projetoDir: diretorioProjeto,
    sessao: 's-sintetica',
    harness,
    env: { OD_CRITIQUE_ENABLED: '1' },
    degradados,
    adapter: 'adaptador-sintetico',
  };
  const ship = [
    '<CRITIQUE_RUN version="1"><ROUND n="1">',
    '<PANELIST role="designer"><ARTIFACT mime="text/html">' +
      '<![CDATA[<main>Entrega sintética</main>]]></ARTIFACT></PANELIST>',
    panel('critic', 9), panel('brand', 9), panel('a11y', 9), panel('copy', 9),
    '<ROUND_END n="1" composite="9" must_fix="0" decision="ship">',
    '<REASON>Aprovado.</REASON></ROUND_END></ROUND><SHIP round="1" composite="9" ',
    'status="shipped"><ARTIFACT mime="text/html"><![CDATA[<main>Entrega sintética</main>]]>',
    '</ARTIFACT></SHIP></CRITIQUE_RUN>',
  ].join('');
  try {
    const first = await executarCritica({
      ...comum,
      respostaProducao: '<ROUND n="1"><PANELIST role="critic" score="9"></PANELIST></ROUND>',
    });
    assert.equal(first.estado, 'degraded');
    assert.equal(first.placar, null);
    assert.equal(first.rodadaEscolhida, null);
    const second = await executarCritica({ ...comum, respostaProducao: ship });
    assert.equal(second.estado, 'shipped');
    assert.ok(second.artefato);
    assert.equal(fs.readFileSync(path.join(diretorioProjeto, second.artefato), 'utf8'),
      '<main>Entrega sintética</main>');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('OD138 · fallback fail encerra sem artefato escolhido', async () => {
  const { dir, projectDir } = fixture('od138-fail-');
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    env: { OD_CRITIQUE_ENABLED: '1' },
    projeto: { critica: { fallbackPolicy: 'fail' } },
    harness,
    rodarRodada: async () => round(1, 6),
  });
  assert.equal(result.estado, 'failed');
  assert.equal(result.rodadaEscolhida, null);
  assert.equal(result.artefato, null);
});

test('OD138 · timeout por rodada persiste estado timed_out', async () => {
  const { dir, projectDir } = fixture('od138-round-timeout-');
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    env: { OD_CRITIQUE_ENABLED: '1', OD_CRITIQUE_PER_ROUND_TIMEOUT_MS: '5' },
    harness,
    rodarRodada: () => new Promise(() => {}),
  });
  assert.equal(result.estado, 'timed_out');
  assert.equal(JSON.parse(fs.readFileSync(
    path.join(dir, 'estudio', 'criticas', `${result.id}.json`), 'utf8')).estado,
  'timed_out');
});

test('OD138 · deadline total encerra rodada lenta como timed_out', async () => {
  const { dir, projectDir } = fixture('od138-total-timeout-');
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    env: {
      OD_CRITIQUE_ENABLED: '1',
      OD_CRITIQUE_PER_ROUND_TIMEOUT_MS: '1000',
      OD_CRITIQUE_TOTAL_TIMEOUT_MS: '5',
    },
    harness,
    rodarRodada: () => new Promise(() => {}),
  });
  assert.equal(result.estado, 'timed_out');
});

test('OD138 · abort durante corrida persiste interrupted', async () => {
  const { dir, projectDir } = fixture('od138-abort-');
  const corrida = capturarCorrida();
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    env: { OD_CRITIQUE_ENABLED: '1' },
    harness,
    registro: corrida.registro,
    rodarRodada: async () => {
      corrida.abortar();
      return round(1, 9);
    },
  });
  assert.equal(result.estado, 'interrupted');
});

test('OD138 · round abaixo do limiar seguido de resposta vazia seleciona a melhor', async () => {
  const { dir, projectDir } = fixture('od138-degraded-round-');
  let calls = 0;
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    env: {
      OD_CRITIQUE_ENABLED: '1',
      OD_CRITIQUE_MAX_ROUNDS: '3',
      OD_CRITIQUE_PER_ROUND_TIMEOUT_MS: '5',
    },
    harness,
    rodarRodada: async () => {
      calls++;
      if (calls === 1) return round(1, 7.5);
      return new Promise(() => {});
    },
  });
  assert.equal(result.estado, 'timed_out');
  assert.equal(result.placar.composite, 7.5);
});

test('OD138 · abort após rodada completa preserva placar da rodada', async () => {
  const { dir, projectDir } = fixture('od138-abort-fallback-');
  const corrida = capturarCorrida();
  let calls = 0;
  const result = await executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    env: {
      OD_CRITIQUE_ENABLED: '1',
      OD_CRITIQUE_MAX_ROUNDS: '3',
      OD_CRITIQUE_SCORE_THRESHOLD: '9',
    },
    harness,
    registro: corrida.registro,
    rodarRodada: async () => {
      calls++;
      if (calls === 1) return round(1, 8);
      corrida.abortar();
      return '<ROUND n="2">';
    },
  });
  assert.equal(result.estado, 'interrupted');
  assert.equal(result.placar.composite, 8);
});

test('OD138 · harness ausente é rejeitado antes de criar persistência', async () => {
  const dir = temp('od138-invalid-');
  await assert.rejects(executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: path.join(dir, 'project'),
    sessao: 'c1',
    rodarRodada: async () => '',
  }), /Crítica exige harness/);
  assert.equal(fs.existsSync(path.join(dir, 'estudio', 'criticas')), false);
});

test('OD138 · configuração com scoreThreshold negativo falha antes de efeitos', async () => {
  const dir = temp('od138-invalid-score-');
  const projectDir = path.join(dir, 'project');
  const config = {
    maxRounds: 3,
    scoreScale: 10,
    scoreThreshold: -1,
    perRoundTimeoutMs: 100,
    totalTimeoutMs: 200,
    parserMaxBlockBytes: 1024,
    fallbackPolicy: 'ship_best',
  };
  await assert.rejects(executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    config,
    harness,
    rodarRodada: async () => '',
  }), RangeError);
  assert.equal(fs.existsSync(path.join(dir, 'estudio', 'criticas')), false);
});

test('OD138 · configuração com timeout zero falha antes de efeitos', async () => {
  const dir = temp('od138-invalid-timeout-');
  const projectDir = path.join(dir, 'project');
  const config = {
    maxRounds: 3,
    scoreScale: 10,
    scoreThreshold: 8,
    perRoundTimeoutMs: 0,
    totalTimeoutMs: 200,
    parserMaxBlockBytes: 1024,
    fallbackPolicy: 'ship_best',
  };
  await assert.rejects(executarCritica({
    raizDados: dir,
    projetoId: 'p1',
    projetoDir: projectDir,
    sessao: 'c1',
    config,
    harness,
    rodarRodada: async () => '',
  }), RangeError);
  assert.equal(fs.existsSync(path.join(dir, 'estudio', 'criticas')), false);
});

test.skip(
  'OD138 · processo filho termina com erro — motivo: Koema substitui processo filho ' +
    'OD pelo callback injetável do harness; falha de execução do callback e estado ' +
    'failed permanecem cobertos no ciclo de persistência do Estúdio.',
  () => {},
);

test.skip(
  'OD138 · processo filho termina com código zero — motivo: Koema substitui processo ' +
    'filho OD pelo callback injetável do harness e não expõe subprocesso ao módulo.',
  () => {},
);
