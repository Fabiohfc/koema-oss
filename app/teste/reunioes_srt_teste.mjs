import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatarSrt} from '../servidor/reunioes_srt.mjs';
const faia=(t,txt='Fala de teste')=>({t,txt});
const fato=(status)=>e=>e.status===status;
test('SRT usa começos, próxima fala e duração, sem markup ativo',()=>{
 const r=formatarSrt({duracao_s:3.2,falas:[faia(.125,'Árvore\r\n\nfolha & <ramo>'),faia(1.25,'Fim')]});
 assert.equal(r,'1\n00:00:00,125 --> 00:00:01,250\nÁrvore folha &amp; &lt;ramo&gt;\n\n2\n00:00:01,250 --> 00:00:03,200\nFim\n');
 const h=formatarSrt({duracao_s:3602.345,falas:[faia(3599.9996)]});
 assert.match(h,/01:00:00,000 --> 01:00:02,345/);
});
test('recusar sem tempo, lista ou com colapso de ms e fim inválido',()=>{
 for(const x of [null,[],false,{duracao_s:null,falas:[faia(0)]},{duracao_s:1,falas:[]},
    {duracao_s:1,falas:[faia(.5),faia(.5001)]},{duracao_s:1,falas:[faia(1)]},
    {duracao_s:1,falas:[faia('0')]},{duracao_s:1,falas:[faia(0,'\n')]},
    {duracao_s:86399.9999,falas:[faia(0)]}])
  assert.throws(()=>formatarSrt(x),fato(409));
});
test('limite de 4 mil falas e UTF-8/markup do arquivo respeitado',()=>{
 assert.throws(()=>formatarSrt({duracao_s:10000,falas:Array.from({length:4001},(_,i)=>faia(i))}),fato(413));
 assert.throws(()=>formatarSrt({duracao_s:1,falas:[faia(0,'é'.repeat(1024*1024+3))]}),fato(413));
});
