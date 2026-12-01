import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { motorAssinatura } from '../servidor/assinaturas/motor.mjs';
import { FAMILIAS } from '../servidor/assinaturas/tabela.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { clica } from './_confirmacao.mjs';

const chamada = (nome, args = {}) => ({ texto: '', chamadas: [{ nome, args: JSON.stringify(args) }] });
const fala = texto => ({ texto, chamadas: [] });
const ferramenta = nome => ({ type: 'function', function: { name: nome, parameters: { type: 'object', properties: {} } } });
const coletar = async fluxo => { const r = []; for await (const p of fluxo) r.push(p); return r; };

test('saída estruturada mantém ferramentas nativas desligadas e não mostra narração interna', () => {
  const args = FAMILIAS.claude.args('', 'SISTEMA EXECUTOR', { esquema: { type: 'object' } });
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.ok(args.includes('--strict-mcp-config'));
  assert.ok(args.includes('--json-schema'));
  assert.equal(args.at(-1), 'SISTEMA EXECUTOR');
  assert.ok(!args.some(a => /bypass|dangerously/.test(a)));
  const mem = { estruturada: true };
  assert.deepEqual(FAMILIAS.claude.le(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'vou verificar' }] } }), mem), {});
  assert.deepEqual(FAMILIAS.claude.le(JSON.stringify({ type: 'result', structured_output: fala('resultado') }), mem), { texto: JSON.stringify(fala('resultado')) });
  assert.match(FAMILIAS.claude.le(JSON.stringify({ type: 'result', result: 'sem JSON' }), mem).erro, /estruturada/);
});

test('pedido válido vira chamada; resultados e histórico chegam ao próximo passo', async () => {
  const pedidos = [];
  const a = { async *fluxo(c) { pedidos.push(c); yield JSON.stringify(chamada('quadro')); } };
  const motor = motorAssinatura({ assinaturas: a, assinatura: 'claude-8', sessao: 's_123456789abcdef0', historico: [{ role: 'user', content: 'assunto anterior' }] });
  const r = await coletar(motor({ mensagens: [{ role: 'tool', tool_call_id: 'c1', content: 'estado 89123' }], ferramentas: [ferramenta('quadro')] }));
  assert.deepEqual(r.find(p => p.tipo === 'chamada'), { tipo: 'chamada', nome: 'quadro', args: '{}' });
  assert.match(pedidos[0].mensagens[0].content, /estado 89123/);
  assert.match(pedidos[0].mensagens[0].content, /assunto anterior/);
  assert.deepEqual(pedidos[0].esquema.properties.chamadas.items.properties.nome.enum, ['quadro']);
});

for (const [nome, resposta] of [
  ['nome fora da oferta', chamada('rodar_qualquer_coisa')],
  ['JSON malformado nos argumentos', { texto: '', chamadas: [{ nome: 'quadro', args: 'não é JSON' }] }],
  ['argumentos que não são objeto', { texto: '', chamadas: [{ nome: 'quadro', args: '[]' }] }],
]) test(`recusa ${nome} antes de produzir qualquer chamada`, async () => {
  const motor = motorAssinatura({ assinaturas: { async *fluxo() { yield JSON.stringify(resposta); } }, assinatura: 'claude-8' });
  await assert.rejects(() => coletar(motor({ ferramentas: [ferramenta('quadro')] })));
});

function mundo(t, fluxo) {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'assinatura-agente-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  for (const d of ['.koema', '.claude', 'area']) fs.mkdirSync(path.join(casa, d));
  fs.writeFileSync(path.join(casa, '.koema/trust.json'), '{"confiado":["kernel"]}');
  fs.writeFileSync(path.join(casa, '.claude/settings.json'), '{"hooks":{}}');
  let leituras = 0;
  const motor = motorAssinatura({ assinaturas: { fluxo }, assinatura: 'claude-8' });
  const h = criarHarness({ home: casa, dir: path.join(casa, 'estado'), raiz: path.join(casa, 'area'), motor,
    leitura: { quadro: { descricao: 'Ler estado', parametros: {}, roda: () => { leituras++; return { numero: 89123 }; }, resumo: r => JSON.stringify(r) } },
    efeitos: { lerQuadro: () => ({}), kernel: async () => ({ ok: true }) }, sincronizadas: { pastas: [], falhas: [] } });
  return { casa, h, leituras: () => leituras };
}

test('harness executa a leitura e devolve evidência ao Claude antes da resposta final', async t => {
  let passos = 0;
  const m = mundo(t, async function* (c) {
    if (++passos === 1) yield JSON.stringify(chamada('quadro'));
    else { assert.match(c.mensagens[0].content, /89123/); yield JSON.stringify(fala('A leitura retornou 89123.')); }
  });
  const { sessao } = m.h.novaSessao(); m.h.enviar(sessao, 'Confira o estado agora'); await m.h.espera(sessao);
  assert.equal(m.leituras(), 1);
  const ev = m.h.logDe(sessao).eventos();
  assert.ok(ev.some(e => e.type === 'tool.end' && e.payload.ok));
  assert.ok(ev.some(e => e.type === 'message.end' && e.payload.text.includes('retornou 89123')));
  assert.equal(ev.at(-1).payload.reason, 'completed');
});

test('escrita pede aprovação; retoma a mesma ferramenta uma vez e só então escreve', async t => {
  let passos = 0;
  const m = mundo(t, async function* () { yield JSON.stringify(++passos === 1 ? chamada('gravar_arquivo', { caminho: 'resultado.txt', conteudo: 'execução conferida\n' }) : fala('Arquivo criado e conferido.')); });
  const { sessao } = m.h.novaSessao(); m.h.definirModo(sessao, 'escrita_aprovada');
  m.h.enviar(sessao, 'Crie resultado.txt'); await m.h.espera(sessao);
  const alvo = path.join(m.casa, 'area/resultado.txt');
  assert.ok(!fs.existsSync(alvo));
  const aprovacao = m.h.desde(sessao).projecoes.aprovacoes.find(a => a.estado === 'pendente');
  assert.ok(aprovacao);
  try { m.h.responderAprovacao(aprovacao.id, { escolha: 'uma_vez' }); }
  catch (e) { if (e.status !== 428) throw e; m.h.responderAprovacao(aprovacao.id, { escolha: 'uma_vez', texto: clica(e.extra) }); }
  await m.h.espera(sessao);
  assert.equal(fs.readFileSync(alvo, 'utf8'), 'execução conferida\n');
  assert.equal(m.h.logDe(sessao).eventos().filter(e => e.type === 'tool.end' && e.payload.ok).length, 1);
});

test('modo leitura não oferece gravação e recusa pedido forjado sem escrever', async t => {
  const m = mundo(t, async function* (c) {
    assert.ok(!c.sistema.includes('"name":"gravar_arquivo"'));
    yield JSON.stringify(chamada('gravar_arquivo', { caminho: 'invasao.txt', conteudo: 'não' }));
  });
  const { sessao } = m.h.novaSessao(); m.h.enviar(sessao, 'grave algo'); await m.h.espera(sessao);
  assert.ok(!fs.existsSync(path.join(m.casa, 'area/invasao.txt')));
  assert.equal(m.h.logDe(sessao).eventos().at(-1).payload.reason, 'error');
});

test('confusão com ferramentas da CLI é replanejada antes de qualquer resposta concluída',async t=>{
 let n=0;const m=mundo(t,async function*(c){
  n++;if(n===1)yield JSON.stringify(fala('Só DeferredToolPlaceholder e StructuredOutput estão disponíveis.'));
  else if(n===2){assert.ok(JSON.parse(c.mensagens[0].content).correcao);yield JSON.stringify(chamada('quadro'));}
  else {assert.match(c.mensagens[0].content,/89123/);yield JSON.stringify(fala('Estado confirmado: 89123.'));}
 });
 const {sessao}=m.h.novaSessao();m.h.enviar(sessao,'Confira o quadro agora');await m.h.espera(sessao);
 assert.equal(m.leituras(),1);assert.equal(n,3);
 const mensagens=m.h.logDe(sessao).eventos().filter(e=>e.type==='message.end');
 assert.ok(mensagens.some(e=>e.payload.text.includes('89123')));
 assert.ok(!mensagens.some(e=>/DeferredToolPlaceholder/.test(e.payload.text)));
});
test('promessa repetida sem solicitação não é exibida como trabalho concluído',async t=>{
 let n=0;const m=mundo(t,async function*(){n++;yield JSON.stringify(fala('Vou verificar agora.'));});
 const {sessao}=m.h.novaSessao();m.h.enviar(sessao,'Confira o quadro');await m.h.espera(sessao);
 assert.equal(n,2);assert.equal(m.leituras(),0);assert.equal(m.h.logDe(sessao).eventos().at(-1).payload.reason,'error');
 assert.ok(!m.h.logDe(sessao).eventos().some(e=>e.type==='message.end'&&/Vou verificar/.test(e.payload.text)));
});
test('resposta explicativa legítima não força leitura nem refaz chamada',async()=>{
 let n=0;const motor=motorAssinatura({assinaturas:{async*fluxo(){n++;yield JSON.stringify(fala('O quadro organiza as frentes de trabalho.'));}},assinatura:'claude-8'});
 const r=await coletar(motor({ferramentas:[ferramenta('quadro')]}));assert.equal(n,1);assert.ok(!r.some(x=>x.tipo==='chamada'));
});
test('não repete consulta de estado já respondida e permite leitura nova no turno seguinte',async t=>{
 let n=0;const m=mundo(t,async function*(c){
  const entrada=JSON.parse(c.mensagens[0].content);n++;
  if(!entrada.resultados_ja_recebidos_neste_pedido.length)yield JSON.stringify(chamada('quadro'));
  else if(!entrada.correcao)yield JSON.stringify(chamada('quadro'));
  else yield JSON.stringify(fala('A consulta retornou 89123.'));
 });
 const {sessao}=m.h.novaSessao();
 for(let i=1;i<=2;i++){m.h.enviar(sessao,'Confira o quadro agora: leitura '+i);await m.h.espera(sessao);assert.equal(m.leituras(),i);assert.equal(m.h.logDe(sessao).eventos().at(-1).payload.reason,'completed');}
 assert.equal(n,6);
});
test('acompanhamento explicitamente pedido pode fazer mais de uma leitura',async t=>{
 let n=0;const m=mundo(t,async function*(){yield JSON.stringify(++n<=2?chamada('quadro'):fala('Acompanhamento concluído.'));});
 const {sessao}=m.h.novaSessao();m.h.enviar(sessao,'Acompanhe periodicamente o quadro');await m.h.espera(sessao);assert.equal(m.leituras(),2);assert.equal(n,3);
});
test('pode consultar novamente após outra ação e pode repetir leitura que falhou',async()=>{
 for(const depois of [true,false]){
  let n=0;const motor=motorAssinatura({assinaturas:{async*fluxo(){n++;yield JSON.stringify(chamada('quadro'));}},assinatura:'claude-8'});
  const mensagens=[{role:'user',content:'Confira o quadro'},
   {role:'assistant',tool_calls:[{id:'1',function:{name:'quadro',arguments:'{}'}}]},
   {role:'tool',tool_call_id:'1',content:JSON.stringify(depois?{ok:true}:{ok:false,erro:'falha temporária'})},
   ...(depois?[{role:'assistant',tool_calls:[{id:'2',function:{name:'agentes',arguments:'{}'}}]},{role:'tool',tool_call_id:'2',content:'{"ok":true}'}]:[])];
  const r=await coletar(motor({mensagens,ferramentas:[ferramenta('quadro')]}));assert.equal(n,1);assert.ok(r.some(x=>x.tipo==='chamada'&&x.nome==='quadro'));
 }
});
test('repetição insistente de consulta sem parâmetros perde a oferta no reparo',async t=>{
 const m=mundo(t,async function*(c){const enumNomes=c.esquema.properties.chamadas.items.properties.nome.enum;yield JSON.stringify(enumNomes.includes('quadro')?chamada('quadro'):fala('O quadro retornou 89123.'));});
 const {sessao}=m.h.novaSessao();m.h.enviar(sessao,'Confira o quadro');await m.h.espera(sessao);
 assert.equal(m.leituras(),1);assert.equal(m.h.logDe(sessao).eventos().at(-1).payload.reason,'completed');
});
