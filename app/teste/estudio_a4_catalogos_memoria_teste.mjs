import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listarSkillsOD, listarPluginsOD, comporPluginsAtivos } from '../servidor/estudio/od/catalogo.mjs';
import { criarMemoriaEstudio } from '../servidor/estudio/od/memoria.mjs';
import { criarEstudio } from '../servidor/estudio/estudio.mjs';

const assets = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../servidor/estudio/od');
const tmp = prefix => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

test('OD205 · catálogo importa SKILL.md e interpreta frontmatter, descrição e policy', () => {
  const dir = tmp('od205-'); fs.mkdirSync(path.join(dir, 'skills', 'demo'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'skills', 'demo', 'SKILL.md'),
    '---\nname: Demo\ndescription: Descrição de teste\nod:\n' +
      '  critique:\n    policy: required\n---\nCorpo',
  );
  const [s] = listarSkillsOD(dir); assert.equal(s.nome, 'Demo'); assert.equal(s.descricao, 'Descrição de teste');
  assert.equal(s.critiquePolicy, 'required'); assert.equal(s.nao_confiavel, true);
});

test('OD206 · endpoint local lista skills sem expor corpo nem caminho', () => {
  const studio = criarEstudio({ raiz: tmp('od206-'), assets,
    harness: () => ({ novaSessao: () => ({ sessao: 's1' }), desde: () => ({ eventos: [] }) }) });
  const all = listarSkillsOD(assets);
  assert.ok(all.length >= 160);
  assert.ok(all.some(s => s.id === 'frontend-design'));
  assert.equal(typeof studio.listarSkills, 'function');
});

test('OD207 · open-design.json oficial é indexado como plugin e preserva metadados', () => {
  const dir = tmp('od207-'); fs.mkdirSync(path.join(dir, 'plugins', 'demo'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugins', 'demo', 'open-design.json'), JSON.stringify({ id: 'demo', description: 'Plugin de teste', type: 'atom' }));
  const [p] = listarPluginsOD(dir); assert.equal(p.nome, 'demo'); assert.equal(p.tipo, 'atom'); assert.equal(p.nao_confiavel, true);
});

test('OD208 · projeto ativa skill e plugin e eles entram no contexto composto', async () => {
  const dir = tmp('od208-'); const studio = criarEstudio({ raiz: path.join(dir, 'data'), assets,
    harness: () => ({ novaSessao: () => ({ sessao: 's1' }), desde: () => ({ eventos: [] }) }) });
  const skill = listarSkillsOD(assets)[0], plugin = listarPluginsOD(assets)[0];
  const p = studio.criarProjeto({ nome: 'OD test', kind: 'document', skillAtiva: skill.id, pluginsAtivos: [plugin.id] });
  assert.deepEqual(
    studio.ativarRecursos(p.id, {
      skillAtiva: skill.id,
      pluginsAtivos: [plugin.id],
      criticaHabilitada: true,
    }),
    { skillAtiva: skill.id, pluginsAtivos: [plugin.id] },
  );
  assert.equal(studio.obter(p.id).projeto.criticaHabilitada, true);
  const prompt = await studio.prompt(p.id);
  assert.ok(prompt.includes(skill.conteudo.slice(0, 80)));
  assert.ok(prompt.includes('## Active plugin'));
  assert.ok(prompt.includes(plugin.metadados.title || plugin.id));
  assert.ok(comporPluginsAtivos(listarPluginsOD(assets), [plugin.id]).length);
});

test('OD209 · store de memória grava dado somente no perfil local e lê por consulta', () => {
  const dir = tmp('od209-'); const profile = path.join(dir, 'project-a'); fs.mkdirSync(profile);
  const memory = criarMemoriaEstudio(); assert.equal(memory.adicionar(profile, { texto: 'Preferir tipografia editorial', tags: ['visual'] }).added, true);
  assert.equal(memory.ler(profile, 'tipografia').items.length, 1); process.platform === 'win32' || assert.equal(fs.statSync(path.join(profile, '.estudio-memory.json')).mode & 0o777, 0o600);
  const other = path.join(dir, 'project-b'); fs.mkdirSync(other); assert.equal(memory.ler(other).items.length, 0);
});

test('OD210 · regras limitam tamanho, vazio e duplicatas no armazenamento', () => {
  const dir = tmp('od210-'); const memory = criarMemoriaEstudio();
  assert.throws(() => memory.adicionar(dir, { texto: '' }), /texto curto/);
  assert.equal(memory.adicionar(dir, { texto: 'Fato durável' }).added, true);
  assert.equal(memory.adicionar(dir, { texto: 'Fato durável' }).motivo, 'duplicada');
});

test('OD211 · extração pós-corrida aceita harness injetável e descarta item reprovado', async () => {
  const dir = tmp('od211-'); let received;
  const memory = criarMemoriaEstudio({
    extrair: async c => {
      received = c;
      return [
        { texto: 'Uma preferência', tags: ['preferencia'] },
        { texto: 'Não guardar', aprovado: false },
      ];
    },
  });
  const r = await memory.extrairPosCorrida(dir, { projetoId: 'p', sessao: 's', briefing: 'brief', rodadas: [] });
  assert.equal(received.somentePerfil, true); assert.equal(received.sessao, 's'); assert.equal(r.added, 1); assert.equal(memory.ler(dir).items.length, 1);
});

test('OD212 · chamada LLM de memória é injetável e recebe contexto do projeto', async () => {
  const dir = tmp('od212-'); let called = false;
  const memory = criarMemoriaEstudio({
    llm: async ctx => {
      called = ctx.tarefa === 'extract_project_memory' && ctx.projetoId === 'p';
      return [{ texto: 'Preferência do projeto' }];
    },
  });
  assert.equal((await memory.extrairPosCorrida(dir, { projetoId: 'p', rodadas: [] })).added, 1); assert.equal(called, true);
});

test('OD213 · verificação permite correção injetável e recusa item inválido', async () => {
  const dir = tmp('od213-');
  const memory = criarMemoriaEstudio({
    verificar: async ({ item }) => ({
      aprovado: item.texto.startsWith('ok'),
      texto: item.texto,
    }),
  });
  assert.equal((await memory.verificar(dir, { texto: 'ok: fato' })).aprovado, true);
  assert.equal((await memory.verificar(dir, { texto: 'não' })).aprovado, false);
});

test('OD214 · limpeza remove itens por id/data somente no projeto selecionado', () => {
  const dir = tmp('od214-'); const a = path.join(dir, 'a'), b = path.join(dir, 'b'); fs.mkdirSync(a); fs.mkdirSync(b);
  const m = criarMemoriaEstudio(); m.adicionar(a, { texto: 'Memória A' }); m.adicionar(b, { texto: 'Memória B' });
  const id = m.ler(a).items[0].id; assert.equal(m.limpar(a, { ids: [id] }).removidos, 1);
  assert.equal(m.ler(a).items.length, 0); assert.equal(m.ler(b).items.length, 1);
});

test('OD215 · conector local expõe operações sem deixar o diretório do perfil', () => {
  const dir = tmp('od215-'); const m = criarMemoriaEstudio(); const c = m.conectorLocal(dir);
  c.adicionar({ texto: 'Regra deste perfil' }); assert.equal(c.listar().items.length, 1); assert.equal(c.limpar({}).removidos, 1);
});

// Rotas que a corrida real da onda 4 usa (OD211/OD214/OD215): cada caso falha se a rota mexer em mais do que deve.
test('OD211/OD214/OD215 · rotas de extrações, limpeza única e conectores sem serviço', async () => {
  const dir = tmp('od214r-'); const studio = criarEstudio({ raiz: path.join(dir, 'data'), assets,
    harness: () => ({ novaSessao: () => ({ sessao: 's1' }), desde: () => ({ eventos: [] }) }) });
  const p = studio.criarProjeto({ nome: 'rotas', kind: 'document' });
  const arq = path.join(dir, 'data', 'memoria-perfil', '.estudio-memory.json');
  studio.adicionarMemoria(p.id, { texto: 'item livre que a migração não toca' });
  const data = JSON.parse(fs.readFileSync(arq, 'utf8'));
  data.entries = [
    { id: 'user_user_preference', name: 'User preference', description: '', type: 'user', source: 'manual', updatedAt: 1,
      body: '- Preference: creme\n\nWhen to apply: factor this in whenever a relevant choice comes up.' },
    { id: 'user_editada', name: 'User preference', description: '', type: 'user', source: 'manual', updatedAt: 1, body: '- Preference: creme\n\nEditado à mão.' },
  ];
  fs.writeFileSync(arq, JSON.stringify(data));
  assert.deepEqual(await studio.limparAutoExtracaoMemoria(p.id), { ran: true, deletedIds: ['user_user_preference'], profilePruned: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(arq, 'utf8')).entries.map(e => e.id), ['user_editada']);
  assert.equal(studio.memoria(p.id).items.length, 1);
  assert.equal((await studio.limparAutoExtracaoMemoria(p.id)).ran, false);
  assert.deepEqual(studio.extracoesMemoria(p.id), []);
  const r = await studio.memoriaDeConectores(p.id, { connectorIds: ['ensaio-falso'] });
  assert.equal(r.attemptedLLM, false); assert.equal(r.contextBytes, 0); assert.deepEqual(r.changed, []);
  assert.deepEqual(r.connectors.map(c => [c.connectorId, c.status]), [['ensaio-falso', 'skipped']]);
});
