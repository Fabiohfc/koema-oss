import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { copiarRuntimeAprovado, opcoesRuntime } from '../scripts/protecao/runtime_portatil.mjs';
import { criarRuntimePrivado } from '../servidor/plataforma/runtime_privado.mjs';
const digest = b => crypto.createHash('sha256').update(b).digest('hex');
const RT = process.platform === 'win32' ? 'runtime.exe' : 'runtime'; // o pacote exige .exe no executável do Windows
function disco(t) {
 const pasta=fs.mkdtempSync(path.join(os.tmpdir(),'koema-pacote-portatil-'));
 t.after(()=>fs.rmSync(pasta,{recursive:true,force:true}));
 const origem=path.join(pasta,'recursos');fs.mkdirSync(origem);
 const runtime=path.join(origem,RT); const pesos=path.join(origem,'peso.gguf');
 fs.writeFileSync(runtime,'RUNTIME SINTETICO NUNCA EXECUTADO',{mode:0o700}); fs.writeFileSync(pesos,'PESO SINTETICO');
 const manifesto=path.join(origem,'manifesto.json');
 const dados={aprovado:true,driver:'llama-server',plataforma:process.platform,arquivos:[
  {tipo:'runtime',arquivo:RT,sha256:digest(fs.readFileSync(runtime))},
  {tipo:'modelo',arquivo:'peso.gguf',sha256:digest(fs.readFileSync(pesos))}
 ]};
 fs.writeFileSync(manifesto,JSON.stringify(dados));
 return {pasta,origem,manifesto,runtime,pesos,sha:digest(fs.readFileSync(manifesto)),dados};
}
test('manifesto sem âncora ou incoerente não chega ao processo privado',async t=>{
 const f=disco(t);
 for (const shaManifesto of [null,'0'.repeat(64)]) {
  let antes=0;
  const r=criarRuntimePrivado({dados:path.join(f.pasta,'estado'),manifesto:f.manifesto,shaManifesto,reservarPorta:async()=>24814,
   iniciarProcesso:()=>{antes++; throw Error('a fixture nunca executa processo');}});
  const e=await r.iniciar();
  assert.equal(antes,0);
  assert.equal(e.apta,false); assert.match(e.motivo,/âncora|integridade/i);
 }
});

test('pipeline copia só os três bytes declarados e emite a âncora aprovada',async t=>{
 const f=disco(t),destino=path.join(f.pasta,'build-verificado');
 fs.writeFileSync(path.join(f.origem,'recibo-de-teste.md'),'não empacotar');
 assert.equal(await copiarRuntimeAprovado({...f,destino,plataforma:process.platform}),f.sha);
 assert.deepEqual(fs.readdirSync(destino).sort(),['manifesto.json','peso.gguf',RT].sort());
 assert.equal(digest(fs.readFileSync(path.join(destino,'manifesto.json'))),f.sha);
 assert.equal(digest(fs.readFileSync(path.join(destino,RT))),f.dados.arquivos[0].sha256);
 process.platform !== 'win32' && assert.equal(fs.statSync(path.join(destino,RT)).mode&0o111,0o111);
});
test('build com manifesto trocado, bytes divergentes ou outra plataforma recusa sem criar pacote',async t=>{
 const f=disco(t);
 for(const caso of ['manifesto','pesos','plataforma']) {
  const destino=path.join(f.pasta,'build-'+caso);
  if(caso==='pesos') fs.appendFileSync(f.pesos,' alterado');
  const plataforma=caso==='plataforma'?(process.platform==='linux'?'win32':'linux'):process.platform;
  await assert.rejects(copiarRuntimeAprovado({...f,destino,plataforma,sha:caso==='manifesto'?'1'.repeat(64):f.sha}));
  assert.ok(!fs.existsSync(destino));
 }
});
test('mesmo com manifesto fixado, peso trocado não chega ao subprocesso',async t=>{
 const f=disco(t);
 fs.appendFileSync(f.pesos,' alterado');
 let antes=0;
 const r=criarRuntimePrivado({dados:path.join(f.pasta,'estado'),manifesto:f.manifesto,shaManifesto:f.sha,reservarPorta:async()=>24814,
   iniciarProcesso:()=>{antes++;throw Error('a fixture nunca executa processo');}});
 const e=await r.iniciar();
 assert.equal(antes,0);assert.equal(e.apta,false);assert.match(e.motivo,/divergentes/);
});
test('linha de build não aceita meio pacote, opção duplicada ou plataforma desconhecida',()=>{
 assert.equal(opcoesRuntime([]),null);
 for(const argumentos of [['--runtime-portatil=linux'],['--sha-runtime-portatil='+'a'.repeat(64)],['--runtime-portatil=linux','--runtime-portatil=win32','--sha-runtime-portatil='+'a'.repeat(64)]])
  assert.throws(()=>opcoesRuntime(argumentos),/plataforma e SHA/);
});
