import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {criarMotor} from '../servidor/fluxos/motor.mjs';

test('cancelar no destino de uma aresta impede o próximo passo e fecha a execução',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grafo-cancel-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let solta;
 const m=criarMotor({dir,leituras:{quadro:()=>new Promise(ok=>{solta=ok})}});
 const aviso=id=>({id,tipo:'aviso_app',params:{titulo:id,texto:id}});
 const d={id:'cancelar-grafo',nome:'Cancela grafo',gatilhos:[{id:'agora',tipo:'manual'}],
  passos:[{id:'decidir',tipo:'condicao',proximo:'espera',params:{esquerda:'A',direita:'A',operador:'igual',se_falso:'encerrar'}},
   aviso('ramo-nao'),{id:'espera',tipo:'ler_fonte',params:{fonte:'quadro'}},aviso('depois')]};
 const r=m.acervo.salvarRascunho(d);m.acervo.ativar(r.id,r.versao,r.sha);
 const x=m.rodarAgora(r.id);
 for(let i=0;i<60&&!solta;i++)await new Promise(ok=>setImmediate(ok));
 assert.ok(solta,'a leitura de destino começou');
 assert.equal(m.cancelar(r.id).cancelando,true);
 const e=await x; solta({});
 assert.equal(e.resultado,'cancelada');
 assert.deepEqual(e.passos.map(p=>[p.id,p.estado]),[['decidir','certo'],['ramo-nao','pulado'],['espera','cancelado']]);
 assert.equal(m.avisos().length,0);
});
