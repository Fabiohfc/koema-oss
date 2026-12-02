import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { git as gitTravado } from '../servidor/git/git.mjs';

const sut = () => import('../servidor/git/grafo_codigo.mjs');
const hash = (b) => createHash('sha256').update(b).digest('hex');
const git = (raiz,...args) => execFileSync('git',['-C',raiz,...args],{encoding:'utf8',env:{...process.env,GIT_OPTIONAL_LOCKS:'0'},stdio:['ignore','pipe','pipe']}).trim();
const publica = (raiz) => { git(raiz,'add','--','.'); git(raiz,'commit','-m','fixture'); return git(raiz,'rev-parse','HEAD'); };
function fonte(raiz,nome,texto) { const arq=path.join(raiz,nome); fs.mkdirSync(path.dirname(arq),{recursive:true}); fs.writeFileSync(arq,texto); }
function cria(t) {
  const casa=fs.mkdtempSync(path.join(os.tmpdir(),'koema-grafo-')); t.after(()=>fs.rmSync(casa,{recursive:true,force:true}));
  const raiz=path.join(casa,'projeto'); fs.mkdirSync(raiz);
  git(raiz,'init','--initial-branch=main','-q');
  git(raiz,'config','user.name','Bancada'); git(raiz,'config','user.email','bancada@example.test');
  return { casa,raiz };
}
const a='src/a.ts', b='src/b.ts', principal='src/entrada.ts', outro='src/outro.ts';
const fonteInicial = [
  '// import { fantasma } from "./b.ts";',
  '/* import { fantasma } from "./b.ts";',
  'import "./b.ts"; */',
  'import { a } from "./a.ts";',
  'export { b } from "./b.ts";',
  'import "pacote";',
  'import "./ausente.ts";',
  'const texto = "import \'./b.ts\'";',
  'const chamada = import("./b.ts");',
  '',
].join('\n');
function semeia(raiz) {
  fonte(raiz,principal,fonteInicial);
  fonte(raiz,outro,'import { a } from "./a.ts";\nexport default a;\n');
  fonte(raiz,a,'export const a = 17;\n');
  fonte(raiz,b,'export const b = 34;\n');
  return publica(raiz);
}
const erro = (status) => (e) => e.status === status;
const shape = (xs) => xs.map(({origem,destino,linha,tipo})=>[origem,destino,linha,tipo]);

test('grafo deriva somente import/reexport relativo explícito no commit e abre a própria linha material', async(t)=>{
  const { criarGrafoCodigo }=await sut(), {raiz}=cria(t), head=semeia(raiz);
  const g=criarGrafoCodigo({repos:()=>[{nome:'Bancada',caminho:raiz}]});
  const r=await g.atualiza({repositorio:'Bancada'});
  assert.equal(r.commit,head);
  assert.equal(r.parcial,false);
  assert.deepEqual(shape(r.arestas),[[principal,a,4,'importa'],[principal,b,5,'reexporta'],[outro,a,1,'importa']]);
  assert.equal(JSON.stringify(r).includes(raiz),false);
  const s=await g.origem({repositorio:'Bancada',indice:r.indice,aresta:r.arestas[0].id});
  assert.equal(s.arquivo,principal); assert.equal(s.linha,4);
  assert.equal(s.texto,fonteInicial.split('\n')[3]);
  await assert.rejects(g.origem({repositorio:'Bancada',indice:r.indice,aresta:'f'.repeat(24)}),erro(404));
});

test('HEAD novo invalida a fonte antiga e rebuild não perde a relação de outro chamador',async(t)=>{
  const { criarGrafoCodigo }=await sut(), {raiz}=cria(t);
  semeia(raiz);
  const g=criarGrafoCodigo({repos:()=>[{nome:'Bancada',caminho:raiz}]});
  const prev=await g.atualiza({repositorio:'Bancada'});
  fonte(raiz,principal,'// uma edição ainda não versionada\n\nimport { b } from "./b.ts";\n');
  assert.equal((await g.origem({repositorio:'Bancada',indice:prev.indice,aresta:prev.arestas[0].id})).linha,4);
  const commit=publica(raiz);
  await assert.rejects(g.origem({repositorio:'Bancada',indice:prev.indice,aresta:prev.arestas[0].id}),erro(409));
  const novo=await g.atualiza({repositorio:'Bancada'});
  assert.equal(novo.commit,commit); assert.notEqual(novo.indice,prev.indice);
  assert.deepEqual(shape(novo.arestas),[[principal,b,3,'importa'],[outro,a,1,'importa']]);
  const mater=await g.origem({repositorio:'Bancada',indice:novo.indice,aresta:novo.arestas[0].id});
  assert.equal(mater.texto,'import { b } from "./b.ts";');
  const novoSemMudanca=await g.atualiza({repositorio:'Bancada'});
  assert.notEqual(novoSemMudanca.indice,novo.indice);
  await assert.rejects(g.origem({repositorio:'Bancada',indice:novo.indice,aresta:novo.arestas[0].id}),erro(409));
});

test('só fonte regular elegível e limitada, sem ler a raiz vizinha nem modificar o Git',async(t)=>{
  const { criarGrafoCodigo }=await sut(), {raiz,casa}=cria(t);
  fonte(casa,'vizinho.ts','DADO_NAO_CADASTRADO');
  fonte(raiz,'src/0-entrada.ts','import "./0-elo.ts";\nimport "./0-grande.ts";\nimport "../node_modules/oculto.ts";\nimport "../../../vizinho.ts";\n');
  fonte(raiz,'src/0-grande.ts','/'.repeat(49200));
  fonte(raiz,'node_modules/oculto.ts','valor que não deve aparecer');
  fs.symlinkSync(path.join(casa,'vizinho.ts'),path.join(raiz,'src/0-elo.ts'));
  for(let n=0;n<100;n++) fonte(raiz,`src/${String(n).padStart(3,'0')}-regular.ts`,`export const n = ${n};\n`);
  const head=publica(raiz), antes=hash(fs.readFileSync(path.join(raiz,'.git','index')));
  let lista=[{nome:'Bancada',caminho:raiz}];
  const g=criarGrafoCodigo({repos:()=>lista});
  await assert.rejects(g.atualiza({repositorio:casa}),erro(404));
  const r=await g.atualiza({repositorio:'Bancada'});
  assert.equal(r.parcial,true); assert.ok(r.arquivos<=96); assert.deepEqual(r.arestas,[]);
  assert.equal(JSON.stringify(r).includes('DADO_NAO_CADASTRADO'),false);
  assert.equal(git(raiz,'rev-parse','HEAD'),head);
  assert.equal(git(raiz,'status','--porcelain=v1'),'');
  assert.equal(hash(fs.readFileSync(path.join(raiz,'.git','index'))),antes);
  lista=[];
  await assert.rejects(g.origem({repositorio:'Bancada',indice:r.indice,aresta:'f'.repeat(24)}),erro(404));
});

test('leitura HTTP do grafo exige token, distingue captura antiga e recusa chave ausente na captura atual',async(t)=>{
  const { criarGrafoCodigo, registrarGrafoCodigo }=await sut(), {raiz}=cria(t);
  semeia(raiz);
  const g=criarGrafoCodigo({repos:()=>[{nome:'Bancada',caminho:raiz}]});
  const hosts=new Set(), token='token-sintetico-de-grafo', roteador=criarRoteador({hosts,token});
  registrarGrafoCodigo(roteador,g);
  const s=createServer((req,res)=>roteador.atende(req,res)); s.listen(0,'127.0.0.1'); await once(s,'listening');
  t.after(()=>{s.closeAllConnections();s.close();});
  const host='127.0.0.1:'+s.address().port,base='http://'+host,qs='?repositorio=Bancada'; hosts.add(host);
  assert.deepEqual(roteador.rotas(),{leitura:['/api/k/git/grafo','/api/k/git/grafo/atualidade','/api/k/git/grafo/origem','/api/k/git/grafo/arquivo'],escrita:[]});
  assert.equal((await fetch(base+'/api/k/git/grafo'+qs)).status,403);
  const req = (p='')=>fetch(base+'/api/k/git/grafo'+p,{headers:{'x-koema-token':token}});
  assert.equal((await req(qs+'&caminho=outro')).status,400);
  const a=await (await req(qs)).json(), atual=await req(qs);
  assert.equal(atual.status,200);
  const b=await atual.json();
  assert.notEqual(a.indice,b.indice);
  const velho=await req('/origem'+qs+'&indice='+a.indice+'&aresta='+b.arestas[0].id);
  assert.equal(velho.status,409);
  const ausente='0'.repeat(24);
  assert.ok(!b.arestas.some(({id})=>id===ausente));
  const semRelacao=await req('/origem'+qs+'&indice='+b.indice+'&aresta='+ausente);
  assert.equal(semRelacao.status,404);
  assert.deepEqual(await semRelacao.json(),{erro:'Relação não encontrada neste índice.'});
  const bom=await req('/origem'+qs+'&indice='+b.indice+'&aresta='+b.arestas[0].id);
  assert.equal(bom.status,200); assert.equal((await bom.json()).linha,4);
});

test('atualizações HTTP simultâneas recusam repetição e terceiro projeto sem trabalho Git extra', {timeout:8000}, async(t)=>{
  const { criarGrafoCodigo, registrarGrafoCodigo }=await sut();
  const repos=['Primeiro','Segundo','Terceiro'].map(nome=>{
    const {raiz}=cria(t);
    return {nome,caminho:raiz,commit:semeia(raiz)};
  });
  const [a,b,c]=repos;
  const pausas=new Map([a,b].map(x=>[x.caminho,{entrou:Promise.withResolvers(),libera:Promise.withResolvers()}]));
  t.after(()=>{for(const p of pausas.values())p.libera.resolve();});
  const pedidosGit=[], executadosGit=[];
  const g=criarGrafoCodigo({repos:()=>repos,git:async(raiz,args,opcoes)=>{
    const registro=[raiz,args[0]], pausa=pausas.get(raiz);
    pedidosGit.push(registro);
    if(pausa && !pausa.iniciou){
      pausa.iniciou=true;
      pausa.entrou.resolve();
      await pausa.libera.promise;
    }
    executadosGit.push(registro);
    return gitTravado(raiz,args,opcoes);
  }});
  const hosts=new Set(), token='token-sintetico-de-concorrencia', roteador=criarRoteador({hosts,token});
  registrarGrafoCodigo(roteador,g);
  const s=createServer((req,res)=>roteador.atende(req,res));
  s.listen(0,'127.0.0.1'); await once(s,'listening');
  t.after(()=>{s.closeAllConnections();s.close();});
  const host='127.0.0.1:'+s.address().port; hosts.add(host);
  const pede=repo=>fetch('http://'+host+'/api/k/git/grafo?repositorio='+repo.nome,{headers:{'x-koema-token':token}});
  const verificaRecusa=async r=>{
    assert.equal(r.status,409);
    assert.deepEqual(await r.json(),{erro:'Há uma atualização de grafo em andamento. Tente novamente.'});
  };

  const aAtivo=pede(a);
  await pausas.get(a.caminho).entrou.promise;
  await verificaRecusa(await pede(a)); // slot livre, mas o mesmo repositório já está ocupado.
  const bAtivo=pede(b);
  await pausas.get(b.caminho).entrou.promise;
  await verificaRecusa(await pede(c)); // repositório diferente e os dois slots já ocupados.
  assert.deepEqual(pedidosGit,[[a.caminho,'rev-parse'],[b.caminho,'rev-parse']]);
  assert.deepEqual(executadosGit,[]);
  for(const p of pausas.values())p.libera.resolve();
  for(const [r,x] of [[await aAtivo,a],[await bAtivo,b]]){
    assert.equal(r.status,200);
    assert.equal((await r.json()).commit,x.commit);
  }
  const comandos=['rev-parse','ls-tree','cat-file','rev-parse'];
  for(const x of [a,b])assert.deepEqual(executadosGit.filter(([raiz])=>raiz===x.caminho).map(([,cmd])=>cmd),comandos);
  assert.equal(pedidosGit.some(([raiz])=>raiz===c.caminho),false);
  assert.equal(executadosGit.length,8);
  const cDepois=await pede(c);
  assert.equal(cDepois.status,200);
  assert.equal((await cDepois.json()).commit,c.commit);
  assert.deepEqual(executadosGit.filter(([raiz])=>raiz===c.caminho).map(([,cmd])=>cmd),comandos);
});
