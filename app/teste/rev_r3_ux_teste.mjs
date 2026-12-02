// Componentes reais renderizados sem portas; leituras e estados iniciais controlados.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(path.join(tmpdir(), 'rev-r3-'));
after(() => rm(dir, {recursive:true,force:true}));
const bundle = await build({stdin:{contents:`
import React from 'react'; import {renderToStaticMarkup as render} from 'react-dom/server';
import Config, {SECOES, secaoDoHash, ATALHOS} from './src/v2/Config';
import Criar from './src/v2/criar/Criar'; import Contas from './src/v2/Contas';
import Voz from './src/v2/Voz'; import Predador, {OQueFaco} from './src/v2/Predador';
import {SecaoSentidos} from './src/v2/Sistema'; import {AGORA} from './src/nav';
export {SECOES,secaoDoHash,ATALHOS,AGORA};
export const tela=(nome,props={})=>render(React.createElement(({Config,Criar,Contas,Voz,Predador,OQueFaco,SecaoSentidos})[nome],props));
`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,jsx:'automatic',platform:'node',format:'esm',loader:{'.css':'empty','.webp':'dataurl','.png':'dataurl'},external:['node:*'],banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);"},plugins:[{name:'leituras-controladas',setup(b){
b.onLoad({filter:/useLeituraViva\.ts$/},()=>({contents:`export const useLeituraViva=(rota)=>({dado:null,erro:null,denovo(){},...globalThis.__rotas?.[rota]});`,loader:'js'}));
b.onLoad({filter:/v2[\\/]api\.ts$/},async({path:p})=>{let s=await readFile(p,'utf8');const i=s.indexOf('export function useRota<'),f=s.indexOf('\n/**',i);return {contents:s.slice(0,i)+`export function useRota(rota){return {dado:null,erro:false,carregando:false,denovo(){},...globalThis.__rotas?.[rota]};}\n`+s.slice(f),loader:'ts'};});
b.onLoad({filter:/v2[\\/]Config\.tsx$/},async({path:p})=>{let s=await readFile(p,'utf8');s=s.replace('const p = usePrefs();','const p = {tema:"escuro",densidade:"confortavel",fonte:14,lateralRecolhida:false,inicio:"conversa",enter:"envia"} as const;');s=s.replace(/\buseEffect\(/g,'useEfeitoEnsaio(');return {contents:s+'\nfunction useEfeitoEnsaio(f:()=>unknown){(globalThis as any).__efeitos?.push(f);}; export {secaoDoHash, ATALHOS};',loader:'tsx'};});
b.onLoad({filter:/v2[\\/]Predador\.tsx$/},async({path:p})=>({contents:await readFile(p,'utf8')+'\nexport {OQueFaco};',loader:'tsx'}));
b.onLoad({filter:/criar[\\/]Criar\.tsx$/},async({path:p})=>{let s=await readFile(p,'utf8');s=s.replace("useState(''), [falas", "useState((globalThis as any).__pedido || ''), [falas").replace('useState(false), [operando','useState(!!(globalThis as any).__gerando), [operando');return {contents:s,loader:'tsx'};});
}}]});
const file=path.join(dir,'telas.mjs');await writeFile(file,bundle.outputFiles[0].text);
globalThis.window={matchMedia(){return {matches:false,addEventListener(){},removeEventListener(){}}},location:{hash:'#/config/atalhos',search:''},localStorage:{getItem(){return null}},addEventListener(){},removeEventListener(){}};
globalThis.document={documentElement:{classList:{toggle(){}},dataset:{},style:{setProperty(){}}},querySelector(){return null}};
const m=await import(pathToFileURL(file));
const ok=dado=>({dado,erro:false});
const reset=()=>{globalThis.__rotas={};globalThis.__pedido='';globalThis.__gerando=false;globalThis.__efeitos=[];};
const disponivel=()=>{__rotas['d/sobre']=ok({sistemas:[{id:'koema',nome:'Koema',disponivel:true}],modelos:{local:true},catalogo:{elementos:[]}});};
const visivel=h=>{let anterior;do{anterior=h;h=h.replace(/<details\b[^>]*>(?:(?!<details\b)[\s\S])*?<\/details>/g,'');}while(h!==anterior);return h;};
test('ids antigos e quatro seções novas mantêm quatro grupos; uso_computador abre o painel Computador',()=>{
// onda 17M: +geral, notificacoes, comportamento, uso_computador, sincronizar; modelos entrou em contas. onda 18 C3: +filas.
// onda 18d: uso_computador saiu (sem efeito real) e redireciona; grupos de um item só foram reagrupados (4 grupos, nenhum de um item só)
assert.equal(m.SECOES.length,28); /* r23: +memorias (Memórias anteriores) */ assert.equal(new Set(m.SECOES.map(s=>s[2])).size,4); // 19c/d/e: Computador, Cofre, Conectores e Saúde
assert.ok(!m.SECOES.some(s=>s[0]==='criadas'),'TIME-PORTATIL 1.1.4 (F4 r6): no dono (versão sem portatil) "Criadas por mim" não aparece');
for(const id of ['computador','cofre','conectores','saude'])assert.ok(m.SECOES.some(s=>s[0]===id));
for(const g of new Set(m.SECOES.map(s=>s[2])))assert.ok(m.SECOES.filter(s=>s[2]===g).length>1,`grupo ${g} com um item só`);
for(const id of ['aparencia','conversa','regras','motor','voz','modelos','sessoes','atalhos','perfil','sentidos','whatsapp','contas','plugins','mcp','skills','personalizar','mods','sistema','melhorias','repos','sobre','uso_computador','seguranca']){window.location.hash=`#/config/${id}`;assert.equal(m.secaoDoHash(),id==='sentidos'?'voz':['modelos','motor'].includes(id)?'contas':['plugins','mcp','skills'].includes(id)?'personalizar':id==='uso_computador'?'computador':id);}
});
test('nomes e grupos dizem a finalidade; busca de voz preserva sentidos e captura',()=>{
const sec=id=>m.SECOES.find(s=>s[0]===id);assert.equal(sec('perfil')[1],'Estatísticas de atividade');assert.equal(sec('sessoes')[2],'Dados e sistema');assert.equal(sec('perfil')[2],'Dados e sistema');assert.equal(sec('regras')[2],'Agentes e modelos');assert.equal(sec('voz')[1],'Voz e captura');assert.match(sec('voz')[4],/sentidos.*captura/);
});
test('cada destino Alt é exatamente AGORA, com Criar e Predador, sem Imagens ou Design',()=>{
const alt=m.ATALHOS.filter(([k])=>k[0]==='Alt' && /^\d+$/.test(k[1]));assert.deepEqual(alt,m.AGORA.map((n,i)=>[['Alt',String(i+1)],n.label]));assert.ok(alt.some(([,n])=>n==='Criar'));assert.ok(alt.some(([,n])=>n==='Predador'));assert.ok(!alt.some(([,n])=>['Imagens','Design'].includes(n)));
reset();window.location.hash='#/config/atalhos';const h=m.tela('Config',{state:{},voltar(){},semConexao:null});for(const [,n] of alt)assert.ok(h.includes(n));
});
test('Criar usa chips de formato no topo; demais selects continuam disponíveis',()=>{
// P2-14: "Tipo de artefato" virou "Formatos disponíveis" com chips + <details> recolhido.
reset();disponivel();const h=m.tela('Criar',{rota:'#/criar'});assert.match(h,/aria-label="Formatos disponíveis"/);assert.doesNotMatch(h,/<select[^>]*criar-tipo|Tipo da criação/);assert.match(h,/>Lâmina<|Lâmina/);assert.match(h,/>Imagem</);assert.match(m.tela('Criar',{rota:'#/criar/lamina'}),/Resumo do pedido e sistema de design/);
});
test('bloqueio de motor fica visível e associado ao envio, sem abrir detalhes',()=>{
reset();let h=m.tela('Criar',{rota:'#/criar/lamina'});assert.match(visivel(h),/id="criar-bloqueio"[^>]*>O modelo (?:local|na nuvem) de design está indisponível/); // sem motor conhecido a tela nasce em nuvem (padrão desde 25/11)assert.match(h,/disabled="" aria-describedby="criar-bloqueio"/);
__rotas['imagens/estado']=ok({gerar:{disponivel:false,motivo:'Modelo de imagens não carregado.'}});h=m.tela('Criar',{rota:'#/criar/imagem'});assert.match(visivel(h),/Modelo de imagens não carregado/);assert.equal((h.match(/id="criar-bloqueio"/g)||[]).length,1);
});
test('pedido curto explica bloqueio; pedido válido habilita; geração explica espera',()=>{
reset();disponivel();let h=m.tela('Criar',{rota:'#/criar/lamina'});assert.match(visivel(h),/pelo menos 3 caracteres/);
globalThis.__pedido='Uma lâmina';h=m.tela('Criar',{rota:'#/criar/lamina'});assert.doesNotMatch(h,/aria-label="Criar peça"[^>]*disabled/);assert.doesNotMatch(h,/id="criar-bloqueio"/);
globalThis.__gerando=true;h=m.tela('Criar',{rota:'#/criar/lamina'});assert.match(visivel(h),/Aguarde a geração terminar/);
});
test('Contas mostra um catálogo e mantém fontes, formulário, login real e atualização',async()=>{
reset();__rotas['fontes/lista']=ok({fontes:[],protocolos:[{id:'openai',nome:'OpenAI'}],cofre:{nome:'cadastro existente',simulado:true},limites:{fontes:10}});__rotas['a/catalogo']=ok({assinaturas:[{id:'codex',nome:'Codex',nuvem:true,estado:'precisa_entrar'}],nao_suportadas:[]});
// onda 17M: Contas virou "Modelos e contas"; o cadastro de fontes (Fontes, com "Conectar outra fonte") abre pelo "Adicionar" de Chaves de API.
__rotas['fontes/lista']=ok({fontes:[],cofre:{nome:'SIMULADO',simulado:true}}); // onda 18e (P2-6): o cofre vem de fontes/lista
const h=m.tela('Contas');assert.equal((h.match(/data-conta="codex"/g)||[]).length,1);assert.match(h,/Chaves de API/);assert.match(h,/cofre de teste nesta instância/);assert.match(h,/>Entrar</);assert.match(h,/Atualizar contas/);assert.doesNotMatch(h,/S19|Gerenciamento de chaves indisponível/);
// onda 18c (P1-7): a lista de fontes já cadastradas fica à vista; "Adicionar" só abre o formulário
assert.match(h,/data-chaves/);assert.doesNotMatch(h,/data-nova-fonte/);assert.match(await readFile('src/v2/Contas.tsx','utf8'),/<Fontes formulario=\{cofreAberto\} somenteApi \/>/);
});
test('permissões explicam consentimento ao lado de cada interruptor e mantêm câmera e Telegram',()=>{
reset();__rotas['o3/sentidos']=ok({escrita:true,sentidos:Object.fromEntries(['microfone','camera','tela'].map(id=>[id,{nome:id,ligado:false,indicador:null,efeito:'efeito técnico',observado:null}]))});
const h=m.tela('SecaoSentidos');assert.equal((h.match(/role="switch"/g)||[]).length,3);assert.equal((h.match(/Este interruptor só registra consentimento/g)||[]).length,2);assert.match(visivel(h),/Ligar inicia o serviço da câmera/);assert.match(h,/notas de voz do Telegram/);assert.doesNotMatch(visivel(h),/efeito técnico/);
});
test('voz preserva teste de fala, fila e guia; motivos técnicos ficam recolhidos',()=>{
reset();__rotas['voz/estado']=ok({local:true,microfone:{ligado:true},transcrever:{disponivel:false,motivo:'unidade-interna.service porta 9999'},falar:{disponivel:false,motivo:'D552: modelo ausente'},fila:{esperando:0,teto:3},limites:{audio_segundos:60,texto_caracteres:2000},avisos:[]});
const h=m.tela('Voz');assert.match(h,/Testar leitura em voz alta/);assert.match(h,/>Ouvir</);assert.match(h,/>Fila</);assert.match(h,/Consentimento registrado; não inicia escuta/);assert.doesNotMatch(visivel(h),/D552|\.service|porta 9999/);assert.match(h,/unidade-interna.service/);
});
test('manifesto do Predador fica inteiro na ajuda recolhida; subtítulo aparece mesmo em falha',()=>{
reset();const h=m.tela('OQueFaco',{sobre:{titulo:'Manifesto',obra_nova:'Obra nova',nesta_onda:'Escopo',peco_ok:['Confirme'],com_decisao_propria:['Permissão'],nao_faco:['Não executo'],por_tipo:[{id:'repo',nome:'Repositório',faco:'Estudo',roda:'Não',sai:'Proposta'}]}});assert.match(h,/^<details/);assert.doesNotMatch(h,/<details[^>]*\bopen/);for(const t of ['Obra nova','Confirme','Permissão','Não executo','Estudo'])assert.ok(h.includes(t));assert.doesNotMatch(visivel(h),/Obra nova/);
__rotas['p/sobre']={erro:true};assert.match(m.tela('Predador',{id:''}),/Estude uma referência e transforme os achados/);
});
test('Config monta as duas frentes de voz no mesmo destino e redireciona sem adicionar histórico',async()=>{
const s=await readFile('src/v2/Config.tsx','utf8');assert.match(s,/replaceState\(null, '', `#\/config\/\$\{destino\}`\)/);assert.match(s,/sec === 'voz'[\s\S]*?<Voz \/>[\s\S]*?<SecaoSentidos \/>/);assert.doesNotMatch(s,/sec === 'sentidos' &&/);assert.match(s,/href="#\/atividade"/);
});

test('falha de leitura do motor não vira motivo booleano nem bloqueio sem explicação',()=>{
reset();__rotas['d/sobre']={erro:true};let h=m.tela('Criar',{rota:'#/criar/lamina'});assert.match(visivel(h),/Não consegui consultar o motor de design/);
__rotas['imagens/estado']={erro:true};h=m.tela('Criar',{rota:'#/criar/imagem'});assert.match(visivel(h),/Não consegui consultar o motor de imagens/);
});

test('abrir o link antigo mostra permissões na página unificada e substitui o hash',()=>{
reset();window.location.hash='#/config/sentidos';let destino='';window.history={replaceState(_a,_b,url){destino=url;}};
const h=m.tela('Config',{state:{},voltar(){},semConexao:null});assert.match(h,/aria-label="Permissões de captura"/);assert.match(h,/Voz e captura/);
assert.ok(globalThis.__efeitos.length);globalThis.__efeitos[0]();assert.equal(destino,'#/config/voz');
});
