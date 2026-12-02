import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
fs.mkdirSync(path.resolve('teste/p0c'),{recursive:true}); // pasta de saída ignorada pelo git: num clone novo ela não existe
const base=fs.mkdtempSync(path.resolve('teste/p0c/sintetica-'));
const raiz=path.join(base,'area');fs.mkdirSync(raiz);fs.writeFileSync(path.join(raiz,'valores.csv'),'frete,16500,15600\n');
test('P0c: escolhe fallback atestado antes do primeiro pedido privado e observa leitura sem mudar modo',async()=>{
 const fio=[];let passo=0;
 const r={id:'propria',perfil:'privado',modelo:'modelo',revisao:'1',localSemEncaminhamento:true,toolCallsObservados:true};
 const h=criarHarness({dir:path.join(base,'logs'),raiz,home:base,sincronizadas:{pastas:[],falhas:[]},
 area:{rota:()=>r,selecionar:async()=>({rota:r,motivo:'Fallback local verificado: a fonte escolhida não tem atestado.',motor:async function*(a){fio.push({destino:'privado',a});if(++passo===1)yield {tipo:'chamada',nome:'area_ler',args:'{"caminho":"valores.csv"}'};else yield {tipo:'texto',delta:a.mensagens.findLast(m=>m.role==='tool').content};}}),dependencias:{conferir:r=>({ok:true,real:r}),proteger:()=>false}},
 motor:async function*(a){fio.push({destino:'texto',a});yield {tipo:'texto',delta:'area_ler({"caminho":"valores.csv"})'};}});
 const s=h.novaSessao().sessao;h.enviar(s,'Leia o CSV da área');await h.espera(s);
 assert.deepEqual(fio.map(x=>x.destino),['privado','privado']);
 assert.equal(h.logDe(s).eventos().filter(e=>e.type==='tool.invoked').length,1);
 assert.match(h.desde(s).projecoes.mensagens.at(-1).texto,/frete,16500,15600/);
 assert.equal(h.desde(s).projecoes.modo,'leitura');
 assert.ok(h.logDe(s).eventos().some(e=>e.type==='model.private_route'&&e.payload.motivo));
 assert.deepEqual(fs.readdirSync(raiz),['valores.csv']);
});
