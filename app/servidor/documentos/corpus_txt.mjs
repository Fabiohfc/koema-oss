// Corpus TXT v1, separado da Busca e do banco de Documentos.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Recusa,recusa} from '../onda2/comum.mjs';

const ARQ='corpus-txt-v1.json', MAX_DOCS=24, MAX_TXT=65536, MAX_ESTADO=4*1024*1024, PAGINA=8;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const HASH=/^[a-f0-9]{64}$/;
const BINARIO=/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;
const sha=x=>createHash('sha256').update(x).digest('hex');
const invalido=()=>recusa(400,'Confira o TXT, os identificadores e os campos do pedido.');
const indisponivel=()=>recusa(503,'Não foi possível verificar o corpus privado deste perfil.');
const privada=(st)=>st.uid===process.getuid()&&(st.mode&0o777)===0o600&&st.isFile()&&st.nlink===1;
const dirPriv=(st)=>st.uid===process.getuid()&&(st.mode&0o777)===0o700&&st.isDirectory();
const uuid=x=>typeof x==='string'&&UUID.test(x);
const revisao=x=>Number.isSafeInteger(x)&&x>0;
const objeto=(x,ks)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const nomeTxt=x=>typeof x==='string'&&x.length>4&&x.length<=80&&x===x.trim()&&/\.txt$/i.test(x)&&!/[\\/:\u0000-\u001f\u007f-\u009f]/.test(x);
const estadoNovo=()=>({schema:1,docs:[]});

function particoes(txt){
 const partes=[];let inicio=0,fim=0,n=0;
 for(const c of txt){
  fim+=c.length;
  if(++n===1000){partes.push([inicio,fim]);inicio=fim;n=0;}
 }
 if(fim>inicio)partes.push([inicio,fim]);
 return partes;
}

function estadoValido(s){
 if(!objeto(s,['schema','docs'])||s.schema!==1||!Array.isArray(s.docs)||s.docs.length>MAX_DOCS)return false;
 const ids=new Set(),ops=new Set();
 for(const d of s.docs){
  if(!objeto(d,['id','opId','nome','texto','sha','revisao','fase','epoca','indice'])||
     !uuid(d.id)||!uuid(d.opId)||ids.has(d.id)||ops.has(d.opId)||!nomeTxt(d.nome)||
     typeof d.texto!=='string'||!d.texto.trim()||BINARIO.test(d.texto)||Buffer.byteLength(d.texto)>MAX_TXT||
     (typeof d.sha!=='string'||!HASH.test(d.sha))||sha(d.texto)!==d.sha||!revisao(d.revisao)||!uuid(d.epoca)||
     !['na_fila','processando','pronta','falhou','retirada'].includes(d.fase))return false;
  if(d.fase==='retirada'&&d.indice!==null)return false;
  if(d.indice!==null&&(!objeto(d.indice,['revisao','partes'])||!revisao(d.indice.revisao)||
     d.indice.revisao>d.revisao||!Array.isArray(d.indice.partes)||d.indice.partes.length<1||d.indice.partes.length>66||
     d.indice.partes.some(p=>!Array.isArray(p)||p.length!==2||p.some(x=>!Number.isSafeInteger(x)||x<0||x>d.texto.length))))return false;
  if(d.indice){
   let fim=0;
   for(const [inicio,ate] of d.indice.partes){
    if(inicio!==fim||ate<=inicio)return false;
    fim=ate;
   }
   if(fim!==d.texto.length)return false;
  }
  if(d.fase==='pronta'&&d.indice?.revisao!==d.revisao)return false;
  ids.add(d.id);ops.add(d.opId);
 }
 return true;
}

function acessar(cofre,criar,fn){
 if(process.platform!=='linux')return indisponivel();
 let fd;
 try{
  const slot=cofre.perfil();
  if(criar)for(const pasta of [path.dirname(path.dirname(slot)),path.dirname(slot),slot]){
   if(fs.lstatSync(pasta,{throwIfNoEntry:false}))continue;
   try{fs.mkdirSync(pasta,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
   if(cofre.perfil()!==slot)return indisponivel();
  }
  if(!fs.lstatSync(slot,{throwIfNoEntry:false}))return fn(estadoNovo(),null);
  fd=fs.openSync(slot,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
  const raiz='/proc/self/fd/'+fd;
  if(!dirPriv(fs.fstatSync(fd))||fs.realpathSync(raiz)!==slot)return indisponivel();
  const nome=path.join(raiz,ARQ);
  let s=estadoNovo();
  const anterior=fs.lstatSync(nome,{throwIfNoEntry:false});
  if(anterior){
   const f=fs.openSync(nome,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
   try{
    const st=fs.fstatSync(f);
    if(!privada(st)||st.size<2||st.size>MAX_ESTADO)return indisponivel();
    const b=Buffer.alloc(st.size);
    for(let i=0;i<b.length;){const n=fs.readSync(f,b,i,b.length-i,null);if(!n)return indisponivel();i+=n;}
    if(fs.fstatSync(f).size!==b.length)return indisponivel();
    s=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
    if(!estadoValido(s))return indisponivel();
   }finally{fs.closeSync(f);}
  }
  return fn(s,()=>{
   const b=Buffer.from(JSON.stringify(s));
   if(b.length>MAX_ESTADO)recusa(507,'O corpus local atingiu o limite de espaço.');
   if(cofre.perfil()!==slot||fs.realpathSync(raiz)!==slot)return indisponivel();
   const tmp=path.join(raiz,'.corpus-'+randomUUID()+'.tmp');
   const f=fs.openSync(tmp,'wx',0o600);
   try{
    fs.writeFileSync(f,b);fs.fsyncSync(f);
    fs.renameSync(tmp,nome);fs.fsyncSync(fd);
   }finally{fs.closeSync(f);try{fs.unlinkSync(tmp);}catch{}}
  });
 }catch(e){if(e instanceof Recusa)throw e;return indisponivel();}
 finally{if(fd!==undefined)fs.closeSync(fd);}
}

function textoDoPedido(c){
 if(!objeto(c,['nome','base64','opId'])||!nomeTxt(c.nome)||!uuid(c.opId)||typeof c.base64!=='string')return invalido();
 if(c.base64.length>Math.ceil(MAX_TXT/3)*4)recusa(413,'Use um TXT de até 64 KiB.');
 const b=Buffer.from(c.base64,'base64');
 if(b.length>MAX_TXT)recusa(413,'Use um TXT de até 64 KiB.');
 if(b.toString('base64')!==c.base64)return invalido();
 let t;
 try{t=new TextDecoder('utf-8',{fatal:true}).decode(b).replace(/\r\n?/g,'\n');}
 catch{return invalido();}
 if(!t.trim()||BINARIO.test(t))return invalido();
 return t;
}

export function criarCorpusTxt({cofre,somenteLeitura=false,agendar=f=>setTimeout(f,0).unref()}){
 const epoca=randomUUID(), defeitos=new Map();let ocupado=false;
 const fase=d=>['na_fila','processando'].includes(d.fase)
  ? (d.epoca!==epoca?'interrompida':defeitos.get(d.id)===d.revisao?'falhou':d.fase):d.fase;
 const vista=d=>({id:d.id,nome:d.nome,bytes:Buffer.byteLength(d.texto),sha:d.sha,revisao:d.revisao,
  fase:fase(d),indexada:d.indice?.revisao??null,trechos:d.indice?.partes.length??0});
 const naoEncontrado=()=>recusa(404,'TXT não encontrado neste corpus.');
 const pega=(s,id)=>s.docs.find(d=>d.id===id)??naoEncontrado();
 const ler=fn=>acessar(cofre,false,s=>fn(s));
 const mudar=(fn,criar=false)=>{
  if(somenteLeitura)recusa(403,'Esta janela é somente leitura.');
  return acessar(cofre,criar,(s,grava)=>fn(s,()=>{if(!grava)throw Error('Sem slot.');grava();}));
 };
 const escolhe=d=>d.epoca===epoca&&fase(d)==='na_fila';
 function agenda(){
  if(ocupado||somenteLeitura)return;
  ocupado=true;agendar(etapa);
 }
 function etapa(){
  let p;
  try{
   mudar((s,grava)=>{
    const d=s.docs.find(escolhe);if(!d)return;
    p={id:d.id,revisao:d.revisao};d.fase='processando';grava();
   });
   if(p){agendar(()=>conclui(p));return;}
  }catch{if(p){defeitos.set(p.id,p.revisao);ocupado=false;agenda();return;}}
  ocupado=false;
 }
 function conclui(p){
  try{
   mudar((s,grava)=>{
    const d=pega(s,p.id);
    if(d.epoca!==epoca||d.revisao!==p.revisao||d.fase!=='processando')return;
    d.indice={revisao:p.revisao,partes:particoes(d.texto)};d.fase='pronta';grava();
   });
  }catch{defeitos.set(p.id,p.revisao);}
  finally{ocupado=false;agenda();}
 }
 return {
  listar:()=>ler(s=>({documentos:s.docs.filter(d=>d.fase!=='retirada').map(vista),
   retirados:s.docs.filter(d=>d.fase==='retirada').map(({id,nome,revisao})=>({id,nome,revisao})),somenteLeitura})),
  ingerir(c){
   const txt=textoDoPedido(c), h=sha(txt);
   const r=mudar((s,grava)=>{
    const anterior=s.docs.find(d=>d.opId===c.opId);
    if(anterior){if(anterior.nome!==c.nome||anterior.sha!==h)recusa(409,'Este pedido já foi usado com outro TXT.');return vista(anterior);}
    if(s.docs.length>=MAX_DOCS)recusa(409,'Limite de 24 TXT neste corpus.');
    const d={id:randomUUID(),opId:c.opId,nome:c.nome,texto:txt,sha:h,revisao:1,fase:'na_fila',epoca,indice:null};
    s.docs.push(d);grava();return vista(d);
   },true);
   if(r.fase==='na_fila')agenda();return r;
  },
  reindexar(c){
   if(!objeto(c,['id','revisao'])||!uuid(c.id)||!revisao(c.revisao))return invalido();
   const r=mudar((s,grava)=>{
    const d=pega(s,c.id);
    if(d.fase==='retirada')return naoEncontrado();
    if(d.revisao!==c.revisao||['na_fila','processando'].includes(fase(d))||!revisao(d.revisao+1))
     recusa(409,'A geração mudou ou já está na fila.');
    d.revisao++;d.fase='na_fila';d.epoca=epoca;grava();defeitos.delete(d.id);return vista(d);
   });
   agenda();return r;
  },
  retirar(c){
   if(!objeto(c,['id','revisao'])||!uuid(c.id)||!revisao(c.revisao))return invalido();
   return mudar((s,grava)=>{
    const d=pega(s,c.id);
    if(d.fase==='retirada')return naoEncontrado();
    if(d.revisao!==c.revisao||['na_fila','processando'].includes(fase(d))||!revisao(d.revisao+1))
     return recusa(409,'A geração mudou ou já está na fila.');
    d.revisao++;d.fase='retirada';d.indice=null;grava();defeitos.delete(d.id);
    return {id:d.id,nome:d.nome,revisao:d.revisao};
   });
  },
  restaurar(c){
   if(!objeto(c,['id','revisao'])||!uuid(c.id)||!revisao(c.revisao))return invalido();
   const r=mudar((s,grava)=>{
    const d=pega(s,c.id);
    if(d.fase!=='retirada'||d.revisao!==c.revisao||!revisao(d.revisao+1))
     return recusa(409,'A revisão do TXT retirado mudou.');
    d.revisao++;d.fase='na_fila';d.epoca=epoca;grava();return vista(d);
   });
   agenda();return r;
  },
  trechos(id,rev,inicio){
   if(!uuid(id)||!revisao(rev)||!Number.isSafeInteger(inicio)||inicio<0)return invalido();
   return ler(s=>{
    const d=pega(s,id), a=d.indice;
    if(d.fase==='retirada')return naoEncontrado();
    if(!a||a.revisao!==rev)recusa(409,'Abra os trechos da geração publicada do TXT.');
    return {id,revisao:rev,itens:a.partes.slice(inicio,inicio+PAGINA).map(([de,ate],i)=>({
     id:d.id+':'+rev+':'+(inicio+i+1),indice:inicio+i+1,texto:d.texto.slice(de,ate)
    })),proximo:inicio+PAGINA<a.partes.length?inicio+PAGINA:null};
   });
  },
 };
}

const param=(q,nomes)=>{
 const ks=[...q.keys()];
 if(new Set(ks).size!==ks.length||ks.some(k=>k!=='kt'&&!nomes.includes(k)))return invalido();
 return q;
};
const entero=(x,min)=>typeof x==='string'&&/^(?:0|[1-9]\d*)$/.test(x)&&Number.isSafeInteger(Number(x))&&Number(x)>=min?Number(x):invalido();
export function registrarCorpusTxt(r,c){
 const p='/api/k/corpus/';
 r.leitura(p+'listar',q=>{param(q,[]);return c.listar();});
 r.leitura(p+'trechos',q=>{
  param(q,['id','revisao','inicio']);
  return c.trechos(q.get('id'),entero(q.get('revisao'),1),q.has('inicio')?entero(q.get('inicio'),0):0);
 });
 const escrita=fn=>(corpo,{req})=>{
  if(new URL(req.url,'http://local').search)return invalido();
  return fn(corpo);
 };
 r.escrita(p+'ingerir',escrita(c.ingerir),{limiteCorpo:96*1024});
 r.escrita(p+'reindexar',escrita(c.reindexar),{limiteCorpo:1024});
 r.escrita(p+'retirar',escrita(c.retirar),{limiteCorpo:1024});
 r.escrita(p+'restaurar',escrita(c.restaurar),{limiteCorpo:1024});
}
