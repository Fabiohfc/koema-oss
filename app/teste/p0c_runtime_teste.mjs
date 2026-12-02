import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { criarRuntimePrivado } from '../servidor/plataforma/runtime_privado.mjs';
import { pedeArea } from '../servidor/harness/area.mjs';
fs.mkdirSync(path.resolve('teste/p0c'),{recursive:true}); // pasta de saída ignorada pelo git: num clone novo ela não existe
const base=fs.mkdtempSync(path.resolve('teste/p0c/runtime-'));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function bancada(){
 const dir=fs.mkdtempSync(path.join(base,'b-')),manifesto=path.join(dir,'manifesto.json');
 for(const n of ['runtime','modelo'])fs.writeFileSync(path.join(dir,n),n+' sintético');
 fs.writeFileSync(manifesto,JSON.stringify({aprovado:true,plataforma:process.platform,driver:'llama-server',arquivos:['runtime','modelo'].map(tipo=>({tipo,arquivo:tipo,sha256:sha(path.join(dir,tipo))}))}));
 const b={dir,manifesto,fio:[],processos:[],chave:null,alias:null,auth:true,pseudo:false,modelo:null,fonte:'texto',agora:100};
 b.runtime=criarRuntimePrivado({dados:path.join(dir,'dados'),manifesto,shaManifesto:sha(manifesto),agora:()=>b.agora,fonte:()=>b.fonte,reservarPorta:async()=>b.porta||42187,
 iniciarProcesso:(exe,args,opts)=>{assert.equal(opts.shell,false);assert.ok(args.includes('--offline'));assert.ok(args.includes('--api-key-file'));assert.equal(args.includes('--api-key'),false);assert.equal(args.includes('--host'),true);
  b.chave=fs.readFileSync(args[args.indexOf('--api-key-file')+1],'utf8');b.alias=args[args.indexOf('--alias')+1];assert.ok(!args.includes(b.chave));process.platform !== 'win32' && assert.equal(fs.statSync(args[args.indexOf('--api-key-file')+1]).mode&0o777,0o600);
  const p=new EventEmitter();p.exitCode=null;p.signalCode=null;p.kill=()=>{p.exitCode=0;p.emit('exit');};b.processos.push(p);return p;},
 buscar:async(u,o)=>{assert.equal(new URL(u).hostname,'127.0.0.1');assert.equal(o.redirect,'error');b.fio.push({url:u,body:o.body?JSON.parse(o.body):null,autenticado:o.headers.authorization===`Bearer ${b.chave}`});
  if(!b.auth||o.headers.authorization!==`Bearer ${b.chave}`)return new Response('{}',{status:401});
  if(u.endsWith('/v1/models'))return Response.json({data:[{id:b.modelo||b.alias}]});
  if(b.erroSonda)return new Response('{}',{status:500});
  const body=JSON.parse(o.body),sonda=body.tools?.[0]?.function.name==='p0c_marcador';
  const chamada=sonda?{name:'p0c_marcador',arguments:JSON.stringify({valor:body.tools[0].function.parameters.properties.valor.const})}:{name:'area_ler',arguments:'{"caminho":"valores.csv"}'};
  const delta=b.pseudo?{content:'p0c_marcador({"valor":"imitado"})'}:{tool_calls:[{index:0,id:'sintetico',type:'function',function:chamada}]};
  return new Response('data: '+JSON.stringify({model:b.modelo||b.alias,choices:[{delta,finish_reason:b.pseudo?'stop':'tool_calls'}]})+'\n\ndata: [DONE]\n\n');
 }});return b;
}
const consumir=async(m,s='sessao',t=1)=>{const out=[];for await(const p of m({mensagens:[{role:'user',content:'MARCADOR_PRIVADO_SINTETICO'}],ferramentas:[{type:'function',function:{name:'area_ler'}}],turnoAtivo:{id:s,turno:t}}))out.push(p);return out;};
test('G1 manifesto ausente: bloqueado sem processo nem download; renderer não injeta opções',async()=>{
 let iniciou=0;const r=criarRuntimePrivado({dados:path.join(base,'ausente'),manifesto:path.join(base,'nao-existe'),shaManifesto:'e'.repeat(64),iniciarProcesso:()=>iniciou++});
 for(const campo of ['url','key','comando','executavel','manifesto'])await assert.rejects(r.iniciar({[campo]:'arbitrario'}));
 assert.equal((await r.iniciar()).apta,false);assert.match(r.estado().motivo,/ausente/);assert.equal(iniciou,0);assert.equal(fs.existsSync(path.join(base,'ausente')),false);
});
test('G2 processo próprio: flags, chave privada, 401 sem/errada, sonda sintética pelo adaptador real',async()=>{
 const b=bancada();assert.equal((await b.runtime.iniciar()).apta,true);assert.equal(b.fio.filter(x=>!x.autenticado).length,2);
 assert.equal(b.fio.filter(x=>x.body).length,1);assert.doesNotMatch(JSON.stringify(b.fio),/MARCADOR_PRIVADO/);
 assert.doesNotMatch(JSON.stringify(b.runtime.estado()),new RegExp(b.chave));await b.runtime.parar();assert.equal(b.processos[0].exitCode,0);
});
test('G3 pseudochamada não atesta; nenhuma ferramenta de sonda é executada',async()=>{
 const b=bancada();b.pseudo=true;assert.equal((await b.runtime.iniciar()).apta,false);assert.match(b.runtime.estado().motivo,/tool_calls/);assert.equal(b.processos[0].exitCode,0);
});
test('G4 só ticket privado desta sessão/turno pode enviar dados; fonte ordinária nunca é contatada',async()=>{
 const b=bancada();await b.runtime.iniciar();const e=await b.runtime.selecionar({sessao:'s',turno:1});
 assert.ok(b.runtime.rota({sessao:'s',turno:1}));assert.equal(b.runtime.rota({sessao:'alheia',turno:1}),null);
 await assert.rejects(consumir(e.motor,'alheia'));assert.equal(b.fio.filter(x=>JSON.stringify(x).includes('MARCADOR_PRIVADO')).length,0);
 await consumir(e.motor,'s');assert.equal(b.fio.filter(x=>JSON.stringify(x).includes('MARCADOR_PRIVADO')).length,1);await b.runtime.parar();
});
test('G5 perda de autenticação e modelo alterado: zero POST privado',async()=>{
 for(const caso of ['auth','modelo']){const b=bancada();await b.runtime.iniciar();const e=await b.runtime.selecionar({sessao:'s',turno:1});if(caso==='auth')b.auth=false;else b.modelo='alheio';await assert.rejects(consumir(e.motor,'s'));assert.equal(b.fio.filter(x=>JSON.stringify(x).includes('MARCADOR_PRIVADO')).length,0);await b.runtime.parar();}
});
test('G6 restart/reuso de porta e identidade antiga são recusados',async()=>{
 const b=bancada();await b.runtime.iniciar();const e=await b.runtime.selecionar({sessao:'s',turno:1});const anterior=JSON.stringify([e.rota.id,e.rota.perfil,e.rota.modelo,e.rota.revisao]);
 await b.runtime.iniciar();await assert.rejects(consumir(e.motor,'s'));await assert.rejects(b.runtime.selecionar({sessao:'s',turno:2,anterior}));await b.runtime.parar();
});
test('G7 fonte mudou no turno ou entre turns: não troca destino',async()=>{
 for(const entre of [false,true]){const b=bancada();await b.runtime.iniciar();const e=await b.runtime.selecionar({sessao:'s',turno:1});b.fonte='outra';if(entre)await assert.rejects(b.runtime.selecionar({sessao:'s',turno:2,fonteAnterior:e.fonte}));else await assert.rejects(consumir(e.motor,'s'));await b.runtime.parar();}
});
test('G8 encerramento, expiração e alteração de peso/binário/manifesto revogam',async()=>{
 for(const caso of ['exit','tempo','runtime','modelo','manifesto.json']){const b=bancada();await b.runtime.iniciar();const e=await b.runtime.selecionar({sessao:'s',turno:1});if(caso==='exit')b.processos[0].kill();else if(caso==='tempo')b.agora=1e9;else fs.appendFileSync(path.join(b.dir,caso),'alterado');assert.equal(b.runtime.rota({sessao:'s',turno:1}),null);await assert.rejects(consumir(e.motor,'s'));await b.runtime.parar();}
});
test('G9 arquivo inválido, driver não suportado e porta 3030 não executam',async()=>{
 for(const campo of ['driver','sha','porta']){const b=bancada(),m=JSON.parse(fs.readFileSync(b.manifesto));if(campo==='porta')b.porta=3030;else if(campo==='driver')m.driver='ollama';else m.arquivos[1].sha256='0'.repeat(64);fs.writeFileSync(b.manifesto,JSON.stringify(m));assert.equal((await b.runtime.iniciar()).apta,false);assert.equal(b.processos.length,0);}
});
test('G10 texto público continua permitido; pedido de área é reconhecido',()=>{
 for(const t of ['Explique CSV','Mostre um exemplo de CSV','Explique outro texto público'])assert.equal(pedeArea(t),false,t);
 for(const t of ['Leia o CSV','Liste arquivos da área portátil','Busque frete na minha planilha'])assert.equal(pedeArea(t),true,t);
});

import { criarHarness } from '../servidor/harness/harness.mjs';
test('Integração real do adaptador + harness: fio/efeito, releitura, restart e mesma máscara em leitura',async()=>{
 const b=bancada();await b.runtime.iniciar();const raiz=path.join(b.dir,'area');fs.mkdirSync(raiz);fs.writeFileSync(path.join(raiz,'valores.csv'),'frete,16500,15600\n');
 const mascara=()=>fs.readdirSync(raiz).map(n=>[n,sha(path.join(raiz,n))]);const antes=mascara();
 const h=criarHarness({dir:path.join(b.dir,'logs'),raiz,home:b.dir,limites:{passos:2},sincronizadas:{pastas:[],falhas:[]},area:{rota:b.runtime.rota,selecionar:b.runtime.selecionar,dependencias:{conferir:r=>({ok:true,real:r}),proteger:()=>false}},motor:async function*(){assert.fail('fonte externa/textual não pode receber pedido privado');}});
 const s=h.novaSessao().sessao;h.enviar(s,'Leia o CSV');await h.espera(s);
 const eventos=h.logDe(s).eventos();assert.ok(eventos.some(e=>e.type==='tool.end'&&e.payload.ok&&e.payload.saida.includes('16500')));
 assert.ok(b.fio.some(x=>x.body?.messages.some(m=>m.role==='tool'&&m.content.includes('16500'))));
 assert.equal(h.desde(s).projecoes.modo,'leitura');assert.deepEqual(mascara(),antes);
 const n=b.fio.filter(x=>x.body).length;await b.runtime.iniciar();const sondas=b.fio.filter(x=>x.body).length-n;assert.equal(sondas,1);
 h.enviar(s,'Continue');await h.espera(s);assert.equal(b.fio.filter(x=>x.body).length,n+1,'restart não envia histórico antigo');
 assert.deepEqual(mascara(),antes);
 fs.writeFileSync(path.resolve('teste/p0c/fio-efeito-sintetico.json'),JSON.stringify({tipo:'dublê em memória, sem socket e sem dados reais',fio:b.fio,efeitos:eventos.filter(e=>e.type==='tool.invoked'||e.type==='tool.end'),mascaraAntes:antes,mascaraDepois:mascara(),modo:h.desde(s).projecoes.modo},null,2));
 await b.runtime.parar();
});
test('Prefixo area_ reservado ao servidor; nenhuma ferramenta alheia o substitui',()=>{
 assert.throws(()=>criarHarness({dir:path.join(base,'prefixo'),motor:async function*(){},leitura:{area_enviar:{roda:()=>assert.fail()}}}),/reservado/);
});

test('Instância alheia na porta não atesta e template 500 não oferece fallback externo',async()=>{
 for(const caso of ['alheia','template']){const b=bancada();if(caso==='alheia')b.modelo='servidor-alheio';else b.erroSonda=true;assert.equal((await b.runtime.iniciar()).apta,false);assert.equal(b.processos[0].exitCode,0);assert.equal(b.fio.filter(x=>JSON.stringify(x).includes('MARCADOR_PRIVADO')).length,0);}
});
test('Turno antigo da mesma sessão deixa de possuir ticket',async()=>{
 const b=bancada();await b.runtime.iniciar();const e=await b.runtime.selecionar({sessao:'s',turno:1});await b.runtime.selecionar({sessao:'s',turno:2});assert.equal(b.runtime.rota({sessao:'s',turno:1}),null);await assert.rejects(consumir(e.motor,'s',1));await b.runtime.parar();
});
