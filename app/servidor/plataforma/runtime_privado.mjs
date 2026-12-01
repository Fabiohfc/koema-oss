// P0c. Este construtor é uma dependência do servidor; nunca recebe opções do HTTP.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { motorLlama } from '../harness/motor.mjs';
const hash = async p => {
 const h=crypto.createHash('sha256');
 for await (const bytes of fs.createReadStream(p,{highWaterMark:1024*1024})) h.update(bytes);
 return h.digest('hex');
};
async function portaLivre() { const s=net.createServer();await new Promise((ok,no)=>{s.once('error',no);s.listen(0,'127.0.0.1',ok);});const p=s.address().port;await new Promise(ok=>s.close(ok));if(p===3030)throw Error('porta reservada indisponível');return p; }
const selo=p=>{const s=fs.statSync(p,{bigint:true});return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');};
const pausa=ms=>new Promise(ok=>setTimeout(ok,ms));
export function criarRuntimePrivado({dados, manifesto, shaManifesto, iniciarProcesso=spawn, buscar=fetch, reservarPorta=portaLivre, agora=Date.now, fonte=()=>null, validadeMs=15*60*1000}={}) {
 let atual=null, motivo=shaManifesto?'Runtime/modelo aprovado não configurado. Nenhum download ou início automático.':'Esta versão não traz um pacote de motor local aprovado.', iniciando=false;
 const tickets=new WeakMap();
 const fonteId=(s,t)=>crypto.createHash('sha256').update(JSON.stringify(fonte(s,t))).digest('hex');
 function revogar(texto) { motivo=texto; if(atual){atual.apta=false;atual.ctl.abort();} }
 function conferir(a) {
  if(!a || a!==atual || !a.apta || a.filho.exitCode!==null || a.filho.signalCode || a.ctl.signal.aborted || agora()>=a.ate)throw Error('Rota privada revogada ou expirada. Configure novamente o motor local.');
  if(selo(manifesto)!==a.manifestoSelo || a.arquivos.some(f=>selo(f.path)!==f.selo))throw Error('Runtime/modelo aprovado mudou. Rota privada revogada.');
 }
 async function arquivosAprovados() {
  if(typeof shaManifesto!=='string'||!/^[a-f0-9]{64}$/.test(shaManifesto)) throw Error('Este build não traz âncora de um pacote local aprovado. Nenhum download foi feito.');
  const mi=fs.lstatSync(manifesto);
  if(!mi.isFile()||mi.size>64*1024) throw Error('Integridade do manifesto local não conferida.');
  const manifestoSelo=selo(manifesto), bytes=fs.readFileSync(manifesto);
  const manifestoHash=crypto.createHash('sha256').update(bytes).digest('hex');
  if(bytes.length>64*1024||manifestoHash!==shaManifesto) throw Error('Integridade do manifesto local não conferida. O motor não foi iniciado.');
  const m=JSON.parse(bytes.toString('utf8'));
  if(m.driver!=='llama-server'||m.aprovado!==true||m.plataforma!==process.platform||!Array.isArray(m.arquivos)||m.arquivos.length<2)throw Error('Manifesto local aprovado não aplicável a esta plataforma.');
  const base=path.dirname(fs.realpathSync(manifesto));
  const arquivos=[];
  for(const f of m.arquivos){
   if(!['runtime','modelo','dependencia'].includes(f.tipo)||typeof f.arquivo!=='string'||path.isAbsolute(f.arquivo)||f.arquivo.split(/[\\/]/).includes('..')||!/^[a-f0-9]{64}$/.test(f.sha256))throw Error('Manifesto local inválido.');
   const p=fs.realpathSync(path.join(base,f.arquivo));
   if(!p.startsWith(base+path.sep)||!fs.statSync(p).isFile())throw Error('Bytes aprovados ausentes ou divergentes.');
   const antes=selo(p);
   if(await hash(p)!==f.sha256||selo(p)!==antes)throw Error('Bytes aprovados ausentes, alterados ou divergentes.');
   arquivos.push({path:p,sha256:f.sha256,tipo:f.tipo,selo:antes});
  }
  if(arquivos.filter(f=>f.tipo==='runtime').length!==1||arquivos.filter(f=>f.tipo==='modelo').length!==1)throw Error('Manifesto precisa de um runtime e um modelo.');
  if(selo(manifesto)!==manifestoSelo||arquivos.some(f=>selo(f.path)!==f.selo))throw Error('Pacote local mudou durante a conferência.');
  return {arquivos,manifestoHash,manifestoSelo};
 }
 async function request(a, caminho, opts={}, chave=a.chave) {
  if(a!==atual||a.filho.exitCode!==null||a.filho.signalCode||a.ctl.signal.aborted)throw Error('Processo privado encerrado.');
  const r=await buscar(a.url+caminho,{...opts,redirect:'error',signal:AbortSignal.any([a.ctl.signal,opts.signal,AbortSignal.timeout(120000)].filter(Boolean)),headers:{...opts.headers,...(chave?{authorization:`Bearer ${chave}`}:{})}});
  if(r.status>=300&&r.status<400)throw Error('Redirect recusado.');return r;
 }
 async function autenticar(a) {
  const r=await request(a,'/v1/models');if(r.status!==200)throw Object.assign(Error('Autenticação privada perdida.'),{permanente:r.status!==503});
  const d=await r.json();if(d.data?.length!==1||d.data[0].id!==a.alias)throw Object.assign(Error('Identidade privada do modelo divergiu.'),{permanente:true});
 }
 async function revalidar(a) {try{conferir(a);await autenticar(a);conferir(a);}catch{revogar('Rota privada revogada: processo, bytes, modelo ou autenticação divergiram.');throw Error(motivo);} }
 function rota({sessao,turno}={}) {const a=atual;try{conferir(a);const t=a.turnos.get(sessao);if(!t||t.turno!==turno||t.fonte!==fonteId(sessao,turno))return null;return a.rota;}catch{return null;} }
 async function parar() {const a=atual;revogar('Runtime privado parado.');atual=null;if(a){if(a.filho.exitCode===null&&!a.filho.signalCode)a.filho.kill();fs.rmSync(a.pasta,{recursive:true,force:true});} }
 async function iniciar(corpo={}) {
  if(!corpo||Array.isArray(corpo)||Object.keys(corpo).length)throw Error('A configuração não aceita comando, endereço, chave ou caminho.');
  if(iniciando)throw Error('Configuração já em andamento.');iniciando=true;
  try {
   await parar();motivo='Conferindo os arquivos e a capacidade do motor local.';
   const {arquivos,manifestoHash,manifestoSelo}=await arquivosAprovados(), porta=await reservarPorta();
   if(selo(manifesto)!==manifestoSelo||arquivos.some(f=>selo(f.path)!==f.selo))throw Error('Pacote local mudou antes da partida.');
   if(!Number.isInteger(porta)||porta<1024||porta>65535||porta===3030)throw Error('Porta privada inválida.');
   fs.mkdirSync(dados,{recursive:true,mode:0o700});const pasta=fs.mkdtempSync(path.join(dados,'runtime-privado-'));fs.chmodSync(pasta,0o700);
   const chave=crypto.randomBytes(32).toString('hex'), keyfile=path.join(pasta,'api-key');fs.writeFileSync(keyfile,chave,{mode:0o600});
   const alias='koema-'+crypto.randomUUID();
   const a={pasta,chave,alias,arquivos,manifestoHash,manifestoSelo,url:`http://127.0.0.1:${porta}`,ctl:new AbortController(),apta:false,turnos:new Map()};
   const exe=arquivos.find(f=>f.tipo==='runtime').path;
   const threads=Math.min(8,os.availableParallelism());
   const env={PATH:path.dirname(exe),HOME:pasta,TMPDIR:pasta,LLAMA_CACHE:pasta,
    ...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot,TEMP:pasta,TMP:pasta,USERPROFILE:pasta}:{})};
   try {
    a.filho=iniciarProcesso(exe,[
     '--model',arquivos.find(f=>f.tipo==='modelo').path,'--alias',alias,'--host','127.0.0.1','--port',String(porta),
     '--offline','--api-key-file',keyfile,'--ctx-size','16384', /* TIME-PORTATIL 1.1.4 (bancada v6): prompt do portátil com ferramentas ~9k tokens; 12288 esgotava no raciocínio do Qwen3 */'--parallel','1','--no-warmup','-t',String(threads),'-tb',String(Math.min(12,os.availableParallelism())),
    ],{shell:false,cwd:pasta,stdio:'ignore',env});
   }catch{fs.rmSync(pasta,{recursive:true,force:true});throw Error('Não foi possível iniciar o runtime aprovado.');}
   atual=a;a.filho.once('exit',()=>{if(atual===a)revogar('Processo privado encerrado.');});a.filho.once('error',()=>{if(atual===a)revogar('Falha no processo privado.');});
   for(let i=0;;i++){try{await autenticar(a);break;}catch(e){if(e.permanente||i>=120||a.ctl.signal.aborted)throw e;await pausa(500);}}
   for(const key of [null,'chave-sintetica-errada'])if((await request(a,'/v1/models',{},key)).status!==401)throw Error('Runtime não exige autenticação privada.');
   a.adaptador=motorLlama({url:a.url,buscar:async(u,o)=>{if(!u.startsWith(a.url+'/'))throw Error('Destino recusado.');return request(a,u.slice(a.url.length),o);},modeloPrivado:alias,maxTokens:4096}); // TIME-PORTATIL 1.1.4 (bancada): Qwen3 pensa antes; 900 cortava antes do texto
   const marcador=crypto.randomUUID(), chamadas=[];
   for await(const p of a.adaptador({mensagens:[{role:'user',content:`Ensaio sintético. Chame p0c_marcador com valor ${marcador}.`}],ferramentas:[{type:'function',function:{name:'p0c_marcador',description:'Marcador inerte de ensaio; não executa efeito.',parameters:{type:'object',properties:{valor:{type:'string',const:marcador}},required:['valor'],additionalProperties:false}}}],sinal:a.ctl.signal}))if(p.tipo==='chamada')chamadas.push(p);
   if(chamadas.length!==1||chamadas[0].nome!=='p0c_marcador'||JSON.stringify(JSON.parse(chamadas[0].args))!==JSON.stringify({valor:marcador}))throw Error('Sonda sem tool_calls estruturados válidos. Texto semelhante não habilita a área.');
   await autenticar(a);a.ate=agora()+validadeMs;a.apta=true;
   a.rota=Object.freeze({id:alias,perfil:'llama-server-proprio',modelo:arquivos.find(f=>f.tipo==='modelo').sha256,revisao:manifestoHash,localSemEncaminhamento:true,toolCallsObservados:true});
   conferir(a);motivo='Motor privado verificado por sonda sintética. Pronto para a área.';
  } catch(e) {await parar();motivo= /ENOENT/.test(e.message)?'Runtime/modelo ou manifesto aprovado ausente. Nenhum download foi feito.':e.message;}
  finally{iniciando=false;}
  return estado();
 }
 function estado(){let apta=false;try{conferir(atual);apta=true;}catch{}return {apta,iniciando,incluido:typeof shaManifesto==='string'&&/^[a-f0-9]{64}$/.test(shaManifesto),driver:'llama-server',motivo:apta?motivo:(atual?.apta?'Evidência expirada ou bytes alterados. Configure novamente.':motivo)};}
 async function selecionar({sessao,turno,anterior,fonteAnterior}) {
  const a=atual;await revalidar(a);const f=fonteId(sessao,turno);
  if((anterior&&anterior!==JSON.stringify([a.rota.id,a.rota.perfil,a.rota.modelo,a.rota.revisao]))||(fonteAnterior!==undefined&&fonteAnterior!==f))throw Error('Identidade antiga ou mudança de fonte: retomada privada recusada.');
  const t=Object.freeze({});tickets.set(t,{a,sessao,turno,fonte:f});a.turnos.set(sessao,{fonte:f,turno,ticket:t});
  const validar=async()=>{const b=tickets.get(t);if(!b||b.a!==atual||a.turnos.get(sessao)?.ticket!==t||fonteId(sessao,turno)!==b.fonte)throw Error('Sessão, fonte ou instância privada mudou.');await revalidar(a);};
  return {rota:a.rota,fonte:f,motivo:'Fallback local llama-server verificado para a área; seleção e modo da conversa preservados.',validar,
   motor:async function*(pedido){if(pedido.turnoAtivo?.id!==sessao||pedido.turnoAtivo?.turno!==turno)throw Error('Pedido de outra sessão/turno recusado.');await validar();try{for await(const p of a.adaptador(pedido)){conferir(a);if(fonteId(sessao,turno)!==f)throw Error('Fonte mudou.');if(p.tipo==='chamada')await validar();yield p;}}catch(e){if(pedido.sinal?.aborted&&atual===a&&a.apta!==false)throw e;revogar('Turno privado interrompido; não houve reencaminhamento.');throw Error(motivo);}}, // TIME-PORTATIL 1.1.4 (bancada v4): aborto pedido pelo próprio app (parar, prazo, teto do turno) não revoga a rota de todas as conversas; anomalia continua revogando
  };
 }
 return {iniciar,parar,estado,rota,selecionar};
}
