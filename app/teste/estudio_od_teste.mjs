import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chavePrevia, comporSistema, criarEstudio, criarRotaArquivo, elegivelOdNext, gateCritica, parserQuestionForm, registrarEstudio, resolverSkill } from '../servidor/estudio/estudio.mjs';

const root = fileURLToPath(new URL('../servidor/estudio/od/', import.meta.url));
const next = (ctx = {}) => comporSistema({ politica: true, cenarioAuto: true, agenteDeFabrica: true, ...ctx });
function fixture(t, { skills = null, memoria = null, sistemas = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-estudio-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let n = 0; const sessions = new Map(), sent = [], listeners = new Map();
  const harness = () => ({
    novaSessao: () => { const sessao = `s_${String(++n).padStart(16, '0')}`; sessions.set(sessao, []); return { sessao }; },
    assinar: (sessao, fn) => { listeners.set(sessao, fn); },
    enviar: (sessao, texto, origem) => { const turno = sent.filter(x => x.sessao === sessao).length + 1; sent.push({ sessao, texto, prompt: api.sistemaDaSessao(sessao), origem, turno }); sessions.get(sessao).push({ type: 'turn.start', turn: turno, payload: {} }); return { sessao, turno }; },
    desde: sessao => ({ eventos: sessions.get(sessao) || [] }),
    memoriaPara: async () => '[memória atualizada]',
  });
  const api = criarEstudio({ raiz: path.join(dir, 'estudio'), harness, assets: root, skills, memoria, sistemas, agora: () => '2026-12-07T00:00:00.000Z' });
  return { dir, api, sessions, sent, listeners };
}

test('Onda 1a · assets licenciados preservados com NOTICE', () => {
  assert.ok(fs.existsSync(path.join(root, 'LICENSE')));
  assert.match(fs.readFileSync(path.join(root, 'NOTICE.md'), 'utf8'), /(?=[\s\S]*Apache-2\.0)(?=[\s\S]*ac476788b)(?=[\s\S]*modificada pela Koema)/i);
  assert.ok(fs.existsSync(path.join(root, 'assets/task-profiles/prototype/device-frames/iphone.html')));
});

test('OD001 · bifurca OD Next e legado por elegibilidade', () => {
  assert.match(next(), /OD Next Core Strategy/);
  assert.match(comporSistema({}), /Núcleo legado/);
});
test('OD002 · elegibilidade exige política, cenário automático e agente de fábrica', () => {
  assert.equal(elegivelOdNext({ politica: true, cenarioAuto: true, agenteDeFabrica: true }), true);
  for (const campo of ['politica', 'cenarioAuto', 'agenteDeFabrica']) assert.equal(elegivelOdNext({ politica: true, cenarioAuto: true, agenteDeFabrica: true, [campo]: false }), false);
});
test('OD003 · legado seleciona slim padrão e classic explícito', () => {
  const slim = comporSistema({}), classic = comporSistema({ legado: 'classic' });
  assert.match(slim, /slim/); assert.match(classic, /classic/); assert.notEqual(slim, classic);
});
test('OD004 · composição OD Next mantém ordem fixa das seções', () => {
  const prompt = next();
  const names = ['Execução e segurança', 'Perfil de execução', 'Identidade da receita', 'Plano', 'Contexto estável', 'Núcleo OD Next', 'Orquestração', 'Perfil da tarefa', 'Estágio', 'Saída'];
  const positions = names.map(name => prompt.indexOf(`## ${name}`));
  assert.ok(positions.every(p => p >= 0)); assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
});
test('OD005 · contexto estável marca facts e instructions com kind', () => {
  const prompt = next({ metadados: { a: 1 }, template: 'tpl', exemplo: 'ex', moldura: 'frame', memoria: 'mem', instrucoes: 'inst', designSystem: { tokensCss: ':root{}', design: 'ds' }, craft: 'craft' });
  for (const name of ['project-metadata', 'template', 'example', 'device-frame', 'memory', 'instructions', 'design-system-tokens', 'design-system', 'craft']) assert.match(prompt, new RegExp(`<od-next-context kind="(?:fact|instruction)" name="${name}">`));
});
test('OD006 · núcleo de estratégia vem do core-system-prompt copiado', () => assert.match(next(), /## Role[\s\S]*## Discovery prerequisite/));
test('OD007 · piso numérico de design vem do core copiado', () => assert.match(next(), /Contrast:[\s\S]*4\.5:1[\s\S]*rhythm/i));
test('OD008 · anti-clichê vem do core copiado', () => assert.match(next(), /Anti-cliché defaults[\s\S]*purple-gradient[\s\S]*invented metrics/i));
test('OD009 · regra de imagem por tipo vem do core copiado', () => assert.match(next(), /Imagery by type[\s\S]*real image[\s\S]*Never take images/i));
test('OD010 · geometria e mecânica de layout vêm do core copiado', () => assert.match(next(), /Image geometry \(measure, then size\)[\s\S]*Layout mechanics/));
test('OD011 · plano pede objetivo, entregas, direção e marcador final', () => {
  const prompt = next({ fase: 'plano' });
  assert.match(prompt, /FASE PLANO[\s\S]*objetivo[\s\S]*direção visual declarada[\s\S]*<od-production-ready key="studio-plan"\/> como última linha/);
});
test('OD012 · Design Spec anuncia direção visual antes de construir', () => assert.match(next({ fase: 'plano' }), /Design Spec|direction|direção visual declarada/i));
test('OD013 · marcador válido continua automaticamente na mesma sessão', async t => {
  const f = fixture(t); const { id, sessao } = f.api.criarProjeto({ nome: 'Auto', kind: 'prototype' });
  const enviado = await f.api.enviar({ projeto: id, texto: 'Crie um protótipo.' });
  assert.equal(enviado.sessao, sessao); assert.equal(enviado.turno, 1);
  f.sessions.get(sessao).push({ type: 'message.end', turn: 1, payload: { text: 'Plano pronto.\n<od-production-ready key="studio-plan" />' } });
  const fim = { type: 'turn.end', turn: 1, payload: { reason: 'completed' } }; f.sessions.get(sessao).push(fim); f.listeners.get(sessao)(fim);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(f.sent.length, 2); assert.equal(f.sent[1].sessao, sessao); assert.match(f.sent[1].prompt, /FASE PRODUÇÃO/);
});
test('OD014 · ship-on-write encerra produção sem prévia, teste ou turno extra', () => {
  const prompt = next({ fase: 'producao' }); assert.match(prompt, /Escrever no disco é a entrega/);
  assert.match(prompt, /Não abra prévia, não rode teste e não inicie rodada extra/);
  assert.match(prompt, /no test and no extra correction pass|Não abra prévia, não rode teste e não inicie rodada extra/);
});
test('OD015 · edição pequena de projeto existente entra em edição direta', async t => {
  const f = fixture(t); const { id } = f.api.criarProjeto({ nome: 'Editar' });
  const p = f.api.obter(id); fs.writeFileSync(path.join(f.dir, 'estudio', 'projetos', id, 'index.html'), '<h1>Antes</h1>');
  const r = await f.api.enviar({ projeto: id, texto: 'Troque o título.' }); assert.equal(r.fase, 'edicao');
  assert.match(f.sent.at(-1).prompt, /FASE EDIÇÃO DIRETA/);
});
test('OD016 · perfis cobrem todos os kinds entregues', () => {
  for (const kind of ['prototype', 'ppt', 'marketing', 'hyperframes', 'discovery', 'document', 'image', 'video', 'audio', 'live-artifact', 'motion', 'web-clone', 'webgl']) {
    const p = next({ kind }); assert.match(p, new RegExp(`Perfil da tarefa: ${kind === 'motion' ? 'motion' : kind}`));
  }
});
test('OD017 · perfil discovery e resolução do entregável estão presentes', () => assert.match(next({ kind: 'discovery' }), /perfil da tarefa: discovery/i));
test('OD018 · perfil web-clone usa instruções específicas de origem', () => assert.match(next({ kind: 'web-clone' }), /web-clone[\s\S]*source|web-clone[\s\S]*source page/i));
test('OD019 · molduras iPhone, Android e neutra são recursos copiados', () => {
  for (const frame of ['iphone', 'android', 'neutral']) assert.ok(fs.existsSync(path.join(root, `assets/task-profiles/prototype/device-frames/${frame}.html`)));
});
test('OD020 · perfil ppt declara contrato de deck v1 do host', () => {
  const p = next({ kind: 'ppt' });
  for (const token of ['data-od-deck-protocol="1"', 'od:slide-state', 'id="deck-stage"', '@media print']) assert.ok(p.includes(token));
});
test('OD021 · legado inclui semente, layouts e checklist P0', () => assert.match(comporSistema({}), /Semente, layouts e checklist[\s\S]*checklist P0/i));
test('OD021 · legado compõe dos arquivos reais copiados (web-prototype e simple-deck)', () => {
  const lido = rel => fs.readFileSync(path.join(root, rel), 'utf8');
  const p = comporSistema({});
  for (const rel of ['skills/web-prototype/assets/template.html', 'skills/web-prototype/references/layouts.md', 'skills/web-prototype/references/checklist.md']) assert.ok(p.includes(lido(rel)), rel);
  const deck = comporSistema({ kind: 'ppt' });
  for (const rel of ['skills/simple-deck/assets/template.html', 'skills/simple-deck/references/layouts.md', 'skills/simple-deck/references/checklist.md']) assert.ok(deck.includes(lido(rel)), rel);
});
test('OD022 · legado contém autocrítica de cinco dimensões com corte 3/5', () => assert.match(comporSistema({}), /filosofia, hierarquia, execução, especificidade e contenção[\s\S]*Abaixo de 3\/5/));
test('OD023 · parser valida bloco question-form e rejeita JSON inválido', () => {
  const parsed = parserQuestionForm('<question-form id="brief" title="Brief">{"lang":"pt-BR","questions":[{"id":"x","type":"text"}]}</question-form>');
  assert.equal(parsed[0].id, 'brief'); assert.equal(parsed[0].questions[0].id, 'x');
  assert.equal(parserQuestionForm('<question-form>{inválido}</question-form>'), null);
});
test('OD024 · cinco direções embutidas têm paletas e postura', () => {
  const p = comporSistema({}); for (const label of ['editorial', 'moderno-minimal', 'humano', 'tecnico', 'brutalista']) assert.ok(p.includes(label));
});
test('OD025 · formulário de direção usa direction-cards', () => assert.match(comporSistema({}), /direction-cards/));
test('OD026 · DS entra no prompt e tokens.css literal é exigido no primeiro style', () => {
  const p = next({ designSystem: { design: 'marca', tokensCss: ':root { --acento: #123456; }' } });
  assert.match(p, /Contrato literal do sistema de design[\s\S]*primeiro bloco <style>/); assert.ok(p.includes(':root { --acento: #123456; }'));
});
test('OD026 · sistema fictício gera uso, DESIGN.md e ficha no formato de seção do OD', () => {
  const sistema = { id: 'marca-ficticia', nome: 'Marca Fictícia', disponivel: true, fonte: 'Acme Sans', raio: 12,
    cor: { acento: '#123456', acento_forte: '#0f1115', sobre_acento: '#ffffff', fundo: '#ffffff', superficie: '#f7f8fa', linha: '#dcdde0', texto: '#0f1115', texto_suave: '#4e535e', positivo: '#0a682c', negativo: '#b41c1c', alerta: '#8a4800' },
    tipo: { display: { t: 84, p: 700, a: 1.06, e: -0.022, cor: 'texto' }, corpo: { t: 24, p: 400, a: 1.5, e: 0, cor: 'texto' } } };
  const p = next({ designSystem: { tokensCss: ':root { --acento: #123456; }', sistema } });
  assert.match(p, /How to use this design system — Marca Fictícia/);
  assert.ok(p.includes('paste tokens.css verbatim into the first <style>'));
  assert.match(p, /Active design system — Marca Fictícia/);
  assert.ok(p.includes('# Marca Fictícia — DESIGN.md derivado dos tokens'));
  assert.ok(p.includes('#123456') && p.includes('Acme Sans'));
  assert.match(p, /Reference component manifest — Marca Fictícia/);
  assert.ok(p.includes('var(--acento-forte)') && p.includes('var(--sobre-acento)'));
  const q = next({ designSystem: { design: 'PROSA DA MARCA', uso: 'USO DA MARCA', tokensCss: '', sistema } });
  assert.ok(q.includes('PROSA DA MARCA') && q.includes('USO DA MARCA'));
  assert.ok(!q.includes('derivado dos tokens'));
});
test('OD026 · integração: sistema do catálogo injeta blocos de uso no prompt', async t => {
  const sistemas = { pegar: () => ({ id: 'xeta', nome: 'Xeta', disponivel: true, fonte: 'Fita', raio: 8, cor: { acento: '#abcdef', acento_forte: '#abcdef', sobre_acento: '#ffffff' }, tipo: {} }) };
  const f = fixture(t, { sistemas }); const { id } = f.api.criarProjeto({ nome: 'DS', sistema: 'xeta' });
  const p = await f.api.prompt(id);
  assert.match(p, /How to use this design system — Xeta/);
  assert.match(p, /Active design system — Xeta/);
  assert.match(p, /Reference component manifest — Xeta/);
  assert.ok(p.includes(':root {'));
});
test('OD027 · craft é resolvido por tipo com skills de estado e formulários', async t => {
  const f = fixture(t); const { id } = f.api.criarProjeto({ nome: 'Craft', kind: 'prototype' });
  const p = await f.api.prompt(id); assert.match(p, /state-coverage\.md/); assert.match(p, /form-validation\.md/);
});
test('OD028 · corrida combina skill, sistema de design e craft', async t => {
  const f = fixture(t, { skills: () => ({ conteudo: 'SKILL PRINCIPAL' }), sistemas: { pegar: () => ({ disponivel: true, cor: { acento: '#112233' }, fonte: 'sans', nome: 'Marca' }) } });
  const { id } = f.api.criarProjeto({ nome: 'Mix', sistema: 'marca' }); const p = await f.api.prompt(id);
  assert.match(p, /SKILL PRINCIPAL/); assert.match(p, /#112233/); assert.match(p, /anti-ai-slop\.md/);
});
test('OD028 · resolverSkill escolhe pelo tipo do projeto e pelo pedido, não pela ordem do catálogo', () => {
  const catalogo = [
    { tipo: 'skill', nome: 'cartazes-poster', descricao: 'Cartazes e imagens estáticas', exato: 'SKILL CARTAZES' },
    { tipo: 'skill', nome: 'slides-pitch', descricao: 'Slides e apresentações para pitch', exato: 'SKILL SLIDES' },
  ];
  assert.equal(resolverSkill({ catalogo, kind: 'ppt', texto: 'Monte a apresentação do deck' }).nome, 'slides-pitch');
  assert.equal(resolverSkill({ catalogo, kind: 'image', texto: '' }).nome, 'cartazes-poster');
  assert.equal(resolverSkill({ catalogo: [] }), null);
  const r = resolverSkill({ catalogo, kind: 'ppt', texto: 'deck' });
  assert.equal(r.compostas[0].nome, 'cartazes-poster');
});
test('OD028 · ponte passa só o catálogo e o Estúdio resolve pelo kind', async t => {
  const catalogo = [
    { tipo: 'skill', nome: 'imagens-cartazes', descricao: 'Cartazes', exato: 'CORPO CARTAZ' },
    { tipo: 'skill', nome: 'apresentacoes-slides', descricao: 'Slides de apresentação', exato: 'CORPO SLIDES' },
  ];
  const f = fixture(t, { skills: () => catalogo });
  const { id } = f.api.criarProjeto({ nome: 'PPT', kind: 'ppt' });
  const p = await f.api.prompt(id);
  const iSlides = p.indexOf('CORPO SLIDES'), iCartaz = p.indexOf('CORPO CARTAZ');
  assert.ok(iSlides >= 0 && iCartaz > iSlides);
});
test('OD029 · memória é recomposta a cada envio', async t => {
  let calls = 0; const f = fixture(t, { memoria: async () => `[memória ${++calls}]` }); const { id } = f.api.criarProjeto({ nome: 'Memória' });
  await f.api.enviar({ projeto: id, texto: 'Primeiro.' }); await f.api.enviar({ projeto: id, texto: 'Segundo.' });
  assert.equal(calls, 2); assert.match(f.sent[1].prompt, /\[memória 2\]/);
  assert.equal(f.sent[1].texto, 'Segundo.'); assert.ok(f.sent[1].prompt.length > 8000, 'prompt composto vai como sistema da sessão, não na mensagem (teto 8000 do harness)');
});
test('OD030 · skills compostas e SKILL.md local de plugin são incluídos', async t => {
  let pluginPath; const f = fixture(t, { skills: () => ({ conteudo: 'Base skill', compostas: [{ nome: 'A', conteudo: 'Composta' }], localPluginSkill: pluginPath }) });
  pluginPath = path.join(f.dir, 'plugin', 'SKILL.md'); fs.mkdirSync(path.dirname(pluginPath)); fs.writeFileSync(pluginPath, '---\nname: plugin-local\n---\nOD Next Strategy V2');
  const { id } = f.api.criarProjeto({ nome: 'Skill' }); const p = await f.api.prompt(id);
  assert.match(p, /## Composed skill — A/); assert.match(p, /Plugin skill — local/); assert.match(p, /OD Next Strategy V2/);
});
test('OD030 · caminho de SKILL.md dentro de HOME compõe como Composed skill; symlink não é lido', async t => {
  const dirHome = fs.mkdtempSync(path.join(os.homedir(), '.koema-estudio-od030-'));
  t.after(() => fs.rmSync(dirHome, { recursive: true, force: true }));
  const caminho = path.join(dirHome, 'SKILL.md');
  fs.writeFileSync(caminho, '# Plugin de disco\nRegras do plugin gravadas fora do catálogo.\n');
  const alvoFora = path.join(dirHome, 'fora-real.md'); fs.writeFileSync(alvoFora, 'FORA DO PROMPT');
  const link = path.join(dirHome, 'skill-link.md'); fs.symlinkSync(alvoFora, link);
  const catalogo = [
    { tipo: 'skill', nome: 'plugin-de-disco', descricao: 'plugin de design lido do disco', exato: 'CORPO DO PLUGIN', caminho },
    { tipo: 'skill', nome: 'symlink-skills', descricao: 'caminho por symlink', exato: 'EXATO DO SYMLINK', caminho: link },
  ];
  const f = fixture(t, { skills: () => catalogo });
  const { id } = f.api.criarProjeto({ nome: 'Caminho' });
  const p = await f.api.prompt(id);
  assert.ok(p.includes('CORPO DO PLUGIN'));
  assert.ok(p.includes('Regras do plugin gravadas fora do catálogo.'));
  assert.match(p, /## Composed skill — plugin-de-disco/);
  assert.ok(p.includes('EXATO DO SYMLINK'));
  assert.ok(!p.includes('FORA DO PROMPT'));
});
test('OD031 · portão de crítica só abre com pré-condições completas e fora de mídia', () => {
  const base = { fase: 'producao', projeto: true, env: true, marca: 'marca', skill: 'skill', adaptador: 'plain', tipo: 'prototype' };
  assert.equal(gateCritica(base), true);
  for (const campo of ['fase', 'projeto', 'env', 'marca', 'skill', 'adaptador']) assert.equal(gateCritica({ ...base, [campo]: false }), false);
  assert.equal(gateCritica({ ...base, tipo: 'video' }), false);
  assert.match(next({ fase: 'producao', critica: base }), /Portão da crítica/);
});

test('guardas do projeto, ferramentas de leitura/escrita e rotas do Estúdio', async t => {
  const f = fixture(t); const { id, sessao } = f.api.criarProjeto({ nome: 'Guardas' });
  assert.equal(fs.statSync(path.join(f.dir, 'estudio')).mode & 0o777, 0o700);
  const confere = args => f.api.confere({ ferramenta: 'escrever_arquivo', argumentos: args }, { sessao });
  for (const caminho of ['../fora.html', '/tmp/fora.html', '.env', 'pasta/../fora.html', 'x.png']) assert.throws(() => confere({ caminho, conteudo: '', shaAnterior: null }));
  const aprovado = confere({ caminho: 'index.html', conteudo: '<h1>oi</h1>', shaAnterior: null });
  f.api.chamar(aprovado); assert.equal(fs.readFileSync(path.join(f.dir, 'estudio', 'projetos', id, 'index.html'), 'utf8'), '<h1>oi</h1>');
  assert.ok(f.api.tools.estudio_listar); assert.ok(f.api.tools.estudio_ler_arquivo);
  const rotas = []; registrarEstudio({ escrita: p => rotas.push(`POST ${p}`), leitura: p => rotas.push(`GET ${p}`) }, f.api);
  assert.deepEqual(rotas, ['POST /api/k/estudio/projeto', 'POST /api/k/estudio/enviar', 'GET /api/k/estudio/projeto', 'GET /api/k/estudio/prompt', 'GET /api/k/estudio/projetos']);
});

// ── Onda 1b · a entrada da tela lista projetos com os tipos do motor; a prévia lê arquivo por rota crua com as guardas de alvo.
test('Onda 1b · listarProjetos traz projetos (sem sessão) e os tipos com nome em português', async t => {
  const f = fixture(t);
  f.api.criarProjeto({ nome: 'Um', kind: 'ppt' });
  f.api.criarProjeto({ nome: 'Dois', kind: 'prototype' });
  const r = f.api.listarProjetos();
  assert.deepEqual(r.projetos.map((p) => p.nome).sort(), ['Dois', 'Um']);
  assert.ok(r.projetos.every((p) => p.sessao === undefined && p.id && p.fase));
  const tipos = Object.fromEntries(r.tipos.map((x) => [x.id, x.nome]));
  for (const kind of ['prototype', 'ppt', 'marketing', 'hyperframes', 'discovery', 'document', 'image', 'video', 'audio', 'live-artifact', 'motion', 'web-clone', 'webgl']) assert.ok(tipos[kind]?.length > 0, kind);
  assert.equal(tipos.prototype, 'Protótipo de interface');
});

test('Onda 1b · GET estudio/arquivo serve o projeto com o CSP de prévia; caminho fora do projeto é recusado', async t => {
  const f = fixture(t); const { id, sessao } = f.api.criarProjeto({ nome: 'Prévia' });
  f.api.chamar(f.api.confere({ ferramenta: 'escrever_arquivo', argumentos: { caminho: 'index.html', conteudo: '<h1>oi</h1>', shaAnterior: null } }, { sessao }));
  const TOKEN = 'a'.repeat(64), rota = criarRotaArquivo(f.api, { hosts: new Set(['127.0.0.1:9']), token: TOKEN });
  const pede = async (query, cabecalhos = {}) => {
    const res = await new Promise((resolve) => {
      const caixa = { status: 0, cab: {}, corpo: '', writeHead(s, c) { this.status = s; Object.assign(this.cab, c); }, end(txt) { this.corpo = txt ?? ''; resolve(this); } };
      void rota({ method: 'GET', url: `/api/k/estudio/arquivo?${query}`, headers: { host: '127.0.0.1:9', ...cabecalhos } }, caixa).then(() => resolve(caixa));
    });
    return res;
  };
  const K = chavePrevia(TOKEN, id), okQuery = `projeto=${id}&caminho=index.html&k=${K}`;
  const servido = await pede(okQuery);
  assert.equal(servido.status, 200); assert.equal(servido.corpo, '<h1>oi</h1>');
  assert.match(servido.cab['content-type'], /^text\/html/);
  assert.equal(servido.cab['content-security-policy'], (await import('../servidor/artefatos/previa.mjs')).CSP_PREVIEW);
  // caminho fora do projeto = recusa (a mesma guarda `alvo` das ferramentas)
  assert.equal((await pede(`projeto=${id}&caminho=../fora.html&k=${K}`)).status, 403);
  assert.equal((await pede(`projeto=${id}&caminho=/tmp/fora.html&k=${K}`)).status, 403);
  assert.equal((await pede(`projeto=${id}&caminho=x.png&k=${K}`)).status, 415);
  assert.equal((await pede(`projeto=${id}&caminho=nao-existe.html&k=${K}`)).status, 404);
  assert.equal((await pede(`projeto=${id}&caminho=index.html`)).status, 403); // sem chave
  assert.equal((await pede(`projeto=${id}&caminho=index.html&kt=${TOKEN}`)).status, 403); // token da sessão na URL não vale mais
  assert.equal((await pede(`projeto=${id}&caminho=index.html&k=${chavePrevia(TOKEN, 'outro')}`)).status, 403); // chave de outro projeto
  assert.equal((await pede(okQuery, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await pede(okQuery, { 'sec-fetch-site': 'none' })).status, 200);
  assert.equal((await pede(`projeto=${id}&caminho=index.html`, { 'x-koema-token': TOKEN })).status, 200); // token pelo cabeçalho também vale
  assert.equal(await rota({ method: 'GET', url: '/api/k/estudio/outro', headers: { host: '127.0.0.1:9' } }, {}), false); // rota de outra área não é daqui
});
