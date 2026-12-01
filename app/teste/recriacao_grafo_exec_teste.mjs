import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {validar} from '../servidor/fluxos/modelo.mjs';
import {criarMotor} from '../servidor/fluxos/motor.mjs';
import {derivarGrafo,pintar,FIM} from '../servidor/fluxos/grafo.mjs';

const aviso=id=>({id,tipo:'aviso_app',params:{titulo:id,texto:id}});
const def=(verdade, destino='verdade')=>({
 id:'grafo-sintetico', nome:'Grafo sintético', gatilhos:[{id:'agora',tipo:'manual'}],
 passos:[{id:'decidir',tipo:'condicao',proximo:destino,params:{esquerda:'B24',operador:verdade?'igual':'diferente',direita:'B24',se_falso:'pular',pular_ate:'falso'}},
   {...aviso('falso'),proximo:FIM}, aviso('verdade')]
});
test('definição aceita salto para frente e Fim e recusa próprio nó ou destino ausente',()=>{
 const r=validar(def(true)); assert.deepEqual(r.erros,[]);
 for(const p of ['decidir','inventado',null,1]){
   assert.ok(validar(def(true,p)).erros.some(e=>/proximo.*posterior/.test(e)));
 }
 const d=def(true);d.passos.at(-1).proximo='falso';
 assert.ok(validar(d).erros.some(e=>/proximo.*posterior/.test(e)));
});
test('grafo exibe a saída verdadeira editada e a falsa existente, sem alterar o documento',()=>{
 const d=def(true), antes=JSON.stringify(d);
 const g=derivarGrafo(d);
 assert.deepEqual(g.ligacoes.filter(x=>x.de==='decidir').map(x=>[x.saida,x.para]),[['verdadeiro','verdade'],['falso','falso']]);
 assert.equal(g.ligacoes.find(x=>x.de==='falso').para,FIM);
 assert.equal(JSON.stringify(d),antes);
});
test('mesmo alvo nas duas saídas não transforma falso em verdadeiro no histórico',()=>{
 const d=def(false,'falso'), g=derivarGrafo(d);
 const e=pintar(g,{resultado:'certo',gatilho:{tipo:'manual'},passos:[{id:'decidir',estado:'certo',ramo:'falso'},{id:'falso',estado:'certo'}]});
 assert.deepEqual(e.ligacoes.filter(x=>x.de==='decidir'&&x.percorrida).map(x=>x.saida),['falso']);
});
for(const verdade of [true,false])test('motor executa só o ramo '+(verdade?'verdadeiro':'falso'),async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'r-grafo-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const motor=criarMotor({dir}), d=def(verdade);
 const s=motor.acervo.salvarRascunho(d);
 motor.acervo.ativar(s.id,s.versao,s.sha);
 const e=await motor.rodarAgora(d.id);
 assert.equal(e.resultado,'certo');
 assert.deepEqual(motor.avisos().map(x=>x.titulo),[verdade?'verdade':'falso']);
 assert.equal(motor.detalhe(d.id).definicao.passos[0].proximo,'verdade');
});
