import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarCriar } from '../servidor/criar/criar.mjs';
import { registrar } from '../servidor/criar/rotas.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';

const id=(i)=>'n_'+i.toString(16).padStart(16,'0');
const [a,b,c,d]=[1,2,3,4].map(id);
const NOS=[
  {id:a,tipo:'ideia',texto:'Quadrado turquesa'},
  {id:b,tipo:'ideia',texto:'Luz laranja'},
  {id:c,tipo:'composicao',texto:'Enquadramento 4:3'},
  {id:d,tipo:'entrega',texto:'Rever com a equipe'},
];
const modelo=(de=a)=>({tipo:'roteiro',nome:'Roteiro local',dados:{nos:NOS,ligacoes:[{de,para:c},{de:c,para:d}]}});
const status=n=>e=>e?.status===n;
function raizDe(t) {
 const r=fs.mkdtempSync(path.join(os.tmpdir(),'koema-roteiro-'));
 t.after(()=>fs.rmSync(r,{recursive:true,force:true}));
 return r;
}
test('roteiro conserva nós e ligação substituída entre instâncias do mesmo volume',t=>{
 const raiz=raizDe(t), loja=criarCriar({raiz});
 const salvo=loja.salvar(modelo());
 assert.match(salvo.id,/^roteiro-/);
 assert.match(salvo.revisao,/^[a-f0-9]{64}$/);
 const antes=criarCriar({raiz}).projeto(salvo.id);
 assert.deepEqual(antes.dados,modelo().dados);
 const depois=loja.salvar({...modelo(b),id:salvo.id,revisao:antes.revisao});
 const reaberto=criarCriar({raiz});
 assert.notEqual(antes.revisao,depois.revisao);
 assert.deepEqual(reaberto.projeto(salvo.id).dados,modelo(b).dados);
 assert.equal(reaberto.projetos()[0].id,salvo.id);
 assert.throws(()=>criarCriar({raiz:raizDe(t)}).projeto(salvo.id),status(404));
});
test('rascunho estruturalmente inválido, revisão vencida ou exportar não sobrescrevem',t=>{
 const raiz=raizDe(t), loja=criarCriar({raiz}), salvo=loja.salvar(modelo());
 const p=loja.projeto(salvo.id);
 const muda=(dados,extra={})=>loja.salvar({tipo:'roteiro',nome:'Mesmo roteiro',id:salvo.id,revisao:salvo.revisao,dados,...extra});
 const ruins=[
  {...p.dados,ligacoes:[{de:b,para:d}]},
  {...p.dados,ligacoes:[{de:id(99),para:c}]},
  {...p.dados,ligacoes:[{de:a,para:c},{de:b,para:c}]},
  {...p.dados,nos:[...NOS,NOS[0]]},
  {...p.dados,nos:[...NOS,{id:id(99),tipo:'efeito',texto:'rascunho'}]},
  {...p.dados,nos:[...NOS,{id:id(99),tipo:'ideia',texto:'rascunho',plugin:'fora do contrato'}]},
  {...p.dados,nos:Array.from({length:25},(_,i)=>({id:id(i+1),tipo:'ideia',texto:''})),ligacoes:[]},
  {...p.dados,nos:[{...NOS[0],texto:'a'.repeat(601)}],ligacoes:[]},
  {...p.dados,execucao:false},
 ];
 for(const ruim of ruins)assert.throws(()=>muda(ruim),status(400));
 assert.throws(()=>muda(p.dados,{revisao:'e'.repeat(64)}),status(409));
 assert.throws(()=>muda(p.dados,{revisao:undefined}),status(409));
 assert.throws(()=>loja.exportar({id:salvo.id,formato:'svg',conteudo:'<svg />'}),status(400));
 assert.throws(()=>loja.salvar({tipo:'quadro',id:salvo.id,nome:'Tipo antigo',dados:{notas:[],ligacoes:[]}}),status(409));
 assert.deepEqual(loja.projeto(salvo.id),p);
 const q=loja.salvar({tipo:'quadro',nome:'Quadro de controle',dados:{notas:[],ligacoes:[]}});
 assert.equal(loja.projeto(q.id).tipo,'quadro');
 assert.equal(loja.projetos().length,2);
});
async function localDe(t) {
 const raiz=raizDe(t), gravacoes=[], loja=criarCriar({raiz,registro:e=>gravacoes.push(e)});
 let router;
 const srv=http.createServer(async(req,res)=>{if(!(await router.atende(req,res))){res.writeHead(404);res.end();}});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 t.after(()=>{srv.closeAllConnections();return new Promise(r=>srv.close(r));});
 const host='127.0.0.1:'+srv.address().port, token='a'.repeat(64);
 router=criarRoteador({host,hosts:new Set([host]),token});
 registrar(router,null,{criar:loja});
 async function pede(rota,corpo,autoriza=true){
  const auth=autoriza?{'x-koema-token':token,origin:'http://'+host}:{};
  const r=await fetch('http://'+host+'/api/k/d/criar/'+rota,corpo?{method:'POST',headers:{...auth,'content-type':'application/json'},body:JSON.stringify(corpo)}:{headers:auth});
  return {status:r.status,dado:await r.json().catch(()=>null)};
 }
 return {raiz,loja,pede,gravacoes};
}
test('rotas existentes preservam token local e abrem o roteiro explicitamente salvo',async t=>{
 const {loja,pede}=await localDe(t);
 assert.equal((await pede('salvar',modelo(),false)).status,403);
 assert.equal(loja.projetos().length,0);
 const r=await pede('salvar',modelo());
 assert.equal(r.status,200);
 assert.equal((await pede('projeto?id='+r.dado.id,null,false)).status,403);
 assert.deepEqual((await pede('projeto?id='+r.dado.id)).dado.dados,modelo().dados);
});
test('rota autenticada exige título normalizado de 1 a 120 sem gravar os recusados',async t=>{
 const {raiz,pede,gravacoes}=await localDe(t);
 const cria=nome=>({...modelo(),nome});
 const invalidos=[
  ['x'.repeat(121),'nome com até 120 caracteres'],
  ['x'.repeat(200),'nome com até 120 caracteres'],
  [' \t\n ','dê um nome ao roteiro'],
 ];
 for(const [nome,erro] of invalidos){
  assert.deepEqual(await pede('salvar',cria(nome)),{status:400,dado:{erro}});
  assert.deepEqual(fs.readdirSync(raiz),[]);
  assert.deepEqual(gravacoes,[]);
 }
 const titulo='Á'+'x'.repeat(119);
 const salvo=await pede('salvar',cria(titulo));
 assert.equal(salvo.status,200);
 const abrir='projeto?id='+salvo.dado.id;
 const documento=await pede(abrir);
 assert.equal(documento.status,200);
 assert.equal(documento.dado.nome,titulo);
 assert.equal(documento.dado.nome.length,120);
 assert.equal(gravacoes.length,1);
 const pasta=path.join(raiz,'_criar',salvo.dado.id), arquivo=path.join(pasta,'projeto.json');
 const antes=fs.readFileSync(arquivo), pastaAntes=fs.statSync(pasta,{bigint:true});
 for(const [nome,erro] of invalidos){
  assert.deepEqual(await pede('salvar',{...cria(nome),id:salvo.dado.id,revisao:salvo.dado.revisao}),{status:400,dado:{erro}});
  assert.deepEqual(fs.readdirSync(path.dirname(pasta)),[salvo.dado.id]);
  assert.deepEqual(fs.readdirSync(pasta),['projeto.json']);
  assert.deepEqual(fs.readFileSync(arquivo),antes);
  assert.equal(fs.statSync(pasta,{bigint:true}).mtimeNs,pastaAntes.mtimeNs);
  assert.deepEqual(await pede(abrir),documento);
  assert.equal(gravacoes.length,1);
 }
 const minimo=await pede('salvar',{...cria('  Ú \t'),id:salvo.dado.id,revisao:salvo.dado.revisao});
 assert.equal(minimo.status,200);
 assert.equal((await pede(abrir)).dado.nome,'Ú');
 assert.equal(gravacoes.length,2);
});
