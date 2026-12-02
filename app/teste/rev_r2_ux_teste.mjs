// Renderiza os componentes reais com respostas de leitura e estados iniciais controlados.
// Sem servidor, sem portas e sem alterar as ações de produção.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(path.join(tmpdir(), 'rev-r2-'));
after(() => rm(dir, {recursive:true, force:true}));
const bundle = await build({stdin:{contents:`
import React from 'react'; import {renderToStaticMarkup as render} from 'react-dom/server';
import Agentes from './src/v2/Agentes'; import Sala, {ColegasInicio} from './src/v2/Sala';
import Arquivos from './src/v2/Arquivos';
import {Skills} from './src/v2/Sistema'; import Progresso from './src/v2/agentes/Progresso';
import {Falha,Vazio} from './src/v2/kit'; import {VivoCtx} from './src/v2/api';
export const tela = (nome,props={}) => render(React.createElement(({ColegasInicio,Sala,Arquivos,Skills,Progresso,Falha,Vazio})[nome],props));
export const agentes = (agentes) => render(<VivoCtx.Provider value={{agentes,carregou:true,recarrega(){}}}><Agentes/></VivoCtx.Provider>);
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,jsx:'automatic',platform:'node',format:'esm',loader:{'.css':'empty','.webp':'dataurl','.png':'dataurl'},external:['node:*'],banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);"},plugins:[{name:'fontes-controladas',setup(b){
b.onLoad({filter:/useLeituraViva\.ts$/},()=>({contents:`export const useLeituraViva=(rota)=>({dado:null,erro:null,denovo(){},...globalThis.__rotas?.[rota]});`,loader:'js'}));
b.onLoad({filter:/v2[\\/]api\.ts$/},async({path:p})=>{let s=await readFile(p,'utf8');const i=s.indexOf('export function useRota<');const f=s.indexOf('\n/**',i);s=s.slice(0,i)+`export function useRota(rota) {return {dado:null,erro:false,carregando:false,denovo(){},...globalThis.__rotas?.[rota]};}\n`+s.slice(f);return {contents:s,loader:'ts'};});
}}]});
const file=path.join(dir,'telas.mjs');await writeFile(file,bundle.outputFiles[0].text);
globalThis.window={matchMedia(){return {matches:false,addEventListener(){},removeEventListener(){}}},location:{hash:'#/agentes'},localStorage:{getItem(){return null}},addEventListener(){}};
globalThis.document={documentElement:{classList:{toggle(){}},dataset:{},style:{setProperty(){}}},querySelector(){return null}};
const m=await import(pathToFileURL(file));
const colega={id:'revisor',nome:'Revisor',papel:'Revisa as entregas',origem:'subagente',motor:'local:teste'};
const ok=(dado)=>({dado,erro:null});
const reset=()=>{globalThis.__rotas={};globalThis.__fone=[];window.location.hash='#/agentes';};
// onda 18e (P2-16): Fone.tsx era código morto (nenhum import) e saiu; os testes de Reuniões dele saíram junto (a tela viva é Reunioes.tsx, coberta em reunioes_onda16_r_teste.mjs e reunioes_18e_teste.mjs)
test('colega cadastrado em repouso aparece logo abaixo das abas (25/11: abas no topo) e sem movimento',()=>{
reset();__rotas['sala/colegas']=ok({colegas:[colega]});__rotas['sala/visao']=ok({trabalhando:[],parados:[],esperando:[]});
const html=m.agentes({tmux:[],sessoes:[],claude:[],antigas:0});
assert.ok(html.indexOf('role="tablist"')<html.indexOf('Revisor'));assert.match(html,/em repouso/);assert.match(html,/Revisa as entregas/);assert.match(html,/Bloqueio:.*nenhum informado/);assert.match(html,/Última atualização/);assert.match(html,/Adicionar colega/);assert.doesNotMatch(m.tela('ColegasInicio'),/av-pontos|av-anel/);
});
test('atividade e bloqueio derivam da fonte; falha de atualização remove movimento',()=>{
reset();__rotas['sala/colegas']=ok({colegas:[colega]});__rotas['sala/visao']=ok({trabalhando:[{...colega,estado:'trabalhando',em_que:'Revisar contraste',atualizado:Date.now()}],parados:[],esperando:[{quem:'revisor',porque:'Confirme a revisão'}]});
let h=m.tela('ColegasInicio');assert.match(h,/av-canvas/);assert.match(h,/Revisar contraste/);assert.match(h,/Confirme a revisão/);
__rotas['sala/visao'].erro='rede';h=m.tela('ColegasInicio');assert.match(h,/av-sem_registro/);assert.match(h,/Tentar novamente/);assert.match(h,/Trabalho atual indisponível/);
});
test('catálogo de colegas indisponível não afirma que não há colegas',()=>{reset();__rotas['sala/colegas']={erro:'rede'};const h=m.tela('ColegasInicio');assert.match(h,/role="alert"/);assert.match(h,/Tentar novamente/);assert.doesNotMatch(h,/Nenhum colega cadastrado/);});
test('sessão liga ao terminal por nome codificado e preserva detalhe e cópia secundária',()=>{
reset();const h=m.agentes({tmux:[{nome:'sessão #/1',tela:['● Revisando'],atividade:Date.now(),criada:Date.now(),precisa:'Enter'}],sessoes:[],claude:[]});
assert.match(h,/href="#\/terminal\/sess%C3%A3o%20%23%2F1"/);assert.match(h,/Abrir terminal desta sessão/);assert.match(h,/Ver terminal/);assert.match(h,/só para leitura/);
});
test('Adicionar colega abre gestão e formulário no endereço direto',()=>{reset();window.location.hash='#/agentes/sala/novo';__rotas['sala/bots']=ok({silencio:{ligado:false},tetos:{por_hora:3,por_hora_total:6,intervalo_min:60},turnos_na_hora:0,bots:[]});const h=m.tela('Sala');assert.match(h,/<details[^>]+id="sala-gestao"[^>]+open=""/);assert.match(h,/data-form-colega/);for(const c of ['Trio pronto','Silêncio','Salvar']) assert.ok(h.includes(c),c);});
test('Falha e Vazio são estados distintos com tentativa no erro',()=>{reset();assert.match(m.tela('Falha',{titulo:'Não consegui consultar'}),/role="alert".*Tentar novamente/s);assert.doesNotMatch(m.tela('Vazio',{titulo:'Nenhum registro'}),/role="alert"|Tentar novamente/);assert.match(m.tela('Vazio',{erro:true,titulo:'Falhou'}),/Tentar novamente/);});
test('Arquivos sem raízes oferece destino existente de configuração',()=>{reset();__rotas['arquivos/raizes']=ok({raizes:[]});const h=m.tela('Arquivos');assert.match(h,/Configurar pastas/);assert.match(h,/href="#\/config\/sistema"/);});
test('Habilidades indisponíveis não oferece busca nem resultado vazio',()=>{reset();__rotas['skills?limite=40&q=']=ok({sem_indice:'índice ausente'});const h=m.tela('Skills');assert.match(h,/Catálogo de habilidades indisponível/);assert.match(h,/Tentar novamente/);assert.doesNotMatch(h,/Buscar no catálogo de habilidades|Nada encontrado/);});
test('Progresso com falha não afirma zero concluídas nem nenhuma tarefa',()=>{reset();__rotas['h/tarefas']={erro:'rede'};const h=m.tela('Progresso');assert.match(h,/consulta indisponível/);assert.doesNotMatch(h,/Nenhuma tarefa acompanhada|0 de 0 concluídas/);});
test('repouso e espera sem animação; redução de movimento cobre atividade',async()=>{const css=await readFile('src/v2/agentes/agentes.css','utf8');assert.doesNotMatch(css,/animation: av-espera|animation: av-entrada/);assert.match(css,/@media \(prefers-reduced-motion: reduce\)/);assert.match(css,/\.av-pontos i \{ animation: none !important/);});
test('presença real sem cadastro aparece com atalho para a própria sessão',()=>{reset();__rotas['sala/colegas']=ok({colegas:[]});__rotas['sala/visao']=ok({trabalhando:[{id:'tmux:externa',nome:'Revisão ativa',origem:'sessao',sessao:'externa',estado:'trabalhando',em_que:'Lendo fontes',atualizado:Date.now()}],parados:[],esperando:[]});const h=m.tela('ColegasInicio');assert.match(h,/Revisão ativa/);assert.match(h,/Lendo fontes/);assert.match(h,/href="#\/terminal\/externa"/);assert.match(h,/av-canvas/);});
test('nomes ambíguos não atribuem atividade a colega cadastrado',()=>{reset();__rotas['sala/colegas']=ok({colegas:[colega,{...colega,id:'outro'}]});__rotas['sala/visao']=ok({trabalhando:[{id:'sub:s:no',nome:'Revisor',origem:'subagente',estado:'trabalhando',em_que:'Inspecionar'}],parados:[],esperando:[]});const h=m.tela('ColegasInicio');const cadastro=h.split('data-colega-inicio="revisor"')[1].split('</li>')[0];assert.match(cadastro,/em repouso/);assert.doesNotMatch(cadastro,/Inspecionar|av-pontos/);});
test('Terminal mantém seleção por endereço e trata falha da lista',async()=>{const s=await readFile('src/v2/Terminal.tsx','utf8');assert.match(s,/addEventListener\('hashchange', muda\)/);assert.match(s,/removeEventListener\('hashchange', muda\)/);assert.match(s,/cat\.erro \|\| lista\.erro/);assert.match(s,/sessao: s.nome, modo: s.do_app \? 'escrita' : 'leitura'/);});
