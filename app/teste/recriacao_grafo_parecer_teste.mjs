import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {validar} from '../servidor/fluxos/modelo.mjs';
import {criarMotor} from '../servidor/fluxos/motor.mjs';
import {derivarGrafo,pintar,FIM} from '../servidor/fluxos/grafo.mjs';

const aviso=id=>({id,tipo:'aviso_app',params:{titulo:id,texto:id}});
const cond=(pular_ate)=>({id:'decidir',tipo:'condicao',params:{esquerda:'a',operador:'diferente',direita:'a',se_falso:'pular',pular_ate}});
const def=(...passos)=>({id:'grafo-parecer',nome:'Grafo sintético',gatilhos:[{id:'agora',tipo:'manual'}],passos});
const certo=id=>({id,estado:'certo'});
const feito=(passos,resultado='certo')=>({resultado,gatilho:{tipo:'manual'},passos});
const caminho=(g,id)=>g.ligacoes.filter(x=>x.de===id&&x.percorrida).map(x=>[x.saida,x.para]);
function bancada(t,opcoes) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grafo-parecer-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return {dir,motor:criarMotor({dir,...opcoes})};
}
function ativar(m,d) {
 const s=m.acervo.salvarRascunho(d);
 m.acervo.ativar(s.id,s.versao,s.sha);
 return s;
}

test('histórico sem ramo não afirma aresta quando as duas saídas legadas chegam ao mesmo nó',()=>{
 const d=def(cond('converge'),aviso('converge'));
 const g=pintar(derivarGrafo(d),feito([certo('decidir'),certo('converge')]));
 assert.equal(g.nos.find(n=>n.id==='converge').estado,'certo');
 assert.deepEqual(caminho(g,'decidir'),[]);
 assert.deepEqual(caminho(g,'converge'),[['segue',FIM]]);
});
test('histórico sem ramo só pinta quando o destino observado distingue a saída, mesmo havendo salto',()=>{
 const d=def({...cond('falso'),proximo:'verdadeiro'},aviso('falso'),aviso('verdadeiro'));
 const g=pintar(derivarGrafo(d),feito([certo('decidir'),{id:'falso',estado:'pulado'},certo('verdadeiro')]));
 assert.deepEqual(caminho(g,'decidir'),[['verdadeiro','verdadeiro']]);
});
test('dois ramos convergentes continuam sendo distinguíveis quando o ramo foi gravado',()=>{
 const d=def(cond('converge'),aviso('converge'));
 for(const ramo of ['verdadeiro','falso']){
  const g=pintar(derivarGrafo(d),feito([{...certo('decidir'),ramo},certo('converge')]));
  assert.deepEqual(caminho(g,'decidir'),[[ramo,'converge']]);
 }
});
test('um passo que falha não percorre nem pula para o destino explícito',async t=>{
 const {motor}=bancada(t,{leituras:{quadro:async()=>{throw Error('fonte sintética fora do ar');}}});
 const d=def({id:'falha',tipo:'ler_fonte',proximo:'destino',params:{fonte:'quadro'}},aviso('meio'),aviso('destino'));
 const {id}=ativar(motor,d), e=await motor.rodarAgora(id), h=motor.execucao(id,e.exec);
 assert.equal(h.resultado,'falhou');
 assert.deepEqual(h.passos.map(s=>[s.id,s.estado,s.ramo]),[['falha','falhou',undefined]]);
 assert.equal(motor.avisos().filter(x=>x.origem==='fluxo').length,0);
 assert.deepEqual(caminho(pintar(derivarGrafo(d),h),'falha'),[]);
});
test('definição legada sem proximo preserva SHA e percurso no acervo, motor, releitura e pintura',async t=>{
 const {dir,motor}=bancada(t);
 const d=JSON.parse(JSON.stringify(def(cond('ultimo'),aviso('meio'),aviso('ultimo'))));
 assert.deepEqual(validar(d).erros,[]);
 assert.ok(d.passos.every(p=>!Object.hasOwn(p,'proximo')));
 const s=ativar(motor,d), e=await motor.rodarAgora(s.id);
 const reaberto=criarMotor({dir}), v=reaberto.acervo.ler(s.id,s.versao);
 assert.equal(v.sha,s.sha);
 assert.deepEqual(v.definicao,d);
 const hist=reaberto.execucao(s.id,e.exec);
 assert.deepEqual(hist.passos.map(p=>[p.id,p.estado]),[['decidir','certo'],['meio','pulado'],['ultimo','certo']]);
 // O histórico antigo não tinha ramo na linha de andamento. O destino único prova o ramo falso.
 const legado={...hist,passos:hist.passos.map(({ramo,...p})=>p)};
 assert.deepEqual(caminho(pintar(derivarGrafo(v.definicao),legado),'decidir'),[['falso','ultimo']]);
});
