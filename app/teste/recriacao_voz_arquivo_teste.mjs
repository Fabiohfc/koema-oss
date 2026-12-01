import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const salvo=()=>import('../src/v2/vozArquivoRevisao.mjs');
const arquivo={type:'audio/x-wav',name:'amostra-sintetica.wav',size:180};
const voz={audio_bytes:256*1024,formatos:['audio/wav','audio/ogg','audio/mpeg']};
const escreva=()=>new Promise((resolve)=>setImmediate(resolve));
const ler=async()=> 'UklGRg==';

test('o compositor tem uma revisão local separada do ditado',()=>{
 const s=fs.readFileSync(new URL('../src/v2/Conversa.tsx',import.meta.url),'utf8');
 assert.match(s, /<VozArquivo key=\{loja\.id\}/);
 assert.match(s, /<Ditado\b/);
});
test('arquivo WAV usa só a rota e os campos locais, sem nome nem conversa',async()=>{
 const {criarRevisaoAudio}=await salvo();const chamadas=[];
 const app=criarRevisaoAudio({ler,transcrever:async p=>{chamadas.push(p);return {texto:'Voz sintética.',duracao_s:2};}});
 assert.deepEqual(await app.preparar(arquivo,voz),{texto:'Voz sintética.',duracao:2});
 assert.deepEqual(chamadas,[{audio_base64:'UklGRg==',mime:'audio/wav',origem:'arquivo',onde:'local'}]);
});
test('arquivo vazio, acima do teto ou tipo não anunciado não é lido nem enviado',async()=>{
 const {criarRevisaoAudio}=await salvo();const app=criarRevisaoAudio({ler:async()=>assert.fail('leu'),transcrever:async()=>assert.fail('transportou')});
 for(const f of [{...arquivo,size:0},{...arquivo,size:voz.audio_bytes+1},{...arquivo,type:'image/png'}])await assert.rejects(()=>app.preparar(f,voz));
 await assert.rejects(()=>app.preparar(arquivo,{...voz,audio_bytes:42}));
});
test('descartar antes da leitura terminar não inicia STT e após POST invalida resposta tardia',async()=>{
 const {criarRevisaoAudio}=await salvo();let solta, responde, posts=0;
 const app=criarRevisaoAudio({ler:()=>new Promise(ok=>{solta=ok}),transcrever:()=>{posts++;return new Promise(ok=>{responde=ok;});}});
 const a=app.preparar(arquivo,voz);app.cancelar();solta('UklGRg==');assert.equal(await a,null);assert.equal(posts,0);
 const b=app.preparar(arquivo,voz);solta('UklGRg==');await escreva();assert.equal(posts,1);
 app.cancelar();responde({texto:'tardio'});assert.equal(await b,null);
});
test('resposta vazia não inventa texto; inserção explícita conserva o rascunho existente',async()=>{
 const {criarRevisaoAudio,anexaTranscricao}=await salvo();
 const app=criarRevisaoAudio({ler,transcrever:async()=>({texto:' '})});
 await assert.rejects(()=>app.preparar(arquivo,voz));
 const outra=criarRevisaoAudio({ler,transcrever:async()=>({texto:'Trecho',duracao_s:'incerto'})});
 assert.deepEqual(await outra.preparar(arquivo,voz),{texto:'Trecho',duracao:null});
 assert.equal(anexaTranscricao('Rascunho\n','Trecho'),'Rascunho\nTrecho');
 assert.equal(anexaTranscricao('Rascunho','Trecho'),'Rascunho\nTrecho');
 assert.equal(anexaTranscricao('Rascunho','   '),'Rascunho');
});
