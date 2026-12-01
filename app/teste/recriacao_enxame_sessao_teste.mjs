import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {registrarEnxame} from '../servidor/assinaturas/enxame.mjs';

const prefix='/api/k/a/enxame/sessoes';
test('Enxame expõe uma entrada supervisionada separada, estado e cancelamento',async()=>{
 const leituras=new Map(),escritas=new Map();
 const chamada=[];
 registrarEnxame({leitura:(r,f)=>leituras.set(r,f),escrita:(r,f)=>escritas.set(r,f)}, {}, {
   iniciar:c=>{chamada.push(c);return {id:'fixture'};},estado:q=>q,cancelar:c=>c
 });
 assert.ok(escritas.has(prefix+'/iniciar'),'a tarefa supervisionada não tem entrada nativa');
 assert.ok(escritas.has(prefix+'/cancelar'));
 assert.ok(leituras.has(prefix+'/estado'));
 assert.deepEqual(await escritas.get(prefix+'/iniciar')({projeto:'projeto-demo',tarefa:'Leia o índice.'}),{id:'fixture'});
 assert.equal(chamada.length,1);
});
async function mundo(t, executar) {
 const {criarSessoesSupervisionadas}=await import('../servidor/assinaturas/sessoes_supervisionadas.mjs');
 const raiz=fs.mkdtempSync(path.join(os.tmpdir(),'sessao-'));t.after(()=>fs.rmSync(raiz,{recursive:true,force:true}));
 const repo=path.join(raiz,'repo');fs.mkdirSync(repo);
 execFileSync('git',['init','-q',repo]);
 fs.writeFileSync(path.join(repo,'indice.md'),'Índice de cortiça F93.\n');
 fs.writeFileSync(path.join(repo,'.env'),'SEGREDO-SINTETICO-NAO-LER');
 fs.symlinkSync(path.join(raiz,'fora'),path.join(repo,'fora.md'));
 const config={dir:path.join(raiz,'estado'),resolverProjeto:id=>id==='fa2200aa55bb1199cc770033'?repo:null,executar};
 return {app:criarSessoesSupervisionadas(config),config,repo};
}
test('relatório aponta arquivos da área isolada, reabre e preserva a origem',async t=>{
 const seen=[];
 const {app,config,repo}=await mundo(t,async({arquivos})=>{seen.push(arquivos);return {resumo:'Sobre o índice F93',referencias:['indice.md']}});
 const a=await app.iniciar({projeto:'fa2200aa55bb1199cc770033',tarefa:'Leia o índice.'});
 const b=await app.iniciar({projeto:'fa2200aa55bb1199cc770033',tarefa:'Confira o índice.'});
 await app.ociosa();
 assert.notEqual(a.id,b.id);
 assert.deepEqual(seen.map(xs=>xs.map(x=>x.nome)),[['indice.md'],['indice.md']]);
 const e=app.estado({id:a.id});
 assert.equal(e.estado,'concluida');
 assert.equal(e.relatorio.resumo,'Sobre o índice F93');
 assert.notEqual(e.worktree,app.estado({id:b.id}).worktree);
 assert.deepEqual(e.relatorio.referencias.map(x=>x.nome),['indice.md']);
 const {criarSessoesSupervisionadas}=await import('../servidor/assinaturas/sessoes_supervisionadas.mjs');
 assert.deepEqual(criarSessoesSupervisionadas(config).estado({id:a.id}),e);
 assert.equal(fs.readFileSync(path.join(repo,'indice.md'),'utf8'),'Índice de cortiça F93.\n');
});
test('cancelamento torna resposta tardia incapaz de gravar sucesso e fora da seleção é recusado',async t=>{
 let entrou,solta;const espera=new Promise(ok=>{entrou=ok});
 const {app}=await mundo(t,async({sinal})=>{entrou(sinal);return new Promise(ok=>{solta=ok})});
 await assert.rejects(()=>app.iniciar({projeto:'não-registrado',tarefa:'Leia o índice.'}),e=>e.status===404);
 const a=await app.iniciar({projeto:'fa2200aa55bb1199cc770033',tarefa:'Leia o índice.'});
 const sinal=await espera;
 assert.equal(app.estado({id:a.id}).estado,'rodando');
 await app.cancelar({id:a.id});
 assert.equal(sinal.aborted,true);
 solta({resumo:'Respondeu tarde',referencias:['indice.md']});
 await app.ociosa();
 const e=app.estado({id:a.id});assert.equal(e.estado,'cancelada');assert.equal(e.relatorio,null);
});
