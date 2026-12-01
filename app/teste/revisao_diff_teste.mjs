import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { normalizarPlano } from '../servidor/harness/plano.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { criarRevisorDiff, registrarRevisaoDiff } from '../servidor/git/revisao_diff.mjs';

const soma = (s) => createHash('sha256').update(s).digest('hex');
const ROT = '/api/k/h/plano/revisar-diff';
const ID = 'p_1111111111111111';
const REAL = "test.only('SINAL PRIVADO DA FIXTURE', () => { throw new Error('não executar conteúdo'); });";
const NORMAL = "test('normal', () => {});";
const P = normalizarPlano({titulo:'Plano sintético',passos:[{texto:'Conferir prova'}]});
const chama = (raiz, ...args) => execFileSync('git', ['-C', raiz, ...args], {encoding:'utf8', env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_AUTHOR_NAME:'Fixture',GIT_AUTHOR_EMAIL:'f@invalid',GIT_COMMITTER_NAME:'Fixture',GIT_COMMITTER_EMAIL:'f@invalid'}}).trim();
function fixture(t) {
  const casa=fs.mkdtempSync(path.join(os.tmpdir(),'revisao-diff-')), raiz=path.join(casa,'repo');
  t.after(()=>fs.rmSync(casa,{recursive:true,force:true}));
  fs.mkdirSync(raiz); chama(raiz,'init','-q','--template=');
  fs.writeFileSync(path.join(raiz,'amostra.test.js'),NORMAL+'\n');
  chama(raiz,'add','.'); chama(raiz,'commit','-qm','base sintética');
  const base=chama(raiz,'rev-parse','HEAD');
  fs.writeFileSync(path.join(raiz,'amostra.test.js'),NORMAL+'\n'+REAL+'\nit.skip("outro", () => {});\n');
  fs.writeFileSync(path.join(raiz,'binario.test.js'),Buffer.from([0,1,2]));
  fs.writeFileSync(path.join(raiz,'origem.js'), 'function normal() {}\n<<<<<<< sintético\n');
  fs.symlinkSync('origem.js',path.join(raiz,'link.js'));
  chama(raiz,'add','.'); chama(raiz,'commit','-qm','prova sintética');
  const head=chama(raiz,'rev-parse','HEAD');
  const h=criarHarness({home:casa,raiz,dir:path.join(casa,'estado'),sincronizadas:{pastas:[],falhas:[]},motor:async function*(){ assert.fail('não deve chamar motor'); }});
  const {sessao}=h.novaSessao(), log=h.logDe(sessao);
  log.acrescenta('turn.start', {}, {turno:1});
  log.acrescenta('plan.proposed',{id:ID,...P},{turno:1});
  log.acrescenta('turn.end',{reason:'completed'},{turno:1});
  return {casa,raiz,base,head,h,log,corpo:{sessao,plano:ID,repositorio:'Fixture'}};
}
async function httpFixture(t, m, revisar) {
  let router;
  const srv=http.createServer(async (req,res)=>{if(!(await router.atende(req,res))){res.writeHead(404);res.end();}});
  await new Promise((ok)=>srv.listen(0,'127.0.0.1',ok));
  t.after(()=>{srv.closeAllConnections();return new Promise((ok)=>srv.close(ok));});
  const host='127.0.0.1:'+srv.address().port, token='1'.repeat(64);
  router=criarRoteador({token,hosts:new Set([host])});
  registrarRevisaoDiff(router,m.h,revisar);
  return async (corpo, autoriza=true)=>{
    const r=await fetch('http://'+host+ROT+(corpo? '':'/repositorios'),{method:corpo?'POST':'GET',body:corpo&&JSON.stringify(corpo),headers:{origin:'http://'+host,...(corpo?{'content-type':'application/json'}:{}),...(autoriza?{'x-koema-token':token}:{})}});
    return {status:r.status,dado:await r.json().catch(()=>null)};
  };
}
const rev = (m) => criarRevisorDiff({repos:()=>[{nome:'Fixture',caminho:m.raiz}]});

test('revisa diff Git realmente comprometido, cita linhas novas e preserva Git/plano/conteúdo',async t=>{
  const m=fixture(t), revisar=rev(m), pede=await httpFixture(t,m,revisar);
  fs.appendFileSync(path.join(m.raiz,'amostra.test.js'),'test.only("worktree não deve entrar");\n');
  const preserva=['.git/index','.git/HEAD','amostra.test.js','origem.js'];
  const estado=()=>[...preserva.map((f)=>soma(fs.readFileSync(path.join(m.raiz,f)))),soma(fs.readFileSync(m.log.arquivo)),chama(m.raiz,'rev-parse','HEAD')];
  const antes=estado(), resp=await pede(m.corpo);
  assert.equal(resp.status,200,JSON.stringify(resp.dado));
  assert.deepEqual([resp.dado.base,resp.dado.commit],[m.base,m.head]);
  assert.match(resp.dado.shaDiff,/^[a-f0-9]{64}$/);
  assert.deepEqual(resp.dado.achados.map((x)=>[x.arquivo,x.linha,x.regra]),[['amostra.test.js',2,'teste_focado'],['amostra.test.js',3,'teste_omitido'],['origem.js',2,'conflito_textual']]);
  assert.equal(resp.dado.achados[0].shaLinha,soma(REAL));
  assert.equal(resp.dado.parcial,true);
  assert.doesNotMatch(JSON.stringify(resp.dado),/SINAL PRIVADO|worktree não deve|link\.js|binario\.test\.js|\/tmp\//);
  assert.deepEqual(estado(),antes);
});
test('rota explícita autenticada: lista nomes sem Git e rejeita sessão/plano/repo/body impreciso',async t=>{
  const m=fixture(t), r=rev(m);
  let chamadas=0;
  const pede=await httpFixture(t,m,{...r,revisar(...args){chamadas++; return r.revisar(...args);}});
  assert.equal((await pede(null,false)).status,403);
  assert.equal((await pede(m.corpo,false)).status,403);
  assert.deepEqual(await pede(),{status:200,dado:{repositorios:['Fixture']}});
  assert.equal((await pede({...m.corpo,repositorio:m.raiz})).status,404);
  assert.equal((await pede({...m.corpo,ref:'HEAD'})).status,400);
  assert.equal((await pede({...m.corpo,plano:'p_2222222222222222'})).status,409);
  assert.equal(chamadas,1,'somente repositório não encontrado chega ao revisor');
  assert.equal((await pede(m.corpo)).status,200);
});
test('limita achados, explicita parcial e não deduz aprovação quando nada é encontrado',async t=>{
  const m=fixture(t), pede=await httpFixture(t,m,rev(m));
  fs.writeFileSync(path.join(m.raiz,'novo.test.js'),Array.from({length:35},(_,i)=>'it.only("'+i+'", () => {});').join('\n')+'\n');
  chama(m.raiz,'add','.'); chama(m.raiz,'commit','-qm','execução com limite');
  const muitos=await pede(m.corpo);
  assert.equal(muitos.status,200);
  assert.equal(muitos.dado.achados.length,30);
  assert.equal(muitos.dado.parcial,true);
  fs.writeFileSync(path.join(m.raiz,'so-normal.js'),'function nova() {}\n');
  chama(m.raiz,'add','.'); chama(m.raiz,'commit','-qm','sem sinal');
  const nenhum=await pede(m.corpo);
  assert.equal(nenhum.status,200);
  assert.deepEqual(nenhum.dado.achados,[]);
  assert.equal(nenhum.dado.parcial,false);
  assert.equal(Object.hasOwn(nenhum.dado,'aprovado'),false);
});
test('recorte muito grande é explícito e volta sem conteúdo nem digest incompleto',async t=>{
  const m=fixture(t), pede=await httpFixture(t,m,rev(m));
  fs.writeFileSync(path.join(m.raiz,'grande.js'),'// '+'a'.repeat(169000)+'\n');
  chama(m.raiz,'add','.'); chama(m.raiz,'commit','-qm','excede bancada');
  const r=await pede(m.corpo);
  assert.equal(r.status,422);
  assert.match(r.dado.erro,/limite/i);
  assert.doesNotMatch(JSON.stringify(r.dado),/aaaaaa/);
});
test('maquinário limitado rejeita segunda revisão em voo e descarta plano que mudou durante leitura', async t => {
  const m=fixture(t);
  let libera, entrou;
  const espera=new Promise(r=>{libera=r;}), marcaEntrada=new Promise(r=>{entrou=r;});
  const {git}=await import('../servidor/git/git.mjs');
  let chamadas=0;
  const revisor=criarRevisorDiff({repos:()=>[{nome:'Fixture',caminho:m.raiz}], async git(raiz,args,opcoes) {
    assert.equal(opcoes.somenteLocal,true);
    assert.equal(opcoes.timeout,5000);
    if (++chamadas===1) { entrou(); await espera; }
    return git(raiz,args,opcoes);
  }});
  const pede=await httpFixture(t,m,revisor);
  const res=pede(m.corpo);
  await marcaEntrada;
  try {
    const concorrente=await pede(m.corpo);
    assert.equal(concorrente.status,409);
    assert.match(concorrente.dado.erro,/andamento/);
    assert.equal(chamadas,1);
    m.log.acrescenta('plan.proposed',{id:'p_2222222222222222',...P},{turno:2});
  } finally { libera(); }
  assert.equal((await res).status,409);
  assert.equal((await pede({...m.corpo,plano:'p_2222222222222222'})).status,200);
});
test('numeração da linha nova não assume que conteúdo com +++ ou remoções sejam cabeçalhos', async t => {
  const m=fixture(t), pede=await httpFixture(t,m,rev(m));
  const outras=['// novo início','+++ material de fixture','// test.only("marca citável em comentário")','// linha neutra','// it.skip("outra marca textual")'];
  fs.writeFileSync(path.join(m.raiz,'amostra.test.js'),outras.join('\n')+'\n');
  chama(m.raiz,'add','.'); chama(m.raiz,'commit','-qm','hunk sem contexto');
  const r=await pede(m.corpo);
  assert.equal(r.status,200);
  assert.deepEqual(r.dado.achados.map(x=>[x.linha,x.shaLinha]), [[3,soma(outras[2])],[5,soma(outras[4])]]);
  assert.equal(r.dado.parcial,false);
});
