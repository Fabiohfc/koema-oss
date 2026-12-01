import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarGrafo } from '../servidor/fluxos/grafo.mjs';
import { exportarPortavel, previaPortavel } from '../servidor/fluxos/portavel.mjs';
const fluxo={id:'original',nome:'Original',gatilhos:[{id:'agora',tipo:'manual'}],
  passos:[{id:'a',tipo:'condicao',proximo:'c',params:{esquerda:'x',direita:'x',operador:'igual',se_falso:'pular',pular_ate:'b'}},
  {id:'b',tipo:'aviso_app',proximo:'@fim',params:{titulo:'B',texto:'Ramo B'}},
  {id:'c',tipo:'aviso_app',params:{titulo:'C',texto:'Ramo C'}}]};
const repositorio = {versoes:id=>id==='ocupado'?[1]:[]};

test('porta manual preserva topologia e usa id novo; SVG só contém rótulos estáticos',()=>{
  const json=exportarPortavel(fluxo,'json');
  assert.equal(Object.hasOwn(JSON.parse(json.conteudo).fluxo,'id'),false);
  const novo=previaPortavel({arquivo:json.conteudo,nome:'Fluxo Prático'},repositorio).definicao;
  assert.equal(novo.id,'fluxo-pratico');
  assert.deepEqual(derivarGrafo(novo),derivarGrafo(fluxo));
  const svg=exportarPortavel(fluxo,'svg').conteudo;
  assert.match(svg,/data-versao="1"/);
  assert.match(svg,/a → b \(falso\)/);
  assert.match(svg,/a → c \(verdadeiro\)/);
  assert.doesNotMatch(svg,/<script|<foreignObject|\shref=|Ramo B|Ramo C/i);
});

test('pacote inválido, digest divergente, nome ocupado e árvore fora do subconjunto são recusados',()=>{
  const {conteudo} = exportarPortavel(fluxo,'json');
  const chama=(arquivo,nome='Destino')=>previaPortavel({arquivo,nome},repositorio);
  assert.throws(()=>chama(conteudo,'Ocupado'),{status:409});
  assert.throws(()=>chama(conteudo,'Nova'),{status:409});
  assert.throws(()=>chama(conteudo.replace('Ramo C','Ramo X')),{status:422});
  assert.throws(()=>chama(conteudo.replace('"schema":','"schema":"outro",\n  "schema":')),{status:422});
  assert.throws(()=>chama('x'.repeat(65537)),{status:413});
  const errado=structuredClone(fluxo);
  errado.passos[1].params.texto={a:{b:{c:'nested'}}};
  assert.throws(()=>exportarPortavel(errado,'json'),{status:422});
  const marcado=structuredClone(fluxo);
  marcado.gatilhos[0].tipo='evento';
  assert.throws(()=>exportarPortavel(marcado,'json'),{status:422});
});
