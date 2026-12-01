import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { registrar } from '../servidor/harness/rotas.mjs';
import { criarRoteador, sha } from '../servidor/onda2/comum.mjs';
import * as planos from '../servidor/harness/plano.mjs';

const PLANO={titulo:'Plano de bancada',passos:[{texto:'Verificar a prova'},{texto:'Checar o limite'}]};
const CONTRATO='/api/k/h/plano/evidencias';
function tema(t) {
  const casa=fs.mkdtempSync(path.join(os.tmpdir(),'koema-evidencia-')), raiz=path.join(casa,'Koema-area'), dir=path.join(casa,'estado');
  fs.mkdirSync(raiz);
  t.after(()=>fs.rmSync(casa,{recursive:true,force:true}));
  let chamadas=0;
  const op={home:casa,raiz,dir,sincronizadas:{pastas:[],falhas:[]},motor:async function*(){chamadas++;}};
  const h=criarHarness(op);
  function semear({outra=false,aberto=false}={}) {
    const {sessao}=h.novaSessao(), log=h.logDe(sessao);
    const id=outra?'p_2222222222222222':'p_1111111111111111';
    const prof=planos.normalizarPlano(PLANO);
    log.acrescenta('turn.start', {}, {turno:1});
    log.acrescenta('tool.invoked',{call_id:'c_red',name:'ler_arquivo'},{turno:1});
    const negativo=log.acrescenta('tool.end',{call_id:'c_red',ok:false,saida:'CONTEUDO PRIVADO DA FIXTURE'}, {turno:1});
    log.acrescenta('tool.invoked',{call_id:'c_green',name:'ler_arquivo'},{turno:1});
    const positivo=log.acrescenta('tool.end',{call_id:'c_green',ok:true,saida:'DADO DA FIXTURE'}, {turno:1});
    const inelegivel=log.acrescenta('tool.end',{call_id:'c_fake',ok:true}, {turno:1});
    log.acrescenta('plan.proposed',{id,...prof},{turno:1});
    if(!aberto)log.acrescenta('turn.end',{reason:'completed'},{turno:1});
    return {sessao,log,id,negativo,positivo,inelegivel};
  }
  return {h,semear,op,chamadas:()=>chamadas};
}
const ref=(e)=>({seq:e.seq,sha:sha(JSON.stringify(e))});
async function comRota(t,h){
  let router;
  const srv=http.createServer(async(req,res)=>{ if(!(await router.atende(req,res))){res.writeHead(404);res.end();} });
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const host='127.0.0.1:'+srv.address().port, token='1'.repeat(64);
  router=criarRoteador({token,hosts:new Set([host])});
  registrar(router,h);
  t.after(()=>{srv.closeAllConnections();return new Promise(r=>srv.close(r));});
  return async function pede({id,plano,corpo,autoriza=true}){
    const q=corpo?'':'?'+new URLSearchParams({id,plano});
    const cab={origin:'http://'+host,...(autoriza?{'x-koema-token':token}:{})};
    const res=await fetch('http://'+host+CONTRATO+q,{method:corpo?'POST':'GET',headers:corpo?{...cab,'content-type':'application/json'}:cab,body:corpo?JSON.stringify(corpo):undefined});
    return {status:res.status,dado:await res.json().catch(()=>null)};
  };
}
test('projeção associa invocação a conclusão da mesma sessão, turno e chamada',t=>{
  const m=tema(t), a=m.semear();
  const f=planos.revisarEvidencias;
  assert.equal(typeof f,'function','deve existir uma projeção de revisão própria');
  const e=a.log.eventos();
  const falso={...a.inelegivel,seq:99,turn:2,payload:{call_id:'c_red',ok:true}};
  const r=f([...e,falso],a.sessao,a.id);
  assert.deepEqual(r.recibos.map(x=>[x.seq,x.resultado,x.sha]),[[a.positivo.seq,true,ref(a.positivo).sha],[a.negativo.seq,false,ref(a.negativo).sha]]);
  assert.ok(!JSON.stringify(r).includes('CONTEUDO PRIVADO'));
  assert.deepEqual(r.passos.map(p=>p.evidencia),[null,null]);
});
test('GET do mesmo plano e origem local: sem token 403 antes da leitura, com token 200 só para o recibo',async t=>{
  const m=tema(t), a=m.semear({aberto:true}), bytes=fs.readFileSync(a.log.arquivo);
  let entradas=0;
  const ponte={...m.h,revisaoDoPlano(...args){ entradas++; return m.h.revisaoDoPlano(...args); }};
  const pede=await comRota(t,ponte), uri={id:a.sessao,plano:a.id};
  const negado=await pede({...uri,autoriza:false});
  assert.deepEqual(negado,{status:403,dado:{erro:'token ausente ou inválido'}});
  assert.equal(entradas,0);
  const ok=await pede(uri);
  assert.equal(ok.status,200);
  assert.equal(entradas,1);
  assert.deepEqual(ok.dado.recibos.map(({seq,resultado})=>[seq,resultado]),[[a.positivo.seq,true],[a.negativo.seq,false]]);
  assert.equal(JSON.stringify(ok.dado).includes('CONTEUDO PRIVADO DA FIXTURE'),false);
  assert.deepEqual(fs.readFileSync(a.log.arquivo),bytes);
  assert.equal(m.chamadas(),0);
});
test('rotas autenticadas anexam, substituem, reabrem e retiram sem decidir nem executar',async t=>{
  const m=tema(t), a=m.semear(), o=m.semear({outra:true});
  const pede=await comRota(t,m.h);
  const ler=(autoriza=true)=>pede({id:a.sessao,plano:a.id,autoriza});
  const escreve=(evidencia,extra={})=>pede({corpo:{sessao:a.sessao,plano:a.id,passo:1,evidencia,...extra}});
  assert.equal((await ler(false)).status,403);
  assert.equal((await pede({corpo:{sessao:a.sessao,plano:a.id,passo:1,evidencia:ref(a.negativo)},autoriza:false})).status,403);
  assert.equal((await ler()).status,200);
  assert.deepEqual((await ler()).dado.passos.map(p=>p.evidencia),[null,null]);
  assert.equal((await escreve(ref(o.negativo))).status,400,'mesmo seq de outra sessão não vincula');
  assert.equal((await escreve(ref(a.inelegivel))).status,400,'conclusão sem invocação não vincula');
  assert.equal((await escreve(ref(a.negativo),{passo:3})).status,400);
  assert.equal((await escreve(ref(a.negativo))).status,200);
  const liga=(await ler()).dado;
  assert.equal(liga.passos[0].evidencia.resultado,false);
  assert.equal(liga.passos[1].evidencia,null);
  assert.equal((await escreve(ref(a.negativo))).status,200);
  assert.equal(a.log.eventos().filter(e=>e.type==='plan.evidence').length,1);
  assert.equal((await escreve(ref(a.positivo))).status,200);
  const reabre=await comRota(t,criarHarness(m.op));
  const outroProcesso=await reabre({id:a.sessao,plano:a.id});
  assert.equal(outroProcesso.status,200);
  assert.equal(outroProcesso.dado.passos[0].evidencia.sha,ref(a.positivo).sha);
  assert.equal((await escreve(null)).status,200);
  assert.equal((await ler()).dado.passos[0].evidencia,null);
  const eventos=a.log.eventos();
  assert.deepEqual(eventos.filter(e=>e.type==='plan.evidence').map(e=>e.origin),['tela','tela','tela']);
  assert.equal(eventos.filter(e=>['plan.decided','todo.mark','todo.set'].includes(e.type)).length,0);
  assert.equal(m.chamadas(),0);
});
test('novo plano não herda evidência e leitura fria não recupera turno nem grava',async t=>{
  const m=tema(t), a=m.semear({aberto:true});
  const frio=await comRota(t,criarHarness(m.op)), antes=fs.readFileSync(a.log.arquivo);
  assert.equal((await frio({id:a.sessao,plano:a.id})).status,200);
  assert.deepEqual(fs.readFileSync(a.log.arquivo),antes,'GET não fecha turno nem cria bytes');
  const pede=await comRota(t,m.h);
  assert.equal((await pede({corpo:{sessao:a.sessao,plano:a.id,passo:1,evidencia:ref(a.negativo)}})).status,200);
  const novo='p_3333333333333333', n=planos.normalizarPlano({...PLANO,titulo:'Revisão nova'});
  a.log.acrescenta('plan.proposed',{id:novo,...n},{turno:1});
  assert.equal((await pede({id:a.sessao,plano:a.id})).status,409);
  assert.equal((await pede({corpo:{sessao:a.sessao,plano:a.id,passo:1,evidencia:null}})).status,409);
  const r=await pede({id:a.sessao,plano:novo});
  assert.equal(r.status,200);
  assert.deepEqual(r.dado.passos.map(p=>p.evidencia),[null,null]);
  assert.equal(a.log.eventos().filter(e=>e.type==='plan.evidence').length,1);
});

test('limite recente não apaga vínculo histórico nem aceita conclusão de recusa',t=>{
  const m=tema(t), a=m.semear(), {log,sessao,id}=a;
  log.acrescenta('plan.evidence',{id,plano_sha:planos.normalizarPlano(PLANO).sha,passo:1,evidencia:ref(a.negativo)},{origem:'tela'});
  for(let i=0;i<21;i++){
    log.acrescenta('tool.invoked',{call_id:'c_novo_'+i,name:'ler_arquivo'},{turno:2});
    log.acrescenta('tool.end',{call_id:'c_novo_'+i,ok:true},{turno:2});
  }
  log.acrescenta('tool.invoked',{call_id:'c_pulado',name:'ler_arquivo'},{turno:2});
  const pulado=log.acrescenta('tool.end',{call_id:'c_pulado',ok:false,pulada:true},{turno:2});
  const r=planos.revisarEvidencias(log.eventos(),sessao,id);
  assert.equal(r.recibos.length,20);
  assert.equal(r.recibos.some(e=>e.seq===a.negativo.seq||e.seq===pulado.seq),false);
  assert.equal(r.passos[0].evidencia.sha,ref(a.negativo).sha);
  const invalida=log.eventos().map(e=>e.seq===a.negativo.seq?{...e,payload:{...e.payload,ok:true}}:e);
  assert.equal(planos.revisarEvidencias(invalida,sessao,id).passos[0].evidencia,null);
});
