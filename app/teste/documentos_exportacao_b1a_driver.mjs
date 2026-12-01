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
const pend=new Map(), bloqueadas=[];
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
 });
 await comando('Page.enable');
 await comando('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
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
async function navegar(id, esperado=titulo){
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
const barra=String.fromCharCode(92), crase=String.fromCharCode(96);
const titulo='Café: prova';
const bA={blockId:op(),tipo:'paragrafo',texto:'  Texto | #\n\nWWW.exemplo.invalid'};
const bB={blockId:op(),tipo:'paragrafo',texto:'[link](HTTPS://exemplo.invalid) '+crase+'x'+crase+'\n<svg>\na@exemplo.invalid'};
const serialA='&#32;&#32;Texto '+barra+'| '+barra+'#  \n&#32;  \n'+crase+' WWW.exemplo.invalid '+crase;
const serialB=crase.repeat(2)+' [link](HTTPS://exemplo.invalid) '+crase+'x'+crase+' '+crase.repeat(2)+'  \n'+barra+'<svg'+barra+'>  \n'+crase+' a@exemplo.invalid '+crase;
const cab='# Café'+barra+': prova\n\n';
const previsto2=cab+serialA+'\n\n'+serialB+'\n';
const previsto3=cab+serialB+'\n\n'+serialA+'\n';
const lex=[undefined,{extensions:[gfm()],mdastExtensions:[gfmFromMarkdown()]}];
const tipos=(x)=>[x.type,...(x.children||[]).flatMap(tipos)];
const arquivo=join(downloads,'documento.md');
try {
 await inicie();
 const a=await json('criar',201,{opId:op(),titulo});
 const d=await json('criar',201,{opId:op(),titulo:'Página vizinha sintética'});
 const id=a.docId;
 const salva=(baseRev,blocos)=>json('salvar',200,{opId:op(),docId:id,baseRev,titulo,blocos});
 assert.equal((await salva(1,[bA,bB])).rev,2);
 assert.equal((await salva(2,[bB,bA])).rev,3);
 await inicie();
 assert.deepEqual((await json('ler?id='+id,200)).blocos,[bB,bA]);
 log('controle GET revisão 200 após restart');
 await abrir(); await navegar(id);
 if(fase==='red'){
  const negado=await api(url(id,2));
  assert.equal(negado.status,404);
  assert.equal(await tela('Boolean('+q(seletor)+')'),false);
  log('RED discriminante: 404 exportar e ação ausente');
 }else{
  const antes=hash(readFileSync(db(pasta)));
  const exporte=async rev=>{
   const got=await api(url(id,rev));
   assert.equal(got.status,200);
   assert.equal(got.headers.get('content-type'),'text/markdown; charset=utf-8');
   assert.equal(got.headers.get('content-disposition'),'attachment; filename="documento.md"');
   assert.equal(got.headers.get('cache-control'),'no-store');
   return got.text();
  };
  const e2=await exporte(2), e3=await exporte(3);
  assert.equal(e2,previsto2); assert.equal(e3,previsto3); assert.equal(await exporte(2),e2);
  const enderecos='# Título\n\n'+crase+' HTTP://exemplo.invalid '+crase+'\n';
  for(const opt of lex){
   for(const x of [e2,e3,enderecos]){
    const ast=fromMarkdown(x,opt);
    assert.equal(ast.children[0].type,'heading'); assert.equal(ast.children[0].depth,1);
    assert.ok(!tipos(ast).some(t=>['link','html','image','table'].includes(t)));
   }
  }
  for(const extra of ['', '&x=1','&rev=2','&id='+id]){
   const path=extra?url(id,2)+extra:'exportar?id='+id;
   assert.equal((await api(path)).status,400);
  }
  assert.equal((await api(url(id,2),{autorizado:false})).status,403);
  assert.equal((await api(url(id,99))).status,404);
  assert.equal((await api(url(op(),2))).status,404);
  assert.equal(hash(readFileSync(db(pasta))),antes);
  assert.equal((await json('ler?id='+id,200)).rev,3);
  log('vetores rev 2 e 3, headers, idempotência de bytes, GFM/CommonMark e negativas');
  await aguarde(()=>tela('Boolean('+q(seletor)+') && !'+q(seletor)+'.disabled'),'Ação faltante');
  await clique(); await aguarde(()=>existsSync(arquivo),'Download faltante');
  assert.equal(readFileSync(arquivo,'utf8'),e3);
  await comando('Fetch.enable',{patterns:[{urlPattern:'*'+docs+'exportar*',requestStage:'Request'}]});
  await clique(); const antiga=await aguarde(()=>bloqueadas.shift(),'Pedido de corrida não interceptado');
  await navegar(d.docId,'Página vizinha sintética');
  try{await comando('Fetch.continueRequest',{requestId:antiga.requestId});}catch{}
  await sleep(250);
  assert.deepEqual(readdirSync(downloads),['documento.md']);
  assert.equal(readFileSync(arquivo,'utf8'),e3);
  await navegar(id); await clique();
  const falha=await aguarde(()=>bloqueadas.shift(),'Pedido de erro não interceptado');
  await comando('Fetch.fulfillRequest',{requestId:falha.requestId,responseCode:503,body:''});
  await aguarde(()=>tela('Boolean('+q('[role=alert]')+')'),'Erro não visível');
  assert.deepEqual(readdirSync(downloads),['documento.md']);
  await comando('Fetch.disable');
  await comando('Page.reload',{ignoreCache:true});
  await aguarde(()=>tela('Boolean('+q(seletor)+') && !'+q(seletor)+'.disabled'),'Rev 3 não voltou');
  await digite();
  await aguarde(()=>tela(q(seletor)+'.disabled'),'Rascunho deixou ação ativa');
  await salva(3,[bA,bB]);
  await tela(q('[data-docs-salvar]')+'.click()');
  await aguarde(()=>tela('Boolean('+q('[data-docs-recarregar]')+')'),'Conflito 409 não chegou');
  assert.equal(await tela(q(seletor)+'.disabled'),true);
  const antesReadonly=hash(readFileSync(db(pasta)));
  assert.notEqual(antes,antesReadonly,'gravação de controle deveria ter mudado revisão');
  await inicie(pasta,true);
  assert.equal(await exporte(3),e3);
  assert.equal(hash(readFileSync(db(pasta))),antesReadonly);
  await inicie(vizinha,true);
  assert.equal((await api(url(id,3))).status,404);
  assert.equal(existsSync(db(vizinha)),false);
  await inicie(pasta,true,'/legacy');
  assert.equal((await json('ler?id='+id,200)).rev,4);
  assert.equal((await json('ler?id='+id+'&rev=2',200)).rev,2);
  assert.equal(hash(readFileSync(db(pasta))),antesReadonly);
  log('único download, corrida/erro/rascunho/409, só leitura, vizinha e binário anterior; SQLite intacto em GET');
 }
}finally{
 ws?.close();
 for(const p of filhos.reverse())await pare(p);
}
