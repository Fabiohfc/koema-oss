import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {syncBuiltinESMExports} from 'node:module';
import dns from 'node:dns/promises';
import https from 'node:https';
import {lerPaginaPublica} from '../servidor/documentos/busca_origem.mjs';

const teto=512*1024;
const url=new URL('https://catalogo.example.invalid/materiais');

// Substitui o transporte nesta suíte isolada. Nenhum DNS ou socket é aberto.
async function resposta(headers, partes, testar) {
 const lookupOriginal=dns.lookup;
 const requestOriginal=https.request;
 let lidos=0;
 const entrada=Readable.from(function* () {
  for(const parte of partes){lidos+=parte.length;yield parte;}
 }());
 entrada.headers={'content-type':'text/plain', ...headers};
 entrada.statusCode=200;
 try {
  dns.lookup=async h=>{
   assert.equal(h,url.hostname);
   return [{address:'93.184.216.34',family:4}];
  };
  https.request=(u,op,retorno)=>{
   assert.equal(u.href,url.href);
   assert.equal(op.method,'GET');
   const saida=new EventEmitter();
   saida.end=()=>queueMicrotask(()=>retorno(entrada));
   saida.destroy=erro=>{entrada.destroy();saida.emit('error',erro);};
   return saida;
  };
  syncBuiltinESMExports();
  await testar(()=>lerPaginaPublica(url),()=>lidos);
 } finally {
  entrada.destroy();
  dns.lookup=lookupOriginal;
  https.request=requestOriginal;
  syncBuiltinESMExports();
 }
}

const indisponivel={status:502,codigo:'origem_indisponivel'};
test('resposta que declara mais de 512 KiB é recusada antes de consumir o corpo',async()=>{
 await resposta({'content-length':String(teto+1)},[Buffer.from('amostra de material')],async (ler,lidos)=>{
  await assert.rejects(ler,indisponivel);
  assert.equal(lidos(),0);
 });
});
test('resposta sem comprimento declarado também deve respeitar o teto de bytes',async()=>{
 await resposta({},[Buffer.alloc(teto/2,97),Buffer.alloc(teto/2,98),Buffer.from('c')],async ler=>{
  await assert.rejects(ler,indisponivel);
 });
});
test('corpo de exatamente 512 KiB continua legível',async()=>{
 await resposta({'content-length':String(teto)},[Buffer.alloc(teto,97)],async ler=>{
  const r=await ler();
  assert.equal(r.tipo,'text/plain');
  assert.equal(Buffer.byteLength(r.texto),teto);
 });
});
