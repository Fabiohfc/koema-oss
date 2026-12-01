import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buscarOrigem} from '../servidor/documentos/busca_origem.mjs';
const src='https://docs.example/guia/index.html';
const fixture='<title>Catálogo</title><h2 id="semente">Sementes</h2><p>semente. <a href="../glossario.html#folha">Glossário da planta</a>.<a href="https://docs.example/glossario.html#folha">Duplicado</a>.<a href="#sintese">Seção deste guia</a></p>';
async function buscar(texto,tipo='text/html'){
 let chamadas=0;
 const r=await buscarOrigem({consulta:'semente',fonte:{tipo:'pagina',url:src}},{
  carregar:async u=>{ assert.equal(u.href,src);chamadas++;return {tipo,texto}; }
 });
 assert.equal(chamadas,1);
 return r;
}
test('resolver e deduplicar sem mudar o trecho ou a origem',async()=>{
 const {resultados:[v]}=await buscar(fixture);
 assert.deepEqual(v.links,[{rotulo:'Glossário da planta',url:'https://docs.example/glossario.html#folha'},
  {rotulo:'Seção deste guia',url:src+'#sintese'}]);
 assert.equal(v.origem.url,src+'#semente');
 assert.equal(v.origem.rotulo,'Sementes');
 assert(v.trecho.includes('Duplicado')&&!v.trecho.includes('https://'));
 assert(!Object.hasOwn(v,'html'));
});
test('sem links de outro host, query, esquema sem leitura, atribuição ambígua ou texto não visível',async()=>{
 const negativos=[
  '<a href="https://outro.example/page">exterior</a>',
  '<a href="//docs.example/outra">atalho</a>',
  '<a href="http://docs.example/sem-tls">inseguro</a>',
  '<a href="../a?x=1">query</a>',
  '<a href="javascript:0">esquema</a>',
  '<a href="../a" href="../b">ambíguo</a>',
  '<a title="href=oculto">não atributo</a>',
  '<a data-href="fora">não href</a>',
  '<a href=../a>não citado</a>',
  '<a href="../a&#10;">controle</a>',
  '<a href="../a%0D">controle escapado</a>',
  '<a href="../a">   </a>',
  '<a href="/tag" hidden>oculto</a>',
  '<a href="/tag" aria-hidden="true">sem rótulo visível</a>',
  '<a href="/tag" style="display:none">oculto no estilo</a>',
  '<a href="../x">um <a href="../y">dentro</a> fora</a>',
  '<!-- <a href="/tag">comentário</a> -->',
  '<template><a href="/oculto">template</a></template>',
  '<script><a href="/sem">script</a></script>',
 ];
 for(const a of negativos){
  const {resultados:[r]}=await buscar('<p>Semente '+a+' pronto.</p>');
  assert(!Object.hasOwn(r,'links'),a);
 }
 const {resultados:[v]}=await buscar('<head><base href="https://outra.example/nova/"></head><p>semente <a href="guia.html">Guia</a></p>');
 assert.equal(v.links[0].url,'https://docs.example/guia/guia.html');
});
test('só links até a fronteira literal do trecho, quatro destinos, e outros tipos intactos',async()=>{
 const {resultados:[extra]}=await buscar('<p>Semente '+'z'.repeat(906)+'<a href="../a">além do corte</a></p>');
 assert(!Object.hasOwn(extra,'links'));
 const html='<p>Semente '+Array.from({length:7},(_,i)=>'<a href="/a'+i+'">Item '+i+'</a>').join(' ')+'</p>';
 const {resultados:[d]}=await buscar(html);
 assert.equal(d.links.length,4);
 for(const tipo of ['text/plain','text/markdown']){
  const {resultados:[r]}=await buscar(fixture,tipo);
  assert(!Object.hasOwn(r,'links'));
 }
 const local=await buscarOrigem({consulta:'semente',fonte:{tipo:'documento'}},{lerDocumento:()=>({
  docId:'fixture',rev:1,titulo:'Local',blocos:[{texto:'Semente [original](/a)'}],
 })});
 assert.deepEqual(local.resultados,[{trecho:'Semente [original](/a)',origem:{tipo:'documento',id:'fixture',rev:1,bloco:1,titulo:'Local',rotulo:'Bloco 1'}}]);
});
