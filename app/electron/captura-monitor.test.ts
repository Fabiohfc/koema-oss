import {test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { crc32 } from 'node:zlib';
import path from 'node:path';
import {consultaMonitor,opcoesMonitores,pngComDimensoes,salvarMonitor} from './captura-monitor.ts';

const monitor={id:25,label:'Fixture',scaleFactor:1,bounds:{x:0,y:0,width:1280,height:900}};
const escolhido={id:25,chave:'25:1:0:0:1280:900'};
function fakeBytes() {
 const h=Buffer.alloc(13);
 h.writeUInt32BE(1280,0); h.writeUInt32BE(900,4); h[8]=8; h[9]=2;
 const bloco=(tipo:string,dados:Buffer)=>{
  const b=Buffer.alloc(12+dados.length);
  b.writeUInt32BE(dados.length,0); b.write(tipo,4); dados.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,8+dados.length)),8+dados.length);
  return b;
 };
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),bloco('IHDR',h),bloco('IDAT',Buffer.from([1])),
  bloco('IEND',Buffer.alloc(0))]);
}
function fixture(t: TestContext) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cp1-test-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const destino=path.join(dir,'fixture.png'), chamada:string[]=[];
 let mon=monitor, pathDialog:string|null=destino, vigente=true, aceita=true, bytes=fakeBytes();
 return {dir,destino,chamada,setMon:(m: typeof monitor)=>{mon=m;},setPath:(p:string|null)=>{pathDialog=p;},
    revogar:()=>{vigente=false;},falharDecodifica:()=>{aceita=false;},truncar:()=>{bytes=bytes.subarray(0,30);},
    listar:()=>[mon],vigente:()=>vigente,
    escolher:async()=>{chamada.push('dialog');return pathDialog;},
    capturar:async()=>{chamada.push('pixels');return bytes;},
    decodifica:()=>{chamada.push('decodificar');return aceita;},
 };
}
test('listagem em escala 1 só mostra dimensões, e pedido tem escopo estrito',()=>{
 assert.deepEqual(opcoesMonitores([monitor,{...monitor,id:26,scaleFactor:1.25}]),[{...escolhido,titulo:'Fixture',largura:1280,altura:900}]);
 assert.deepEqual(consultaMonitor(escolhido),escolhido);
 for(const p of [null, {id:25,chave:'outro'}, {...escolhido,path:'/tmp/saida.png'}, {id:'25',chave:escolhido.chave}])
    assert.equal(consultaMonitor(p),null);
 assert(pngComDimensoes(fakeBytes(),1280,900));
 assert(!pngComDimensoes(fakeBytes(),1280,800));
 const crc=fakeBytes();crc[31]^=1;
 assert(!pngComDimensoes(crc,1280,900));
 assert(!pngComDimensoes(Buffer.concat([fakeBytes(),Buffer.from([0])]),1280,900));
});
test('cancelar, indisponível e nome ocupado não leem pixels', async t=>{
 const f=fixture(t);
 f.setPath(null);
 assert.deepEqual(await salvarMonitor(escolhido,':99.0',f),{estado:'cancelado'});
 assert.deepEqual(f.chamada,['dialog']);
 f.setPath(f.destino);fs.writeFileSync(f.destino,'original');
 assert.deepEqual(await salvarMonitor(escolhido,':99.0',f),{estado:'existe'});
 assert.deepEqual(await salvarMonitor(escolhido,null,f),{estado:'indisponivel'});
 assert.deepEqual(f.chamada,['dialog','dialog']);
 assert.equal(fs.readFileSync(f.destino,'utf8'),'original');
 fs.unlinkSync(f.destino);fs.symlinkSync('nenhum.png',f.destino);
 assert.deepEqual(await salvarMonitor(escolhido,':99.0',f),{estado:'existe'});
 assert(!f.chamada.includes('pixels'));
});
test('monitor alterado ou tela descartada não salva nem escolhe outro monitor',async t=>{
 const f=fixture(t);
 assert.deepEqual(await salvarMonitor(escolhido,':99.0',{...f,escolher:async()=>{
    f.setMon({...monitor,bounds:{...monitor.bounds,width:1024}});return f.destino;
 }}),{estado:'mudou'});
 assert.deepEqual(f.chamada,[]);
 f.setMon(monitor);
 assert.deepEqual(await salvarMonitor(escolhido,':99.0',{...f,capturar:async()=>{
    f.revogar();return fakeBytes();
 }}),{estado:'mudou'});
 assert(!fs.existsSync(f.destino));
});
test('validar PNG e gravar atomicamente sem sobrescrever',async t=>{
 const f=fixture(t);
 assert.deepEqual(await salvarMonitor(escolhido,':99.0',f),{estado:'salvo'});
 assert.deepEqual(fs.readFileSync(f.destino),fakeBytes());
 assert.deepEqual(fs.readdirSync(f.dir),['fixture.png']);
 assert.equal(fs.statSync(f.destino).mode&0o777,0o600);
 fs.unlinkSync(f.destino);f.falharDecodifica();
 assert.deepEqual(await salvarMonitor(escolhido,':99.0',f),{estado:'falhou'});
 f.truncar();
 assert.deepEqual(await salvarMonitor(escolhido,':99.0',f),{estado:'falhou'});
 assert.deepEqual(fs.readdirSync(f.dir),[]);
});

test('falha do capturador não cria arquivo nem deixa temporário',async t=>{
 const f=fixture(t);
 assert.deepEqual(await salvarMonitor(escolhido,':99.0',{...f,capturar:async()=>{throw new Error('tempo esgotado da fixture');}}),{estado:'falhou'});
 assert.deepEqual(fs.readdirSync(f.dir),[]);
});

test('se a pasta do chooser for substituída durante a captura o arquivo não muda de destino',async t=>{
 const f=fixture(t), inicial=path.join(f.dir,'inicial'), depois=path.join(f.dir,'anterior');
 fs.mkdirSync(inicial);
 assert.deepEqual(await salvarMonitor(escolhido,':99.0',{...f,escolher:async()=>path.join(inicial,'teste.png'),capturar:async()=>{
  fs.renameSync(inicial,depois);fs.mkdirSync(inicial);
  return fakeBytes();
 }}),{estado:'mudou'});
 assert.deepEqual(fs.readdirSync(inicial),[]);
 assert.deepEqual(fs.readdirSync(depois),[]);
});
