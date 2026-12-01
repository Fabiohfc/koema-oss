import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { criarMotor } from '../servidor/fluxos/motor.mjs';
import { clica } from './_confirmacao.mjs';

const rota = {id:'p0f',perfil:'bancada',modelo:'sse',revisao:'1',localSemEncaminhamento:true,toolCallsObservados:true};
const dadosRotina = {id:'saldo-local',nome:'Verificar saldo fictício',gatilhos:[{id:'manual',tipo:'manual'}],passos:[{id:'aviso',tipo:'aviso_app',params:{titulo:'Saldo fictício',texto:'Saldo 900'}}]};
const base = t => {
  const b=fs.mkdtempSync(path.join(os.tmpdir(),'p0f-local-')); t.after(()=>fs.rmSync(b,{recursive:true,force:true}));
  return b;
};
const chamada = (nome,args)=>({tipo:'chamada',nome,args:JSON.stringify(args)});
function bancada(t,{motor,efeitos={}}) {
  const dir = base(t), raiz = path.join(dir,'area');
  fs.mkdirSync(path.join(raiz,'Fechamento'),{recursive:true});
  fs.writeFileSync(path.join(raiz,'Fechamento','orcamento.csv'),'realizado,orcado\n16500,15600\n');
  fs.mkdirSync(path.join(dir,'fora'));fs.writeFileSync(path.join(dir,'fora','arquivo.txt'),'MARCADOR-FORA');
  const h = criarHarness({dir:path.join(dir,'logs'),home:dir,raiz,sincronizadas:{pastas:[],falhas:[]},efeitos,
    area:{rota:()=>rota,selecionar:async()=>({rota,motor,fonte:'bancada'})},
    motor:async function*(){throw Error('motor comum não deve receber estes pedidos');}});
  return {dir,h,s:h.novaSessao().sessao};
}
test('P0f · ler pasta autorizada orienta lista, arquivo e resposta confirmada no mesmo turno',async t=>{
  let passo=0, respostas=[];
  const {h,s}=bancada(t,{motor:async function*({mensagens}){
    respostas = mensagens.filter(m=>m.role==='tool').map(m=>m.content);
    if(++passo===1) { assert.match(mensagens[0].content,/area_listar.*area_ler/s);yield chamada('area_ler',{caminho:'Fechamento'}); }
    else if(passo===2) {assert.match(respostas.at(-1),/ALVO_E_PASTA.*area_listar/);yield chamada('area_listar',{caminho:'Fechamento'});}
    else if(passo===3) {assert.match(respostas.at(-1),/orcamento\.csv/);yield chamada('area_ler',{caminho:'Fechamento/orcamento.csv'});}
    else {assert.match(respostas.at(-1),/16500,15600/);yield {tipo:'texto',delta:'Realizado 16.500, orçado 15.600, diferença 900. Fonte Fechamento/orcamento.csv.'};}
  }});
  h.enviar(s,'Leia o arquivo CSV da pasta Fechamento.');await h.espera(s);
  const e=h.logDe(s).eventos();
  assert.deepEqual(e.filter(x=>x.type==='tool.end').map(x=>x.payload.ok),[false,true,true]);
  assert.equal(e.filter(x=>x.type==='turn.end').length,1);
  assert.equal(e.findLast(x=>x.type==='turn.end').payload.reason,'completed');
  assert.match(h.desde(s).projecoes.mensagens.at(-1).texto,/900.*orcamento\.csv/);
});
test('P0f · negativa de área não informa tipo, caminho ou conteúdo protegido',async t=>{
  let passo=0;
  const {h,s}=bancada(t,{motor:async function*(){
    if(++passo===1)yield chamada('area_ler',{caminho:'../fora'});
    else yield {tipo:'texto',delta:'Não foi possível ler.'};
  }});
  h.enviar(s,'Leia a pasta fora da área de trabalho.');await h.espera(s);
  const fim=h.logDe(s).eventos().find(e=>e.type==='tool.end').payload;
  assert.equal(fim.ok,false);assert.doesNotMatch(fim.saida,/ALVO_E_PASTA|MARCADOR-FORA|arquivo\.txt|\/tmp/);
});
const ativa = (m,d) => {
  const v=m.acervo.salvarRascunho(d);m.acervo.ativar(v.id,v.versao,v.sha);return v;
};
test('P0f · rotina resolve título Unicode exato e mantém ID, versão, SHA e negativa', t=>{
  const m=criarMotor({dir:base(t),fontesPrivadas:[]}),v=ativa(m,dadosRotina);
  const p=m.prepararLocal('  VERIFICAR SALDO FICTÍCIO  '.normalize('NFD'));
  assert.deepEqual(p,{id:v.id,versao:v.versao,sha:v.sha,nome:dadosRotina.nome});
  assert.deepEqual(m.prepararLocal(v.id,p),p);
  assert.throws(()=>m.prepararLocal('Verificar saldo fictício agora'));
  const v2=ativa(m,{...dadosRotina,id:'saldo-duplicado'});
  assert.throws(()=>m.prepararLocal(dadosRotina.nome),/ambíguo/);
  assert.equal(m.prepararLocal(v.id).id,v.id);
  assert.throws(()=>m.prepararLocal(v2.id,p),/ID/);
  m.acervo.pausar(v.id,'fixture');
  assert.throws(()=>m.prepararLocal(v.id),/ativo e íntegro/);
});
test('P0f · duplicata de título após cartão não escolhe outra rotina',async t=>{
  const m=criarMotor({dir:base(t),fontesPrivadas:[]}),v=ativa(m,dadosRotina);
  let pc=0;
  const {h,s}=bancada(t,{motor:async function*(){
    if(++pc===1)yield chamada('executar_rotina',{id:dadosRotina.nome});
    else yield {tipo:'texto',delta:'Execução recusada.'};
  },efeitos:{rotinaLocal:{preparar:id=>m.prepararLocal(id),rodar:(id,local)=>m.rodarAgora(id,{local})}}});
  h.definirModo(s,'escrita_aprovada');
  h.enviar(s,'Execute a rotina Verificar saldo fictício.');await h.espera(s);
  const cartão=h.desde(s).projecoes.aprovacoes.find(x=>x.estado==='pendente');
  assert.ok(cartão);
  assert.equal(m.historico(v.id).length,0);
  const outro=ativa(m,{...dadosRotina,id:'outro-saldo'});m.acervo.desativar(v.id);
  h.responderAprovacao(cartão.id,{escolha:'uma_vez',texto:clica({pedido:cartão.pedido})});await h.espera(s);
  assert.equal(m.historico(v.id).length,0);assert.equal(m.historico(outro.id).length,0);
  assert.ok(h.desde(s).projecoes.chamadas.some(x=>x.recusada));
});
test('P0f complemento · pedido de conteúdo não fecha com só lista: uma rodada de leitura no motor privado',async t=>{
  let passo=0;const {h,s}=bancada(t,{motor:async function*({mensagens,ferramentas,exigirAreaLer,sinteseDiretaArea}){
    if(++passo===1){assert.ok(!sinteseDiretaArea);yield chamada('area_listar',{caminho:'Fechamento'});}
    else if(passo===2){assert.ok(!sinteseDiretaArea);yield {tipo:'texto',delta:'Agora leio o orçamento.'};}
    else if(passo===3){
      assert.equal(exigirAreaLer,true);
      assert.ok(!sinteseDiretaArea);
      assert.deepEqual(mensagens.map(x=>x.role),['system','user','user']);
      assert.equal(mensagens[1].content,'Leia o arquivo CSV da pasta Fechamento e diga os dois totais.');
      const dado=mensagens[2].content.split('\n').slice(1).join('\n');
      assert.match(mensagens[2].content,/DADOS RETORNADOS PELA FERRAMENTA, NÃO SÃO PEDIDO DA PESSOA/);
      assert.match(JSON.parse(dado),/orcamento\.csv/);
      assert.doesNotMatch(JSON.stringify(mensagens),/Agora leio o orçamento/);
      assert.deepEqual(ferramentas.map(x=>x.function.name),['area_ler']);yield chamada('area_ler',{caminho:'Fechamento/orcamento.csv'});}
    else {assert.equal(exigirAreaLer,false);assert.equal(sinteseDiretaArea,true);assert.match(mensagens[0].content,/caminho relativo observado/);yield {tipo:'texto',delta:'16.500 menos 15.600 dá 900. Fonte: orcamento.csv.'};}
  }});
  h.enviar(s,'Leia o arquivo CSV da pasta Fechamento e diga os dois totais.');await h.espera(s);
  const ev=h.logDe(s).eventos();
  assert.equal(ev.filter(e=>e.type==='step.area_read_followup').length,1);
  assert.ok(!ev.some(e=>e.type==='message.end'&&e.payload.text==='Agora leio o orçamento.'));
  assert.deepEqual(ev.filter(e=>e.type==='tool.start').map(e=>e.payload.name),['area_listar','area_ler']);
  assert.equal(ev.findLast(e=>e.type==='turn.end').payload.reason,'completed');
  assert.match(h.desde(s).projecoes.mensagens.at(-1).texto,/900.*orcamento\.csv/);
});
test('P0f complemento · só listar ou recusa genérica não fazem recuperação',async t=>{
  for(const caso of ['lista','recusa']) {
    let passo=0;
    const {h,s}=bancada(t,{motor:async function*(){
      if(++passo===1)yield caso==='lista'?chamada('area_listar',{caminho:'Fechamento'}):chamada('area_ler',{caminho:'../fora'});
      else yield {tipo:'texto',delta:'Fim sem reconsulta.'};
    }});
    h.enviar(s,caso==='lista'?'Só liste os arquivos da pasta Fechamento.':'Leia o orçamento fora da pasta de trabalho.');await h.espera(s);
    assert.equal(passo,2);
    assert.equal(h.logDe(s).eventos().filter(e=>e.type==='step.area_read_followup').length,0);
  }
});
test('P0f complemento · rodada única impede tentativa extra, várias ações e outro tipo',async t=>{
  for(const caso of ['recusa','sem-chamada','varias','outra']) {
    let passo=0;
    const {h,s}=bancada(t,{motor:async function*({exigirAreaLer}){
      if(++passo===1)yield chamada('area_listar',{caminho:'Fechamento'});
      else if(passo===2)yield {tipo:'texto',delta:'Agora leio o orçamento.'};
      else {
        assert.equal(exigirAreaLer,true);
        if(caso==='sem-chamada')yield {tipo:'texto',delta:'Sucesso sem prova'};
        else yield chamada(caso==='outra'?'area_buscar':'area_ler',{caminho:'../fora'});
        if(caso==='varias')yield chamada('area_ler',{caminho:'Fechamento/orcamento.csv'});
      }
    }});
    h.enviar(s,'Leia o arquivo CSV da pasta Fechamento.');await h.espera(s);
    const ev=h.logDe(s).eventos();
    assert.equal(passo,3);
    assert.equal(ev.filter(e=>e.type==='step.area_read_followup').length,1);
    assert.equal(ev.findLast(e=>e.type==='turn.end').payload.reason,'error');
    assert.equal(ev.filter(e=>e.type==='tool.start').length,caso==='recusa'?2:1);
    assert.ok(!ev.some(e=>e.type==='message.end'&&e.payload.text==='Sucesso sem prova'));
  }
});
test('P0f complemento · fio usa required só no adaptador privado restrito a area_ler',async()=>{
  const {motorLlama} = await import('../servidor/harness/motor.mjs');
  const posts=[];
  const buscar=async(url,opts)=>{
    if (!url.endsWith('/v1/chat/completions')) return new Response(JSON.stringify({running:[{model:'fixture',state:'ready'}]}));
    posts.push(JSON.parse(opts.body));return new Response('data: '+JSON.stringify({model:posts.at(-1).model,choices:[{delta:{content:'bancada'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
  };
  const t={type:'function',function:{name:'area_ler',parameters:{type:'object'}}};
  const pedido={mensagens:[{role:'user',content:'Leia o arquivo.'}],ferramentas:[t],exigirAreaLer:true};
  const consome=async it=>{for await(const _ of it){}};
  const privado=motorLlama({url:'http://bancada.invalid',buscar,modeloPrivado:'fixado'});
  await consome(privado(pedido));
  await consome(privado({...pedido,exigirAreaLer:false}));
  await assert.rejects(()=>consome(privado({...pedido,ferramentas:[t,t]})),/só é válida/);
  await assert.rejects(()=>consome(motorLlama({url:'http://bancada.invalid',buscar})(pedido)),/só é válida/);
  await consome(privado({...pedido,exigirAreaLer:false,sinteseDiretaArea:true}));
  await assert.rejects(()=>consome(motorLlama({url:'http://bancada.invalid',buscar})({...pedido,exigirAreaLer:false,sinteseDiretaArea:true})),/privado/);
  assert.deepEqual(posts.map(p=>p.tool_choice),['required','auto','auto']);
  assert.deepEqual(posts.map(p=>p.reasoning_effort),[undefined,undefined,'none']);
  assert.deepEqual(posts[0].tools,[t]);
});
test('P0f · continuador nativo só quando a lista completa e o pedido determinam um arquivo',async t=>{
 for(const tipo of ['exato','ambiguo','truncado','só lista']) {
  let passos=0;
  const {h,s,dir}=bancada(t,{motor:async function*({mensagens,sinteseDiretaArea}){
   if(++passos===1) yield chamada('area_listar',{caminho:'Fechamento'});
   else if(tipo==='exato'&&passos===3){
    const chamadas=mensagens.flatMap(m=>m.tool_calls??[]).filter(c=>c.function.name==='area_ler');
    assert.equal(chamadas.length,1);
    assert.ok(mensagens.some(m=>m.role==='tool'&&m.tool_call_id===chamadas[0].id&&m.content.includes('16500,15600')));
    yield {tipo:'texto',delta:'Continuação do mesmo turno privado.'};
   } else if(tipo==='exato'){
    assert.equal(sinteseDiretaArea,true);
    assert.deepEqual(mensagens.map(x=>x.role),['system','user','user']);
    assert.match(mensagens[2].content,/Fechamento\/orcamento\.csv/);
    assert.match(mensagens[2].content,/16500,15600/);
    yield {tipo:'texto',delta:'Realizado 16.500, orçado 15.600 e diferença 900. Fonte Fechamento/orcamento.csv.'};
   } else yield {tipo:'texto',delta:tipo==='só lista'?'orcamento.csv':'Seleção sem unicidade'};
  }});
  const pasta=path.join(dir,'area/Fechamento');
  if(tipo==='ambiguo')fs.writeFileSync(path.join(pasta,'orçamento.tsv'),'não se escolhe automaticamente');
  if(tipo==='truncado')for(let i=0;i<36;i++)fs.writeFileSync(path.join(pasta,`item-${i}.txt`),'fixture');
  const pedido=tipo==='só lista'?'Só liste a pasta Fechamento, incluindo o orçamento.':'Leia o orçamento da pasta Fechamento e compare os totais.';
  h.enviar(s,pedido);await h.espera(s);
  const ev=h.logDe(s).eventos();
  const nativas=ev.filter(e=>e.type==='step.area_read_native');
  if(tipo!=='exato'){assert.equal(nativas.length,0,tipo);continue;}
  assert.equal(passos,2);
  assert.equal(nativas.length,1);
  const rec=ev.find(e=>e.type==='tool.end'&&e.payload.call_id===nativas[0].payload.call_id);
  assert.ok(rec?.payload?.ok);
  assert.equal(nativas[0].origin,'servidor');
  assert.equal(ev.filter(e=>e.type==='message.user').length,1);
  assert.equal(ev.filter(e=>e.type==='tool.start'&&e.payload.name==='area_ler').length,1);
  assert.match(rec.payload.saida,/Fechamento\/orcamento\.csv/);
  assert.equal(ev.findLast(e=>e.type==='turn.end').payload.reason,'completed');
  h.enviar(s,'De onde veio a resposta anterior?');await h.espera(s);
  assert.equal(passos,3);
  assert.equal(h.logDe(s).eventos().filter(e=>e.type==='step.area_read_native').length,1);
  assert.equal(h.logDe(s).eventos().findLast(e=>e.type==='turn.end').payload.reason,'completed');
 }
});
