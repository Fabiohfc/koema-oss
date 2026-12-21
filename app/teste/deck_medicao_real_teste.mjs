import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {conferirVisual} from '../servidor/design/peca.mjs';
import {renderizar} from '../servidor/design/render.mjs';import {KOEMA} from '../servidor/design/sistemas.mjs';import {criarExportador} from '../servidor/design/exportar.mjs';
test('Chrome real reprova contraste e corte no HTML do próprio renderizador e aceita a correção', {timeout:45000}, async t=>{
 const pasta=fs.mkdtempSync(path.join(os.tmpdir(),'deck-medicao-real-'));t.after(()=>fs.rmSync(pasta,{recursive:true,force:true}));
 const exp=criarExportador({perfil:path.join(pasta,'chrome')});
 const render=(e,antes=[])=>renderizar({formato:1,tipo:'lamina',sistema:'koema',quadro:{largura:1920,altura:1080},paginas:[{id:'p',elementos:[...antes,e]}]},KOEMA);
 const base={id:'t',tipo:'texto',texto:'Uma frase que precisa ficar visível e legível no slide.',estilo:'corpo',caixa:[80,80,1000,120],cor:'texto'};
 const ruim=await exp.pdf(render({...base,cor:'fundo'}),path.join(pasta,'ruim.pdf'));
 assert.notEqual(ruim.medicao,'nao_feita','o Chrome não chegou a medir: o teste não prova nada');
 assert.ok(ruim.erros?.some(e=>e.tipo==='contraste'&&e.id==='t'),JSON.stringify(ruim));
 const corte=await exp.pdf(render({...base,caixa:[80,80,120,10]}),path.join(pasta,'corte.pdf'));
 assert.ok(corte.erros?.some(e=>e.tipo==='transbordo'&&e.id==='t'),JSON.stringify(corte));
 const card={id:'card',tipo:'forma',forma:'caixa',caixa:[64,64,1200,200],fundo:'texto'};
 const branco={...base,cor:'sobre_acento'};
 assert.equal(conferirVisual({paginas:[{elementos:[card,branco]}]},KOEMA).ok,true);
 assert.equal(conferirVisual({paginas:[{elementos:[branco]}]},KOEMA).ok,false);
 const noCard=await exp.pdf(render(branco,[card]),path.join(pasta,'card.pdf'));
 assert.ok(noCard.bytes>200,JSON.stringify(noCard));
 const varias=renderizar({formato:1,tipo:'deck',sistema:'koema',quadro:{largura:1920,altura:1080},paginas:[0,1,2].map(i=>({id:'p'+i,elementos:[{...card,id:'card'+i},{...branco,id:'t'+i}]}))},KOEMA);
 const longe=await exp.pdf(varias,path.join(pasta,'varias.pdf'));
 assert.ok(longe.bytes>200,JSON.stringify(longe));
 const boa=await exp.pdf(render(base),path.join(pasta,'boa.pdf'));
 assert.ok(boa.bytes>200,JSON.stringify(boa));assert.equal(boa.erros,undefined);
});
