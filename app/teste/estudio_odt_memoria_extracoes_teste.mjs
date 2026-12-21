import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMemoriaEstudio } from '../servidor/estudio/od/memoria.mjs';
import { criarLlmDeChat } from '../servidor/estudio/od/memoria-llm.mjs';

function perfilTemporario() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od211-'));
  return {
    dir,
    remover() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function corridaBase(overrides = {}) {
  return {
    projetoId: 'project-a',
    id: 'run-a',
    sessao: 'conversation-a',
    briefing: 'Prefer blue headings',
    rodadas: [],
    ...overrides,
  };
}

for (const kind of ['extrair', 'llm']) {
  test(`OD211 · memory-extraction-origin retém origem após seleção assíncrona (${kind})`, async () => {
    const perfil = perfilTemporario();
    const origem = {
      projectId: 'project-a',
      conversationId: 'conversation-a',
      runId: 'run-a',
      assistantMessageId: 'draft-a',
    };
    const esperada = { ...origem };
    let recebido;
    const callback = async contexto => {
      await Promise.resolve();
      recebido = contexto;
      return [{ texto: 'Use blue headings', tags: ['visual'] }];
    };
    const memory = criarMemoriaEstudio(kind === 'extrair'
      ? { extrair: callback }
      : { llm: callback });
    try {
      const pendente = memory.extrairPosCorrida(
        perfil.dir,
        corridaBase({ extractionOrigin: origem }),
      );
      Object.assign(origem, {
        projectId: 'project-b',
        conversationId: 'conversation-b',
        runId: 'run-b',
        assistantMessageId: 'draft-b',
      });
      const result = await pendente;
      assert.equal(result.added, 1);
      assert.deepEqual(recebido.extractionOrigin, esperada);
      assert.deepEqual(memory.listarExtracoes(perfil.dir)[0].extractionOrigin, esperada);
      assert.equal(memory.listarExtracoes(perfil.dir)[0].phase, 'success');
      assert.equal(memory.ler(perfil.dir).items.length, 1);
    } finally {
      perfil.remover();
    }
  });
}

test('OD211 · memory-extraction-origin mantém chamada sem origem sem campo de origem', async () => {
  const perfil = perfilTemporario();
  const memory = criarMemoriaEstudio({
    extrair: async () => [{ texto: 'Use blue headings' }],
  });
  try {
    const result = await memory.extrairPosCorrida(perfil.dir, corridaBase());
    assert.equal(result.added, 1);
    assert.equal(Object.hasOwn(memory.listarExtracoes(perfil.dir)[0], 'extractionOrigin'), false);
  } finally {
    perfil.remover();
  }
});

test('OD211 · memory routes lista histórico em ordem recente e remove uma linha', () => {
  const perfil = perfilTemporario();
  const memory = criarMemoriaEstudio();
  const firstId = memory.registrarExtracaoHeuristica(perfil.dir, {
    userMessage: 'Remember I prefer dark mode',
    writtenCount: 1,
    writtenIds: ['user_ui_preferences'],
  });
  memory.registrarExtracaoHeuristica(perfil.dir, {
    userMessage: 'No durable memory in this turn',
    writtenCount: 0,
    writtenIds: [],
  });
  const listed = memory.listarExtracoes(perfil.dir);
  assert.equal(listed.length, 2);
  assert.match(listed[0].userMessagePreview, /No durable memory/);
  assert.equal(memory.removerExtracao(perfil.dir, firstId), 1);
  assert.equal(memory.removerExtracao(perfil.dir, firstId), 0);
  assert.equal(memory.listarExtracoes(perfil.dir).length, 1);
  perfil.remover();
});

test('OD211 · memory routes limpa o buffer completo de extrações', () => {
  const perfil = perfilTemporario();
  const memory = criarMemoriaEstudio();
  memory.registrarExtracaoHeuristica(perfil.dir, {
    userMessage: 'Prefer dark mode',
    writtenCount: 1,
  });
  memory.registrarExtracaoHeuristica(perfil.dir, {
    userMessage: 'Prefer weekly summaries',
    writtenCount: 1,
  });
  assert.equal(memory.limparExtracoes(perfil.dir), 2);
  assert.equal(memory.limparExtracoes(perfil.dir), 0);
  assert.deepEqual(memory.listarExtracoes(perfil.dir), []);
  perfil.remover();
});

test('OD211 · histórico de extrações permanece no perfil que o originou', () => {
  const perfilA = perfilTemporario();
  const perfilB = perfilTemporario();
  const memory = criarMemoriaEstudio();
  try {
    memory.registrarExtracaoHeuristica(perfilA.dir, {
      userMessage: 'Private to profile A',
      writtenCount: 1,
    });
    assert.equal(memory.listarExtracoes(perfilA.dir).length, 1);
    assert.deepEqual(memory.listarExtracoes(perfilB.dir), []);
  } finally {
    perfilA.remover();
    perfilB.remover();
  }
});

test('OD211 · extração usa fallback LLM, limita lote a 20 e registra IDs gravados', async () => {
  const perfil = perfilTemporario();
  let chamado = false;
  const memory = criarMemoriaEstudio({
    extrair: async () => null,
    llm: async contexto => {
      chamado = contexto.tarefa === 'extract_project_memory';
      return Array.from({ length: 22 }, (_, index) => ({ texto: `Preferência ${index}` }));
    },
  });
  try {
    const result = await memory.extrairPosCorrida(perfil.dir, corridaBase());
    const registro = memory.listarExtracoes(perfil.dir)[0];
    assert.equal(chamado, true);
    assert.equal(result.added, 20);
    assert.equal(registro.writtenCount, 20);
    assert.equal(registro.writtenIds.length, 20);
    assert.equal(registro.provider, 'llm-injetável');
  } finally {
    perfil.remover();
  }
});

test('OD211 · extração sem harness registra skip', async () => {
  const perfil = perfilTemporario();
  const memory = criarMemoriaEstudio();
  try {
    const result = await memory.extrairPosCorrida(perfil.dir, corridaBase());
    assert.equal(result.skipped, 'no_extractor');
    assert.equal(memory.listarExtracoes(perfil.dir)[0].phase, 'skipped');
  } finally {
    perfil.remover();
  }
});

test('OD211 · erro do harness é registrado como falha', async () => {
  const perfil = perfilTemporario();
  const memory = criarMemoriaEstudio({ extrair: async () => { throw new Error('provider down'); } });
  try {
    const result = await memory.extrairPosCorrida(perfil.dir, corridaBase());
    assert.equal(result.failed, true);
    const registro = memory.listarExtracoes(perfil.dir)[0];
    assert.match(registro.error, /provider down/);
    assert.equal(registro.provider, 'harness');
    const reaberta = criarMemoriaEstudio().listarExtracoes(perfil.dir)[0];
    assert.equal(reaberta.error, registro.error);
    assert.equal(reaberta.provider, registro.provider);
  } finally {
    perfil.remover();
  }
});

test('OD211 · extrator recusa item reprovado e limita histórico a vinte', async () => {
  const perfil = perfilTemporario();
  const memory = criarMemoriaEstudio({
    extrair: async () => [
      { texto: 'Approved memory' },
      { texto: 'Rejected memory', aprovado: false },
      { texto: '' },
    ],
  });
  try {
    const result = await memory.extrairPosCorrida(perfil.dir, corridaBase());
    assert.equal(result.added, 1);
    assert.equal(memory.ler(perfil.dir).items.length, 1);
    for (let index = 0; index < 20; index++) {
      memory.registrarExtracaoHeuristica(perfil.dir, {
        userMessage: `attempt ${index}`,
        writtenCount: 0,
      });
    }
    assert.equal(memory.listarExtracoes(perfil.dir).length, 20);
  } finally {
    perfil.remover();
  }
});

// Caminho vivo (extrairComLLM, fim de turno): o registro 'llm' tem de chegar ao arquivo do perfil
// nos mesmos momentos em que o OD emite 'extraction' (start, markProvider, markProposed, markSuccess/markFailed, recordSkip).
const ARQUIVO_EXTRACOES = '.estudio-memory-extractions.json';
const lerArquivo = dir => JSON.parse(fs.readFileSync(path.join(dir, ARQUIVO_EXTRACOES), 'utf8'));
const PROVEDOR = { kind: 'anthropic', model: 'claude-haiku', credentialSource: 'env' };

function llmFalso(responder) {
  const llm = async pedido => responder(pedido);
  llm.provedor = async () => ({ ...PROVEDOR, apiKey: 'nao-vai-para-o-registro' });
  return llm;
}

test('OD211 · caminho vivo grava running+provider no disco antes da chamada ao modelo', async () => {
  const perfil = perfilTemporario();
  let noDisco;
  const memory = criarMemoriaEstudio({
    llm: llmFalso(() => {
      noDisco = lerArquivo(perfil.dir)[0];
      return [];
    }),
  });
  try {
    memory.salvarConfiguracao(perfil.dir, { chatExtractionEnabled: true });
    await memory.extrairComLLM(perfil.dir, { userMessage: 'Prefer blue', assistantMessage: 'ok' });
    assert.equal(noDisco.kind, 'llm');
    assert.equal(noDisco.phase, 'running');
    assert.deepEqual(noDisco.provider, PROVEDOR);
    assert.equal(noDisco.finishedAt, undefined);
  } finally {
    perfil.remover();
  }
});

test('OD211 · caminho vivo com sucesso persiste phase/provider/writtenCount e sobrevive a nova instância', async () => {
  const perfil = perfilTemporario();
  const memory = criarMemoriaEstudio({
    llm: llmFalso(() => [
      { type: 'feedback', name: 'Cobalt headings', description: 'Use cobalt headings', body: 'Use cobalt headings.' },
      { type: 'user', name: 'Dark mode', description: 'Prefer dark mode', body: 'Prefer dark mode.' },
      { texto: '' },
    ]),
  });
  try {
    memory.salvarConfiguracao(perfil.dir, { chatExtractionEnabled: true });
    const escritos = await memory.extrairComLLM(perfil.dir, { userMessage: 'Remember cobalt', assistantMessage: 'ok' });
    assert.equal(escritos.length, 2);
    const [registro] = lerArquivo(perfil.dir);
    assert.equal(registro.kind, 'llm');
    assert.equal(registro.phase, 'success');
    assert.deepEqual(registro.provider, PROVEDOR);
    assert.equal(registro.proposedCount, 3);
    assert.equal(registro.writtenCount, 2);
    assert.deepEqual(registro.writtenIds, memory.listarEntradas(perfil.dir).map(item => item.id));
    assert.equal(typeof registro.finishedAt, 'number');
    assert.equal(registro.error, undefined);
    assert.equal(JSON.stringify(registro).includes('nao-vai-para-o-registro'), false);
    assert.deepEqual(criarMemoriaEstudio().listarExtracoes(perfil.dir)[0], registro);
  } finally {
    perfil.remover();
  }
});

test('OD212 · extração do chat preserva o contrato tipado do OD', async () => {
  const perfil = perfilTemporario();
  const memory = criarMemoriaEstudio({
    llm: llmFalso(() => [{
      type: 'feedback', name: 'Sentence case', description: 'Use sentence case headings',
      body: 'Assertion: Use sentence case headings.\nCheck: All headings use sentence case.',
    }]),
  });
  try {
    memory.salvarConfiguracao(perfil.dir, { chatExtractionEnabled: true });
    const escritos = await memory.extrairComLLM(perfil.dir, {
      userMessage: 'Use sentence case headings in future design work.',
      assistantMessage: 'I will remember that preference.',
    });
    assert.equal(escritos.length, 1);
    assert.deepEqual(
      { type: escritos[0].type, name: escritos[0].name, description: escritos[0].description },
      { type: 'feedback', name: 'Sentence case', description: 'Use sentence case headings' },
    );
    assert.ok(memory.construirArvore(perfil.dir).some(node => node.id === escritos[0].id));
    assert.match(memory.comporCorpo(perfil.dir), /### Feedback[\s\S]*Sentence case/);
    assert.equal(memory.ler(perfil.dir).items.length, 0);
  } finally {
    perfil.remover();
  }
});

test('OD211 · caminho vivo com falha persiste error e provider e sobrevive a nova instância', async () => {
  const perfil = perfilTemporario();
  const memory = criarMemoriaEstudio({
    llm: llmFalso(() => { throw new Error('anthropic 401:\ninvalid x-api-key'); }),
  });
  try {
    memory.salvarConfiguracao(perfil.dir, { chatExtractionEnabled: true });
    assert.deepEqual(await memory.extrairComLLM(perfil.dir, { userMessage: 'Remember cobalt' }), []);
    const [registro] = lerArquivo(perfil.dir);
    assert.equal(registro.phase, 'failed');
    assert.equal(registro.error, 'anthropic 401: invalid x-api-key');
    assert.deepEqual(registro.provider, PROVEDOR);
    assert.equal(registro.writtenCount, undefined);
    assert.equal(typeof registro.finishedAt, 'number');
    const reaberto = criarMemoriaEstudio().listarExtracoes(perfil.dir)[0];
    assert.deepEqual(reaberto, registro);
  } finally {
    perfil.remover();
  }
});

test('OD211 · markFailed corta o erro em 240 com reticências e troca só quebras de linha (trimError)', async () => {
  const perfil = perfilTemporario();
  const longo = `a  b\r\n${'x'.repeat(300)}`;
  const memory = criarMemoriaEstudio({ llm: llmFalso(() => { throw longo; }) });
  try {
    memory.salvarConfiguracao(perfil.dir, { chatExtractionEnabled: true });
    await memory.extrairComLLM(perfil.dir, { userMessage: 'x' });
    const { error } = lerArquivo(perfil.dir)[0];
    assert.equal(error.length, 240);
    assert.equal(error.endsWith('…'), true);
    assert.equal(error.startsWith('a  b x'), true);
  } finally {
    perfil.remover();
  }
});

test('OD211 · skips do caminho vivo (recordSkip) vão para o disco', async () => {
  const perfil = perfilTemporario();
  const memory = criarMemoriaEstudio();
  try {
    memory.salvarConfiguracao(perfil.dir, { chatExtractionEnabled: true });
    await memory.extrairComLLM(perfil.dir, { userMessage: '  ' });
    await memory.extrairComLLM(perfil.dir, { userMessage: 'Prefer blue' });
    const registros = criarMemoriaEstudio().listarExtracoes(perfil.dir);
    assert.deepEqual(registros.map(r => [r.phase, r.reason]), [['skipped', 'no-provider'], ['skipped', 'empty-message']]);
    assert.deepEqual(lerArquivo(perfil.dir), registros);
  } finally {
    perfil.remover();
  }
});

test('OD211 · memory-google-default usa gemini-3.5-flash quando o chatProvider não traz modelo', async () => {
  const perfil = perfilTemporario();
  let capturedUrl = null;
  const llm = criarLlmDeChat({
    chatProvider: {
      provider: 'google',
      apiKey: 'AQ.TestKeyForUnitTests01234567890123456789012',
      baseUrl: 'https://generativelanguage.googleapis.com',
      apiVersion: '',
      model: '',
    },
    env: {},
    fetch: async input => {
      capturedUrl = String(input);
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"entries":[]}' }] } }],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  const memory = criarMemoriaEstudio({ llm });
  try {
    memory.salvarConfiguracao(perfil.dir, { chatExtractionEnabled: true });
    await memory.extrairComLLM(perfil.dir, { userMessage: 'I prefer dark mode.', assistantMessage: 'Noted.' });
    assert.notEqual(capturedUrl, null);
    assert.match(capturedUrl, /gemini-3\.5-flash/);
    assert.doesNotMatch(capturedUrl, /gemini-2\.0-flash/);
    assert.equal(lerArquivo(perfil.dir)[0].provider.model, 'gemini-3.5-flash');
  } finally {
    perfil.remover();
  }
});

const MOTIVO_MIDIA = 'motivo: a Koema não tem o cadastro media-config do OD (media-config.ts); '
  + 'o provedor da extração vem da configuração de memória ou do "Same as chat", testados em estudio_odt_memoria_config_teste.mjs';
test.skip(`OD211 · memory-media-provider-fallback uses a saved MiniMax media key — ${MOTIVO_MIDIA}`);
test.skip(`OD211 · memory-media-provider-fallback reports unsupported saved media providers — ${MOTIVO_MIDIA}`);
test.skip(`OD211 · memory-media-provider-fallback does not blame unsupported media providers — ${MOTIVO_MIDIA}`);
test.skip('OD211 · routes/memory streams extraction events over SSE — motivo: a tela do Estúdio não tem SSE de memória; '
  + 'ela relê listarExtracoes do arquivo do perfil, cuja gravação em cada fase é testada acima');
