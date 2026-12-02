import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as aguarda } from 'node:timers/promises';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirLog } from '../servidor/harness/log.mjs';

const ponte = fileURLToPath(new URL('../servidor/koema-ui.mjs', import.meta.url));
const id = n => 's_' + n.toString(16).padStart(16,'0');
const A=id(1), B=id(2), C=id(3);
const vazio={inicio:null,fim:null,rev:0,depende_de:[]};
const agenda=(sessao,rev=0,depende_de=[],inicio='2028-02-29',fim='2028-03-02')=>({sessao,inicio,fim,depende_de,rev});
const agendar='/api/k/h/tarefa/agendar';

async function porta() {
 const srv=createServer().listen(0,'127.0.0.1'); await once(srv,'listening');
 const p=srv.address().port; await new Promise(r=>srv.close(r)); return p;
}
function fixture(t) {
 const d=mkdtempSync(join(tmpdir(),'agenda-koema-')), dados=join(d,'dados'), casa=join(d,'casa'), site=join(d,'site'), logs=join(dados,'harness','sessoes');
 for (const pasta of [dados,casa,site,logs]) mkdirSync(pasta,{recursive:true,mode:0o700});
 writeFileSync(join(site,'index.html'),'<meta name="koema-token" content="__KOEMA_TOKEN__">');
 const filhos=[];
 const log=id=>join(logs,id+'.jsonl');
 const eventos=id=>readFileSync(log(id),'utf8').trim().split('\n').map(l=>JSON.parse(l));
 const seed=(sessao, titulo, tarefas=true, predecessores)=>{
  const l=abrirLog(log(sessao),{sessao,agora:()=>1700000000000});
  l.acrescenta('session.meta',{mode:'leitura'});
  l.acrescenta('turn.start',{modo:'leitura'},{turno:1,origem:'tela'});
  l.acrescenta('message.user',{text:titulo},{turno:1,origem:'tela'});
  l.acrescenta('message.end',{text:'Resposta sintética.'},{turno:1});
  l.acrescenta('turn.end',{reason:'completed'},{turno:1});
  if(tarefas) l.acrescenta('task.marked',{},{origem:'tela'});
  if(predecessores)l.acrescenta('task.schedule',{inicio:'2028-02-29',fim:'2028-02-29',rev:0,depende_de:predecessores},{origem:'tela'});
 };
 const tres=()=>{
  seed(A,'Preparar amostra');
  seed(B,'Conferir amostra');
  seed(C,'Anotar contraste');
 };
 t.after(async()=>{
  for(const {p,fim} of filhos){
   if(p.exitCode===null&&p.signalCode===null) p.kill();
   await fim;
  }
  rmSync(d,{recursive:true,force:true});
 });
 async function abrir(ro=false){
  const base='http://127.0.0.1:'+await porta();
  const runtime=join(d,'run-'+new URL(base).port); mkdirSync(runtime,{mode:0o700});
  const p=spawn(process.execPath,[ponte],{env:{HOME:casa,PATH:dirname(process.execPath)+':/usr/bin:/bin',LANG:'C.UTF-8',
   KOEMA_UI_DADOS:dados,KOEMA_UI_DIST:site,KOEMA_UI_PORT:new URL(base).port,KOEMA_UI_SO_LEITURA:ro?'1':'0',KOEMA_UI_SEM_GPU:'1',XDG_RUNTIME_DIR:runtime}});
  const fim=once(p,'exit'); filhos.push({p,fim}); let logs=''; let token;
  p.stdout.on('data',b=>{logs+=b;});p.stderr.on('data',b=>{logs+=b;});
  for(let v=0;v<180&&!token;v++){
   if(p.exitCode!==null||p.signalCode!==null)throw Error('ponte saiu: '+logs.slice(-700));
   try{token=(await(await fetch(base)).text()).match(/content="([0-9a-f]{64})"/)?.[1];}catch{}
   if(!token)await aguarda(25);
  }
  assert.ok(token,'ponte sem token: '+logs.slice(-700));
  async function req(caminho,corpo,headers={}){
   const r=await fetch(base+caminho,{method:corpo===undefined?'GET':'POST',headers:{'x-koema-token':token,origin:base,
     'content-type':'application/json','x-koema-origem':'agenda-fixture',...headers},body:corpo===undefined?undefined:JSON.stringify(corpo)});
   return {status:r.status,d:await r.json()};
  }
  async function listar(){
   const r=await req('/api/k/h/tarefas');assert.equal(r.status,200);return r.d.tarefas;
  }
  async function le(sessao){
   const t=(await listar()).find(t=>t.sessao===sessao);assert.ok(t,'tarefa '+sessao);return t;
  }
  async function carta(c){
   const r=await req(agendar,c);
   assert.equal(r.status,428,JSON.stringify(r.d));
   assert.match(r.d.resumo,new RegExp(c.sessao));
   assert.ok(r.d.resumo.includes(String(c.rev)));
   for(const f of [c.inicio,c.fim,...c.depende_de].filter(Boolean)) assert.ok(r.d.resumo.includes(f),r.d.resumo);
   assert.match(r.d.pedido,/^[0-9a-f]{32}$/);
   return r.d;
  }
  async function libera(pedido){
   assert.equal((await req('/api/k/o2/confirmar/abrir',{pedido})).status,200);
   const r=await req('/api/k/o2/confirmar/liberar',{pedido});
   assert.equal(r.status,200);assert.match(r.d.token,/^cf_[0-9a-f]{48}$/);return r.d.token;
  }
  async function grava(c){
   const confirmacao=await libera((await carta(c)).pedido);
   const r=await req(agendar,{...c,confirmacao});
   assert.equal(r.status,200,JSON.stringify(r.d));
   return await le(c.sessao);
  }
  return {req,listar,le,carta,libera,grava,log:()=>logs,parar:async(sinal='SIGTERM')=>{if(p.exitCode===null&&p.signalCode===null)p.kill(sinal);await fim;}};
 }
 return {d,dados,abrir,seed,tres,eventos,log,logs};
}
const vinculo=(t,n=0)=>t.agenda.depende_de[n];
const eventosAgenda=(f,s)=>f.eventos(s).filter(e=>e.type==='task.schedule');

test('A1: mesma tarefa e log original, datas civis, revisão seq, replay após reinício',async t=>{
 const f=fixture(t); f.tres(); const a=await f.abrir();
 assert.deepEqual((await a.listar()).map(t=>t.sessao).sort(),[A,B,C]);
 assert.deepEqual((await a.le(A)).agenda,vazio);
 const antesA=f.eventos(A), antesB=f.eventos(B);
 const za=await a.grava(agenda(A)), zb=await a.grava(agenda(B,0,[A],'2028-03-01','2028-03-06'));
 const ea=eventosAgenda(f,A).at(-1), eb=eventosAgenda(f,B).at(-1);
 assert.deepEqual([ea.origin,ea.seq,ea.payload],['tela',antesA.length+1,{inicio:'2028-02-29',fim:'2028-03-02',depende_de:[],rev:0}]);
 assert.deepEqual([eb.origin,eb.seq,eb.payload],['tela',antesB.length+1,{inicio:'2028-03-01',fim:'2028-03-06',depende_de:[A],rev:0}]);
 assert.equal(za.agenda.rev,ea.seq);assert.equal(zb.agenda.rev,eb.seq);
 assert.equal(vinculo(zb).sessao??vinculo(zb).id,A);
 assert.equal(vinculo(zb).titulo,'Preparar amostra');
 assert.equal(vinculo(zb).concluida,false);
 await a.parar('SIGKILL');const b=await f.abrir();
 assert.deepEqual((await b.le(A)).agenda,za.agenda);
 assert.deepEqual((await b.le(B)).agenda,zb.agenda);
 assert.deepEqual((await b.listar()).map(t=>t.sessao).sort(),[A,B,C]);
 assert.deepEqual(f.eventos(A).slice(0,antesA.length),antesA);
 assert.deepEqual(f.eventos(B).slice(0,antesB.length),antesB);
});

test('A2: corpo fechado, datas civis, agenda de tarefa ativa, IDs e ciclo recusados sem novo evento',async t=>{
 const f=fixture(t);f.tres();f.seed(id(10),'Nem tarefa',false);
 for(let i=4;i<10;i++)f.seed(id(i),'Outra tarefa '+i);
 const a=await f.abrir(), n=f.eventos(A).length;
 const invalidos=[
  {...agenda(A),inicio:'2027-02-29'}, {...agenda(A),inicio:'1899-12-31'},
  {...agenda(A),inicio:'2028-2-29'}, {...agenda(A),inicio:'2028-03-04'},
  {...agenda(A),fim:null}, {...agenda(A),depende_de:[B,B]},
  {...agenda(A),depende_de:[B,C,id(4),id(5),id(6),id(7)]}, {...agenda(A),depende_de:[A]},
  {...agenda(A),sessao:'outra'}, {...agenda(A),rev:-1}, {...agenda(A),titulo:'campo estranho'},
 ];
 for(const q of invalidos) {
  const r=await a.req(agendar,q);
  assert.ok([400,422].includes(r.status),JSON.stringify({q,resposta:r}));
 }
 for(const d of ['malformado',id(11),id(10)]){
  const r=await a.req(agendar,agenda(A,0,[d]));assert.equal(r.status,422,JSON.stringify(r.d));
 }
 assert.equal((await a.req('/api/k/h/sessao/ocultar',{sessao:C})).status,200);
 assert.equal((await a.req(agendar,agenda(A,0,[C]))).status,422);
 assert.equal(f.eventos(A).length,n);
 const primeiro=await a.grava(agenda(A,0,[B]));
 const ciclo=await a.req(agendar,agenda(B,0,[A]));
 assert.equal(ciclo.status,422,JSON.stringify(ciclo.d));
 assert.equal(eventosAgenda(f,A).length,1);assert.equal(eventosAgenda(f,B).length,0);
 assert.equal(primeiro.agenda.rev,eventosAgenda(f,A)[0].seq);
});

test('A2: 428 texto não autoriza; liberação opaca, troca de payload, rev e reuso não fazem append',async t=>{
 const f=fixture(t);f.tres();const a=await f.abrir();
 const pedido=agenda(A,0,[B]);
 const p=await a.carta(pedido);
 assert.equal((await a.req(agendar,{...pedido,confirmacao:p.resumo})).status,428);
 const outro=await a.libera(p.pedido);
 assert.equal((await a.req(agendar,{...pedido,fim:'2028-03-05',confirmacao:outro})).status,409);
 assert.equal(eventosAgenda(f,A).length,0);
 const confirma=await a.libera((await a.carta(pedido)).pedido);
 const propostaConcorrente={...pedido,fim:'2028-03-06'};
 const tokenConcorrente=await a.libera((await a.carta(propostaConcorrente)).pedido);
 assert.equal((await a.req(agendar,{...pedido,confirmacao:confirma})).status,200);
 const atual=(await a.le(A)).agenda.rev;
 const repetido=await a.req(agendar,{...pedido,confirmacao:confirma});
 assert.equal(repetido.status,428,'replay idêntico de token já consumido');
 assert.equal((await a.req(agendar,{...pedido,rev:atual,confirmacao:confirma})).status,428);
 const venceu=await a.req(agendar,{...propostaConcorrente,confirmacao:tokenConcorrente});
 assert.equal(venceu.status,409);
 assert.equal(venceu.d.codigo,'agenda_revisao_divergente');
 assert.equal(eventosAgenda(f,A).length,1);
});

test('A2: dois processos disputam a mesma revisão e grafo posterior ao cartão não anexa',async t=>{
 const f=fixture(t);f.tres();const a=await f.abrir(), b=await f.abrir();
 await a.listar();await b.listar();
 const p=agenda(C), q=agenda(C,0,[],'2028-03-05','2028-03-06');
 const ca=await a.libera((await a.carta(p)).pedido),cb=await b.libera((await b.carta(q)).pedido);
 const res=await Promise.all([a.req(agendar,{...p,confirmacao:ca}),b.req(agendar,{...q,confirmacao:cb})]);
 assert.deepEqual(res.map(r=>r.status).sort((x,y)=>x-y),[200,409],JSON.stringify(res));
 assert.equal(eventosAgenda(f,C).length,1);
 const carta=agenda(A,0,[B]);
 const conf=await a.libera((await a.carta(carta)).pedido);
 await b.grava(agenda(B,0,[A]));
 const mudou=await a.req(agendar,{...carta,confirmacao:conf});
 assert.equal(mudou.status,409,JSON.stringify(mudou.d));
 assert.equal(eventosAgenda(f,A).length,0);
});

test('A3/A4: concluir predecessor não conclui dependente, ocultar não revela título e limpar mantém histórico',async t=>{
 const f=fixture(t);f.tres();const a=await f.abrir();
 const anterior=await a.grava(agenda(B,0,[A,C]));
 assert.equal((await a.req('/api/k/h/tarefa/encerrar',{sessao:A})).status,200);
 let b=await a.le(B);
 assert.equal(b.estado,'esperando');
 assert.equal(vinculo(b).concluida,true);
 assert.equal((await a.req('/api/k/h/sessao/ocultar',{sessao:C})).status,200);
 b=await a.le(B);
 assert.equal(vinculo(b,1).indisponivel,true);
 assert.equal(vinculo(b,1).concluida,false);
 assert.ok(!vinculo(b,1).titulo);
 assert.ok(!(await a.listar()).some(x=>x.sessao===C));
 const limpa=await a.grava(agenda(B,anterior.agenda.rev,[],null,null));
 assert.deepEqual(limpa.agenda,{...vazio,rev:eventosAgenda(f,B).at(-1).seq});
 assert.equal(limpa.objetivo,'Conferir amostra');assert.equal(limpa.sessao,B);
 assert.equal(eventosAgenda(f,B).length,2);
 assert.ok(![...f.eventos(A),...f.eventos(B)].some(e=>e.type==='tool.start'));
 await a.parar();const ro=await f.abrir(true);
 assert.deepEqual((await ro.le(B)).agenda,limpa.agenda);
 const n=f.eventos(B).length;
 assert.equal((await ro.req(agendar,agenda(B,limpa.agenda.rev))).status,403);
 assert.equal(f.eventos(B).length,n);
});

test('A2: acima de 200 vínculos alcançáveis é recusado sem append',async t=>{
 const f=fixture(t);f.seed(A,'Alvo novo');
 for(let n=100;n<=301;n++) f.seed(id(n),'Precedente sintético '+n,true,n<301?[id(n+1)]:[]);
 const a=await f.abrir(),r=await a.req(agendar,agenda(A,0,[id(100)]));
 assert.equal(r.status,422,JSON.stringify(r.d));
 assert.equal(eventosAgenda(f,A).length,0);
});


test('A2: SQLite ocupado é 409 imediato, não consome cartão e não grava dado',async t=>{
 const f=fixture(t);f.tres();const a=await f.abrir(),pedido=agenda(A,0,[B]);
 const confirma=await a.libera((await a.carta(pedido)).pedido);
 const arq=join(f.dados,'harness','.koema-agenda-v1','coordenacao.db');
 const banco=new (process.getBuiltinModule('node:sqlite').DatabaseSync)(arq);
 try{
  if(process.platform!=='win32'){
   process.platform !== 'win32' && assert.equal(statSync(arq).mode & 0o777,0o600);
   process.platform !== 'win32' && assert.equal(statSync(dirname(arq)).mode & 0o777,0o700);
  }
  banco.exec('BEGIN IMMEDIATE');
  const r=await a.req(agendar,{...pedido,confirmacao:confirma});
  assert.equal(r.status,409,JSON.stringify(r.d));
  assert.equal(r.d.codigo,'agenda_ocupada');
  assert.equal(eventosAgenda(f,A).length,0);
  banco.exec('ROLLBACK');
 }finally{banco.close();}
 assert.equal((await a.req(agendar,{...pedido,confirmacao:confirma})).status,200);
 assert.equal(eventosAgenda(f,A).length,1);
 const ro=new (process.getBuiltinModule('node:sqlite').DatabaseSync)(arq,{readOnly:true});
 try{assert.deepEqual(ro.prepare("SELECT name FROM sqlite_master").all(),[]);}
 finally{ro.close();}
});

test('A2: DFS passa por aresta de tarefa oculta; leitura não mostra seu título',async t=>{
 const f=fixture(t);f.seed(A,'Alvo');f.seed(B,'Predecessor visível',true,[C]);f.seed(C,'Nome não deve sair',true,[A]);
 const a=await f.abrir();
 assert.equal((await a.req('/api/k/h/sessao/ocultar',{sessao:C})).status,200);
 assert.equal(vinculo(await a.le(B)).indisponivel,true);
 assert.ok(!vinculo(await a.le(B)).titulo);
 const ciclo=await a.req(agendar,agenda(A,0,[B]));
 assert.equal(ciclo.status,422,JSON.stringify(ciclo.d));
 assert.match(ciclo.d.erro,/ciclo/i);
 assert.equal(eventosAgenda(f,A).length,0);
});

test('A1: só evento completo de origem tela projeta, seq anterior não vira data',async t=>{
 const f=fixture(t);f.seed(A,'Tarefa basal',true,[]);
 const valido=eventosAgenda(f,A).at(-1);
 const log=abrirLog(f.log(A),{sessao:A});
 log.acrescenta('task.schedule',{inicio:'2029-02-28',fim:'2029-03-06',rev:valido.seq,depende_de:[]},{origem:'modelo'});
 log.acrescenta('task.schedule',{inicio:'2029-02-28',rev:valido.seq},{origem:'tela'});
 const a=await f.abrir();
 assert.deepEqual((await a.le(A)).agenda,{inicio:'2028-02-29',fim:'2028-02-29',rev:valido.seq,depende_de:[]});
});


test('A2: cartão distingue vínculos sem datas de limpar toda a agenda',async t=>{
 const f=fixture(t);f.tres();const a=await f.abrir();
 const vincula=agenda(B,0,[A],null,null);
 const primeiro=await a.carta(vincula);
 assert.match(primeiro.resumo,/sem datas/i);
 assert.doesNotMatch(primeiro.resumo,/limpar/i);
 assert.ok(primeiro.resumo.includes(A));
 assert.equal(eventosAgenda(f,B).length,0);
 const um=await a.libera(primeiro.pedido);
 assert.equal((await a.req(agendar,{...vincula,confirmacao:um})).status,200);
 const ligadas=(await a.le(B)).agenda;
 assert.equal(ligadas.inicio,null);
 assert.equal(ligadas.fim,null);
 assert.equal(ligadas.depende_de[0].sessao,A);
 const limpar=agenda(B,ligadas.rev,[],null,null);
 const segundo=await a.carta(limpar);
 assert.match(segundo.resumo,/limpar/i);
 const dois=await a.libera(segundo.pedido);
 assert.equal((await a.req(agendar,{...limpar,confirmacao:dois})).status,200);
 const final=await a.le(B);
 assert.equal(final.sessao,B);
 assert.deepEqual(final.agenda,{...vazio,rev:eventosAgenda(f,B).at(-1).seq});
 assert.ok(final.agenda.rev>ligadas.rev);
});
