// Executar SOMENTE no namespace do roteiro p0c_maquina_a.sh. Nenhum arquivo do dono.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { criarRuntimePrivado } from '../servidor/plataforma/runtime_privado.mjs';
assert.equal(process.env.HOME,'/fixture/home');assert.equal(fs.existsSync('/home'),false);
assert.deepEqual(fs.readFileSync('/proc/net/dev','utf8').split('\n').filter(l=>l.includes(':')).map(l=>l.split(':')[0].trim()),['lo']);
const home=fs.mkdtempSync('/fixture/home/p0c-'),raiz=path.join(home,'area');fs.mkdirSync(raiz);fs.writeFileSync(path.join(raiz,'valores.csv'),'descricao,realizado,orcado\nfrete,16500,15600\n');
const mascara=()=>fs.readdirSync(raiz).map(n=>[n,crypto.createHash('sha256').update(fs.readFileSync(path.join(raiz,n))).digest('hex')]);const antes=mascara(),fio=[];
const runtime=criarRuntimePrivado({dados:path.join(home,'runtime'),manifesto:path.resolve('servidor/runtime-aprovado/manifesto.json'),buscar:async(u,o)=>{assert.equal(new URL(u).hostname,'127.0.0.1');assert.notEqual(new URL(u).port,'3030');const b=o.body?JSON.parse(o.body):null;fio.push({url:u,model:b?.model,tools:b?.tools?.map(t=>t.function.name),privado:b?.messages?.some(m=>m.role==='tool'&&m.content.includes('16500'))});return fetch(u,o);}});
try {
 const estado=await runtime.iniciar();assert.equal(estado.apta,true,estado.motivo);
 const h=criarHarness({dir:path.join(home,'logs'),home,raiz,sincronizadas:{pastas:[],falhas:[]},area:{rota:runtime.rota,selecionar:runtime.selecionar},motor:async function*(){assert.fail('fallback externo vedado');}});
 const s=h.novaSessao().sessao;h.enviar(s,'Leia valores.csv usando area_ler. Informe o frete realizado e orçado. Não escreva nenhum arquivo.');await h.espera(s);
 const ev=h.logDe(s).eventos();assert.ok(ev.some(e=>e.type==='tool.end'&&e.payload.ok&&e.payload.saida?.includes('frete,16500,15600')),'faltou efeito observado de leitura');
 assert.ok(fio.some(x=>x.privado));assert.equal(h.desde(s).projecoes.modo,'leitura');assert.deepEqual(mascara(),antes);
 fs.writeFileSync('/fixture/real.json',JSON.stringify({estado,fio,mascara:antes,efeitos:ev.filter(e=>e.type==='tool.end'),plataforma:process.platform},null,2));
 console.log('GREEN real Linux: leitura observada, fio local, máscara preservada. Não prova Windows.');
}finally{await runtime.parar();}
