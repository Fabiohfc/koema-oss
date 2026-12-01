import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync,mkdirSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fromMarkdown} from 'mdast-util-from-markdown';
import {gfmFromMarkdown} from 'mdast-util-gfm';
import {gfm} from 'micromark-extension-gfm';

assert.equal(process.env.KOEMA_B1A_ISOLADO,'1');
const fase=process.env.KOEMA_B1A_FASE;
assert.ok(['red','green'].includes(fase));
const origem='http://127.0.0.1:24717', cdp='http://127.0.0.1:24718', docs='/api/k/docs/';
const pasta='/tmp/b1a-dados', vizinha='/tmp/b1a-vizinha', downloads='/tmp/b1a-downloads';
const home=process.env.HOME, hash=b=>createHash('sha256').update(b).digest('hex');
const db=perfil=>join(home,'.koema','.koema-documentos-v1',hash(perfil),'documentos.db');
for(const x of [pasta,vizinha,downloads])mkdirSync(x,{mode:0o700});
const log=(...args)=>console.log('B1a',...args);
const op=()=>randomUUID();
const filhos=[];
let token, ponte, chrome, ws, next=0;
const pend=new Map(), bloqueadas=[], arrastes=[];
async function aguarde(f,label){
 for(let i=0;i<180;i++){try{const v=await f();if(v)return v;}catch{} await sleep(50);}
 throw Error(label);
}
function filho(cmd,args,env=process.env){
 const p=spawn(cmd,args,{env,stdio:['ignore','ignore','ignore']});
 filhos.push(p); return p;
}
async function pare(p){
 if(p && p.exitCode===null && p.signalCode===null){const e=once(p,'exit');p.kill('SIGTERM');await e;}
}
async function inicie(perfil=pasta,ro=false,raiz='/app'){
 await pare(ponte);
 ponte=filho(process.execPath,[raiz+'/servidor/koema-ui.mjs'],{
   ...process.env,KOEMA_UI_DADOS:perfil,KOEMA_UI_DIST:raiz+'/dist-web',KOEMA_UI_PORT:'24717',
   KOEMA_UI_SO_LEITURA:ro?'1':'0',KOEMA_UI_SEM_GPU:'1'});
 token=await aguarde(async()=>(await (await fetch(origem)).text()).match(/name="koema-token" content="([a-f0-9]{64})"/)?.[1],'Ponte não ficou pronta');
}
const url=(id,rev)=>'exportar?id='+id+'&rev='+rev;
function api(path,{body,autorizado=true}={}){
 return fetch(origem+docs+path,{method:body===undefined?'GET':'POST',redirect:'error',
  headers:{origin:origem,...(autorizado?{'x-koema-token':token}:{}),'content-type':'application/json'},
  body:body===undefined?undefined:JSON.stringify(body)});
}
async function json(path,status,body){
 const r=await api(path,{body}); assert.equal(r.status,status,path);
 return r.json();
}
async function abrir(){
 chrome=filho('/opt/google/chrome/chrome',['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run',
  '--disable-background-networking','--disable-sync','--remote-debugging-port=24718','--user-data-dir=/tmp/b1a-chrome','about:blank']);
 const t=await aguarde(async()=>(await(await fetch(cdp+'/json/list')).json()).find(t=>t.type==='page'),'Chromium não abriu');
 ws=new WebSocket(t.webSocketDebuggerUrl);await once(ws,'open');
 ws.addEventListener('message',({data})=>{
  const e=JSON.parse(data);
  if(e.id){const h=pend.get(e.id);if(!h)return;pend.delete(e.id);e.error?h[1](Error(e.error.message)):h[0](e.result);}
  if(e.method==='Fetch.requestPaused')bloqueadas.push(e.params);
  if(e.method==='Input.dragIntercepted')arrastes.push(e.params.data);
 });
 await comando('Page.enable');
 await comando('Emulation.setDeviceMetricsOverride',{width:1280,height:1100,deviceScaleFactor:1,mobile:false});
}
function comando(method,params={}){
 return new Promise((ok,err)=>{const id=++next;pend.set(id,[ok,err]);ws.send(JSON.stringify({id,method,params}));});
}
async function tela(expression){
 const r=await comando('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
 if(r.exceptionDetails)throw Error(r.exceptionDetails.text);
 return r.result.value;
}
const q=s=>'document.querySelector('+JSON.stringify(s)+')';
async function navegar(id, esperado){
 await comando('Page.navigate',{url:origem+'/#/criar/documentos/'+id});
 await aguarde(()=>tela(q('[data-docs-titulo]')+'?.value === '+JSON.stringify(esperado)),'Editor não abriu a página esperada');
}
const seletor='[data-docs-exportar]';
const clique=()=>tela(q(seletor)+'.click()');
const digitado='Rascunho sintético, não exportar';
async function digite(){
 await tela('(()=>{const e='+q('[data-docs-titulo]')+';Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(digitado)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');
 await aguarde(()=>tela(q('[data-docs-titulo]')+'.value === '+JSON.stringify(digitado)),'Rascunho não entrou');
}
const ordem=()=>tela('Array.from(document.querySelectorAll("[data-docs-bloco]")).map(e=>e.dataset.docsBloco)');
const alca=id=>'[data-docs-bloco="'+id+'"] [data-docs-alca]';
const linha=id=>'[data-docs-bloco="'+id+'"]';
async function box(sel,fracao=.5){
 return tela('(()=>{const e='+q(sel)+';e.scrollIntoView({block:"nearest"});const b=e.getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height*'+fracao+'}})()');
}
const mouse=(type,p,extra={})=>comando('Input.dispatchMouseEvent',{type,...p,...extra});
async function arraste(de,para){
 await comando('Input.setInterceptDrags',{enabled:true});
 arrastes.length=0;
 const a=await box(alca(de)),b=await box(linha(para),.84);
 await mouse('mouseMoved',a);
 await mouse('mousePressed',a,{button:'left',buttons:1,clickCount:1});
 for(let i=1;i<=8;i++)await mouse('mouseMoved',{x:a.x+(b.x-a.x)*i/8,y:a.y+(b.y-a.y)*i/8},{button:'left',buttons:1});
 const data=await aguarde(()=>arrastes.shift(),'Gesto nativo não iniciou');
 assert.deepEqual(data.items.map(x=>x.data),['koema-bloco']);
 await comando('Input.dispatchDragEvent',{type:'dragEnter',...b,data});
 await comando('Input.dispatchDragEvent',{type:'dragOver',...b,data});
 assert.equal(await tela('document.querySelectorAll("[data-docs-queda]").length'),1);
 await comando('Input.dispatchDragEvent',{type:'drop',...b,data});
 await mouse('mouseReleased',b,{button:'left',clickCount:1});
}
const titulo='Fechamento sintético';
const blocos=['Igual','Igual','Distinto'].map(texto=>({blockId:op(),tipo:'paragrafo',texto}));
try{
 await inicie();
 const {docId}=await json('criar',201,{opId:op(),titulo});
 assert.equal((await json('salvar',200,{opId:op(),docId,titulo,baseRev:1,blocos})).rev,2);
 await abrir(); await navegar(docId,titulo);
 assert.deepEqual(await ordem(),blocos.map(x=>x.blockId));
 await arraste(blocos[0].blockId,blocos[2].blockId);
 const esperada=[blocos[1],blocos[2],blocos[0]];
 await aguarde(async()=>JSON.stringify(await ordem())===JSON.stringify(esperada.map(x=>x.blockId)),'Ordem não mudou');
 const antes=await json('ler?id='+docId,200); assert.equal(antes.rev,2); assert.deepEqual(antes.blocos,blocos);
 assert.equal(await tela(q('[data-docs-exportar]')+'.disabled'),true);
 await tela(q('[data-docs-salvar]')+'.click()');
 await aguarde(async()=>(await json('ler?id='+docId,200)).rev===3,'Salvamento não confirmado');
 await inicie(); await comando('Page.reload',{ignoreCache:true});
 await aguarde(async()=>(await ordem()).length===3,'Documento não reabriu');
 const ap=await json('ler?id='+docId,200);
 assert.equal(ap.rev,3); assert.deepEqual(ap.blocos,esperada);
 assert.deepEqual(await ordem(),esperada.map(x=>x.blockId));
 const md=await api('exportar?id='+docId+'&rev=3');
 assert.equal(md.status,200); assert.equal(await md.text(),'# Fechamento sintético\n\nIgual\n\nDistinto\n\nIgual\n');
 console.log('B1b/B1a integrados: gesto real, GET sem escrita antes de Salvar, mesmos IDs e ordem depois do restart, Markdown reordenado.');
}finally{
 ws?.close(); for(const p of filhos.reverse())await pare(p);
}
