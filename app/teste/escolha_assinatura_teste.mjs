import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { criarEscolhaAssinatura } from '../servidor/assinaturas/escolha.mjs';
import { abrirLog } from '../servidor/harness/log.mjs';

const sessao='s_123456789abcdef0';
function mundo(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'escolha-assinatura-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const arquivo=path.join(dir,'conversa.jsonl');
  const log=abrirLog(arquivo,{sessao});
  let lista=[{id:'claude-8',nome:'Claude · maquina-c',nuvem:true,credencial:'SEGREDO-FALSO'}];
  const criar=(l=log)=>criarEscolhaAssinatura({logDe:()=>l,catalogo:async()=>({assinaturas:lista})});
  return {log,arquivo,criar,lista:l=>lista=l};
}
test('escolha sobrevive ao reload e a outro cliente, sem guardar credenciais',async t=>{
  const m=mundo(t);const a=m.criar();
  await a.definir({sessao,assinatura:'claude-8',nome:'nome inventado',nuvem:false});
  const outro=m.criar(abrirLog(m.arquivo,{sessao}));
  assert.deepEqual((await outro.ler(sessao)).escolha,{id:'claude-8',nome:'Claude · maquina-c',nuvem:true});
  assert.ok(!fs.readFileSync(m.arquivo,'utf8').includes('SEGREDO-FALSO'));
  assert.ok(!fs.readFileSync(m.arquivo,'utf8').includes('nome inventado'));
});
test('Automático/local é escolha explícita que vence o motor do turno anterior',async t=>{
  const m=mundo(t);m.log.acrescenta('ui.motor_assinatura',{id:'claude-8'});
  assert.equal((await m.criar().ler(sessao)).escolha.id,'claude-8');
  await m.criar().definir({sessao,assinatura:null});
  assert.equal((await m.criar().ler(sessao)).escolha,null);
});
test('conversas antigas recuperam a assinatura que já respondera nelas',async t=>{
  const m=mundo(t);m.log.acrescenta('ui.assinatura',{id:'claude-8',texto:'texto não é credencial'});
  assert.equal((await m.criar().ler(sessao)).escolha.id,'claude-8');
});
test('catálogo removido/bloqueado não troca silenciosamente por outra conta',async t=>{
  const m=mundo(t);await m.criar().definir({sessao,assinatura:'claude-8'});
  m.lista([]);await assert.rejects(()=>m.criar().ler(sessao),e=>e.status===404);
  m.lista([{id:'claude-8',bloqueada:true,bloqueio:'Conversa confidencial'}]);
  await assert.rejects(()=>m.criar().ler(sessao),e=>e.status===403);
});
test('identificadores e escolhas inválidos não acrescentam eventos',async t=>{
  const m=mundo(t);
  await assert.rejects(()=>m.criar().ler('../outra'),e=>e.status===400);
  await assert.rejects(()=>m.criar().definir({sessao,assinatura:'inventada'}),e=>e.status===404);
  await assert.rejects(()=>m.criar().definir({sessao,assinatura:{id:'claude-8'}}),e=>e.status===400);
  assert.equal(m.log.eventos().length,0);
});
