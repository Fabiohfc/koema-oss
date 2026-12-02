import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(path.join(tmpdir(), 'rev-r4-'));
after(() => rm(dir, { recursive: true, force: true }));
const b = await build({ stdin: { contents: `
import React from 'react'; import {renderToStaticMarkup as render} from 'react-dom/server';
import Memoria from './src/v2/Memoria'; import Atividade from './src/v2/Atividade';
import Automacoes from './src/v2/Automacoes'; import PresencaArquivo from './src/v2/koema/PresencaArquivo';
export * from './src/v2/koema/frentes'; export * from './src/v2/koema/estado';
export const tela=(nome, props={})=>render(React.createElement(({Memoria,Atividade,Automacoes,PresencaArquivo})[nome],props));
`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', loader: { '.css': 'empty', '.webp': 'dataurl', '.png': 'dataurl' }, external: ['node:*'], banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" }, plugins: [{ name: 'leituras', setup(b) {
    b.onLoad({filter:/useLeituraViva\.ts$/},()=>({contents:`export const useLeituraViva=rota=>({dado:null,erro:null,denovo(){},...globalThis.__rotas?.[rota]});`,loader:'js'}));
    b.onLoad({filter:/v2[\\/]api\.ts$/},async({path:p})=>{let s=await readFile(p,'utf8');const i=s.indexOf('export function useRota<'),f=s.indexOf('\n/**',i);s=s.slice(0,i)+`export function useRota(rota){return {dado:null,erro:false,carregando:false,denovo(){},...globalThis.__rotas?.[rota]};}\n`+s.slice(f);return {contents:s,loader:'ts'};});
} }] });
const file=path.join(dir,'telas.mjs'); await writeFile(file,b.outputFiles[0].text);
globalThis.window={innerWidth:1200,localStorage:{getItem(){return null}},location:{hash:'#/memoria'},addEventListener(){},matchMedia(){return {matches:false,addEventListener(){},removeEventListener(){}}}};
globalThis.document={documentElement:{classList:{toggle(){}},dataset:{},style:{setProperty(){}}},querySelector(){return null}};
const m=await import(pathToFileURL(file));
const ok=dado=>({dado,erro:null});
const reset=()=>{globalThis.__rotas={};};
const vivo={carregou:true,semConexao:null,hoje:{decisoes:[],pendencias:[]},motor:{ativos:[]}};
test('central sem resposta vence dados locais saudáveis e motor; recuperação exige online',()=>{
    assert.equal(m.conectividadeAgora(vivo,null),'sem_servico_central');
    for(const gateway of ['offline','disconnected',undefined]) assert.equal(m.conectividadeAgora(vivo,{gateway}),'sem_servico_central');
    assert.equal(m.conectividadeAgora(vivo,{gateway:'online'}),'conectada');
    assert.equal(m.conectividadeAgora({...vivo,motor:null},{gateway:'online'}),'sem_motor');
    assert.match(m.rotulosConexao.sem_servico_central,/decisões e pendências não atualizam/);
});
test('Memória põe notas editadas e novas primeiro, mantém busca, lista e grafo acessíveis',()=>{
    reset();__rotas['grafo']=ok({nos:[{id:'antiga',grau:0,tag:'user'}],arestas:[],total_notas:3,total_ligacoes:0});
    __rotas['memoria/recentes?limite=40']=ok({total:3,notas:[{id:'antiga',origem:'raiz',tag:'user',modificado:1},{id:'editada',origem:'raiz',tag:'user',modificado:30},{id:'nova',origem:'raiz',tag:'user',modificado:20}]});
    const h=m.tela('Memoria');
    assert.ok(h.indexOf('data-nota="editada"')<h.indexOf('data-nota="nova"'));
    assert.ok(h.indexOf('data-nota="nova"')<h.indexOf('data-nota="antiga"'));
    assert.match(h,/aria-pressed="true"[^>]*>Grafo/);
    assert.match(h,/aria-pressed="false"[^>]*>Lista/);assert.match(h,/use a Lista/);assert.match(h,/Busca ampla/);assert.match(h,/com habilidades/);
});
test('Memória mantém notas quando o grafo falha; vazio recente não se confunde com falha',()=>{
    reset();__rotas['grafo']={erro:true};__rotas['memoria/recentes?limite=40']=ok({total:1,notas:[{id:'preservada',origem:'raiz',tag:'user',modificado:1}]});
    assert.match(m.tela('Memoria'),/preservada/);
    __rotas['memoria/recentes?limite=40']=ok({total:0,notas:[]});assert.match(m.tela('Memoria'),/Nenhuma memória recente/);
    __rotas['memoria/recentes?limite=40']={erro:true};assert.match(m.tela('Memoria'),/Não consegui consultar as memórias recentes/);
});
test('Atividade mostra eventos abertos, novos primeiro e sem truncar; avatar só para autoria identificável',()=>{
    reset();__rotas.atividade=ok({eventos:[{ts:1,acao:'desconhecida',ok:true},{ts:30,acao:'mcp:koema_propose',ok:true},{ts:20,acao:'mcp:koema_recall',ok:false}],horas:null,totais:null,historico:[]});
    const h=m.tela('Atividade');
    assert.ok(h.indexOf('Memória nova proposta')<h.indexOf('Busca na memória'));
    assert.ok(h.indexOf('Busca na memória')<h.indexOf('Outra ação'));
    assert.ok(h.indexOf('Acontecimentos recentes')<h.indexOf('Últimas 24 horas'));
    assert.equal((h.match(/data-koema-estado=/g)||[]).length,2);
    assert.doesNotMatch(h,/kv-trabalhando|av-pontos/);assert.match(h,/mcp:koema_recall/);
    assert.equal(m.eventoDaKoema({acao:'cli:hook:prompt'}),false);
});
const fluxo=(resultado)=>({id:'rotina',nome:'Revisar quadro',estado:'ativo',pausado:null,ultima_versao:1,versao_ativa:1,tem_rascunho:false,gatilho:'manual',passos:1,usa_modelo:false,proxima:null,hoje:{execucoes:1,teto:3},ultima:resultado?{resultado,quando:10}:null});
test('Automações mostram execução, previsão e resultado; só rodando anima, falha de releitura retira movimento',()=>{
    reset();const f=fluxo('certo');__rotas['f/fluxos']=ok({fluxos:[f],motor:{roda:true}});
    let h=m.tela('Automacoes',{rota:'#/automacoes'});for(const texto of ['Última execução:','Próxima execução:','Resultado: deu certo','Rodar agora','Nova automação']) assert.ok(h.includes(texto),texto);
    assert.doesNotMatch(h,/kv-trabalhando/);
    f.ultima.resultado='rodando';h=m.tela('Automacoes',{rota:'#/automacoes'});assert.match(h,/kv-trabalhando/);
    __rotas['f/fluxos'].erro='rede';h=m.tela('Automacoes',{rota:'#/automacoes'});assert.doesNotMatch(h,/kv-trabalhando/);assert.match(h,/execução não confirmada/);
    __rotas['f/fluxos']=ok({fluxos:[fluxo(null)],motor:{roda:true}});h=m.tela('Automacoes',{rota:'#/automacoes'});assert.match(h,/nunca rodou/);assert.match(h,/ainda sem resultado/);
});
const proj=(nome='ler_arquivo',estado='running')=>({status:estado,turnos:[{turno:1,estado:'rodando'}],chamadas:[{call_id:'c',turno:1,nome,args:{caminho:'/work/pasta/a.md'},ok:null}]});
const arvore=[{turno:1,id:'t',resultado:'rodando',filhos:[{id:'c',resultado:'rodando',filhos:[]}]}];
test('Arquivos exige ferramenta, caminho, turno e nó em execução: aprovação, concluído e outra pasta não bastam',()=>{
    assert.equal(m.atividadeArquivo(proj(),arvore,'/work/pasta'),'lendo');
    assert.equal(m.atividadeArquivo(proj('gravar_arquivo'),arvore,'/work/pasta','/work/pasta/a.md'),'gravando');
    for(const h of [null,proj('ler_arquivo','idle'),proj('ler_arquivo','waiting_approval'),proj('rodar_comando')]) assert.equal(m.atividadeArquivo(h,arvore,'/work/pasta'),null);
    assert.equal(m.atividadeArquivo(proj(),[],'/work/pasta'),null);
    assert.equal(m.atividadeArquivo(proj(),arvore,'/work/outra'),null);
    assert.equal(m.atividadeArquivo(proj(),arvore,'/work/past'),null);
    assert.equal(m.atividadeArquivo(proj(),arvore,'/work/pasta','/work/pasta/b.md'),null);
    const fim=proj();fim.chamadas[0].ok=true;assert.equal(m.atividadeArquivo(fim,arvore,'/work/pasta'),null);
});
test('Presença em Arquivos some sem dado ou na falha de qualquer leitura',()=>{
    reset();const props={sessao:'s_teste',pasta:'/work/pasta'};assert.equal(m.tela('PresencaArquivo',props),'');
    __rotas['h/sessao?id=s_teste&desde=999999999']=ok({projecoes:proj()});__rotas['h/arvore?id=s_teste']=ok({turnos:arvore});
    let h=m.tela('PresencaArquivo',props);assert.match(h,/Koema lendo nesta pasta/);assert.match(h,/kv-trabalhando/);
    __rotas['h/arvore?id=s_teste'].erro='rede';assert.equal(m.tela('PresencaArquivo',props),'');
});
test('ordenar não altera o dado original e envia ausência de data ao fim',()=>{
    const dados=[{ts:null},{ts:1},{ts:5}],copia=structuredClone(dados);
    assert.deepEqual(m.maisRecentes(dados,x=>x.ts),[{ts:5},{ts:1},{ts:null}]);assert.deepEqual(dados,copia);
});
test('movimento da presença mantém a redução de movimento para todos os descendentes',async()=>{
    const css=await readFile('src/v2/koema/presenca.css','utf8');assert.match(css,/prefers-reduced-motion: reduce/);assert.match(css,/\.kv-presenca \*[^}]*animation: none !important/s);
});
