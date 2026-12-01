// Liderança: dentro do mesmo namespace bwrap, com motor de ensaio já iniciado ali.
// Somente dados fictícios. Não habilita a rota da ponte nem infere não encaminhamento.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { motorLlama } from '../servidor/harness/motor.mjs';
assert.equal(process.env.HOME,'/fixture/home');assert.equal(fs.existsSync('/home'),false);
assert.deepEqual(fs.readFileSync('/proc/net/dev','utf8').split('\n').filter(l=>l.includes(':')).map(l=>l.split(':')[0].trim()),['lo']);
const [url,modelo]=process.argv.slice(2);
assert.ok(modelo,'informe o alias exato do modelo de ensaio');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname));
const chamadas=[],posts=[];
const motor=motorLlama({url,buscar:async(u,o)=>{
 if(o?.method==='POST') {const corpo=JSON.parse(o.body);assert.equal(corpo.model,modelo,'não usar outro modelo');posts.push({model:corpo.model,tools:corpo.tools?.map(t=>t.function.name)});}
 return fetch(u,o);
}});
for await(const p of motor({mensagens:[{role:'user',content:'Ensaio sintético: chame area_buscar com caminho Financas e q frete. Use a ferramenta real, não escreva uma pseudochamada textual.'}],ferramentas:[{type:'function',function:{name:'area_buscar',description:'Busca somente na fixture fictícia: CSV realizado 16500, orçado 15600, diferença 900, frete na linha 2.',parameters:{type:'object',properties:{caminho:{type:'string'},q:{type:'string'}},required:['caminho','q']}}}],sinal:AbortSignal.timeout(60000)})) {
 if(p.tipo==='chamada')chamadas.push({nome:p.nome,args:p.args});
}
const observada=chamadas.some(c=>c.nome==='area_buscar'&&JSON.parse(c.args).q==='frete');
const prova={modelo,posts,toolCallsObservados:observada,chamadas,naoEncaminhamentoProducao:'não atestado',efeito:'sonda de protocolo; não executou leitura',fixture:'fictícia'};
fs.writeFileSync('/fixture/sonda-local.json',JSON.stringify(prova,null,2)+'\n');
console.log(JSON.stringify(prova));
if(!observada)process.exitCode=1;
