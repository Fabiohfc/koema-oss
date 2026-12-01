import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as aguarda} from 'node:timers/promises';
import {criarSessoesSupervisionadas,executorSupervisionado} from '../servidor/assinaturas/sessoes_supervisionadas.mjs';
import {registrarEnxame} from '../servidor/assinaturas/enxame.mjs';
import {criarRoteador} from '../servidor/onda2/comum.mjs';

const PROJETO='fa2200aa55bb1199cc770033';
const tarefa='Confira o caderno de laboratório.';
const resposta={resumo:'Caderno conferido.',referencias:['caderno.md']};
function mundo(t, cfg={}) {
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'supervisao-admissao-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const repo=path.join(base,'repo');execFileSync('git',['init','-q',repo]);
 fs.writeFileSync(path.join(repo,'caderno.md'),'Caderno sintético F93.\n');
 const dir=path.join(base,'estado');
 const app=criarSessoesSupervisionadas({dir,resolverProjeto:()=>repo,executar:async()=>resposta,...cfg});
 return {base,dir,app,repo};
}
test('admissão exige o identificador público antes de resolver o projeto',async t=>{
 let resolucoes=0;
 const {app,repo}=mundo(t,{resolverProjeto:()=>{resolucoes++;return repo;}});
 await assert.rejects(()=>app.iniciar({projeto:'sem-identificador-publico',tarefa}),{status:404});
 assert.equal(resolucoes,0);
 const s=await app.iniciar({projeto:PROJETO,tarefa});await app.ociosa();
 assert.equal(app.estado({id:s.id}).projeto,PROJETO);
 assert.equal(app.estado().sessoes[0].projeto,PROJETO);
 assert.equal(resolucoes,1);
});
test('admissão distribui preparações repetidas no tempo sem chamar o modelo a mais',async t=>{
 let instante=10000, chamadas=0;
 const {app}=mundo(t,{agora:()=>instante,executar:async()=>{chamadas++;return resposta;}});
 for(let i=0;i<4;i++){await app.iniciar({projeto:PROJETO,tarefa});await app.ociosa();}
 await assert.rejects(()=>app.iniciar({projeto:PROJETO,tarefa}),{status:429});
 assert.equal(chamadas,4);
 instante+=1000;
 await app.iniciar({projeto:PROJETO,tarefa});await app.ociosa();
 assert.equal(chamadas,5);
});
test('limite de espaço preserva estado e não inicia trabalho',async t=>{
 let chamadas=0;
 const {app,dir}=mundo(t,{executar:async()=>{chamadas++;return resposta;}});
 const ids=Array.from({length:50},()=>randomUUID());
 fs.mkdirSync(dir);
 for(const id of ids)fs.mkdirSync(path.join(dir,id));
 await assert.rejects(()=>app.iniciar({projeto:PROJETO,tarefa}),{status:409});
 assert.deepEqual(fs.readdirSync(dir).sort(),ids.sort());
 assert.equal(chamadas,0);
});
test('prazo encerrado não grava relatório e sinaliza a interrupção do executor',async t=>{
 let sinal;
 const {app}=mundo(t,{prazo:12,executar:({sinal:s})=>{sinal=s;return new Promise(()=>{});}});
 const {id}=await app.iniciar({projeto:PROJETO,tarefa});
 await Promise.all([app.ociosa(),aguarda(35)]);
 assert.equal(sinal.aborted,true);
 assert.deepEqual([app.estado({id}).estado,app.estado({id}).motivo,app.estado({id}).relatorio],['falhou','Tempo limite da sessão.',null]);
});
test('roteador real preserva 409 e não registra Sessões na configuração sem a capacidade',async t=>{
 const {app}=mundo(t);
 const hosts=new Set(),token='sintetico-da-bancada';
 const roteador=criarRoteador({hosts,token}), nenhum=criarRoteador({hosts,token,soLeitura:true});
 registrarEnxame(roteador,{},app);registrarEnxame(nenhum,{},null);
 assert.equal(nenhum.rotas().escrita.some(x=>x.includes('/sessoes/')),false);
 assert.equal(nenhum.rotas().leitura.some(x=>x.includes('/sessoes/')),false);
 const s=createServer((req,res)=>roteador.atende(req,res));
 s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>{s.closeAllConnections();s.close();});
 const host='127.0.0.1:'+s.address().port, origin='http://'+host;
 hosts.add(host);
 const post=(rota,corpo)=>fetch(origin+'/api/k/a/enxame/sessoes/'+rota,{
  method:'POST',headers:{'x-koema-token':token,origin,'content-type':'application/json'},body:JSON.stringify(corpo)});
 const erro=await post('cancelar',{id:randomUUID()});
 assert.equal(erro.status,409);
 assert.deepEqual(await erro.json(),{erro:'A sessão não está em execução.'});
 const start=await post('iniciar',{projeto:PROJETO,tarefa});
 assert.equal(start.status,200); await start.json();await app.ociosa();
 const r=await fetch(origin+'/api/k/a/enxame/sessoes/estado',{headers:{'x-koema-token':token}});
 assert.equal(r.status,200);const j=await r.json();
 assert.equal(j.sessoes[0].projeto,PROJETO);
 assert.equal(JSON.stringify(j).includes(os.tmpdir()+'/supervisao-admissao-'),false);
});
test('executor recusa destino não local antes de consultar prontidão ou transportar',async()=>{
 let prontidao=0, transporte=0;
 const exec=executorSupervisionado({url:'https://motor.example.test/',modelo:async()=>{prontidao++;return 'm';},
  buscar:async()=>{transporte++;throw Error('transporte não previsto');}});
 await assert.rejects(()=>exec({tarefa,arquivos:[]}),/Sem modelo local/);
 assert.deepEqual([prontidao,transporte],[0,0]);
});
