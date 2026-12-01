import {test}from'node:test';import assert from'node:assert/strict';import{ajustarGeometria}from'../servidor/design/ajustes_geometria.mjs';import{KOEMA}from'../servidor/design/sistemas.mjs';import{validar}from'../servidor/design/peca.mjs';
const peca=e=>({formato:1,tipo:'deck',quadro:{largura:1920,altura:1080},sistema:'koema',paginas:[{id:'p',elementos:e}]});
const txt=(extra={})=>({id:'t',tipo:'titulo',texto:'A comparação entre piloto e operação requer uma decisão cuidadosa',estilo:'titulo',caixa:[80,80,1760,72],...extra});
test('cresce uma caixa curta sem alterar frase, números ou posição dos demais elementos',()=>{
 const p=peca([txt(),{id:'n',tipo:'numero',valor:120,caixa:[80,400,500,200]}]);const antes=structuredClone(p);
 ajustarGeometria(p,KOEMA);assert.ok(p.paginas[0].elementos[0].caixa[3]>72);assert.equal(p.paginas[0].elementos[0].texto,antes.paginas[0].elementos[0].texto);assert.deepEqual(p.paginas[0].elementos[1],antes.paginas[0].elementos[1]);
});
test('recomposição afasta o conteúdo e respeita o limite da página',()=>{
 for(const y of [160,1050]){
 const t=txt(y===1050?{caixa:[80,y,100,20]}:{}),e=peca([t,{id:'n',tipo:'numero',valor:7,caixa:[80,y,500,200]}]);
 const caixa=[...t.caixa];ajustarGeometria(e,KOEMA);
 if(y===1050) assert.deepEqual(t.caixa,caixa);
 else {
   const numero=e.paginas[0].elementos[1];
   assert.ok(t.caixa[1]+t.caixa[3]<=numero.caixa[1]);
   assert.ok(numero.caixa[1]+numero.caixa[3]<=1080);
   assert.equal(numero.valor,7);
 }
 }
});
test('coordenadas globais inequívocas de filhos viram relativas e preservam o desenho',()=>{
 const c=txt({caixa:[520,420,600,180]});const g={id:'g',tipo:'grupo',caixa:[500,400,1000,300],elementos:[c]};
 const p=peca([g]);ajustarGeometria(p,KOEMA);assert.deepEqual(c.caixa.slice(0,2),[20,20]);assert.equal(500+c.caixa[0],520);assert.equal(validar(p).ok,true);
});
test('grupo já relativo fica relativo; geometria ambígua ou inválida não é adivinhada',()=>{
 for(const caixa of [[20,20,600,180],[1500,900,600,180]]){
 const c=txt({caixa:[...caixa]});const p=peca([{id:'g',tipo:'grupo',caixa:[500,400,1000,300],elementos:[c]}]);ajustarGeometria(p,KOEMA);assert.deepEqual(c.caixa.slice(0,2),caixa.slice(0,2));
 }
});
test('separa escalas de dias e percentuais, preservando séries, valores e a área',()=>{
 const g={id:'g',tipo:'grafico',forma:'barra',caixa:[80,320,1760,480],dados:{categorias:['Espera (dias)','Reenvios (%)'],series:[{nome:'Hoje',valores:[3,35]},{nome:'Meta',valores:[1,15]}]}};
 const p=peca([g]);ajustarGeometria(p,KOEMA);const [a,b]=p.paginas[0].elementos;
 assert.equal(p.paginas[0].elementos.length,2);assert.deepEqual(a.dados.series.map(s=>s.valores),[[3],[1]]);assert.deepEqual(b.dados.series.map(s=>s.valores),[[35],[15]]);
 assert.equal(b.caixa[0]+b.caixa[2],1840);assert.equal(a.titulo,'Espera (dias)');assert.equal(b.titulo,'Reenvios (%)');assert.equal(validar(p).ok,true);
});
test('não separa categorias de mesma unidade nem gráficos estreitos sem espaço',()=>{
 for(const [categorias,w]of [[['Atual (%)','Meta (%)'],1760],[['Espera (dias)','Reenvios (%)'],600]]){
 const p=peca([{id:'g',tipo:'grafico',forma:'barra',caixa:[80,320,w,480],dados:{categorias,series:[{nome:'Hoje',valores:[3,35]}]}}]);ajustarGeometria(p,KOEMA);assert.equal(p.paginas[0].elementos.length,1);
 }
});
test('slide 3 real: título longo alarga dentro da margem sem cobrir gráfico abaixo',()=>{
 const titulo={id:'titulo-ponte',tipo:'titulo',texto:'Receita cresce R$ 20 milhões impulsionada por carteira e novos contratos, apesar de cancelamentos',estilo:'titulo',caixa:[160,80,1200,128]};
 const grafico={id:'cascata-receita',tipo:'grafico',forma:'cascata',caixa:[160,240,1120,640],dados:{categorias:['Base 2026','Carteira','Novos contratos','Cancelamentos'],series:[{nome:'Variação (R$ mi)',valores:[100,12,14,-6]}]},titulo:'Ponte da receita 2026 → 2027 (R$ mi)',total:'Receita final'};
 const destaque={id:'destaque-final',tipo:'numero',caixa:[1360,360,400,192],valor:120,rotulo:'Receita final 2027 (R$ mi)'};
 const p=peca([titulo,grafico,destaque]);
 ajustarGeometria(p,KOEMA,{slides:[{},{},{titulo:'Receita cresce R$ 20 milhões impulsionada por carteira e novos contratos, apesar de cancelamentos'}]});
 const t=p.paginas[0].elementos.find(e=>e.id==='titulo-ponte');
 assert.ok(t.caixa[2]>1200,'título deve alargar para caber sem estourar altura original');
 assert.ok(t.caixa[1]+t.caixa[3]<=240,'caixa do título não pode invadir a área do gráfico que começa em y=240');
 assert.equal(t.texto,'Receita cresce R$ 20 milhões impulsionada por carteira e novos contratos, apesar de cancelamentos');
});
test('remove legenda vazia de gráfico mas preserva quando há conteúdo',()=>{
 const p=peca([{id:'g1',tipo:'grafico',forma:'barra',caixa:[80,320,800,400],dados:{categorias:['A'],series:[{nome:'S',valores:[1]}]},legenda:''},{id:'g2',tipo:'grafico',forma:'barra',caixa:[960,320,800,400],dados:{categorias:['B'],series:[{nome:'S',valores:[2]}]},legenda:'Fonte interna'}]);
 ajustarGeometria(p,KOEMA);
 assert.equal(Object.hasOwn(p.paginas[0].elementos[0],'legenda'),false);
 assert.equal(p.paginas[0].elementos[1].legenda,'Fonte interna');
});
test('alinhamento de título do roteiro só age quando há exatamente um título na página',()=>{
 const p=peca([{id:'t1',tipo:'titulo',texto:'Errado',caixa:[80,80,1760,128]},{id:'t2',tipo:'titulo',texto:'Outro',caixa:[80,220,1760,128]}]);
 ajustarGeometria(p,KOEMA,{slides:[{titulo:'Correto'}]});
 assert.equal(p.paginas[0].elementos[0].texto,'Errado');
 const q=peca([{id:'t1',tipo:'titulo',texto:'Errado',caixa:[80,80,1760,128]}]);
 ajustarGeometria(q,KOEMA,{slides:[{titulo:'Correto'}]});
 assert.equal(q.paginas[0].elementos[0].texto,'Correto');
});
