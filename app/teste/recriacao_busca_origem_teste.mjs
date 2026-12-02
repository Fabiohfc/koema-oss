import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {criarRotasDocumentos} from '../servidor/documentos/rotas.mjs';
const SEM_COFRE = (process.platform === 'win32' && 'o cofre de Documentos confere dono e modo POSIX (uid, 0700/0600); no Windows ele recusa fechado (503) até haver conferência por ACL')
  || (process.platform === 'darwin' && 'o cofre de Documentos confere as montagens por /proc/self/mountinfo, que o macOS não tem; lá ele recusa fechado (503)');

async function base(t, carregarPagina) {
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'origem-')); const home=path.join(d,'casa'), dados=path.join(d,'dados');
 for(const x of [home,dados])fs.mkdirSync(x,{mode:0o700});
 const handler=criarRotasDocumentos({dados,home,soLeitura:false,tokenOk:req=>req.headers['x-koema-token']==='sintetico',
    origemOk:o=>o==='http://fixture.invalid',cabecalhos:{},carregarPagina});
 const s=createServer((req,res)=>handler(req,res,new URL(req.url,'http://fixture.invalid')));
 await new Promise(ok=>s.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>s.close(ok));handler.fechar();fs.rmSync(d,{recursive:true,force:true});});
 return (rota,dados,{bruto}={})=>fetch('http://127.0.0.1:'+s.address().port+'/api/k/docs/'+rota,{method:'POST',headers:{origin:'http://fixture.invalid','Content-Type':'application/json','x-koema-token':'sintetico'},body:bruto??JSON.stringify(dados)});
}
const url='https://catalogo.example.invalid/nota';
test('página: localiza trecho com origem/seção, não usa texto de script',async t=>{
 const post=await base(t,async u=>{assert.equal(u.href,url);return {tipo:'text/html',texto:'<title>Nota de materiais</title><h2 id="tecido">Tecido</h2><p>Linhas de algodão.</p><h2 id="vidro">Vidro</h2><p>A sílica forma o vidro.</p><script>sílica TOKEN-SINTETICO-SCRIPT</script>'};});
 const r=await post('buscar-origem',{consulta:'sílica',fonte:{tipo:'pagina',url}});
 assert.equal(r.status,200);
 const j=await r.json();
 assert.equal(j.resultados.length,1);
 const [a]=j.resultados;
 assert.equal(a.trecho,'A sílica forma o vidro.');
 assert.equal(a.origem.url,url+'#vidro');
 assert.equal(a.origem.rotulo,'Vidro');
 assert(!JSON.stringify(j).includes('TOKEN-SINTETICO-SCRIPT'));
});
test('documento: encontra revisão real do cofre, sem inventar citação quando não corresponde',{skip:SEM_COFRE},async t=>{
 const post=await base(t,async()=>assert.fail('documento não usa rede'));
 const titulo='Caderno da origem';
 const criado=await post('criar',{titulo,opId:randomUUID()});
 assert.equal(criado.status,201);
 const {docId,rev:baseRev}=await criado.json();
 const save=await post('salvar',{docId,baseRev,titulo,opId:randomUUID(),blocos:[{blockId:randomUUID(),tipo:'paragrafo',texto:'O mármore vem da pedreira.'}]});
 assert.equal(save.status,200);
 const {rev}=await save.json();
 const f={tipo:'documento',id:docId,rev};
 const r=await post('buscar-origem',{consulta:'marmore pedreira',fonte:f});
 assert.equal(r.status,200);
 const a=(await r.json()).resultados[0];
 assert.equal(a.trecho,'O mármore vem da pedreira.');
 assert.equal(a.origem.id,docId);
 assert.equal(a.origem.rev,rev);
 assert.equal(a.origem.bloco,1);
 const sem=await post('buscar-origem',{consulta:'mercúrio',fonte:f});
 assert.equal(sem.status,200);
 assert.deepEqual((await sem.json()).resultados,[]);
});
test('recusa forma fora do HTTPS público e não devolve resultado inventado para falha da fonte',async t=>{
 let n=0;const post=await base(t,async()=>{n++;throw new Error('erro da fixture')});
 const fora=await post('buscar-origem',{consulta:'abc',fonte:{tipo:'pagina',url:'http://exemplo.invalid/pagina'}});
 assert.equal(fora.status,400);assert.equal(n,0);
 const falha=await post('buscar-origem',{consulta:'abc',fonte:{tipo:'pagina',url}});
 assert.equal(falha.status,502);
 assert.doesNotMatch(await falha.text(),/erro da fixture|resultados/);
 assert.equal(n,1);
});

test('validadores do roteador recusam parâmetro de busca e JSON inválido antes do carregador',async t=>{
 let n=0;const post=await base(t,async()=>{n++;assert.fail('entrada inválida não carrega página');});
 const pedido={consulta:'sílica',fonte:{tipo:'pagina',url}};
 for(const r of [await post('buscar-origem?limite=1',pedido),await post('buscar-origem',null,{bruto:'{'})]){
  assert.equal(r.status,400);
  assert.deepEqual(await r.json(),{erro:'entrada_invalida'});
 }
 assert.equal(n,0);
 if(SEM_COFRE)return; // a criação de controle precisa do cofre (POSIX)
 const controle=await post('criar',{titulo:'Documento após validação',opId:randomUUID()});
 assert.equal(controle.status,201);
 assert.equal((await controle.json()).rev,1);
});
test('página: normaliza marca combinante e mantém termos não latinos',async t=>{
 const post=await base(t,async()=>({tipo:'text/plain',texto:'SÍLICA de laboratório 東京.'}));
 const r=await post('buscar-origem',{consulta:'sílica 東京',fonte:{tipo:'pagina',url}});
 assert.equal(r.status,200);
 assert.deepEqual((await r.json()).resultados.map(x=>x.trecho),['SÍLICA de laboratório 東京.']);
});
test('roteador devolve indisponibilidade sem conteúdo quando a origem excede o limite',async t=>{
 const post=await base(t,async()=>({tipo:'text/plain',texto:'á'.repeat(256*1024+1)}));
 const r=await post('buscar-origem',{consulta:'sílica',fonte:{tipo:'pagina',url}});
 assert.equal(r.status,502);
 assert.deepEqual(await r.json(),{erro:'origem_indisponivel'});
});
