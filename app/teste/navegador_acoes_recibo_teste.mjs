import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {criarNavegadorVivo} from '../servidor/navegador/vivo.mjs';

test('dono abre, clica e lê no navegador com recibo do passo real e sem persistir texto lido', async()=>{
  const dados=fs.mkdtempSync(path.join(os.tmpdir(),'nav-recibo-r2-')); let aberto=false;
  const chamadas=[], url='http://fixture.test/limpo';
  const nav={
    sessaoAtual:()=>aberto?{id:'1795673456789'}:null, abas:()=>[], capturar:()=>null, urlAtual:()=>url, mascararUrl:String, urlSegura:()=>true,
    abrir:async()=>{chamadas.push('abrir');aberto=true;return {ok:true};},
    cliqueEm:async()=>{chamadas.push('clicar');return {ok:true};},
    lerTexto:async()=>{chamadas.push('ler');return {ok:true,texto:'MARCADOR_SINTETICO_LEITURA'};}
  };
  try {
    const v=criarNavegadorVivo({dados,nav,ligado:()=>true});
    await assert.rejects(v.gesto({tipo:'ir',url}), e=>e.status===409);
    v.controlar({modo:'dono'});
    const a=await v.gesto({tipo:'ir',url}), c=await v.gesto({tipo:'clique',x:200,y:180});
    await assert.rejects(v.gesto({tipo:'ler'}), e=>e.status===400);
    const l=await v.lerPainel();
    assert.deepEqual(chamadas,['abrir','clicar','ler']);
    for(const [r,x] of [[a,'abriu'],[c,'clique'],[l,'leu']]) { assert.equal(r.recibo.acao,x); assert.ok(Number.isSafeInteger(r.recibo.n)); assert.ok(r.recibo.ok); }
    assert.deepEqual(l.visualizacao,{tipo:'texto-externo',texto:'MARCADOR_SINTETICO_LEITURA'});
    assert.equal(l.leitura,undefined);
    assert.doesNotMatch(JSON.stringify(l.recibo),/MARCADOR_SINTETICO_LEITURA/);
    const passos=v.sessao(l.recibo.sessao).passos;
    assert.deepEqual(passos.filter(p=>[a,c,l].some(r=>r.recibo.n===p.n)).map(p=>p.acao),['abriu','clique','leu']);
    assert.doesNotMatch(JSON.stringify(passos),/MARCADOR_SINTETICO_LEITURA/);
  } finally {fs.rmSync(dados,{recursive:true,force:true});}
});
