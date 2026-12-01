// Renderiza os componentes de produção; não replica a lógica da tela.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
test('Agentes vivos: componentes de produção', async (t) => {
const pasta = await mkdtemp(path.join(tmpdir(), 'agentes-vivos-'));
after(() => rm(pasta, { recursive: true, force: true }));
const compilado = await build({ stdin: { contents: `
    import React from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import Agentes from './src/v2/Agentes';
    import Sala from './src/v2/Sala';
    import Avatar from './src/v2/agentes/Avatar';
    import { Bolha } from './src/v2/agentes/ConversaAgente';
    import { Subagentes } from './src/v2/agentes/Progresso';
    import { VivoCtx } from './src/v2/api';
    export * from './src/v2/agentes/modelo';
    export * from './src/v2/agentes/leitura';
    export const render = (agentes) => renderToStaticMarkup(React.createElement(VivoCtx.Provider, {value:{agentes,carregou:true,recarrega(){}}}, React.createElement(Agentes)));
    export const sala = () => renderToStaticMarkup(React.createElement(Sala));
    export const avatar = (estado, id='teste') => renderToStaticMarkup(React.createElement(Avatar,{id,nome:'Teste',estado}));
    export const bolha = (texto) => renderToStaticMarkup(React.createElement(Bolha,{nome:'Você',dono:true},texto));
    export const subs = (agentes) => renderToStaticMarkup(React.createElement(Subagentes,{agentes}));
`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, jsx: 'automatic', platform: 'node', format: 'esm', write: false, loader: { '.css': 'empty', '.webp': 'dataurl', '.png': 'dataurl' }, plugins: [{name:'rotas-de-ensaio', setup(b) { b.onLoad({filter:/useLeituraViva\.ts$/}, () => ({contents: 'export const useLeituraViva = (rota) => ({dado:globalThis.__rotas?.[rota] ?? null, erro:null, denovo(){}});',loader:'js'})); }}], external: ['node:*'], banner: {js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"} });
const arquivo = path.join(pasta, 'componentes.mjs');
await writeFile(arquivo, compilado.outputFiles[0].text);
globalThis.document = { querySelector: () => null, addEventListener() {}, hidden: false };
globalThis.window = { location: { hash: '#/agentes' }, addEventListener() {}, matchMedia: () => ({ matches: false }), devicePixelRatio: 1, localStorage: {getItem: () => null} };
const m = await import(pathToFileURL(arquivo));
const vazio = {tmux:null,sessoes:[],claude:[],antigas:0};
const agora = Date.now();
const terminal = {nome:'codex',pasta:'/projeto',comando:'codex',criada:agora-10000,atividade:agora,tela:['● Vou revisar a tela.'],precisa:null};

await t.test('sem tmux: lista vazia, mensagem literal e nenhum erro de sessão', () => {
    for (const tmux of [null, []]) {
        const html = m.render({...vazio,tmux});
        assert.match(html, /Nenhum terminal de agente aberto agora/);
        assert.doesNotMatch(html, /Sem dados das sessões|A leitura dos terminais não respondeu|role="alert"/);
        assert.equal(m.pessoas({...vazio,tmux},agora).length, 0);
    }
});
await t.test('tmux ausente preserva histórico e conversas recentes', () => {
    const d = {...vazio,sessoes:[{id:'s',origem:'Codex',estado:'waiting',pasta:'/p',fazendo:'Aguardo você',atualizado:agora}],claude:[{id:'c',projeto:'Projeto',passo:'Última resposta',atualizado:agora,tipo:'resposta'}]};
    assert.equal(m.pessoas(d,agora).length,2);
    assert.match(m.render(d),/Aguardo você/);
    assert.match(m.render(d),/Última resposta/);
});
await t.test('estado de terminal: espera tem prioridade; atividade expira em 90 s', () => {
    assert.equal(m.estadoTerminal(terminal,agora),'trabalhando');
    assert.equal(m.estadoTerminal({...terminal,precisa:'Enter'},agora),'esperando');
    assert.equal(m.estadoTerminal(terminal,agora+90000),'parado');
});
await t.test('identidade é determinística e distribui formas e cores por id', () => {
    assert.deepEqual(m.identidade('Koema'),m.identidade('Koema'));
    const ids = Array.from({length:100},(_,i)=>m.identidade(`agente-${i}`));
    assert.equal(new Set(ids.map((x)=>x.cor)).size,5);
    assert.equal(new Set(ids.map((x)=>x.forma)).size,5);
});
await t.test('última fala não confunde ferramenta com narração e não inventa fala', () => {
    assert.equal(m.ultimaFala(['● Primeiro','• Última','• Read arquivo.ts']),'Última');
    assert.equal(m.ultimaFala(['● Read arquivo.ts','prompt >']),'');
});
await t.test('mascote mostra indicadores visuais por estado', () => {
    // Onda 16 G: AvatarVivo usa classe av-{estado} no wrapper + canvas WebGL; overlays são renderizados só no browser.
    const trab = m.avatar('trabalhando');
    assert.ok(/av-trabalhando/.test(trab), 'trabalhando deve ter classe de estado');
    assert.ok(/av-canvas/.test(trab), 'deve ter canvas WebGL');
    const parado = m.avatar('parado');
    assert.ok(/av-parado/.test(parado), 'parado deve ter classe de estado');
    assert.doesNotMatch(parado, /av-trabalhando|av-esperando|av-pensando/);
    const esp = m.avatar('esperando');
    assert.ok(/av-esperando/.test(esp), 'esperando deve ter classe de estado');
    assert.match(esp, /esperando você/);
});
await t.test('bolha do dono e conteúdo externo são texto escapado', () => {
    const html = m.bolha('<script>alert(1)</script>');
    assert.match(html,/av-dono/);
    assert.match(html,/&lt;script&gt;/);
    assert.doesNotMatch(html,/<script>/);
});
await t.test('sessão mantém terminal dobrado e comando para responder', () => {
    const html = m.render({...vazio,tmux:[{...terminal,precisa:'Enter'}]});
    assert.match(html,/Copiar comando para responder/);
    assert.match(html,/tmux attach -t codex/);
    assert.match(html,/Ver terminal/);
    assert.match(html,/Vou revisar a tela/);
});
await t.test('subagentes: estado parado não vira conclusão; não cria subagentes de outras origens', () => {
    const base={nome:'Revisor',origem:'subagente',em_que:'Revisar CSS',atualizado:null,de_quem:'Koema'};
    const html=m.subs([{...base,id:'a',estado:'trabalhando'},{...base,id:'b',estado:'parado'},{...base,id:'c',origem:'sessao',estado:'trabalhando'}]);
    assert.match(html,/1 de 2 trabalhando/);
    assert.doesNotMatch(html,/concluíd/);
    assert.equal(m.subs([]),'');
});
await t.test('abas preservadas com associação entre tab e painel', () => {
    const html=m.render(vazio);
    for (const nome of ['Sessões','Sala','Tarefas']) assert.ok(html.includes(nome));
    assert.match(html,/role="tabpanel"/);
    assert.match(html,/aria-controls="agentes-painel"/);
});
await t.test('Sala usa presenças reais prefixadas, bolhas e gestão preservada', () => {
    globalThis.__rotas = {
        'sala/visao': {trabalhando:[{id:'sub:sessao1:no1',nome:'Revisor',origem:'subagente',estado:'trabalhando',em_que:'Revisar a tela',atualizado:agora,de_quem:'Koema'}],parados:[],esperando:[]},
        'sala/colegas': {colegas:[{id:'revisor',nome:'Revisor',papel:'Revisão',origem:'subagente',motor:'local:teste'}]},
        'sala/bots': {silencio:{ligado:false},tetos:{por_hora:3,por_hora_total:6,intervalo_min:60},turnos_na_hora:0,bots:[]},
        'sala/falas?limite=60': {falas:[{id:'fala1',de:'revisor',tipo:'fala',em:agora,texto:'Texto do revisor'}]},
        'h/tarefas': {tarefas:[]},
    };
    const html=m.sala();
    assert.match(html,/Revisor: trabalhando/);
    assert.match(html,/1 de 1 trabalhando/);
    assert.match(html,/Texto do revisor/);
    for (const controle of ['Silêncio geral','Criar colega','Trio pronto','Configurar gatilho','Remover']) assert.ok(html.includes(controle),controle);
});
await t.test('progresso renderiza etapas do contrato e muda com a próxima leitura', () => {
    const tarefa={sessao:'t1',objetivo:'Revisar layout',estado:'andando',etapas_feitas:1,etapas_total:3,etapa:{texto:'Conferir contraste'},bloqueio:null};
    globalThis.__rotas = {'h/tarefas':{tarefas:[tarefa]}};
    let html=m.render(vazio);
    assert.match(html,/<progress[^>]*value="1"[^>]*max="3"/);
    assert.match(html,/0 de 1 concluídas/);
    globalThis.__rotas['h/tarefas'].tarefas=[{...tarefa,estado:'concluida',etapas_feitas:3}];
    html=m.render(vazio);
    assert.match(html,/<progress[^>]*value="3"[^>]*max="3"/);
    assert.match(html,/1 de 1 concluídas/);
    assert.match(html,/role="status"/);
    globalThis.__rotas = {};
});
await t.test('leitura travada expira, aborta e permite uma nova leitura', async () => {
    let sinal;
    await assert.rejects(m.leituraComPrazo((s) => {sinal=s;return new Promise(()=>{});},5),/demorou demais/);
    assert.equal(sinal.aborted,true);
    assert.equal(await m.leituraComPrazo(async()=>42,100),42);
});
await t.test('desmontagem cancela a leitura e falha de rede não fica escondida', async () => {
    const c=new AbortController();
    const lendo=m.leituraComPrazo(()=>new Promise(()=>{}),1000,c.signal);
    c.abort();
    await assert.rejects(lendo,/cancelada/);
    await assert.rejects(m.leituraComPrazo(async()=>{throw new Error('sem conexão');},100),/sem conexão/);
});
await t.test('movimento reduzido desliga animações e keyframes usam só transform/opacity', async () => {
    const css=await readFile('src/v2/agentes/agentes.css','utf8');
    assert.match(css,/@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css,/animation: none !important/);
    assert.doesNotMatch(css,/transition:\s*all/);
    for(const match of css.matchAll(/@keyframes[^\n]+/g)) {
        const props=[...match[0].matchAll(/([\w-]+)\s*:/g)].map((x)=>x[1]);
        assert.ok(props.every((p)=>['transform','opacity'].includes(p)));
    }
});

});
