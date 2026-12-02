import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { criarCacheGrafo } from '../servidor/git/grafo_cache.mjs';
const soLinux={skip:process.platform!=='linux'&&'o cache do grafo só liga no Linux (descritor por /proc/self/fd)'};
function ensaio(t){
 const raiz=fs.mkdtempSync(path.join(os.tmpdir(),'g1-cache-reg-'));
 t.after(()=>fs.rmSync(raiz,{recursive:true,force:true}));
 const diretorio=path.join(raiz,'meta');
 const cache=criarCacheGrafo({diretorio,limite:4,somenteLeitura:false});
 return {raiz,diretorio,cache};
}
const key=i=>i.toString(16).padStart(64,'0');
test('até 4 capturas privadas, evicção mais antiga, sem remover arquivos externos à convenção',soLinux,t=>{
 const {diretorio,cache}=ensaio(t);
 for(let i=1;i<=4;i++) {
  assert.equal(cache.gravar(key(i),[{i}]),true);
  fs.utimesSync(path.join(diretorio,key(i)+'.json'),i,i);
 }
 const outro=path.join(diretorio,'outro.txt');fs.writeFileSync(outro,'fora da convenção');
 assert.equal(cache.gravar(key(4),[{i:4,new:true}]),true);
 assert.deepEqual(cache.carregar(key(1)),[{i:1}]);
 assert.equal(cache.gravar(key(5),[{i:5}]),true);
 assert.equal(cache.carregar(key(1)),null);
 assert.equal(fs.readFileSync(outro,'utf8'),'fora da convenção');
 assert.equal(fs.readdirSync(diretorio).filter(n=>n.endsWith('.json')).length,4);
 assert.deepEqual(cache.carregar(key(5)),[{i:5}]);
});
test('não aceita arquivo não privado, link ou cache acima do teto',soLinux,t=>{
 const {raiz,diretorio,cache}=ensaio(t);
 assert.equal(cache.gravar(key(1),[]),true);
 const p=path.join(diretorio,key(1)+'.json');fs.chmodSync(p,0o644);
 assert.equal(cache.carregar(key(1)),null);
 fs.chmodSync(p,0o600);fs.truncateSync(p,3*1024*1024+1);
 assert.equal(cache.carregar(key(1)),null);
 const externo=path.join(raiz,'fixture.json');fs.writeFileSync(externo,'sentinela',{mode:0o600});
 fs.symlinkSync(externo,path.join(diretorio,key(2)+'.json'));
 assert.equal(cache.carregar(key(2)),null);assert.equal(cache.gravar(key(2),[]),false);
 assert.equal(fs.readFileSync(externo,'utf8'),'sentinela');
});

test('outro escritor segura o fd; próximo escritor recupera apenas seu staging órfão',soLinux,t=>{
 const {diretorio,cache}=ensaio(t);
 assert.equal(cache.gravar(key(1),[{i:1}]),true);
 const tmp=path.join(diretorio,'.'+key(2)+'.json.'+'a'.repeat(24)+'.tmp');
 const fora=path.join(diretorio,'.nao-tocar.tmp');
 fs.writeFileSync(tmp,'resto',{mode:0o600}); fs.writeFileSync(fora,'fora',{mode:0o600});
 const fd=fs.openSync(diretorio,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY);
 try {
  assert.equal(spawnSync('/usr/bin/flock',['-n','3'],{stdio:['ignore','ignore','ignore',fd]}).status,0);
  assert.equal(cache.gravar(key(2),[{i:2}]),false);
  assert.equal(cache.carregar(key(2)),null);
  assert.deepEqual(cache.carregar(key(1)),[{i:1}]);
  assert.equal(fs.readFileSync(tmp,'utf8'),'resto');
 } finally {fs.closeSync(fd);}
 assert.equal(cache.gravar(key(2),[{i:2}]),true);
 assert.equal(fs.existsSync(tmp),false);
 assert.equal(fs.readFileSync(fora,'utf8'),'fora');
 assert.deepEqual(cache.carregar(key(2)),[{i:2}]);
});
test('falha no rename mantém versão anterior e elimina seu arquivo de estágio',soLinux,t=>{
 const {diretorio,cache}=ensaio(t);
 assert.equal(cache.gravar(key(1),[{i:1}]),true);
 const rename=t.mock.method(fs,'renameSync',()=>{throw new Error('IO sintético');});
 try {assert.equal(cache.gravar(key(1),[{i:2}]),false);}
 finally {rename.mock.restore();}
 assert.deepEqual(cache.carregar(key(1)),[{i:1}]);
 assert.equal(fs.readdirSync(diretorio).filter(x=>x.endsWith('.tmp')).length,0);
});
