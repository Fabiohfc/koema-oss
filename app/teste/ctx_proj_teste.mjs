import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { abrirLog } from '../servidor/harness/log.mjs';
import { SISTEMA } from "../servidor/harness/harness.mjs";
import { envelope } from '../servidor/harness/ferramentas.mjs';
import { registrar as registrarHarness, P } from '../servidor/harness/rotas.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { montar, ler, PADRAO, criarHarnessContinuo, registrarContexto } from '../servidor/harness/contexto/contexto.mjs';

const ID = 's_9742a123456789ab', OUTRO = 's_9742b123456789ab', CALL = 'fixture_ctx_9742';
const hash = dado => createHash('sha256').update(dado).digest('hex');
const ts = i => new Date(Date.UTC(2026,10,25,6,0,0,i*1000)).toISOString();
const row = (i, nivel='INFO', mensagem='sincronização periódica feita') => `${ts(i)} ${nivel} [fixture-9742] ${mensagem}`;
const fatal = i => row(i,'FATAL','filtro sintético falhou lote-9742');
const fixture = (n=1801) => Array.from({length:n}, (_,i) => i===Math.floor(n/2) ? fatal(i) : row(i)).join('\n');
const cfg = { ...PADRAO, entregaAtiva:false, livro:false };
const projetada = { projetarLogs:true };
const getTool = m => m.find(x=>x.role==='tool' && x.tool_call_id===CALL);
function registro(saida, status={}, sessao=ID) {
  const entradas=[
    ['session.meta',{mode:'leitura'}],
    ['message.user',{text:'Guarde a prova de início.'}],
    ['message.end',{text:'Vou medir.',tool_calls:[{id:CALL,name:'quadro',args:{}}]}],
    ['tool.start',{call_id:CALL,name:'quadro',args:{}}],
    ['tool.end',{call_id:CALL,ok:true,resumo:'capturado',saida,...status}],
    ['message.end',{text:'Fim anterior.'}],
    ['message.user',{text:'Pedido vigente 9742.'}],
  ];
  return entradas.map(([type,payload],i)=>({type,payload,seq:i+1,session_id:sessao,turn:i===6?'turno2':'turno1',ts:ts(i),origin:'harness'}));
}
function views(saida,status={}){
  const ev=registro(saida,status);
  return [getTool(montar(ev,'sistema',cfg)).content,getTool(montar(ev,'sistema',cfg,projetada)).content];
}
function paginaCompleta(eventos,seq,sessao) {
  let valor='';
  for(let i=1;i<=500;i++){
    const t=ler(eventos,{de_seq:seq,ate_seq:seq,pagina:i},{sessao,pagina:2500});
    if(!/\n\[continua: pagina \d+ de \d+\]$/.test(t))return valor+t;
    valor+=t.replace(/\n\[continua: pagina \d+ de \d+\]$/,'');
  }
  throw Error('paginação não terminou');
}
test('CTX-PROJ A1 · 1801 linhas literais no motor, com log, revisão, sequência, relógio e demais papéis intactos', t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ctx-proj-a1-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'sessao.jsonl');
  let relogio=1795587000000;
  const f=fixture(), origem=registro(f);
  const log=abrirLog(file,{sessao:ID,agora:()=>++relogio});
  for(const e of origem)log.acrescenta(e.type,e.payload,{turno:e.turn,origem:e.origin});
  const bytes=fs.readFileSync(file), antes=log.eventos(), saved=antes[4].payload.saida, t0=relogio;
  assert.equal(hash(saved),hash(f));
  const base=montar(antes,'sistema',cfg);
  const depois=montar(antes,'sistema',cfg,projetada);
  assert.deepEqual(depois,montar(antes,'sistema',cfg,projetada));
  assert.equal(getTool(base).content,f);
  const tool=getTool(depois);
  assert.equal(tool.tool_call_id,CALL);
  assert.equal(tool.content,saved,'todas as linhas, inclusive repetições e FATAL, na mesma posição');
  assert.deepEqual(depois.filter(x=>x.role!=='tool'),base.filter(x=>x.role!=='tool'));
  assert.deepEqual(fs.readFileSync(file),bytes);
  assert.deepEqual(log.eventos(),antes);
  assert.equal(relogio,t0);
  assert.equal(paginaCompleta(antes,5,ID),'[seq 5] quadro ok: '+f);
  assert.throws(()=>ler(antes,{de_seq:5,sessao:OUTRO},{sessao:ID}),/sessão corrente/);
  assert.throws(()=>ler(antes,{de_seq:999},{sessao:ID}),/fora desta sessão/);
});
test('CTX-PROJ A2 · textos curtos, JSON, stacktrace, texto comum, falhas, pendências e estados assíncronos seguem literais', () => {
  const textos=[
    [fixture(7),{}],[JSON.stringify({saida:fixture(60)}),{}],['texto corrido\n'.repeat(120),{}],
    [fixture(60)+'\n    at getValue (app.mjs:12:2)',{}],
    [fixture(60)+'\n'+row(61,'INFO','{\"fixture\":1}'),{}],
    [Array.from({length:60},(_,i)=>row(i,'INFO','resultado distinto '+i)).join('\n'),{}],
    [fixture(60),{ok:false}],[fixture(60),{negado:true}],[fixture(60),{pulada:true}],
    [fixture(60),{interrompida:true}],[fixture(60),{assincrona:true}],
    [fixture(4400),{}],
  ];
  for(const [text,flags] of textos)assert.deepEqual(views(text,flags),[text,text],JSON.stringify(flags));
});
test('CTX-PROJ A3 · log misto conserva linhas contíguas, alertas e repetições separadas em LF e CRLF', () => {
  const pontuais=[row(21,'INFO','marcador unitário'),row(22,'WARN','esperando próximo lote'),row(23,'ERROR','fixture de falha'),
    row(24,'DEBUG','Exception: falha sintética'),row(25,'INFO','marcador unitário')];
  const s=[...Array.from({length:20},(_,i)=>row(i)),...pontuais,...Array.from({length:20},(_,i)=>row(i+26,'TRACE','espera normal'))].join('\n');
  const [,proj]=views(s);
  assert.equal(proj,s);
  const crlf=s.replaceAll('\n','\r\n');
  assert.equal(views(crlf)[1],crlf);
});
test('CTX-PROJ A4 · envelope e corte registrado sobrevivem à máscara, inclusive com fecho divergente', () => {
  const linhas=Array.from({length:36},(_,i)=>row(i)).join('\n');
  const gravado=(linhas+'\n'+row(37,'ERROR','documento de teste 123.456.789-00 '+ 'X'.repeat(3500))).slice(0,3500)+'…';
  assert.equal(gravado.length,3501);
  assert.match(gravado.split('\n').at(-1),/ERROR.*…$/);
  const externa=envelope(gravado,'fixture-externa');
  const [,proj]=views(externa);
  const doc='123.456.789-00';
  assert.equal(proj,externa.replace(doc,'[DOC]'));
  assert.deepEqual(proj.split('\n').slice(0,2),externa.split('\n').slice(0,2));
  assert.equal(proj.split('\n').at(-1),externa.split('\n').at(-1));
  assert.ok(proj.includes('documento de teste [DOC]'));
  assert.ok(!proj.includes('123.456.789-00'));
  assert.ok(proj.includes('…\n⟦/EXTERNO'));
  const defeito=externa.replace(/⟦\/EXTERNO id=[a-f0-9]{16}⟧$/,'⟦/EXTERNO id=0000000000000000⟧');
  assert.deepEqual(views(defeito),[defeito,defeito.replace(doc,'[DOC]')]);
  assert.equal(paginaCompleta(registro(gravado),5,ID),'[seq 5] quadro ok: '+gravado);
});
test('CTX-PROJ A5 · ponte HTTP entrega saída e releitura com máscara, ponteiro do achado e pacote bruto autorizado', async t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ctx-proj-http-')), casa=path.join(dir,'home'), raiz=path.join(dir,'area'), estado=path.join(dir,'estado');
  for(const d of [casa,raiz,estado])fs.mkdirSync(d);
  const doc='123.456.789-00', f=fixture(42)+'\nFicha de conferência '+doc;
  const esperado=f.replace(doc,'[DOC]');
  assert.ok(f.length<3500);
  const capturados=[];
  let fase=0,relerSeq=null;
  const h=criarHarnessContinuo({dir:estado,raiz,home:casa,sincronizadas:{pastas:[],falhas:[]},contexto:{entregaAtiva:false},
    efeitos:{lerQuadro:()=>({}),kernel:async()=>({ok:true,dado:{}})},
    leitura:{quadro:{descricao:'Fixture de log',parametros:{},obrigatorios:[],roda:()=>f,resumo:()=> 'fixture registrada'}},
    motor:async function*({mensagens}) {
      capturados.push(structuredClone(mensagens));
      if(fase===0) {fase++;yield {tipo:'chamada',nome:'quadro',args:'{}'};return;}
      if(fase===1) {
        fase++;
        yield {tipo:'chamada',nome:'sessao_ler',args:JSON.stringify({busca:'Ficha de conferência'})};
        return;
      }
      if(fase===2) {
        fase++;
        const indice=mensagens.findLast(m=>m.role==='tool').content;
        relerSeq=Number(indice.match(/\[seq (\d+)\] quadro ok:/)?.[1]);
        yield {tipo:'chamada',nome:'sessao_ler',args:JSON.stringify({de_seq:relerSeq})};
        return;
      }
      const pagina=mensagens.findLast(m=>m.role==='tool').content.match(/\n\[continua: pagina (\d+) de \d+\]$/);
      if(pagina) {
        assert.ok(fase++<6,'releitura inesperadamente longa');
        yield {tipo:'chamada',nome:'sessao_ler',args:JSON.stringify({de_seq:relerSeq,pagina:Number(pagina[1])})};
        return;
      }
      yield {tipo:'texto',delta:'fixture concluída'};
    }
  });
  let router;
  const server=http.createServer(async(req,res)=>{if(!(await router.atende(req,res)))res.writeHead(404).end();});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  t.after(async()=>{server.closeAllConnections();await new Promise(ok=>server.close(ok));fs.rmSync(dir,{recursive:true,force:true});});
  const host='127.0.0.1:'+server.address().port, token='c'.repeat(64);
  router=criarRoteador({token,hosts:new Set([host])});
  registrarHarness(router,h);registrarContexto(router,h);
  async function request(route,body){
    const r=await fetch('http://'+host+P+route,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-koema-token':token,...(body?{origin:'http://'+host}:{})},body:body?JSON.stringify(body):undefined});
    assert.equal(r.status,200,route);
    return r.json();
  }
  const {sessao}=await request('/sessao/nova',{});
  await request('/enviar',{sessao,texto:'Examine fixture de saída 9742.'});
  await h.espera(sessao);
  const eventos=h.logDe(sessao).eventos(), alvo=eventos.find(e=>e.type==='tool.end' && e.payload.saida===f);
  assert.ok(alvo,'o resultado gravado pelo harness ainda é o original da fixture');
  assert.equal(relerSeq,alvo.seq,'motor precisa receber e usar um seq real');
  assert.equal(capturados[1].find(m=>m.tool_call_id===alvo.payload.call_id).content,esperado);
  const leituras=eventos.filter(e=>e.type==='tool.start' && e.payload.name==='sessao_ler');
  assert.ok(leituras.length>=2);
  assert.equal(capturados.length,leituras.length+2);
  const semCursor=v=>v.replace(/\n\[continua: pagina \d+ de \d+\]$/,'');
  const relidas=leituras.slice(1).map((e,i)=>capturados[i+3].find(m=>m.role==='tool' && m.tool_call_id===e.payload.call_id).content);
  assert.equal(relidas.map(semCursor).join(''),`[seq ${alvo.seq}] quadro ok: ${esperado}`);
  const brutas=leituras.slice(1).map(e=>eventos.find(tx=>tx.type==='tool.end' && tx.payload.call_id===e.payload.call_id).payload.saida);
  assert.equal(brutas.map(semCursor).join(''),`[seq ${alvo.seq}] quadro ok: ${f}`);
  const pacote=await request('/contexto/pacote?id='+encodeURIComponent(sessao));
  assert.ok(pacote.mensagens.some(x=>x.role==='tool' && x.content===f),'o pacote de auditoria continua literal');
  assert.equal(paginaCompleta(eventos,alvo.seq,sessao),'[seq '+alvo.seq+'] quadro ok: '+f);
  console.log(JSON.stringify({prova:'ponte-http',port:server.address().port,originalBytes:Buffer.byteLength(f),projBytes:Buffer.byteLength(capturados[1].find(m=>m.role==='tool').content),releuSeq:alvo.seq,sha:hash(f),isolado:true}));
});

test('CTX-PROJ A6 · resposta de aprovação já registrada e saída literal conservam os respectivos papéis', () => {
  const ev=registro(fixture(55));
  const base=(type,payload,i,origin='harness')=>({type,payload,seq:i,session_id:ID,turn:'turno2',ts:ts(i),origin});
  ev.push(base('tool.start',{call_id:'escrita-fixture',name:'gravar_arquivo',args:{caminho:'fixture.txt'}},8),
          base('approval.ask',{id:'cartao-sintetico',call_id:'escrita-fixture',ferramenta:'gravar_arquivo',escolhas:['negar','uma_vez']},9),
          base('approval.reply',{id:'cartao-sintetico',choice:'negar',by:'fabio-tela'},10,'tela'),
          base('tool.end',{call_id:'escrita-fixture',ok:false,negado:true,saida:'{"erro":"negado pela pessoa"}'},11));
  const antes=montar(ev,'sistema',cfg);
  const depois=montar(ev,'sistema',cfg,projetada);
  assert.deepEqual(antes.filter(m=>m.tool_call_id!==CALL),depois.filter(m=>m.tool_call_id!==CALL));
  assert.match(depois.findLast(m=>m.role==='user').content,/NEGADO/);
  assert.equal(depois.find(m=>m.tool_call_id==='escrita-fixture').content,'{"erro":"negado pela pessoa"}');
  assert.equal(getTool(depois).content,fixture(55));
});

test('CTX-PROJ A7 · orçamento de lembranças da assinatura continua medindo o log literal', async t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ctx-proj-lembrancas-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const d of ['home','raiz','estado'])fs.mkdirSync(path.join(dir,d));
  const h=criarHarnessContinuo({dir:path.join(dir,'estado'),raiz:path.join(dir,'raiz'),home:path.join(dir,'home'),
    sincronizadas:{pastas:[],falhas:[]},contexto:{entregaAtiva:false},
    efeitos:{kernel:async()=>({ok:true,dado:{notas:[]}})},
    motor:async function*(){throw new Error('A7 não usa motor ou assinatura');}});
  const {sessao}=h.novaSessao(), log=h.logDe(sessao);
  for(const e of registro(fixture()).slice(1))log.acrescenta(e.type,e.payload,{turno:e.turn,origem:e.origin});
  log.acrescenta('step.end',{contexto:2500,janela:32000},{turno:'turno2'});
  const msgs=montar(log.eventos(),SISTEMA.leitura,cfg);
  const literal=msgs.reduce((s,m)=>s+(m.content?.length||0)+(m.tool_calls?JSON.stringify(m.tool_calls).length:0),0);
  const razao=Math.min(1,Math.max(0.15,2500/Math.max(1,literal)));
  await h.lembrancasParaFora(sessao,'Releia "prova de início".');
  const evento=log.eventos().findLast(e=>e.type==='memory.delivered');
  assert.ok(evento && evento.payload.entrada==='assinatura');
  assert.equal(evento.payload.orcamento,Math.floor(PADRAO.lembrancas*32000/razao));
});

test('CTX-PROJ A8 · mensagens de log com JSON, código e formatos mistos permanecem integrais', () => {
  const comum=Array.from({length:32},(_,i)=>row(i));
  for(const msg of ['resposta: {"ok":true}', 'resposta={"ok":true}', 'lote: [1,2]', 'flags=[]', 'amostra: [false, null]', 'resposta (application/json): "ok"', 'em JSON: 42', 'MIME application/problem+JSON: null', 'codigo: <code>int x;</code>', 'resposta_em_JSON: 42', 'resposta (application/yaml): [ativo, pronto]', 'payload={flag=t}', 'dados: [um, dois]', '--- !!bool true', '--- true', 'resultado: true', 'texto --- escalar', 'texto ... fim', '%TAG foo']){
    const s=[...comum.slice(0,16),row(19,'INFO',msg),...comum.slice(16)].join('\n');
    assert.equal(views(s)[1],s,msg);
  }
});

test('CTX-PROJ A9 · datas válidas e inválidas preservam igualmente as linhas completas', () => {
  const lista=Array.from({length:32},(_,i)=>row(i)).join('\n');
  for(const [dia,t] of [['2025-13-01','00:00:00'],['2025-02-29','00:00:00'],['2024-02-30','00:00:00'],
    ['2025-01-01','24:00:00'],['2025-01-01','15:30:61']]){
    const naoUtc=lista.replace(/2026-11-25T06:00:\d\d\.000Z/,dia+'T'+t+'Z');
    assert.equal(views(naoUtc)[1],naoUtc,dia+'T'+t);
  }
  const bissexto=lista.replaceAll('2026-11-25','2024-02-29').replaceAll('.000Z','Z');
  assert.equal(views(bissexto)[1],bissexto);
});

test('CTX-PROJ A10 · CR, CRLF e a última quebra são preservados', () => {
  const s=fixture(42);
  for(const defeito of [s+'\r',s.replace('periódica','perió\rdica')]){
    assert.equal(views(defeito)[1],defeito);
  }
  const crlf=s.replaceAll('\n','\r\n')+'\r\n';
  assert.equal(views(crlf)[1],crlf);
});

test('CTX-PROJ A11 · pontuação simples e combinada preserva cada ocorrência', () => {
  const log = sufixo => Array.from({length:30},(_,i)=>row(i,'INFO','processo pronto'+sufixo)).join('\n');
  for(const sufixo of ['','.', '…','.…','….','..','……']){
    const s=log(sufixo);
    assert.equal(views(s)[1],s,sufixo);
  }
});
