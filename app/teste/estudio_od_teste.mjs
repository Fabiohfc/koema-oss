import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarMemoriaEstudio } from '../servidor/estudio/od/memoria.mjs';
import {
    chavePrevia, comporSistema, criarEstudio, criarRotaArquivo, elegivelOdNext, esqueletoHtml,
    gateCritica, normalizarFormularioPerguntar, parserQuestionForm, pedidoSomentePlano,
    ehExecucaoWebClone, extrairTextoAutoralSinal, latchDeckIntent, registrarEstudio, sinalDeckUsuario,
    skillsReferidasPorPlugins,
} from '../servidor/estudio/estudio.mjs';
import { assertShipOnWriteInstruction } from '../servidor/estudio/od/ship-on-write.mjs';
const root = fileURLToPath(new URL('../servidor/estudio/od/', import.meta.url));
const next = (ctx = {}) => comporSistema({ politica: true, cenarioAuto: true, agenteDeFabrica: true, ...ctx });
test('OD014 · guarda fail-closed reprova instrução ativa conflitante', () => {
    const craft = 'After build, open the preview and include a checklist.';
    assert.throws(() => next({ craft }), /active-craft-sections.*forbidden/i);
    assert.throws(() => next({ instrucoes: 'Perform a checklist after build.' }), /instructions.*forbidden/i);
    assert.throws(() => next({ plugins: 'Include a checklist after build.' }), /active-plugins.*forbidden/i);
    assert.throws(() => next({ direcao: 'Render and inspect the generated output.' }), /announced-direction.*forbidden/i);
    assert.doesNotThrow(() => assertShipOnWriteInstruction('Use contraste alto e tipografia legível.', 'craft válido'));
    assert.doesNotThrow(() => comporSistema({ instrucoes: 'Inclua uma checklist no projeto legado.' }));
});
test('OD014 · vetos ship-on-write mantêm os termos e limites literais do OD', () => {
    const vetados = [
        'verification',
        'post-build review',
        'critique',
        'evidence plan',
        'artifact repair',
        'quality score',
        '## checklist',
        'render-and-inspect',
        'fix after inspection',
        'inspect the screenshot',
        'after build, inspect the browser',
        'render finished artifact, inspect it, then fix defects',
        'after completing the build, render and review',
        'capture screenshots of every screen for a visual pass',
        'render-and-screenshot test',
    ];
    for (const texto of vetados) {
        assert.throws(() => assertShipOnWriteInstruction(texto, 'OD veto'), texto);
    }
    for (const texto of ['verification-code fields', 'Checklist', 'CHECKLIST', 'Verification']) {
        assert.throws(() => assertShipOnWriteInstruction(texto, 'OD veto'), texto);
    }
    for (const texto of [
        'Use contraste alto e tipografia legível.',
        'Coordinate native children during planning.',
        'Include an accessible form with fields for name and email.',
    ]) {
        assert.doesNotThrow(() => assertShipOnWriteInstruction(texto, 'OD legítimo'));
    }
});
test('OD014 · guarda fail-closed cobre core, orchestration e profile fixos no OD Next', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e014f-blocos-'));
    const assets = path.join(dir, 'assets');
    try {
        fs.cpSync(path.join(root, 'assets'), assets, { recursive: true });
        const casos = [['core-system-prompt.md', 'core'],
            ['general-orchestration.md', 'orchestration'], ['task-profiles/prototype.md', 'profile']];
        for (const [rel, bloco] of casos) {
            const arquivo = path.join(assets, rel);
            fs.appendFileSync(arquivo, '\n\n## verification checklist\n', 'utf8');
            assert.throws(() => next({ assets: dir }), new RegExp(`OD Next ${bloco}.*forbidden`, 'i'));
            fs.copyFileSync(path.join(root, 'assets', rel), arquivo);
        }
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
const esperaAte = async (condicao, teto = 15000) => { // devolve assim que a condição vale; teto alto só para carga da máquina
    const fim = Date.now() + teto;
    while (Date.now() < fim) {
        if (condicao())
            return true;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    return condicao();
};
function fixture(t, { skills = null, memoria = null, sistemas = null, assets = root } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-estudio-'));
    // A continuação automática (turn.end → compor → stageActiveSkill, p07) pode gravar .od-skills depois do fim do teste.
    // shortcut: apaga até a pasta ficar 250 ms sem renascer (teto 5 s); trocar por espera do Estúdio ocioso se ele expuser isso.
    t.after(async () => {
        for (let ausente = 0, fim = Date.now() + 5000; ausente < 5 && Date.now() < fim;) {
            fs.rmSync(dir, { recursive: true, force: true });
            await new Promise(resolve => setTimeout(resolve, 50));
            ausente = fs.existsSync(dir) ? 0 : ausente + 1;
        }
    });
    let n = 0;
    const sessions = new Map(), sent = [], listeners = new Map();
    const harness = () => ({
        novaSessao: () => { const sessao = `s_${String(++n).padStart(16, '0')}`; sessions.set(sessao, []); return { sessao }; },
        assinar: (sessao, fn) => { listeners.set(sessao, fn); },
        enviar: (sessao, texto, origem, options = {}) => {
            const turno = sent.filter(x => x.sessao === sessao).length + 1;
            sent.push({ sessao, texto, prompt: api.sistemaDaSessao(sessao), origem, turno, options });
            sessions.get(sessao).push({ type: 'turn.start', turn: turno, payload: { cliente: origem } });
            sessions.get(sessao).push({ type: 'message.user', turn: turno, payload: { text: texto } });
            return { sessao, turno };
        },
        enviarInterno: (sessao, texto, origem, options = {}) => {
            const turno = sent.filter(x => x.sessao === sessao).length + 1;
            sent.push({ sessao, texto, prompt: api.sistemaDaSessao(sessao), origem, turno, options, interno: true });
            sessions.get(sessao).push({ type: 'turn.start', turn: turno, payload: { cliente: origem } });
            sessions.get(sessao).push({ type: 'message.internal', turn: turno, payload: { text: texto } });
            return { sessao, turno };
        },
        desde: sessao => ({ eventos: sessions.get(sessao) || [] }),
        memoriaPara: async () => '[memória atualizada]',
    });
    const api = criarEstudio({ raiz: path.join(dir, 'estudio'), harness, assets, skills, memoria, sistemas, agora: () => '2026-12-07T00:00:00.000Z' });
    const resposta = (sessao, turno, raw) => {
        const envio = sent.findLast(item => item.sessao === sessao && item.turno === turno);
        const protocol = envio.options.streamProtocol();
        protocol.push(raw);
        const { parsed } = protocol.finish();
        envio.options.onProtocolFinish(parsed, raw, turno);
        sessions.get(sessao).push({ type: 'message.end', turn: turno, payload: { text: parsed.visibleText } });
    };
    return { dir, api, sessions, sent, listeners,
        projetoDir: id => path.join(dir, 'estudio', 'projetos', id), resposta };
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
test('OD002 · elegibilidade segue política, cenário automático, perfil de fábrica e override', () => {
    assert.equal(elegivelOdNext({ politica: true, cenarioAuto: true, agenteDeFabrica: true }), true);
    for (const campo of ['politica', 'cenarioAuto', 'agenteDeFabrica'])
        assert.equal(elegivelOdNext({ politica: true, cenarioAuto: true, agenteDeFabrica: true, [campo]: false }), false);
    assert.equal(elegivelOdNext({ politica: false, cenarioAuto: false, agenteDeFabrica: false, overrideProjeto: true }), true);
    assert.equal(elegivelOdNext({ politica: true, cenarioAuto: true, agenteDeFabrica: true, legado: 'classic' }), false);
});
test('OD003 · slim e classic vêm dos prompts próprios do OD', () => {
    const slim = comporSistema({}), classic = comporSistema({ legado: 'classic' });
    assert.match(slim, /# OpenDesign Charter/);
    assert.match(classic, /You are an expert designer working with the user as a manager/);
    assert.notEqual(slim, classic);
});
test('OD004 · composição OD Next mantém ordem fixa das seções', () => {
    const prompt = next();
    const names = ['Execução e segurança', 'Perfil de execução', 'Identidade da receita', 'Plano', 'Contexto estável', 'Núcleo OD Next', 'Orquestração', 'Perfil da tarefa', 'Estágio', 'Saída'];
    const positions = names.map(name => prompt.indexOf(`## ${name}`));
    assert.ok(positions.every(p => p >= 0));
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
});
// OD209 (10/12): memória sai como `personal-memory`, como em od-next-strategy.ts:589.
test('OD005 · contexto estável marca facts e instructions com kind', () => {
    const prompt = next({
        metadados: { a: 1 }, template: 'tpl', exemplo: 'ex', moldura: 'frame', memoria: 'mem',
        instrucoes: 'inst', designSystem: { tokensCss: ':root{}', design: 'ds' },
        craft: '### typography\n\ncraft', craftSections: ['typography'],
        sessionSkills: '## Active skill — sintética',
    });
    for (const name of ['project-metadata', 'template', 'example', 'device-frame', 'personal-memory', 'instructions', 'design-system-tokens', 'design-system'])
        assert.match(prompt, new RegExp(`<od-next-context kind="(?:fact|instruction)" name="${name}">`));
    assert.match(prompt, /## Active craft references — typography/);
    assert.match(prompt, /The following craft rules are universal/);
    assert.match(prompt, /### typography/);
    assert.ok(prompt.indexOf('## Active craft references') < prompt.indexOf('## Active skill'));
});
test('OD028 · craft classic segue DS e precede Active skill com cabeçalho OD', () => {
    const prompt = comporSistema({ legado: 'classic', craft: '### typography\n\nTexto sintético.',
        craftSections: ['typography'], designSystem: { sistema: { nome: 'Marca sintética' }, design: 'DS SINTÉTICO' },
        skillClassica: { cabecalho: '## Active skill — skill-sintetica', corpo: 'Skill sintética.' } });
    const ds = prompt.indexOf('DS SINTÉTICO');
    const craft = prompt.indexOf('## Active craft references — typography');
    const skill = prompt.indexOf('## Active skill — skill-sintetica');
    assert.ok(ds >= 0 && ds < craft && craft < skill);
});
test('OD028 · sinal de deck reproduz o vocabulário DECK_INTENT_SIGNAL do OD', () => {
    for (const texto of ['slides do trimestre', 'keynote', 'presentation for board', 'quero um ppt',
        'power point', 'carousel', '投资路演', 'startup pitch']) assert.equal(sinalDeckUsuario(texto), true, texto);
    for (const texto of ['faça um pitch de vendas', 'apresentação de vendas'])
        assert.equal(sinalDeckUsuario(texto), false, texto);
});
test('OD028 · sinal de deck fica latched durante a conversa', () => {
    const sinais = new Set();
    assert.equal(latchDeckIntent(sinais, 'sessao-sintetica', 'presentation'), true);
    assert.equal(latchDeckIntent(sinais, 'sessao-sintetica', 'pedido sem termos criativos'), true);
    assert.equal(latchDeckIntent(sinais, 'outra-sessao', 'pedido sem termos criativos'), false);
});
test('OD028 · detector de deck ignora texto do assistente e rótulo do formulário', () => {
    const transcricao = '## assistant\nSlides / pitch deck\n## user\n[form answers — tipo]\n- Artefato: página\n';
    assert.equal(sinalDeckUsuario(extrairTextoAutoralSinal(transcricao)), false);
    assert.equal(sinalDeckUsuario(extrairTextoAutoralSinal('## user\nfaça slides sintéticos')), true);
    assert.equal(sinalDeckUsuario(extrairTextoAutoralSinal('[form answers]\n- Artefato: deck')), true);
});
test('OD028 · web-clone reconhece intent de metadata e kind persistido', () => {
    assert.equal(ehExecucaoWebClone({ metadata: { intent: 'web-clone' } }), true);
    assert.equal(ehExecucaoWebClone({ kind: 'web-clone' }), true);
    assert.equal(ehExecucaoWebClone({ kind: 'prototype' }), false);
});
test('OD028 · craft de skill local explicitamente selecionada entra na resolução', async t => {
    const f = fixture(t, { skills: () => ({ conteudo: 'Skill local sintética.', craftRequires: ['typography'] }) });
    const { id } = f.api.criarProjeto({ nome: 'Projeto sintético' });
    await f.api.enviar({ projeto: id, texto: 'Criar interface sintética' });
    assert.match(f.sent[0].prompt, /Active craft references — typography/);
});
test('OD028 · plugin ativo compõe somente skills globais declaradas por ref', () => {
    const skills = [
        { id: 'deck-explicito', mode: 'deck', craftRequires: ['typography'] },
        { id: 'fora-do-plugin', mode: 'web' },
    ];
    const plugin = { metadados: { od: { context: { skills: [{ ref: 'deck-explicito' }, { ref: 'ausente' }] } } } };
    assert.deepEqual(skillsReferidasPorPlugins([plugin], skills), [skills[0]]);
    assert.deepEqual(skillsReferidasPorPlugins([], skills), []);
});
test('OD028 · craft do plugin vem do snapshot aplicado e não do manifesto alterado', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-plugin-snapshot-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(path.join(root, 'craft'), path.join(dir, 'craft'), { recursive: true });
    fs.cpSync(path.join(root, 'assets'), path.join(dir, 'assets'), { recursive: true });
    const pluginDir = path.join(dir, 'plugins', 'synthetic-plugin');
    fs.mkdirSync(pluginDir, { recursive: true });
    const manifest = path.join(pluginDir, 'open-design.json');
    fs.writeFileSync(manifest, JSON.stringify({ id: 'synthetic-plugin', name: 'Plugin sintético',
        od: { context: { craft: ['typography'] } } }));
    const f = fixture(t, { assets: dir });
    const { id } = f.api.criarProjeto({ nome: 'Projeto sintético', pluginsAtivos: ['synthetic-plugin'] });
    fs.writeFileSync(manifest, JSON.stringify({ id: 'synthetic-plugin', name: 'Plugin sintético',
        od: { context: { craft: ['imagery'] } } }));
    await f.api.enviar({ projeto: id, texto: 'Criar uma interface sintética.' });
    assert.match(f.sent[0].prompt, /Active craft references — typography/);
    assert.doesNotMatch(f.sent[0].prompt, /Active craft references — imagery/);
});
test('OD006 · núcleo de estratégia vem do core-system-prompt copiado', () => assert.match(next(), /## Role[\s\S]*## Discovery prerequisite/));
test('OD014 · adaptador vivo do Estúdio encaminha as opções do protocolo OD ao harness', async () => {
    const ui = fs.readFileSync(fileURLToPath(new URL('../servidor/koema-ui.mjs', import.meta.url)), 'utf8');
    // OD167 (D1104): o koema-ui passa pelo adaptador, que separa só o hook beforeClaimCommit das opções do protocolo.
    assert.match(ui, /enviar:\s*\(sessao, pedido, origem, options\)\s*=>\s*encaminharEnvioEstudio\(\s*HARNESS, sessao, pedido, origem, options,?\s*\)/);
    const { encaminharEnvioEstudio } = await import('../servidor/estudio/encaminhar-envio.mjs');
    const hook = () => {}, chamadas = [];
    encaminharEnvioEstudio({ enviar: (...a) => chamadas.push(a) }, 's1', 'oi', 'estudio', { productionKey: 'k', fase: 'plano', beforeClaimCommit: hook });
    assert.deepEqual(chamadas[0].slice(0, 4), ['s1', 'oi', 'estudio', { productionKey: 'k', fase: 'plano' }]);
    assert.equal(chamadas[0][4].beforeClaimCommit, hook);
});
test('OD014 · prompt de plano mantém chave opaca no exemplo do host', () => {
    const key = 'a689ea56e308cb7a';
    const prompt = next({ fase: 'plano', productionKey: key });
    assert.match(prompt, /<od-production-ready key="current-turn-key" \/>/);
    assert.doesNotMatch(prompt, new RegExp(key));
});
test('OD006 · pedido explícito de plano somente não abre produção automática', async t => {
  const pedido = 'Não crie arquivo. Apenas liste um plano curto e termine sem iniciar produção.';
  assert.equal(pedidoSomentePlano(pedido), true);
  assert.equal(pedidoSomentePlano('Planeje e produza uma landing agora.'), false);
  const prompt = next({ texto: pedido });
  assert.match(prompt, /FASE PLANO SOMENTE/);
  const stage = prompt.slice(prompt.indexOf('FASE PLANO SOMENTE')).split('## Saída')[0];
  assert.doesNotMatch(stage, /od-production-ready/);
  const f = fixture(t); const { id, sessao } = f.api.criarProjeto({ nome: 'Plano somente' });
  await f.api.enviar({ projeto: id, texto: pedido });
  const key = /<od-production-ready key="([a-f0-9]{16})" \/>/.exec(f.sent[0].options.clientSystemPrompt)[1];
  f.resposta(sessao, 1, `Plano.\n<od-production-ready key="${key}" />`);
  const fim = { type: 'turn.end', turn: 1, payload: { reason: 'completed' } };
  f.sessions.get(sessao).push(fim);
  f.listeners.get(sessao)({ evento: fim });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(f.api.obter(id).fase, 'plano');
  assert.equal(f.sent.length, 1, 'não envia turno automático de produção');
});
test('OD007 · piso numérico de design vem do core copiado', () => assert.match(next(), /Contrast:[\s\S]*4\.5:1[\s\S]*rhythm/i));
test('OD008 · anti-clichê vem do core copiado', () => assert.match(next(), /Anti-cliché defaults[\s\S]*purple-gradient[\s\S]*invented metrics/i));
test('OD009 · regra de imagem por tipo vem do core copiado', () => assert.match(next(), /Imagery by type[\s\S]*real image[\s\S]*Never take images/i));
test('OD010 · geometria e mecânica de layout vêm do core copiado', () => assert.match(next(), /Image geometry \(measure, then size\)[\s\S]*Layout mechanics/));
test('OD011 · plano pede objetivo, entregas, direção e marcador final', () => {
    const prompt = next({ fase: 'plano' });
    assert.match(prompt, /OD Next production-marker\/v1[\s\S]*First distinguish a plan requested as the final answer/);
    assert.match(prompt, /FASE PLANO/);
    assert.match(prompt, /line supplied by the host|linha de controle indicada pelo host/i);
    assert.doesNotMatch(prompt, /studio-plan/);
});
test('OD012 · Design Spec anuncia direção visual antes de construir', () => assert.match(next({ fase: 'plano' }), /Design Spec|direction|direção visual declarada/i));
test('OD013 · marcador válido continua automaticamente na mesma sessão', async (t) => {
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Auto', kind: 'prototype' });
    const enviado = await f.api.enviar({ projeto: id, texto: 'Crie um protótipo.' });
    assert.equal(enviado.sessao, sessao);
    assert.equal(enviado.turno, 1);
    const key = /<od-production-ready key="([a-f0-9]{16})" \/>/.exec(f.sent[0].options.clientSystemPrompt)[1];
    f.resposta(sessao, 1, `Plano pronto.\n<od-production-ready key="${key}" />`);
    // onda 1 real: a ponte de verdade entrega o ENVELOPE ({evento}) ao ouvinte — era assim que o continuador morria em silêncio
    const fim = { type: 'turn.end', turn: 1, payload: { reason: 'completed' } };
    f.sessions.get(sessao).push(fim);
    f.listeners.get(sessao)({ evento: fim });
    assert.ok(await esperaAte(() => f.sent.length === 2), 'continuação automática deve enviar o segundo turno');
    assert.equal(f.sent.length, 2);
    assert.equal(f.sent[1].sessao, sessao);
    assert.match(f.sent[1].prompt, /FASE PRODUÇÃO/);
    f.listeners.get(sessao)(fim); // o formato cru continua aceito, sem repetir a continuação do mesmo turno
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(f.sent.length, 2);
});
test('OD013a · marcador terminal continua mesmo colado à última frase', async (t) => {
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Marcador terminal', kind: 'prototype' });
    await f.api.enviar({ projeto: id, texto: 'Crie um protótipo.' });
    const fim = { type: 'turn.end', turn: 1, payload: { reason: 'completed' } };
    const key = /<od-production-ready key="([a-f0-9]{16})" \/>/.exec(f.sent[0].options.clientSystemPrompt)[1];
    f.resposta(sessao, 1, `Plano concluído.<od-production-ready key="${key}"/>`);
    f.sessions.get(sessao).push(fim);
    f.listeners.get(sessao)({ evento: fim });
    assert.ok(await esperaAte(() => f.sent.length === 2));
    assert.match(f.sent[1].prompt, /FASE PRODUÇÃO/);
});
test('OD014 · ship-on-write encerra produção sem prévia, teste ou turno extra', () => {
    const prompt = next({ fase: 'producao' });
    assert.match(prompt, /Escrever no disco é a entrega/);
    assert.match(prompt, /Não abra prévia, não rode teste e não inicie rodada extra/);
    assert.match(prompt, /no test and no extra correction pass|Não abra prévia, não rode teste e não inicie rodada extra/);
});
test('OD015 · edição pequena de projeto existente entra em edição direta', async (t) => {
    const f = fixture(t);
    const { id } = f.api.criarProjeto({ nome: 'Editar' });
    const p = f.api.obter(id);
    fs.writeFileSync(path.join(f.dir, 'estudio', 'projetos', id, 'index.html'), '<h1>Antes</h1>');
    const r = await f.api.enviar({ projeto: id, texto: 'Troque o título.' });
    assert.equal(r.fase, 'edicao');
    assert.match(f.sent.at(-1).prompt, /FASE EDIÇÃO DIRETA/);
});
test('OD016 · perfis cobrem todos os kinds entregues', () => {
    for (const kind of ['prototype', 'ppt', 'marketing', 'hyperframes', 'discovery', 'document', 'image', 'video', 'audio', 'live-artifact', 'motion', 'web-clone', 'webgl']) {
        const p = next({ kind });
        assert.match(p, new RegExp(`Perfil da tarefa: ${kind === 'motion' ? 'motion' : kind}`));
    }
});
test('OD017 · perfil discovery e resolução do entregável estão presentes', () => assert.match(next({ kind: 'discovery' }), /perfil da tarefa: discovery/i));
test('OD018 · perfil web-clone usa instruções específicas de origem', () => assert.match(next({ kind: 'web-clone' }), /web-clone[\s\S]*source|web-clone[\s\S]*source page/i));
test('OD019 · molduras iPhone, Android e neutra são recursos copiados', () => {
    for (const frame of ['iphone', 'android', 'neutral'])
        assert.ok(fs.existsSync(path.join(root, `assets/task-profiles/prototype/device-frames/${frame}.html`)));
});
test('OD020 · perfil ppt declara contrato de deck v1 do host', () => {
    const p = next({ kind: 'ppt' });
    for (const token of ['data-od-deck-protocol="1"', 'od:slide-state', 'id="deck-stage"', '@media print'])
        assert.ok(p.includes(token));
});
test('OD021 · legado inclui semente, layouts e checklist P0', () => assert.match(comporSistema({}), /Semente, layouts e checklist[\s\S]*checklist P0/i));
test('OD021 · legado compõe dos arquivos reais copiados (web-prototype e simple-deck)', () => {
    const lido = rel => fs.readFileSync(path.join(root, rel), 'utf8');
    const p = comporSistema({});
    for (const rel of ['skills/web-prototype/assets/template.html', 'skills/web-prototype/references/layouts.md', 'skills/web-prototype/references/checklist.md'])
        assert.ok(p.includes(lido(rel)), rel);
    const deck = comporSistema({ kind: 'ppt' });
    for (const rel of ['skills/simple-deck/assets/template.html', 'skills/simple-deck/references/layouts.md', 'skills/simple-deck/references/checklist.md'])
        assert.ok(deck.includes(lido(rel)), rel);
});
test('OD022 · legado contém autocrítica de cinco dimensões com corte 3/5', () => assert.match(comporSistema({}), /filosofia, hierarquia, execução, especificidade e contenção[\s\S]*Abaixo de 3\/5/));
test('OD023 · parser valida bloco question-form e rejeita JSON inválido', () => {
    const parsed = parserQuestionForm('<question-form id="brief" title="Brief">{"lang":"pt-BR","questions":[{"id":"x","type":"text"}]}</question-form>');
    assert.equal(parsed[0].id, 'brief');
    assert.equal(parsed[0].questions[0].id, 'x');
    assert.equal(parserQuestionForm('<question-form>{inválido}</question-form>'), null);
});
test('OD024 · cinco direções embutidas têm paletas e postura', () => {
    const p = comporSistema({});
    for (const label of ['editorial', 'moderno-minimal', 'humano', 'tecnico', 'brutalista'])
        assert.ok(p.includes(label));
});
test('OD025 · formulário de direção usa direction-cards', () => assert.match(comporSistema({}), /direction-cards/));
test('OD026 · DS entra no prompt e tokens.css literal é exigido no primeiro style', () => {
    const p = next({ designSystem: { design: 'marca', tokensCss: ':root { --acento: #123456; }' } });
    assert.match(p, /Contrato literal do sistema de design[\s\S]*primeiro bloco <style>/);
    assert.ok(p.includes(':root { --acento: #123456; }'));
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
test('OD026 · integração: sistema do catálogo injeta blocos de uso no prompt', async (t) => {
    const sistemas = { pegar: () => ({ id: 'xeta', nome: 'Xeta', disponivel: true, fonte: 'Fita', raio: 8, cor: { acento: '#abcdef', acento_forte: '#abcdef', sobre_acento: '#ffffff' }, tipo: {} }) };
    const f = fixture(t, { sistemas });
    const { id } = f.api.criarProjeto({ nome: 'DS', sistema: 'xeta' });
    const p = await f.api.prompt(id);
    assert.match(p, /How to use this design system — Xeta/);
    assert.match(p, /Active design system — Xeta/);
    assert.match(p, /Reference component manifest — Xeta/);
    assert.ok(p.includes(':root {'));
});
test('OD027 · projeto sem declaração explícita de craft não recebe referências', async (t) => {
    const f = fixture(t);
    const { id } = f.api.criarProjeto({ nome: 'Craft', kind: 'prototype' });
    const p = await f.api.prompt(id);
    assert.doesNotMatch(p, /## Active craft references/);
});
test('OD028 · corrida combina skill e sistema sem acrescentar craft não declarado', async (t) => {
    const f = fixture(t, { skills: () => ({ conteudo: 'SKILL PRINCIPAL' }), sistemas: { pegar: () => ({ disponivel: true, cor: { acento: '#112233' }, fonte: 'sans', nome: 'Marca' }) } });
    const { id } = f.api.criarProjeto({ nome: 'Mix', sistema: 'marca' });
    const p = await f.api.prompt(id);
    assert.match(p, /SKILL PRINCIPAL/);
    assert.match(p, /#112233/);
    assert.doesNotMatch(p, /## Active craft references/);
});
test('OD028 · catálogo não seleciona skill sem skillId explícito do projeto', async (t) => {
    const catalogo = [
        { tipo: 'skill', nome: 'imagens-cartazes', descricao: 'Cartazes', exato: 'CORPO CARTAZ' },
        { tipo: 'skill', nome: 'apresentacoes-slides', descricao: 'Slides de apresentação', exato: 'CORPO SLIDES' },
    ];
    const f = fixture(t, { skills: () => catalogo });
    const { id } = f.api.criarProjeto({ nome: 'PPT', kind: 'ppt' });
    const p = await f.api.prompt(id);
    const iSlides = p.indexOf('CORPO SLIDES'), iCartaz = p.indexOf('CORPO CARTAZ');
    assert.equal(iSlides, -1);
    assert.equal(iCartaz, -1);
});
test('OD029 · memória é recomposta a cada envio', async (t) => {
    const f = fixture(t);
    const { id } = f.api.criarProjeto({ nome: 'Memória' });
    f.api.salvarEntradaMemoria(id, {
        nome: 'Regra azul cobalto', tipo: 'rule',
        texto: 'Usar azul cobalto nos títulos.',
    });
    await f.api.enviar({ projeto: id, texto: 'Primeiro.' });
    await f.api.enviar({ projeto: id, texto: 'Segundo.' });
    assert.match(f.sent[0].prompt, /Usar azul cobalto nos títulos\./);
    assert.match(f.sent[1].prompt, /Usar azul cobalto nos títulos\./);
    assert.equal(f.sent[1].texto, 'Segundo.');
    assert.ok(f.sent[1].prompt.length > 8000, 'prompt composto vai como sistema da sessão, não na mensagem (teto 8000 do harness)');
});
test('OD030 · skills compostas e SKILL.md local de plugin são incluídos', async (t) => {
    let pluginPath;
    const f = fixture(t, { skills: () => ({ conteudo: 'Base skill', compostas: [{ nome: 'A', conteudo: 'Composta' }], localPluginSkill: pluginPath }) });
    pluginPath = path.join(f.dir, 'plugin', 'SKILL.md');
    fs.mkdirSync(path.dirname(pluginPath));
    fs.writeFileSync(pluginPath, '---\nname: plugin-local\n---\nOD Next Strategy V2');
    const { id } = f.api.criarProjeto({ nome: 'Skill' });
    const p = await f.api.prompt(id);
    assert.match(p, /# A[\s\S]*Composta/);
    assert.match(p, /Plugin skill — local/);
    assert.match(p, /OD Next Strategy V2/);
});
test('OD030 · caminho de SKILL.md dentro de HOME compõe como Composed skill; symlink não é lido', async (t) => {
    const homeAnterior = process.env.HOME;
    const homeTemporario = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-home-od030-'));
    process.env.HOME = homeTemporario;
    t.after(() => { if (homeAnterior === undefined)
        delete process.env.HOME;
    else
        process.env.HOME = homeAnterior; fs.rmSync(homeTemporario, { recursive: true, force: true }); });
    const dirHome = fs.mkdtempSync(path.join(os.homedir(), '.koema-estudio-od030-'));
    t.after(() => fs.rmSync(dirHome, { recursive: true, force: true }));
    const caminho = path.join(dirHome, 'SKILL.md');
    fs.writeFileSync(caminho, '# Plugin de disco\nRegras do plugin gravadas fora do catálogo.\n');
    const alvoFora = path.join(dirHome, 'fora-real.md');
    fs.writeFileSync(alvoFora, 'FORA DO PROMPT');
    const link = path.join(dirHome, 'skill-link.md');
    fs.symlinkSync(alvoFora, link);
    const f = fixture(t, { skills: () => ({ id: 'plugin-de-disco', nome: 'plugin-de-disco', conteudo: 'CORPO DO PLUGIN', caminho,
        compostas: [{ nome: 'symlink-skills', conteudo: 'EXATO DO SYMLINK', caminho: link }] }) });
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
    for (const campo of ['fase', 'projeto', 'env', 'marca', 'skill', 'adaptador'])
        assert.equal(gateCritica({ ...base, [campo]: false }), false);
    assert.equal(gateCritica({ ...base, tipo: 'video' }), false);
    assert.match(next({ fase: 'producao', critica: base }), /<CRITIQUE_RUN version="1"/);
});
// ── Onda 1 real · três defeitos que a corrida com motor real expôs, cada um corrigido aqui.
test('Onda 1 real · OD024/OD025: a biblioteca de direções e o formulário direction-cards entram também no OD Next', () => {
    const p = next({ kind: 'marketing' });
    assert.match(p, /## Perguntas e direções[\s\S]*Biblioteca de direções/);
    for (const id of ['editorial', 'moderno-minimal', 'humano', 'tecnico', 'brutalista'])
        assert.ok(p.includes(id), id);
    assert.match(p, /"type": "direction-cards"/);
    // e no ramo legado a seção continua como era
    assert.match(comporSistema({}), /## Question form e direções[\s\S]*direction-cards/);
});
test('Onda 1 real · a biblioteca de direções sai quando há DS ativo, nos DOIS ramos (fonte: system.ts:1145 do OD 0.25.1)', () => {
    const sistema = { id: 'marca-xeta', nome: 'Xeta', disponivel: true, cor: { acento: '#abcdef' } };
    const nextComDs = next({ kind: 'marketing', designSystem: { sistema } });
    assert.ok(!nextComDs.includes('## Perguntas e direções'));
    assert.match(nextComDs, /Active design system — Xeta/); // o DS continua entrado; sai só a biblioteca
    const legadoComDs = comporSistema({ legado: 'slim', designSystem: { sistema } });
    assert.ok(!legadoComDs.includes('## Question form e direções'));
    assert.match(legadoComDs, /## Núcleo legado/);
    // DS indisponível explícito não é DS ativo: a biblioteca volta
    assert.match(next({ kind: 'marketing', designSystem: { sistema: { id: 'y', disponivel: false } } }), /## Perguntas e direções/);
});
test('Onda 1 real · SKILL.md de plugin idêntico ao exato do catálogo compõe UMA vez (a corrida C1 mostrou o corpo duplicado)', async (t) => {
    const homeAnterior = process.env.HOME;
    const homeTemporario = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-home-dedup-'));
    process.env.HOME = homeTemporario;
    t.after(() => { if (homeAnterior === undefined)
        delete process.env.HOME;
    else
        process.env.HOME = homeAnterior; fs.rmSync(homeTemporario, { recursive: true, force: true }); });
    const dirHome = fs.mkdtempSync(path.join(os.homedir(), '.koema-estudio-dedup-'));
    t.after(() => fs.rmSync(dirHome, { recursive: true, force: true }));
    const conteudo = '---\nname: plugin-unica\n---\nRegras que não podem repetir.\n';
    const caminho = path.join(dirHome, 'SKILL.md');
    fs.writeFileSync(caminho, conteudo);
    const f = fixture(t, { skills: () => ({ id: 'skill-design-principal', nome: 'skill-design-principal',
        conteudo: 'CORPO PRINCIPAL', compostas: [{ nome: 'plugin-unica', conteudo, caminho }] }) });
    const { id } = f.api.criarProjeto({ nome: 'Dedupe' });
    const p = await f.api.prompt(id);
    assert.ok(p.includes('CORPO PRINCIPAL'));
    const vezes = [...p.matchAll(/Regras que não podem repetir\./g)].length;
    assert.equal(vezes, 1, `o corpo do plugin entrou ${vezes}× no prompt`);
});
test('Onda 1 real · OD003/OD021: projeto criado no modo legado compõe slim ou classic de verdade', async (t) => {
    const f = fixture(t);
    const slim = f.api.criarProjeto({ nome: 'Legado slim', legado: 'slim' });
    const classic = f.api.criarProjeto({ nome: 'Legado classic', legado: 'classic' });
    const pSlim = await f.api.prompt(slim.id), pClassic = await f.api.prompt(classic.id);
    for (const p of [pSlim, pClassic]) {
        assert.match(p, /## Núcleo legado/); // o ramo OD Next sumiu: semente+checklist, autocrítica, question-form/direções do legado
        assert.match(p, /Semente, layouts e checklist[\s\S]*Checklist P0/);
        assert.match(p, /## Autocrítica[\s\S]*filosofia, hierarquia, execução, especificidade e contenção/);
        assert.match(p, /## Question form e direções/);
        assert.ok(!p.includes('## Orquestração'));
    }
    assert.match(pSlim, /Perfil legado slim/);
    assert.match(pClassic, /Perfil legado classic/);
    // sem o campo, o projeto continua OD Next (nada mudou para os anteriores)
    const padrao = f.api.criarProjeto({ nome: 'Padrão' });
    assert.match(await f.api.prompt(padrao.id), /## Orquestração/);
    // valor inválido é recusado na criação
    assert.throws(() => f.api.criarProjeto({ nome: ' TORTO ', legado: 'grotesco' }), /composição inválido/);
});
test('Onda 1 real · OD019: o perfil de handheld grava as molduras em .od-frames/, e o alvo aceita esse caminho', async (t) => {
    // tipo marketing: projeto sem molduras preparadas, para provar a gravação nova em .od-frames/ (protótipo já nasce com elas)
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Moldura', kind: 'marketing' });
    const confere = args => f.api.confere({ ferramenta: 'escrever_arquivo', argumentos: args }, { sessao });
    const aprovado = confere({ caminho: '.od-frames/iphone.html', conteudo: '<div class="phone"></div>', shaAnterior: null });
    f.api.chamar(aprovado);
    assert.ok(fs.existsSync(path.join(f.dir, 'estudio', 'projetos', id, '.od-frames', 'iphone.html')));
    // Auditoria hostil: a listagem que o modelo e a tela veem precisa mostrar a moldura gravada (antes, todo nome com ponto sumia).
    assert.ok(f.api.obter(id).arquivos.includes(path.join('.od-frames', 'iphone.html')), JSON.stringify(f.api.obter(id).arquivos));
    // ponto fora da moldura segue recusado; só o segmento ".od-frames" passa
    for (const caminho of ['.escondido/x.html', 'pasta/.oculto.html'])
        assert.throws(() => confere({ caminho, conteudo: '', shaAnterior: null }), /inválido/);
    // Revisão Koema #4: a exceção `.od-frames` não abre a trava de caminho — os negativos abaixo continuam recusados.
    for (const caminho of ['.od-frames/../x', '.outro/x', '.od-frames'])
        assert.throws(() => confere({ caminho, conteudo: '', shaAnterior: null }), /inválido|não atendido/, caminho);
});
test('guardas do projeto, ferramentas de leitura/escrita e rotas do Estúdio', async (t) => {
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Guardas' });
    process.platform === 'win32' || assert.equal(fs.statSync(path.join(f.dir, 'estudio')).mode & 0o777, 0o700);
    const confere = args => f.api.confere({ ferramenta: 'escrever_arquivo', argumentos: args }, { sessao });
    for (const caminho of ['../fora.html', '/tmp/fora.html', '.env', 'pasta/../fora.html', 'x.png'])
        assert.throws(() => confere({ caminho, conteudo: '', shaAnterior: null }));
    const aprovado = confere({ caminho: 'index.html', conteudo: '<h1>oi</h1>', shaAnterior: null });
    f.api.chamar(aprovado);
    assert.equal(fs.readFileSync(path.join(f.dir, 'estudio', 'projetos', id, 'index.html'), 'utf8'), '<h1>oi</h1>');
    assert.ok(f.api.tools.estudio_listar);
    assert.ok(f.api.tools.estudio_ler_arquivo);
    const rotas = [];
    registrarEstudio({ escrita: p => rotas.push(`POST ${p}`), leitura: p => rotas.push(`GET ${p}`) }, f.api);
    assert.deepEqual(rotas, ['POST /api/k/estudio/projeto', 'POST /api/k/estudio/enviar', 'GET /api/k/estudio/projeto', 'GET /api/k/estudio/prompt', 'GET /api/k/estudio/criticas', 'POST /api/k/estudio/critica/interromper', 'GET /api/k/estudio/projetos',
        'GET /api/k/estudio/templates', 'POST /api/k/estudio/templates/save', 'POST /api/k/estudio/templates/delete',
        'GET /api/k/estudio/memoria/config', 'POST /api/k/estudio/memoria/config']);
});
// ── Onda 1 real · rodada 3 (itens A e B): produção que entrega casca e pergunta que morre em prosa.
test('Onda 1 r3 A · esqueletoHtml: só marca casca quando não sobrou conteúdo humano', () => {
    assert.equal(esqueletoHtml('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Grão de Ensaio</title></head><body></body></html>'), true, 'o index.html de 118 bytes da C1 é casca');
  assert.equal(esqueletoHtml('<!doctype html><html><head><style>/* tokens centrais */'), true, 'HTML truncado dentro do style não é entrega');
    assert.equal(esqueletoHtml('<body><main></main></body>'), true);
    assert.equal(esqueletoHtml('<body><script>const x = "texto visível?"</script></body>'), true, 'script não é conteúdo da página');
    assert.equal(esqueletoHtml('<body><p>Café coado da fazenda experimental.</p></body>'), false);
    assert.equal(esqueletoHtml('<body><img src="menu.jpg" alt="Menu do dia"></body>'), false, 'imagem sem texto ainda é entrega');
    assert.equal(esqueletoHtml('<body><svg role="img"><title>Logo</title></svg></body>'), false);
});
test('Onda 1 r3 A · produção com index.html só no esqueleto retoma UMA vez e depois devolve erro visível; conteúdo fecha limpo', async (t) => {
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Casca', kind: 'marketing' });
    const gravar = (caminho, conteudo) => f.api.chamar(f.api.confere({ ferramenta: 'escrever_arquivo', argumentos: { caminho, conteudo, shaAnterior: null } }, { sessao }));
    await f.api.enviar({ projeto: id, texto: 'Landing da cafeteria.' }); // turno 1 (plano)
    const ouve = () => f.listeners.get(sessao)({ evento: { type: 'turn.end', turn: f.sessions.get(sessao).filter(e => e.type === 'turn.start').length, payload: { reason: 'completed' } } });
    // turno 1 termina com marcador → continuação automática para produção (comportamento anterior, intacto)
    const key = /<od-production-ready key="([a-f0-9]{16})" \/>/.exec(f.sent[0].options.clientSystemPrompt)[1];
    f.resposta(sessao, 1, `Plano.\n<od-production-ready key="${key}" />`);
    f.sessions.get(sessao).push({ type: 'turn.end', turn: 1, payload: { reason: 'completed' } });
    f.listeners.get(sessao)({ evento: { type: 'turn.end', turn: 1, payload: { reason: 'completed' } } });
    assert.ok(await esperaAte(() => f.sent.length === 2), 'continuação automática deve enviar o segundo turno');
    assert.equal(f.sent.length, 2);
    assert.match(f.sent[1].prompt, /FASE PRODUÇÃO/);
    // turno 2 (produção) fecha com o esqueleto da C1: NÃO pode encerrar como concluído → retoma o turno
    gravar('index.html', '<!doctype html><html lang="pt-BR"><head><title>Grão de Ensaio</title></head><body></body></html>');
    f.listeners.get(sessao)({ evento: { type: 'turn.end', turn: 2, payload: { reason: 'completed' } } });
    assert.ok(await esperaAte(() => f.sent.length === 3), 'retomada de produção deve enviar o segundo pedido');
    assert.equal(f.sent.length, 3, 'a produção com casca retoma o turno em vez de fechar');
    assert.match(f.sent[2].texto, /Retome a production|Retome a produção/);
    assert.doesNotMatch(f.sent[2].texto, /FASE|fase/);
    assert.match((await f.api.prompt(id)).toString().length ? f.sent[2].prompt : '', /FASE PRODUÇÃO/);
    // mesmo turno de novo: não retoma duas vezes
    f.listeners.get(sessao)({ evento: { type: 'turn.end', turn: 2, payload: { reason: 'completed' } } });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(f.sent.length, 3);
    // turno 3 continua casca: agora o erro é VISÍVEL na tela (estado do projeto), sem retomar outra vez
    f.listeners.get(sessao)({ evento: { type: 'turn.end', turn: 3, payload: { reason: 'completed' } } });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(f.sent.length, 3, 'retoma só uma vez por pedido');
    assert.match(f.api.obter(id).erro ?? '', /Entrega incompleta.*esqueleto|esqueleto da página/);
    // projeto com conteúdo de verdade: a produção fecha sem retomar nem erro
    const g = fixture(t);
    const { id: id2, sessao: s2 } = g.api.criarProjeto({ nome: 'Inteira', kind: 'marketing' });
    await g.api.enviar({ projeto: id2, texto: 'Landing.' });
    const key2 = /<od-production-ready key="([a-f0-9]{16})" \/>/.exec(g.sent[0].options.clientSystemPrompt)[1];
    g.resposta(s2, 1, `Plano.\n<od-production-ready key="${key2}" />`);
    g.listeners.get(s2)({ evento: { type: 'turn.end', turn: 1, payload: { reason: 'completed' } } });
    await new Promise(r => setTimeout(r, 20));
    g.api.chamar(g.api.confere({ ferramenta: 'escrever_arquivo', argumentos: { caminho: 'index.html', conteudo: '<body><h1>Menu do dia</h1><p>Coado da fazenda experimental.</p></body>', shaAnterior: null } }, { sessao: s2 }));
    g.listeners.get(s2)({ evento: { type: 'turn.end', turn: 2, payload: { reason: 'completed' } } });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(g.sent.length, 2, 'conteúdo de verdade não retoma');
    assert.equal(g.api.obter(id2).erro, null);
});
test('Onda 1 r3 B · estudio_perguntar grava formulário validado; obtener traz; perguntas inválidas são recusadas', async (t) => {
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Formulário' });
    const roda = f.api.tools.estudio_perguntar.roda;
    const r = roda({ titulo: 'Briefing', perguntas: [{ id: 'Canal?', label: 'Qual canal?', type: 'radio', required: true, options: ['Post', 'Landing'] }, { label: 'Tom da casa' }] }, { sessao });
    assert.deepEqual(r, { perguntas: 2 });
    const est = f.api.obter(id);
    assert.equal(est.perguntas.length, 1);
    assert.equal(est.perguntas[0].questions[0].id, 'canal');
    assert.equal(est.perguntas[0].questions[0].required, true);
    assert.equal(est.perguntas[0].questions[1].id, 'tom-da-casa');
    assert.equal(est.perguntas[0].questions[1].type, 'text');
    // dupla codificação (defeito já visto nos argumentos de produção) também decodifica
    roda({ perguntas: JSON.stringify([{ id: 'x', label: 'X?' }]) }, { sessao });
    assert.equal(f.api.obter(id).perguntas[0].questions[0].id, 'x');
    // sem pergunta, fora da sessão ou lista vazia → recusa
    assert.throws(() => roda({}, { sessao }), /pelo menos uma pergunta/);
    assert.throws(() => roda({ perguntas: [] }, { sessao }), /pelo menos uma pergunta/);
    assert.throws(() => roda({ perguntas: [{ id: 'x' }] }, { sessao: 'outra' }), /projeto do Estúdio/);
    // teto de 5
    assert.equal(normalizarFormularioPerguntar({ perguntas: Array.from({ length: 9 }, (_, i) => ({ id: `q${i}` })) }).length, 5);
});
test('Onda 1 r3 B · pergunta material em prosa volta UMA vez pedindo o formulário clicável (nudge do arnês)', async (t) => {
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Prosa' });
    await f.api.enviar({ projeto: id, texto: 'preciso de alguma coisa pra divulgar minha cafeteria' }); // turno 1
    const ouve = fim => f.listeners.get(sessao)({ evento: { type: 'turn.end', turn: fim.turn, payload: { reason: 'completed' } } });
    const fim1 = { turn: 1 };
    f.sessions.get(sessao).push({ type: 'message.end', turn: 1, payload: { text: 'Posso fazer landing, post ou deck. Qual canal e em que tamanho você quer?' } });
    f.sessions.get(sessao).push({ type: 'turn.end', turn: 1, payload: { reason: 'completed' } });
    ouve(fim1);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(f.sent.length, 2, 'a pergunta em prosa gera um reenvio curto');
    assert.match(f.sent[1].texto, /estudio_perguntar|question-form/);
    assert.match(f.sent[1].origem.id, /pede_formulario/);
    ouve({ turn: 1 });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(f.sent.length, 2, 'o nudge acontece uma vez por projeto');
    // modelo responde com estudio_perguntar em outro turno: nenhum nudge novo, formulário na tela
    f.api.tools.estudio_perguntar.roda({ perguntas: [{ id: 'canal', label: 'Qual canal?' }] }, { sessao });
    assert.equal(f.api.obter(id).perguntas[0].questions[0].id, 'canal');
    // e com <question-form> em bloco direto: parser acha sem nudge
    const g = fixture(t);
    const { id: gid, sessao: gs } = g.api.criarProjeto({ nome: 'Tag' });
    await g.api.enviar({ projeto: gid, texto: 'algo ambíguo' });
    g.sessions.get(gs).push({ type: 'message.end', turn: 1, payload: { text: '{"questions":[{"id":"x","label":"X?"}]}' && '<question-form id="brief" title="B">{"lang":"pt-BR","questions":[{"id":"x","label":"X?"}]}</question-form>' } });
    g.listeners.get(gs)({ evento: { type: 'turn.end', turn: 1, payload: { reason: 'completed' } } });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(g.sent.length, 1, 'quem já emite o bloco não recebe nudge');
    assert.equal(g.api.obter(gid).perguntas[0].id, 'brief');
});
// ── Onda 1b · a entrada da tela lista projetos com os tipos do motor; a prévia lê arquivo por rota crua com as guardas de alvo.
test('Onda 1b · listarProjetos traz projetos (sem sessão) e os tipos com nome em português', async (t) => {
    const f = fixture(t);
    f.api.criarProjeto({ nome: 'Um', kind: 'ppt' });
    f.api.criarProjeto({ nome: 'Dois', kind: 'prototype' });
    const r = f.api.listarProjetos();
    assert.deepEqual(r.projetos.map((p) => p.nome).sort(), ['Dois', 'Um']);
    assert.ok(r.projetos.every((p) => p.sessao === undefined && p.id && p.fase));
    const tipos = Object.fromEntries(r.tipos.map((x) => [x.id, x.nome]));
    for (const kind of ['prototype', 'ppt', 'marketing', 'hyperframes', 'discovery', 'document', 'image', 'video', 'audio', 'live-artifact', 'motion', 'web-clone', 'webgl'])
        assert.ok(tipos[kind]?.length > 0, kind);
    assert.equal(tipos.prototype, 'Protótipo de interface');
});
test('Onda 1b · GET estudio/arquivo serve o projeto com o CSP de prévia; caminho fora do projeto é recusado', async (t) => {
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Prévia' });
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
    assert.equal(servido.status, 200);
    assert.equal(servido.corpo, '<h1>oi</h1>');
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
// Onda 1 real · item 10: ferramentas do próprio Estúdio que só listam/perguntam não contaminam; ler arquivo continua externo (upload/web-clone).
test('Onda 1 real item 10 · registro honra interno: listar/perguntar da casa, ler_arquivo externo', async (t) => {
    const { criarRegistro } = await import('../servidor/harness/ferramentas.mjs');
    const f = fixture(t), r = criarRegistro(f.api.tools);
    assert.equal(r.estudio_listar.externo, false);
    assert.equal(r.estudio_perguntar.externo, false);
    assert.equal(r.estudio_ler_arquivo.externo, true, 'conteúdo de arquivo pode ter vindo de fora');
    assert.equal(criarRegistro({ x: { roda: () => 1 } }).x.externo, true, 'sem a marca, leitura nova segue externa');
});
// Onda 1 real · C1b: o contrato literal leva o tokens.css do DS sem alteração (variáveis próprias), antes do mapa da casa.
test('Onda 1 real C1b · OD026/027 contrato literal traz o tokens.css do arquivo do DS', async (t) => {
    const arquivo = ':root{--raio-casa: 10px;--fonte-casa: Georgia, serif;}';
    const f = fixture(t, { sistemas: { pegar: () => ({ disponivel: true, cor: { acento: '#112233' }, fonte: 'Georgia', nome: 'Marca', tokensCssArquivo: arquivo }) } });
    const { id } = f.api.criarProjeto({ nome: 'DS literal', sistema: 'marca' });
    const p = await f.api.prompt(id, 'producao');
    const contrato = p.slice(p.indexOf('Contrato literal do sistema de design'));
    assert.ok(contrato.includes(arquivo), 'tokens.css do DS sem alteração');
    assert.ok(contrato.indexOf(arquivo) < contrato.indexOf('--acento: #112233'), 'arquivo antes do mapa da casa');
    const { carregar } = await import('../servidor/design/sistemas.mjs');
    const s = carregar({ id: 'x', tokens_css: 't.css', fonte_var: '--fonte-casa', raio_var: '--raio-casa', cor: Object.fromEntries(['texto', 'texto_suave', 'acento', 'acento_forte', 'positivo', 'negativo', 'alerta', 'fundo', 'superficie', 'superficie_alt', 'linha', 'sobre_acento', 'serie1', 'serie2', 'serie3', 'serie4', 'serie5', 'serie6'].map(k => [k, '#111111'])) }, { ler: () => arquivo });
    if (s.disponivel)
        assert.equal(s.tokensCssArquivo, arquivo);
    else
        assert.fail(s.motivo);
});
// OD006: escrita só pode começar após a continuação válida do plano.
test('OD006 · escrita no plano é recusada e não promove a fase', async (t) => {
    const antes = process.env.KOEMA_ESTUDIO_CRITICA;
    process.env.KOEMA_ESTUDIO_CRITICA = '1';
    t.after(() => {
        if (antes === undefined)
            delete process.env.KOEMA_ESTUDIO_CRITICA;
        else
            process.env.KOEMA_ESTUDIO_CRITICA = antes;
    });
    const f = fixture(t, { skills: () => ({ conteudo: 'SKILL DA CASA' }), sistemas: { pegar: () => ({ disponivel: true, cor: { acento: '#112233' }, fonte: 'Georgia', nome: 'Marca' }) } });
    const { id, sessao } = f.api.criarProjeto({ nome: 'Direto', kind: 'marketing', sistema: 'marca' });
    await f.api.enviar({ projeto: id, texto: 'landing, pode produzir direto' });
    assert.match(f.api.sistemaDaSessao(sessao), /FASE PLANO/);
    assert.throws(() => f.api.confere({ ferramenta: 'escrever_arquivo', argumentos: {
        caminho: 'index.html', conteudo: '<h1>Projeto sintético</h1>', shaAnterior: null,
    } }, { sessao }), /A produção não está autorizada durante o turno de planejamento/);
    assert.equal(f.api.obter(id).fase, 'plano');
    assert.match(f.api.sistemaDaSessao(sessao), /FASE PLANO/);
    assert.equal(f.api.obter(id).arquivos.length, 0);
});
test('auditoria hostil · perfil novo resolve quadro no caminho Koema sem acessar a casa real', async () => {
    const os = await import('node:os');
    const { caminhosKoema } = await import('../servidor/caminhos_koema.mjs');
    const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'quadro-vazio-'));
    try {
        const caminho = caminhosKoema({ casa, existe: () => false });
        assert.equal(caminho.quadro, path.join(casa, '.koema', 'estado', 'quadro.json'));
        assert.equal(fs.existsSync(caminho.quadro), false);
    }
    finally {
        fs.rmSync(casa, { recursive: true, force: true });
    }
});
test('auditoria hostil · perfil sem quadro.json: lerQuadroReal devolve quadro vazio', async () => {
    const { lerQuadroReal } = await import('../servidor/harness/ferramentas.mjs');
    const anterior = process.env.KOEMA_QUADRO;
    process.env.KOEMA_QUADRO = path.join(os.tmpdir(), `quadro-ausente-${process.pid}-${Date.now()}.json`);
    try {
        assert.deepEqual(lerQuadroReal(), { pendencias: [] });
    }
    finally {
        if (anterior == null)
            delete process.env.KOEMA_QUADRO;
        else
            process.env.KOEMA_QUADRO = anterior;
    }
});
test('r9 · recusa de validação do Estúdio é Recusa do harness (volta ao modelo, não derruba o turno)', async (t) => {
    const { Recusa } = await import('../servidor/onda2/comum.mjs');
    const f = fixture(t);
    const { sessao } = f.api.criarProjeto({ nome: 'Recusa' });
    assert.throws(() => f.api.confere({ ferramenta: 'escrever_arquivo', argumentos: { caminho: 'a.html', conteudo: 'x' } }, { sessao }), e => e instanceof Recusa && /shaAnterior/.test(e.message));
    assert.throws(() => f.api.confere({ ferramenta: 'escrever_arquivo', argumentos: { caminho: '../fora.html', conteudo: 'x', shaAnterior: null } }, { sessao }), e => e instanceof Recusa);
});
test('hesc2 · shaAnterior vazio é recusado em arquivo novo e existente; null declara arquivo novo', async (t) => {
    const { Recusa } = await import('../servidor/onda2/comum.mjs');
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'SHA sintético' });
    const args = (caminho, shaAnterior) => ({
        ferramenta: 'escrever_arquivo',
        argumentos: { caminho, conteudo: '<p>sintético</p>', shaAnterior },
    });
    assert.doesNotThrow(() => f.api.confere(args('novo.html', null), { sessao }));
    assert.throws(() => f.api.confere(args('novo.html', ''), { sessao }),
        e => e instanceof Recusa && /shaAnterior/.test(e.message));
    f.api.chamar(f.api.confere(args('existente.html', null), { sessao }));
    assert.throws(() => f.api.confere(args('existente.html', ''), { sessao }),
        e => e instanceof Recusa && /shaAnterior/.test(e.message));
    assert.ok(f.api.obter(id).arquivos.includes('existente.html'));
});
test('r10 · OD019: projeto de protótipo nasce com as molduras em .od-frames/ (como o OD faz), sem contar como peça', async (t) => {
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'App', kind: 'prototype' });
    const arqs = f.api.obter(id).arquivos;
    for (const n of ['iphone.html', 'android.html', 'neutral.html', 'layout.css'])
        assert.ok(arqs.includes(path.join('.od-frames', n)), JSON.stringify(arqs));
    // moldura preparada não transforma peça nova em edição direta: o 1º pedido curto continua no PLANO
    await f.api.enviar({ projeto: id, texto: 'app de pedidos da cafeteria' });
    assert.match(f.api.sistemaDaSessao(sessao), /FASE PLANO/);
    // OD006: o system do plano não anuncia ferramentas de escrita.
    assert.doesNotMatch(f.api.sistemaDaSessao(sessao), /mcp_chamar|escrever_arquivo|editar_trecho/);
    // r11: a moldura inteira (8,7k) cabe numa leitura só — 2500 por página fazia a C7 real estourar o teto de passos
    const lida = f.api.tools.estudio_ler_arquivo.roda({ caminho: '.od-frames/iphone.html' }, { sessao });
    assert.equal(lida.texto.length, lida.total);
    assert.match(lida.texto, /phone-content/);
    // outros tipos não ganham moldura
    const marketing = f.api.criarProjeto({ nome: 'Post', kind: 'marketing' });
    assert.ok(!f.api.obter(marketing.id).arquivos.length);
});
test('r12 · escrever_arquivo aceita argumentos como texto JSON e o resultado manda não reler (ship-on-write)', async (t) => {
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Texto', kind: 'marketing' });
    const aprovado = f.api.confere({ ferramenta: 'escrever_arquivo', argumentos: JSON.stringify({ caminho: 'index.html', conteudo: '<h1>Grão</h1>', shaAnterior: null }) }, { sessao });
    assert.equal(aprovado.argumentos.caminho, 'index.html');
    const r = JSON.parse(f.api.chamar(aprovado).texto);
    assert.equal(r.gravado, true);
    assert.match(r.aviso, /não releia/);
    assert.ok(f.api.obter(id).arquivos.includes('index.html'));
    assert.throws(() => f.api.confere({ ferramenta: 'escrever_arquivo', argumentos: '{quebrado' }, { sessao }), /envie um objeto/);
});
test('r13 · editar_trecho troca um trecho exato e único (edição pontual que faltava ao Estúdio)', async (t) => {
    const f = fixture(t);
    const { id, sessao } = f.api.criarProjeto({ nome: 'Trecho', kind: 'marketing' });
    const confere = (ferramenta, argumentos) => f.api.confere({ ferramenta, argumentos }, { sessao });
    f.api.chamar(confere('escrever_arquivo', { caminho: 'index.html', conteudo: '<h1>dois dias,Queueiro</h1><p>a</p><p>a</p>', shaAnterior: null }));
    f.api.chamar(confere('editar_trecho', { caminho: 'index.html', de: 'dois dias,Queueiro', para: 'dois dias, Queijo' }));
    assert.equal(fs.readFileSync(path.join(f.dir, 'estudio', 'projetos', id, 'index.html'), 'utf8'), '<h1>dois dias, Queijo</h1><p>a</p><p>a</p>');
    assert.throws(() => confere('editar_trecho', { caminho: 'index.html', de: '<p>a</p>', para: 'x' }), /2 vezes/);
    assert.throws(() => confere('editar_trecho', { caminho: 'index.html', de: 'inexistente', para: 'x' }), /não está/);
    assert.throws(() => confere('editar_trecho', { caminho: 'novo.html', de: 'a', para: 'b' }), /não existe/);
    assert.ok(f.api.catalogoMcp(sessao).ferramentas.some(x => x.nome === 'editar_trecho'));
});
