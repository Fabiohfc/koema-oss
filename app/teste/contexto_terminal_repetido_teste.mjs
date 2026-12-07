import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {abrirLog} from '../servidor/harness/log.mjs';
import {ler,montar} from '../servidor/harness/contexto/contexto.mjs';
import {pedidoTerminalLocal} from '../servidor/harness/log_repetido.mjs';
import {leiturasDeTerminal} from '../servidor/onda2/terminais_app.mjs';
const repetida='DEBUG verificação repetitiva da fixture';
const fim='FATAL derramamento sintético COR6402';
const outras=['WARN preserve isto','ERROR preserve também','DEBUG Difere','debug difere','\tDEBUG indentado'];
const linhas=[...Array(40).fill(repetida),...outras,...Array(20).fill('INFO próxima janela da fixture'),fim];
const id='s_0000000000003341', turno=1;
const sha=b=>createHash('sha256').update(b).digest('hex');
const rodada={turnoAtivo:{id,turno},ferramentas:[],sinal:new AbortController().signal};

async function fixture(t, {tela=linhas, nome='terminal_ler', fator={}, corpo, dup=false} = {}) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hr1-teste-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const arq=path.join(dir,'sintetica.jsonl');
 const log=abrirLog(arq,{sessao:id});
 log.acrescenta('session.meta',{mode:'leitura'});
 log.acrescenta('message.user',{text:'Apenas fixture para banco de testes.'},{turno,origem:'tela'});
 const terminais=leiturasDeTerminal({ler:async nome=>({nome,lancador:'sintetico',pasta:'/tmp/fixture-hr1',precisa:false,tela})});
 const bruto=corpo??JSON.stringify(await terminais.terminal_ler.roda({terminal:'ensaio'}));
 const com='terminal-fixture';
 log.acrescenta('message.end',{text:'',tool_calls:[{id:com,name:nome,args:{terminal:'ensaio'}}]},{turno});
 log.acrescenta('tool.start',{call_id:com,name:nome,args:{terminal:'ensaio'}},{turno});
 if(dup)log.acrescenta('tool.start',{call_id:com,name:nome,args:{terminal:'ensaio'}},{turno});
 log.acrescenta('tool.end',{call_id:com,ok:true,saida:bruto,...fator},{turno});
 const eventos=log.eventos(), mensagens=montar(eventos,'Apresentação sintética',undefined,{projetarLogs:true});
 return { eventos, arq, bruto, seq:eventos.length, pedido:{...rodada,mensagens} };
}
const ferramenta=p=>p.mensagens.find(m=>m.role==='tool').content;
const grafia=x=>JSON.stringify(x);

test('visão local compacta >20%, reconstrói tela e preserva o registro reaberto', async t=>{
 const f=await fixture(t), antes=fs.readFileSync(f.arq), origem=ferramenta(f.pedido);
 const p=pedidoTerminalLocal(f.pedido,{local:true,eventos:f.eventos});
 const destino=ferramenta(p);
 assert(Buffer.byteLength(destino)<=Buffer.byteLength(origem)*.8);
 const x=JSON.parse(destino), s=JSON.parse(origem);
 assert(x.tela.includes(fim));
 assert.deepEqual(x.compactacao_da_visao.grupos,[{inicio_original:1,ocorrencias:40},{inicio_original:46,ocorrencias:20}]);
 assert.equal(x.compactacao_da_visao.seq_original,f.seq);
 const orig=x.tela.split('\n');
 for (const {inicio_original:i,ocorrencias:n} of x.compactacao_da_visao.grupos) orig.splice(i,0,...Array(n-1).fill(orig[i-1]));
 x.tela=orig.join('\n'); delete x.compactacao_da_visao;
 assert.equal(grafia(x),grafia(s));
 assert.equal(ferramenta(f.pedido),origem);
 assert.deepEqual(fs.readFileSync(f.arq),antes);
 const outro=abrirLog(f.arq,{sessao:id});
 assert(ler(outro.eventos(),{de_seq:f.seq},{sessao:id,pagina:12_000}).includes(f.bruto));
 assert.equal(sha(fs.readFileSync(f.arq)),sha(antes));
 console.log('HR1 RED/GREEN · bytes antes='+Buffer.byteLength(origem)+' depois='+Buffer.byteLength(destino)+' seq='+f.seq+' original='+sha(antes));
});

test('não transforma curto, recusado, não reconhecido, não contíguo, crítico, sem par ou fora da sessão',async t=>{
 for(const opts of [
  {tela:['DEBUG início curto','INFO fim']},
  {fator:{ok:false}},{fator:{negado:true}},{nome:'sessao_ler'},{dup:true},
  {corpo:'{"terminal":"malformado"…'},{corpo:'{"tela":"DEBUG x","campo_extra":"não reconhecido"}'},
  {tela:[...Array(300).fill(['DEBUG A','DEBUG B']).flat()]},
  {tela:Array(60).fill(fim)},{tela:Array(65).fill('debug sinal incompatível')},
  {tela:[...Array(4).fill('INFO x'),...Array(66).fill('FATAL f de muito volume')]},
 ]){
  const f=await fixture(t,opts);
  assert.strictEqual(pedidoTerminalLocal(f.pedido,{local:true,eventos:f.eventos}),f.pedido);
 }
 const f=await fixture(t);
 assert.strictEqual(pedidoTerminalLocal(f.pedido,{local:false,eventos:f.eventos}),f.pedido);
 const outro={...f.pedido,turnoAtivo:{id:'s_0000000000002222',turno}};
 assert.strictEqual(pedidoTerminalLocal(outro,{local:true,eventos:f.eventos}),outro);
 const divergente={...f.pedido,mensagens:f.pedido.mensagens.map(m=>m.role==='tool'?{...m,content:m.content+' '}:m)};
 assert.strictEqual(pedidoTerminalLocal(divergente,{local:true,eventos:f.eventos}),divergente);
});

test('despachante nativo instrumentado mantém o mesmo payload nas três saídas externas e fora de loopback', async t=>{
 const f=await fixture(t), handlers=fs.readFileSync(new URL('../servidor/koema-ui.mjs',import.meta.url),'utf8');
 const ini=handlers.indexOf('async function* motorVisto(a) {'), fim=handlers.indexOf('// Fecha a decisão do turno',ini);
 assert(ini>=0&&fim>ini);
 const fonte=handlers.slice(ini,fim);
 const ver=(destino,pedidos)=>async function* (a){pedidos.push({destino,content:ferramenta(a)});yield {tipo:'texto',delta:'fixture'};};
 for (const modo of ['assinatura','fonte','conta','fora-de-loopback','loopback']){
  const vistos=[];
  const sandbox={pedidoTerminalLocal,motorEmLoopback:modo!=='fora-de-loopback', vistoDe:()=>({}), vistoLocal:{}, emCurso:null,
   turnosLocais:new Map(), fontesDosTurnos:new Map(), assinaturaDoTurno:()=>modo==='assinatura'?{id:'fixture',nome:'fixture'}:null,
   identidadeAtual:()=>null, ASSINATURAS_BASE:{}, motorAssinatura:()=>ver('assinatura',vistos),
   CONVERSA_FONTE:{escolha:()=>modo==='fonte'?{fonte:'fixture',modelo:'fixture'}:null,motor:ver('fonte',vistos)},
   PRIMEIRA:{motorDaConta:()=>modo==='conta'?ver('conta',vistos):null,motor:()=>({nome:'fixture'})},
   VISAO:{doTurno:()=>null}, MODELOS:null, escolhas:new Map(), HARNESS0:{logDe:()=>({eventos:()=>f.eventos}),desde:()=>({projecoes:{}})},
   falaDoUsuario:()=>'', tenta:f=>f(), motorBase:ver(modo,vistos),
   guardaRetomada:()=>{}, // a guarda da retomada automática tem teste próprio; aqui o turno não é retomada
  };
  const motor=vm.runInNewContext(fonte+'\nmotorVisto',sandbox);
  for await(const saida of motor(f.pedido))assert.equal(saida.delta,'fixture');
  assert.equal(vistos.length,1);assert.equal(vistos[0].destino,modo);
  const cmp=JSON.parse(vistos[0].content).compactacao_da_visao;
  if(modo==='loopback')assert.equal(cmp.seq_original,f.seq);
  else{assert.equal(cmp,undefined);assert.equal(vistos[0].content,ferramenta(f.pedido));}
 }
});
