import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { createRequire } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
const require=createRequire(import.meta.url);
function compila(file,mocks={},globais={}) {
    const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
    const mod={exports:{}};
    new Function('require','module','exports',...Object.keys(globais),js)(id=>id in mocks?mocks[id]:require(id),mod,mod.exports,...Object.values(globais));
    return mod.exports;
}
const estado=compila('src/v2/koema/estado.ts');
const vivo={carregou:true,semConexao:null,hoje:{decisoes:[],pendencias:[]},motor:{ativos:[]}};
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function ambiente(portatil=false) {
    // Ponte falsa de uma gaveta de estado por instância (índice `atual`, não por ordem de hook): Presenca.tsx só pode chamar
    // useState UMA vez por instância. "Portátil" por isso não é useState: é um módulo próprio (./portatil), mockado aqui.
    let atual=0,seq=0;const estados=[],montadas=new Set(),efeitos=[],limpezas=[],intervalos=new Map(),prazos=new Map(),pedidos=[];
    const react={...React,useState:(inicial)=>{const i=atual;if(!(i in estados))estados[i]=inicial;return [estados[i],valor=>{estados[i]=valor;}];},useEffect:efeito=>{if(!montadas.has(atual)){montadas.add(atual);efeitos.push(efeito);}}};
    const window={setInterval:f=>{intervalos.set(++seq,f);return seq;},clearInterval:i=>intervalos.delete(i),setTimeout:f=>{prazos.set(++seq,f);return seq;},clearTimeout:i=>prazos.delete(i)};
    const fetch=(url,init)=>new Promise((resolve,reject)=>pedidos.push({url,signal:init.signal,resolve:body=>resolve({ok:true,json:async()=>body}),reject}));
    const portatilMod={portatilConhecido:()=>portatil,garantePortatil:(_pega,aoSaber)=>aoSaber(portatil)};
    const {default:Presenca}=compila('src/v2/koema/Presenca.tsx',{'react':react,'../api':{useVivo:()=>vivo,pega:()=>Promise.resolve({})},'./estado':estado,'./presenca.css':{},'./portatil':portatilMod,'../agentes/Avatar':{default:()=>React.createElement('i')}},{window,fetch});
    return {pedidos,intervalos,prazos,render:(i,props={})=>{atual=i;return renderToStaticMarkup(Presenca({estado:'silencio',conectividade:'conectada',...props}));},monta:()=>{while(efeitos.length)limpezas.push(efeitos.shift()());},desmonta:()=>limpezas.splice(0).forEach(f=>f()),tick:()=>intervalos.forEach(f=>f())};
}
test('avatares compartilham uma consulta; aguardam a central mesmo com conexão local explícita',async()=>{
    const a=ambiente();assert.match(a.render(0),/data-koema-conexao="verificando"/);a.monta();a.render(1);a.monta();
    assert.equal(a.pedidos.length,1);assert.equal(a.pedidos[0].url,'/api/status');assert.equal(a.intervalos.size,1);
    a.pedidos[0].resolve({gateway:'online'});await flush();assert.match(a.render(0),/data-koema-conexao="conectada"/);assert.match(a.render(1),/data-koema-conexao="conectada"/);
    a.desmonta();assert.equal(a.intervalos.size,0);assert.equal(a.prazos.size,0);
});
test('falha depois de online vence o sinal local conectado e a recuperação remove o aviso',async()=>{
    const a=ambiente();a.render(0);a.monta();a.pedidos[0].resolve({gateway:'online'});await flush();
    a.tick();a.pedidos[1].reject(new Error('rede'));await flush();let h=a.render(0,{legenda:true});
    assert.match(h,/data-koema-conexao="sem_servico_central"/);assert.match(h,/decisões e pendências não atualizam/);
    a.tick();a.pedidos[2].resolve({gateway:'online'});await flush();h=a.render(0);assert.match(h,/data-koema-conexao="conectada"/);a.desmonta();
});
test('resposta offline e resposta desconhecida não afirmam conexão; desmontagem cancela pedido pendente',async()=>{
    const a=ambiente();a.render(0);a.monta();a.pedidos[0].resolve({gateway:'offline'});await flush();assert.match(a.render(0),/sem_servico_central/);
    a.tick();a.pedidos[1].resolve({});await flush();assert.match(a.render(0),/sem_servico_central/);
    a.tick();const ultimo=a.pedidos.at(-1);a.desmonta();assert.equal(ultimo.signal.aborted,true);ultimo.reject(new Error('cancelado'));await flush();assert.equal(a.intervalos.size,0);
});
test('modo portátil: nenhuma consulta ao gateway do dono, nunca mostra "sem o serviço principal"',async()=>{
    const a=ambiente(true);
    const h=a.render(0,{legenda:true});a.monta();await flush();a.tick();
    assert.equal(a.pedidos.length,0,'modo portátil não consulta /api/status');
    assert.equal(a.intervalos.size,0,'modo portátil não abre o intervalo de consulta');
    assert.doesNotMatch(h,/sem o serviço principal/);
    assert.doesNotMatch(a.render(0,{legenda:true}),/sem o serviço principal/);
    a.desmonta();
});
