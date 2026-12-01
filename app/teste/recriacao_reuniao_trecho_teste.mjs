import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const mod=()=>import('../src/v2/recorteReuniaoAudio.ts');
test('intervalo de áudio depende de metadado real, segundos explícitos e intervalo válido',async()=>{
 const {faixaDoAudio}=await mod();
 assert.deepEqual(faixaDoAudio('0.5','1.500',5),{inicio:0.5,fim:1.5});
 assert.deepEqual(faixaDoAudio('0','5',5),{inicio:0,fim:5});
 for(const x of [['','1',5],['1','1',5],['2','1',5],['-1','1',5],['0','6',5],['0','2',NaN],['0','2',Infinity],['1.33333','2',5],['0x0','2',5]])assert.equal(faixaDoAudio(...x),null);
});
test('parada só quando o playhead do intervalo atinge o fim',async()=>{
 const {fimDoTrecho}=await mod();
 const f={inicio:0.5,fim:1.5};
 assert.equal(fimDoTrecho(f,1.48),false);
 assert.equal(fimDoTrecho(f,1.5),true);
 assert.equal(fimDoTrecho(f,1.58),true);
 assert.equal(fimDoTrecho(null,100),false);
 assert.equal(fimDoTrecho(f,NaN),false);
});
test('o player de trecho só ocupa a dobra da própria gravação concluída',()=>{
 const s=fs.readFileSync(new URL('../src/v2/Reunioes.tsx',import.meta.url),'utf8');
 assert.match(s, /detalhe\.audio && !detalhe\.gravando && <DobraReuniao titulo="Áudio"><RecorteReuniao key=\{detalhe\.pasta\}/);
 assert.match(s, /api\/k\/reunioes\/audio/);
});
