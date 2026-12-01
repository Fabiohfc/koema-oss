import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarDesign } from '../servidor/design/design.mjs';
import { criarGeradorNuvem } from '../servidor/design/gerador_nuvem.mjs';
import { KOEMA } from '../servidor/design/sistemas.mjs';

const roteiro={slides:[
  {titulo:'Piloto atende o alvo de prazo',evidencia:'24 horas',composicao:'número em destaque'},
  {titulo:'Atrasos ficam no limite de aceite',evidencia:'8%',composicao:'comparação'},
  {titulo:'Reclamações caem no piloto',evidencia:'9 por 100',composicao:'comparação de barras'},
  {titulo:'Expansão mantém uma etapa de validação',evidencia:'8 semanas',composicao:'linha do tempo'},
]};
function peca() {return {formato:1,tipo:'deck',quadro:{largura:1920,altura:1080},sistema:'koema',nome:'Piloto fictício',paginas:roteiro.slides.map((s,i)=>({id:'p'+i,elementos:[
  {id:'t'+i,tipo:'titulo',texto:s.titulo,caixa:[80,80,1760,180],estilo:'titulo'},
  {id:'n'+i,tipo:'numero',valor:s.evidencia,caixa:[80+i*300,380,520,180]},
]}))};}
function mundo(t, criarModelo, voltas=3) {
 const raiz=fs.mkdtempSync(path.join(os.tmpdir(),'deck-fluxo-'));
 t.after(()=>fs.rmSync(raiz,{recursive:true,force:true}));
 const chamadas=[];
 const modelo=Object.assign(async a=>{chamadas.push(a);return criarModelo(a,chamadas);},{planejaDeck:true});
 const d=criarDesign({raiz,modelos:{nuvem:modelo},voltas,exportador:{pdf:async()=>({}),disponivel:()=>({})}});
 return {d,chamadas};
}
const pedido={pedido:'Crie exatamente 4 slides sobre o piloto fictício',brief:{tipo:'deck'}};
test('rota de geração corrige roteiro duplicado antes de montar e salvar slides',async t=>{
 const m=mundo(t,(a,c)=>a.fase==='roteiro' ? (c.length===1?{slides:roteiro.slides.map(s=>({...s,titulo:'Título repetido'}))}:roteiro):peca());
 const r=await m.d.gerar(pedido);
 assert.equal(r.peca.paginas.length,4);
 assert.ok(m.chamadas[1].erros.some(e=>e.codigo==='roteiro_invalido'));
 assert.equal(m.chamadas[0].quantidade,4);
 assert.equal(m.d.pecas().length,1);
});
for (const [nome,alterar,codigo] of [
 ['corpo excessivo',p=>p.paginas[0].elementos.push({id:'longo',tipo:'texto',texto:Array(66).fill('palavra').join(' '),caixa:[80,600,1760,400],estilo:'legenda'}),'corpo_longo'],
 ['quantidade errada',p=>p.paginas.pop(),'quantidade_deck'],
 ['composição idêntica',p=>p.paginas.forEach(g=>g.elementos[1].caixa=[80,380,520,180]),'composicao_repetida'],
]) test(`rota recusa ${nome}, pede correção e não salva a tentativa ruim`,async t=>{
 let geracoes=0;
 const m=mundo(t,a=>{if(a.fase==='roteiro')return roteiro;const p=peca();if(++geracoes===1)alterar(p);return p;});
 const r=await m.d.gerar(pedido);
 assert.equal(geracoes,2);
 assert.ok(m.chamadas.at(-1).rascunho?.paginas,'a correção recebe a peça recusada, além dos erros');
 assert.ok(m.chamadas.at(-1).erros.some(e=>e.codigo===codigo),JSON.stringify(m.chamadas.at(-1).erros));
 assert.equal(r.versao,1);assert.equal(m.d.pecas().length,1);
});
test('falha de qualidade persistente termina sem peça falsa na galeria',async t=>{
 const m=mundo(t,a=>{if(a.fase==='roteiro')return roteiro;const p=peca();p.paginas.pop();return p;},2);
 await assert.rejects(()=>m.d.gerar(pedido),e=>e.status===422);
 assert.equal(m.d.pecas().length,0);
});
test('Claude recebe esquema tipado de roteiro e peça; revisão pontual conserva o caminho anterior',async()=>{
 const corpos=[];
 const api={catalogo:async()=>({assinaturas:[{id:'claude-8',nome:'maquina-c',nuvem:true,estado:'conectado'}]}),
  conversar:async c=>{corpos.push(c);return {pedido:'p'};},saida:()=>({acabou:true,estado:'fim',texto:'{}'})};
 const gerar=criarGeradorNuvem({assinaturas:api});
 const entrada={pedido:'teste',brief:{tipo:'deck'},contrato:{},sistema:KOEMA};
 await gerar({...entrada,fase:'roteiro',quantidade:4});
 assert.equal(corpos[0].esquema.properties.slides.minItems,4);
 assert.equal(corpos[0].esquema.properties.slides.items.properties.evidencia.type,'string');
 await gerar({...entrada,roteiro});
 assert.equal(corpos[1].esquema.properties.paginas.minItems,4);
 assert.equal(corpos[1].esquema.properties.formato.type,'number');
 assert.equal(corpos[1].esquema.properties.quadro.properties.largura.type,'number');
 assert.equal(corpos[1].esquema.properties.paginas.items.properties.elementos.items.properties.tipo.type,'string');
 assert.equal(corpos[1].esquema.properties.paginas.items.properties.elementos.type,'array');
 await gerar({...entrada,peca:{elemento:{id:'t0'}}});
 assert.equal(corpos[2].esquema,undefined,'edição por delta não vira documento completo');
});

test('rascunho de correção não envia o catálogo privado de arquivos ao modelo',async t=>{
 let n=0;const m=mundo(t,a=>{if(a.fase==='roteiro')return roteiro;const p=peca();p.paginas[0].elementos[1].valor={dado:'fato'};if(++n===1)p.paginas[0].elementos.push({id:'longo',tipo:'texto',texto:Array(66).fill('palavra').join(' '),caixa:[80,600,1760,400],estilo:'legenda'});return p;});
 await m.d.gerar({...pedido,dados:{fato:{arquivo:'dados/privado.json',caminho:'interno.chave'}},arquivos:{'privado.json':{interno:{chave:99}}}});
 assert.equal(m.chamadas.at(-1).rascunho.dados,undefined);
 assert.ok(!JSON.stringify(m.chamadas.at(-1)).includes('interno.chave'));
 assert.deepEqual(m.chamadas.at(-1).rascunho.paginas[0].elementos[1].valor,{dado:'fato'});
});
