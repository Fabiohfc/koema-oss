import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {setTimeout as espera} from 'node:timers/promises';
import {criarSessoesSupervisionadas,executorSupervisionado} from '../servidor/assinaturas/sessoes_supervisionadas.mjs';
const projeto='222222222222222222222222';
const resultado=resumo=>({resumo,referencias:['indice.md']});
function mundo(t,opts={}){
 const pasta=fs.mkdtempSync(path.join(os.tmpdir(),'revisao-pausa-'));
 t.after(()=>fs.rmSync(pasta,{recursive:true,force:true}));
 const repo=path.join(pasta,'git');
 execFileSync('git',['init','-q',repo]);fs.writeFileSync(path.join(repo,'indice.md'),'Documento de fixture.\n');
 const chamadas=[];let habilitado=true;
 const cfg={dir:path.join(pasta,'estado'),resolverProjeto:()=>habilitado?repo:null,
  executar:c=>new Promise(ok=>chamadas.push({...c,ok})),...opts};
 const app=criarSessoesSupervisionadas(cfg);t.after(()=>app.encerrar());
 return {app,chamadas,cfg,revogar:()=>{habilitado=false},nova:()=>app.iniciar({projeto,tarefa:'Revisar.'})};
}
const chave=(s,tentativa=s.tentativa)=>({id:s.id,tentativa});
const rodaFila=()=>new Promise(ok=>setImmediate(ok));
test('tentativa ignorando abort não publica durante pausa nem durante nova execução',async t=>{
 const {app,nova,chamadas}=mundo(t);
 const s=await nova();await rodaFila();
 assert.equal(app.pausar(chave(s)).estado,'pausada');
 assert.equal(chamadas[0].sinal.aborted,true);
 assert.throws(()=>app.pausar(chave(s)),{status:409});
 const v=await app.retomar(chave(s));await rodaFila();
 assert.equal(v.tentativa,2);assert.equal(s.worktree,v.worktree);
 chamadas[0].ok(resultado('tardia'));
 await rodaFila();
 assert.equal(app.estado(chave(s)).estado,'rodando');
 assert.equal(app.estado(chave(s)).relatorio,null);
 chamadas[1].ok(resultado('válida'));await app.ociosa();
 assert.equal(app.estado(chave(s)).relatorio.resumo,'válida');
});
test('falha na persistência de pausa conserva tentativa e transporte originais',async t=>{
 const {app,nova,chamadas}=mundo(t);
 const s=await nova();await rodaFila();
 const mock=t.mock.method(fs,'renameSync',()=>{throw Error('EIO sintético')});
 try{assert.throws(()=>app.pausar(chave(s)),/EIO/)}
 finally{mock.mock.restore();}
 assert.equal(chamadas[0].sinal.aborted,false);
 assert.equal(app.estado(chave(s)).estado,'rodando');
 chamadas[0].ok(resultado('continua'));await app.ociosa();
 assert.equal(app.estado(chave(s)).relatorio.resumo,'continua');
});
test('expiração, revogação e reinício não reabrem chamada; pausa conta no teto',async t=>{
 const {app,nova,chamadas,cfg,revogar}=mundo(t,{limitePausa:60});
 const a=await nova();app.pausar(chave(a));
 const b=await nova();app.pausar(chave(b));
 await assert.rejects(nova(),{status:409});
 const contagem=chamadas.length;
 revogar();
 await assert.rejects(()=>app.retomar(chave(a)),{status:409});
 const outra=criarSessoesSupervisionadas(cfg);
 assert.equal(outra.estado(chave(b)).estado,'interrompida');
 await assert.rejects(()=>outra.retomar(chave(b)),{status:409});
 await espera(90);
 assert.equal(app.estado(chave(a)).estado,'interrompida');
 await assert.rejects(()=>app.retomar(chave(a)),{status:409});
 assert.equal(chamadas.length,contagem);
});
test('cancelar pausa é terminal e cancelamento repetido não reenvia',async t=>{
 const {app,nova,chamadas}=mundo(t);
 const s=await nova();await rodaFila();
 app.pausar(chave(s));
 await app.cancelar({id:s.id});
 await assert.rejects(()=>app.retomar(chave(s)),{status:409});
 assert.equal(chamadas.length,1);assert.equal(app.estado(chave(s)).estado,'cancelada');
});
test('JSON legado limitado, SSE só conclui com DONE explícito',async()=>{
 const legado=JSON.stringify({choices:[{message:{content:JSON.stringify(resultado('legado'))}}]});
 const exec=executorSupervisionado({url:'http://127.0.0.1:1',modelo:async()=>'fixture',
  buscar:async()=>new Response(legado,{headers:{'content-type':'application/json'}})});
 assert.deepEqual(await exec({tarefa:'Revisar.',arquivos:[]}),resultado('legado'));
 const semFim=executorSupervisionado({url:'http://127.0.0.1:1',modelo:async()=>'fixture',
  buscar:async()=>new Response('data: {"choices":[{"delta":{"content":"{}"}}]}\n\n',
   {headers:{'content-type':'text/event-stream'}})});
 await assert.rejects(()=>semFim({tarefa:'Revisar.',arquivos:[]}),/fim explícito/);
});
test('área recriada com o mesmo caminho não passa pela identidade da área original',async t=>{
 const {app,nova,chamadas,cfg}=mundo(t);
 const s=await nova();await rodaFila();app.pausar(chave(s));
 const copia=path.join(cfg.dir,s.id,'worktrees',s.worktree,'copia');
 fs.renameSync(copia,copia+'.anterior');fs.mkdirSync(copia);
 await assert.rejects(()=>app.retomar(chave(s)),{status:409});
 assert.equal(chamadas.length,1);assert.equal(app.estado(chave(s)).estado,'pausada');
 await app.cancelar({id:s.id});
});
test('recusa MIME errado e teto de transporte antes de aceitar relatório',async()=>{
 const fake=(tipo,corpo)=>executorSupervisionado({url:'http://127.0.0.1:1',modelo:async()=>'fixture',
  buscar:async()=>new Response(corpo,{headers:{'content-type':tipo}})})({tarefa:'Revisar.',arquivos:[]});
 await assert.rejects(()=>fake('text/html','<p>Sem resultado.</p>'),/Formato de resposta/);
 await assert.rejects(()=>fake('application/json',' '.repeat(256*1024+1)),/Resposta longa/);
});
