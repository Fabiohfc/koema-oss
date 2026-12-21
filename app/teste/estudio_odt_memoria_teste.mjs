import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarMemoriaEstudio } from '../servidor/estudio/od/memoria.mjs';
import { criarEstudio, registrarEstudio } from '../servidor/estudio/estudio.mjs';

const assets = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../servidor/estudio/od',
);

const criarProjeto = prefix => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const projeto = path.join(base, 'projeto');
  fs.mkdirSync(projeto);
  return { base, projeto, memoria: criarMemoriaEstudio() };
};

const limpar = base => fs.rmSync(base, { recursive: true, force: true });

test('OD209 · buildMemoryTree deriva pastas e entradas do store', () => {
  const { base, projeto, memoria } = criarProjeto('od209-tree-');
  try {
    memoria.salvarEntrada(projeto, {
      name: 'Design agent goal',
      description: 'OpenDesign should evolve from accepted work',
      type: 'project',
      body: '- Keep design-system extraction in the loop',
    });
    const tree = memoria.construirArvore(projeto);
    assert.ok(tree.some(node => node.id === 'folder:project'
      && node.kind === 'folder' && node.path === '/project'
      && node.childrenCount === 1));
    assert.ok(tree.some(node => node.id === 'project_design_agent_goal'
      && node.parentId === 'folder:project' && node.kind === 'entry'
      && node.path === '/project/project_design_agent_goal'
      && node.scope === 'project'));
  } finally { limpar(base); }
});

test('OD209 · updateMemoryTreeNode edita e move uma entrada', () => {
  const { base, projeto, memoria } = criarProjeto('od209-move-');
  try {
    const entry = memoria.salvarEntrada(projeto, {
      name: 'Reusable pattern',
      description: 'Skill candidate',
      type: 'reference',
      body: '- Draft artifacts with provenance',
    });
    const updated = memoria.atualizarNoArvore(projeto, entry.id, {
      name: 'Reusable pattern',
      description: 'Skill candidate promoted from automation',
      type: 'project',
      body: '- Draft artifacts with provenance\n- Promote repeatable work into skills',
    });
    assert.equal(updated.type, 'project');
    assert.match(updated.description, /promoted from automation/);
    assert.match(updated.body, /Promote repeatable work into skills/);
    assert.equal(memoria.lerEntrada(projeto, entry.id).type, 'project');
    assert.ok(memoria.construirArvore(projeto).some(node =>
      node.id === entry.id && node.parentId === 'folder:project'
        && node.path === `/project/${entry.id}`));
  } finally { limpar(base); }
});

test('OD209 · updateMemoryTreeNode rejeita edição de pastas derivadas', () => {
  const { base, projeto, memoria } = criarProjeto('od209-folder-');
  try {
    assert.throws(
      () => memoria.atualizarNoArvore(projeto, 'folder:project', { name: 'Project' }),
      /memory tree folders are derived/,
    );
  } finally { limpar(base); }
});

test('OD209 · buildMemoryTree retorna as seis pastas para store vazio', () => {
  const { base, projeto, memoria } = criarProjeto('od209-empty-');
  try {
    const tree = memoria.construirArvore(projeto);
    assert.equal(tree.filter(node => node.kind === 'folder').length, 6);
    assert.equal(tree.filter(node => node.kind === 'entry').length, 0);
  } finally { limpar(base); }
});

test('OD209 · store cria, lê, atualiza e apaga uma entrada', () => {
  const { base, projeto, memoria } = criarProjeto('od209-crud-');
  try {
    const created = memoria.salvarEntrada(projeto, {
      name: 'UI preferences', description: 'Persistent rendering preferences',
      type: 'user', body: '- Prefer dark mode\n- Prefer generous spacing',
    });
    assert.equal(created.id, 'user_ui_preferences');
    assert.match(memoria.lerIndice(projeto), /\[UI preferences\]\(user_ui_preferences\.md\)/);
    assert.match(memoria.lerEntrada(projeto, created.id).body, /Prefer dark mode/);
    memoria.salvarEntrada(projeto, {
      id: created.id, name: 'UI preferences', description: 'Updated preference',
      type: 'user', body: '- Prefer spacious layouts',
    });
    assert.equal(memoria.lerEntrada(projeto, created.id).description, 'Updated preference');
    assert.match(memoria.lerEntrada(projeto, created.id).body, /Prefer spacious layouts/);
    assert.equal(memoria.removerEntrada(projeto, created.id), true);
    assert.doesNotMatch(memoria.lerIndice(projeto), /user_ui_preferences/);
    assert.deepEqual(memoria.listarEntradas(projeto), []);
  } finally { limpar(base); }
});

test('OD209 · store vazio expõe estado padrão sem dados de outro projeto', () => {
  const primeiro = criarProjeto('od209-default-a-');
  const segundo = criarProjeto('od209-default-b-');
  try {
    primeiro.memoria.salvarEntrada(primeiro.projeto, {
      name: 'Private note', description: 'Project A only', type: 'project', body: 'secret',
    });
    assert.deepEqual(segundo.memoria.listarEntradas(segundo.projeto), []);
    assert.equal(segundo.memoria.lerIndice(segundo.projeto), '# Memory\n\n');
  } finally {
    limpar(primeiro.base);
    limpar(segundo.base);
  }
});

test('OD209 · store rejeita tipo ou nome inválido', () => {
  const { base, projeto, memoria } = criarProjeto('od209-invalid-');
  try {
    assert.throws(() => memoria.salvarEntrada(projeto, {
      name: '', description: 'Missing required values', type: 'unknown', body: '- Invalid entry',
    }), /memory entry requires/);
  } finally { limpar(base); }
});

test('OD209 · leitura de id válido ausente retorna memória inexistente', () => {
  const { base, projeto, memoria } = criarProjeto('od209-missing-');
  try {
    assert.equal(memoria.lerEntrada(projeto, 'user_missing_note'), null);
  } finally { limpar(base); }
});

test('OD209 · índice privado do projeto persiste e é retornado', () => {
  const { base, projeto, memoria } = criarProjeto('od209-index-');
  try {
    const index = '# Memory\n\n- [UI preferences](user_ui_preferences)\n';
    memoria.gravarIndice(projeto, index);
    assert.equal(memoria.lerIndice(projeto), index);
    process.platform === 'win32' || assert.equal(fs.statSync(path.join(projeto, '.estudio-memory-index.md')).mode & 0o777, 0o600);
  } finally { limpar(base); }
});

test('OD209 · comporCorpo inclui entradas ativas no corpo do system prompt', () => {
  const { base, projeto, memoria } = criarProjeto('od209-prompt-');
  try {
    memoria.salvarEntrada(projeto, {
      name: 'User role',
      description: 'User is a product designer',
      type: 'user',
      body: '- Role / identity: product designer',
    });
    memoria.salvarEntrada(projeto, {
      name: 'Project goal',
      description: 'Ship a cleaner onboarding flow',
      type: 'project',
      body: '- Goal: ship a cleaner onboarding flow',
    });
    const body = memoria.comporCorpo(projeto);
    assert.match(body, /### User/);
    assert.match(body, /\*\*User role\*\* — User is a product designer/);
    assert.match(body, /### Project/);
    assert.match(body, /\*\*Project goal\*\* — Ship a cleaner onboarding flow/);
  } finally { limpar(base); }
});

test('OD209 · comporCorpo respeita memória desativada', () => {
  const { base, projeto, memoria } = criarProjeto('od209-disabled-');
  try {
    memoria.salvarEntrada(projeto, {
      name: 'User role', description: 'Product designer', type: 'user', body: '- Role: designer',
    });
    memoria.salvarConfiguracao(projeto, { enabled: false });
    assert.equal(memoria.comporCorpo(projeto), '');
  } finally { limpar(base); }
});

test('OD209 · comporCorpo omite profile quando profileEnabled está desligado', () => {
  const { base, projeto, memoria } = criarProjeto('od209-profile-disabled-');
  try {
    memoria.salvarEntrada(projeto, {
      name: 'Profile role', description: 'Product designer', type: 'profile', body: '- Role: designer',
    });
    memoria.salvarEntrada(projeto, {
      name: 'User preference', description: 'Concise headings', type: 'user', body: '- Be concise',
    });
    memoria.salvarConfiguracao(projeto, { profileEnabled: false });
    const body = memoria.comporCorpo(projeto);
    assert.doesNotMatch(body, /### Profile|Profile role/);
    assert.match(body, /### User[\s\S]*User preference/);
  } finally { limpar(base); }
});

test('OD212 · extração LLM grava entrada tipada na árvore e no prompt', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'od212-entry-'));
  const projeto = path.join(base, 'projeto');
  fs.mkdirSync(projeto);
  const memoria = criarMemoriaEstudio({ llm: async () => [{
    type: 'user',
    name: 'Writing preference',
    description: 'Keep headings concise',
    body: '- Use concise headings',
  }] });
  try {
    memoria.salvarConfiguracao(projeto, { chatExtractionEnabled: true });
    const escritos = await memoria.extrairComLLM(projeto, {
      userMessage: 'Keep headings short',
      assistantMessage: 'I will keep headings concise.',
    });
    assert.equal(escritos.length, 1);
    assert.equal(escritos[0].type, 'user');
    assert.equal(escritos[0].name, 'Writing preference');
    assert.equal(escritos[0].description, 'Keep headings concise');
    assert.ok(memoria.construirArvore(projeto).some(node =>
      node.id === escritos[0].id && node.parentId === 'folder:user'));
    assert.match(memoria.comporCorpo(projeto),
      /### User[\s\S]*- \*\*Writing preference\*\* — Keep headings concise/);
  } finally { limpar(base); }
});

test('OD209 · mudanças de entrada emitem evento para atualizar consumidores', () => {
  const { base, projeto, memoria } = criarProjeto('od209-events-');
  try {
    const eventos = [];
    const cancelar = memoria.aoAlterar(evento => eventos.push(evento));
    memoria.salvarEntrada(projeto, {
      name: 'Shipping priority',
      description: 'Protect onboarding polish in examples',
      type: 'project',
      body: '- Keep onboarding examples polished',
    });
    cancelar();
    assert.equal(eventos.length, 1);
    assert.deepEqual(
      Object.fromEntries(Object.entries(eventos[0]).filter(([key]) => key !== 'at')),
      {
        kind: 'upsert',
        id: 'project_shipping_priority',
        name: 'Shipping priority',
        description: 'Protect onboarding polish in examples',
        type: 'project',
        source: 'manual',
      },
    );
    assert.equal(typeof eventos[0].at, 'number');
  } finally { limpar(base); }
});

test('OD209 · corpo ativo do perfil entra no prompt do projeto', async () => {
  const { base } = criarProjeto('od209-compose-');
  try {
    const estudio = criarEstudio({
      raiz: path.join(base, 'dados'),
      assets,
      harness: () => ({
        novaSessao: () => ({ sessao: 'od209-session' }),
        desde: () => ({ eventos: [] }),
      }),
    });
    const projeto = estudio.criarProjeto({ nome: 'Memória OD209', kind: 'document' });
    const diretorio = path.join(base, 'dados', 'memoria-perfil');
    criarMemoriaEstudio().salvarEntrada(diretorio, {
      name: 'User role',
      description: 'Product designer',
      type: 'user',
      body: '- Role: product designer',
    });
    const prompt = await estudio.prompt(projeto.id);
    assert.match(prompt, /### User/);
    assert.match(prompt, /\*\*User role\*\* — Product designer/);
    assert.match(prompt, /<od-next-context kind="instruction" name="personal-memory">/);
  } finally { limpar(base); }
});

test('OD209 · prompt exclui itens crus e memória externa ao store OD', async () => {
  const { base } = criarProjeto('od209-prompt-scope-');
  let chamadasMemoriaExterna = 0;
  try {
    const estudio = criarEstudio({
      raiz: path.join(base, 'dados'),
      assets,
      memoria: async () => {
        chamadasMemoriaExterna++;
        return 'memória geral do harness';
      },
      harness: () => ({
        novaSessao: () => ({ sessao: 'od209-scope-session' }),
        desde: () => ({ eventos: [] }),
      }),
    });
    const projeto = estudio.criarProjeto({ nome: 'Escopo OD209', kind: 'document' });
    estudio.adicionarMemoria(projeto.id, { texto: 'nota crua sem tipo OD' });
    criarMemoriaEstudio().salvarEntrada(
      path.join(base, 'dados', 'memoria-perfil'),
      {
        name: 'Profile preference',
        description: 'Keep profile entries',
        type: 'user',
        body: '- Prefer concise headings',
      },
    );

    const prompt = await estudio.prompt(projeto.id);
    assert.match(prompt, /<od-next-context kind="instruction" name="personal-memory">/);
    assert.match(prompt, /\*\*Profile preference\*\* — Keep profile entries/);
    assert.doesNotMatch(prompt, /nota crua sem tipo OD|memória geral do harness/);
    assert.equal(chamadasMemoriaExterna, 0);
  } finally { limpar(base); }
});

test('OD209 · rota arvore-memoria lista a árvore global do perfil', async () => {
  const { base } = criarProjeto('od209-route-tree-');
  try {
    const estudio = criarEstudio({
      raiz: path.join(base, 'dados'),
      assets,
      harness: () => ({
        novaSessao: () => ({ sessao: 'od209-tree-session' }),
        desde: () => ({ eventos: [] }),
      }),
    });
    const projeto = estudio.criarProjeto({ nome: 'Árvore OD209', kind: 'document' });
    const memoriaPerfilDir = path.join(base, 'dados', 'memoria-perfil');
    criarMemoriaEstudio().salvarEntrada(memoriaPerfilDir, {
      name: 'Profile node', description: 'Profile scoped', type: 'profile', body: 'local',
    });
    const rotas = {};
    registrarEstudio({
      leitura: (rota, fn) => { rotas[rota] = fn; },
      escrita: () => {},
    }, estudio);
    const resposta = await rotas['/api/k/estudio/projeto'](new URLSearchParams({
      id: projeto.id,
      visao: 'arvore-memoria',
    }));
    assert.ok(resposta.tree.some(node => node.id === 'folder:profile'));
    assert.ok(resposta.tree.some(node => node.id === 'profile_profile_node'));
    assert.equal(resposta.tree.find(node => node.id === 'profile_profile_node').scope, 'global');
  } finally { limpar(base); }
});

test('OD215 · ação de sugestões da tela usa a porta de conectores por perfil', async () => {
  const { base } = criarProjeto('od215-sugerir-conectores-');
  try {
    const estudio = criarEstudio({
      raiz: path.join(base, 'dados'),
      assets,
      harness: () => ({
        novaSessao: () => ({ sessao: 'od215-connectors-session' }),
        desde: () => ({ eventos: [] }),
      }),
    });
    const projeto = estudio.criarProjeto({ nome: 'Conectores OD215', kind: 'document' });
    const rotas = {};
    registrarEstudio({
      leitura: () => {},
      escrita: (rota, fn) => { rotas[rota] = fn; },
    }, estudio);
    const resultado = await rotas['/api/k/estudio/projeto']({
      acao: 'memoria/conectores/sugerir', projeto: projeto.id, opcoes: {},
    });
    assert.equal(resultado.attemptedLLM, false);
    assert.equal(resultado.contextBytes, 0);
    assert.deepEqual(resultado.suggestions, []);
    assert.deepEqual(resultado.connectors, []);
  } finally { limpar(base); }
});

test('OD210 · anotação pela rota da tela devolve proposta sem ativá-la', async () => {
  const { base } = criarProjeto('od210-anotacao-regra-');
  try {
    const estudio = criarEstudio({
      raiz: path.join(base, 'dados'),
      assets,
      harness: () => ({
        novaSessao: () => ({ sessao: 'od210-annotation-session' }),
        desde: () => ({ eventos: [] }),
      }),
    });
    const projeto = estudio.criarProjeto({ nome: 'Regra OD210', kind: 'document' });
    const rotas = {};
    registrarEstudio({
      leitura: () => {},
      escrita: (rota, fn) => { rotas[rota] = fn; },
    }, estudio);
    const resultado = await rotas['/api/k/estudio/projeto']({
      acao: 'memoria/anotacoes/distilar',
      projeto: projeto.id,
      annotations: [{ note: 'Use headings in sentence case.', targetLabel: 'Título do cartaz' }],
    });
    assert.equal(resultado.proposals.length, 1);
    assert.equal(resultado.proposals[0].assertion, 'Use headings in sentence case.');
    assert.match(resultado.proposals[0].check, /Verify future artifacts satisfy:/);
    assert.deepEqual(estudio.entradasMemoria(projeto.id), []);
  } finally { limpar(base); }
});
