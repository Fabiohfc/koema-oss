import {lookup} from 'node:dns/promises';
import {request} from 'node:https';
import {BlockList, isIP} from 'node:net';

const MAX = 512 * 1024;
const falha=(status,codigo)=>Object.assign(new Error(codigo),{status,codigo});
const bloqueadas = new BlockList();
for (const [ip,n] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])
  bloqueadas.addSubnet(ip,n,'ipv4');
for(const [ip,n] of [['2001:db8::',32],['2001::',32],['2002::',16]]) bloqueadas.addSubnet(ip,n,'ipv6');
const publicaV6=new BlockList(); publicaV6.addSubnet('2000::',3,'ipv6');
const publico=(address,family)=>family===4?!bloqueadas.check(address,'ipv4'):family===6&&publicaV6.check(address,'ipv6')&&!bloqueadas.check(address,'ipv6');
const texto=(s,max=100)=>String(s??'').replace(/\s+/g,' ').trim().slice(0,max);
const termos=(s)=>[...new Set(String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[])];

export function urlDePagina(s) {
 let u;
 try {u=typeof s==='string'&&s.length<=512?new URL(s):null;}catch{}
 const h=(u?.hostname??'').replace(/\.+$/,'');
 if(!u||u.protocol!=='https:'||u.port||u.username||u.password||!h.includes('.')||h.endsWith('.local')||h.endsWith('.localhost')||isIP(h)||h.startsWith('['))
  throw falha(400,'origem_url_invalida');
 if ([...u.searchParams.keys()].some(k=>/(?:^(?:key|code)$|token|secret|pass|credential|auth|signature)/i.test(k))) throw falha(400,'origem_url_invalida');
 u.hash='';
 return u;
}

/** Resolução validada e fixada nesta conexão. Nenhuma credencial ou redirecionamento. */
export async function lerPaginaPublica(u) {
 const abort=AbortSignal.timeout(6500);
 const enderecos=await Promise.race([lookup(u.hostname,{all:true,verbatim:true}),new Promise((_,rej)=>abort.addEventListener('abort',()=>rej(abort.reason),{once:true}))]);
 if(!enderecos.length||enderecos.some(({address,family})=>!publico(address,family))) throw falha(400,'origem_url_invalida');
 const {address,family}=enderecos[0];
 return await new Promise((resolve,reject)=>{
  const req=request(u,{
   method:'GET',signal:abort,agent:false,headers:{accept:'text/html,text/plain,text/markdown','accept-encoding':'identity','user-agent':'Koema-Busca-Origem'},
   lookup:(_host,o,cb)=>o.all?cb(null,[{address,family}]):cb(null,address,family),
  },res=>{
   const tipo=String(res.headers['content-type']??'').split(';')[0].toLowerCase();
   if(res.statusCode!==200||!['text/html','text/plain','text/markdown'].includes(tipo)||
      res.headers['content-encoding']&&!/^identity$/i.test(res.headers['content-encoding'])||
      Number(res.headers['content-length'])>MAX) {
    res.destroy(); reject(falha(502,'origem_indisponivel'));return;
   }
   let len=0; const chunks=[];
   res.on('error',reject);
   res.on('data',x=>{len+=x.length;if(len>MAX)req.destroy(falha(502,'origem_indisponivel'));else chunks.push(x);});
   res.on('end',()=>resolve({tipo,texto:Buffer.concat(chunks).toString('utf-8')}));
  });
  req.on('error',reject);req.end();
 });
}

const ent=Object.freeze({amp:'&',lt:'<',gt:'>',apos:"'",quot:'"',nbsp:' '});
function entidades(s) {
 return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|lt|gt|apos|quot|nbsp);/gi,(m,x)=>{
  if(x[0]!=='#')return ent[x.toLowerCase()]??m;
  const n=x[1].toLowerCase()==='x'?parseInt(x.slice(2),16):Number(x.slice(1));
  return n>31&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):' ';
 });
}
const textoVisivel=(s,max=900)=>texto(entidades(s.replace(/<[^<>]{0,512}>/g,' ')),max);
const CTRL=/[\u0000-\u0020\u007f-\u009f\\]/;
const CONTROLE_ESCAPADO=/%(?:0[0-9a-f]|1[0-9a-f]|7f)/i;
function hrefCitado(attrs) {
 const attr=/\s+([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/gy;
 let encontrado=false, href=null;
 while(attr.lastIndex<attrs.length&&!/^\s*$/.test(attrs.slice(attr.lastIndex))) {
  const m=attr.exec(attrs);
  if(!m)return null;
  const nome=m[1].toLowerCase(), valor=m[2]??m[3]??m[4]??'';
  if(nome==='hidden'||(nome==='aria-hidden'&&valor.trim().toLowerCase()==='true')||
     (nome==='style'&&/\b(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(valor)))return null;
  if(nome==='href'){
   if(encontrado)return null;
   encontrado=true;href=m[2]??m[3]??null;
  }
 }
 return href;
}
function destinoDaOrigem(raw,u) {
 if(typeof raw!=='string'||!raw||raw.length>512||CTRL.test(raw))return null;
 const href=entidades(raw);
 if(CTRL.test(href)||CONTROLE_ESCAPADO.test(href)||href.startsWith('//')||
    (/^[a-z][a-z0-9+.-]*:/i.test(href)&&!/^https:\/\//i.test(href)))return null;
 try {
  const alvo=new URL(href,u), frag=alvo.hash;
  if(alvo.origin!==u.origin||alvo.search||alvo.href.length>512||frag.length>161)return null;
  const limpo=urlDePagina(alvo.href);
  limpo.hash=frag;
  return limpo.href;
 }catch{return null;}
}
// Extrair só dos resultados escolhidos. As âncoras não alteram a busca nem o transporte.
function linksDoTrecho(bloco,origem) {
 const u=new URL(origem), html=bloco.slice(0,65536), links=[], vistos=new Set();
 const tags=/<(\/?)a(?=[\s>])(\s[^<>]{0,512})?>/gi;
 let aberto=null,n=0;
 for(const m of html.matchAll(tags)){
  if(++n>96||links.length===4)break;
  if(!m[1]){
   aberto={inicio:m.index+m[0].length,href:aberto?null:hrefCitado(m[2]??'')};
  }else if(aberto){
   const {inicio,href}=aberto;aberto=null;
   if(href===null||textoVisivel(html.slice(0,m.index),901).length>900)continue;
   const rotulo=textoVisivel(html.slice(inicio,m.index),121);
   if(!rotulo||rotulo.length>120)continue;
   const url=destinoDaOrigem(href,u);
   if(url&&!vistos.has(url)){vistos.add(url);links.push({rotulo,url});}
  }
 }
 return links;
}
function pagina({tipo,texto:raw},u) {
 if(typeof raw!=='string'||Buffer.byteLength(raw)>MAX)throw falha(502,'origem_indisponivel');
 if(tipo!=='text/html') return raw.split(/\n{2,}/).map((s,i)=>({trecho:texto(s,900),origem:{tipo:'pagina',titulo:u.hostname,rotulo:'Trecho '+(i+1),url:u.href}}));
 const partes=[], titulo=entidades(texto(/<title(?:\s[^<>]{0,512})?>([^<]{0,250})<\/title\s*>/i.exec(raw)?.[1],200))||u.hostname;
 // Blocos de conteúdo em uma passagem. O fim de um bloco incompleto é
 // também o início do próximo. Atributos e texto retornado são limitados.
 const limpo=raw.replace(/<!--[\s\S]*?(?:-->|$)/g,'').replace(/<(script|style|noscript|head|template)(?:\s[^<>]{0,512})?>[\s\S]*?(?:<\/\1\s*>|$)/gi,'');
 const textoDo=textoVisivel;
 let rotulo=titulo, url=u.href, bloco=null;
 function fechar(ate) {
  if(!bloco)return;
  const {tag,attrs,inicio}=bloco, html=limpo.slice(inicio,ate), trecho=textoDo(html);
  bloco=null;
  if(/^h/i.test(tag)){
   rotulo=texto(trecho,200)||titulo;
   const id=/\bid\s*=\s*(?:"([^"]{1,160})"|'([^']{1,160})'|([A-Za-z0-9_.:-]{1,80}))/i.exec(attrs);
   const link=new URL(u.href);if(id)link.hash=encodeURIComponent(entidades(id[1]??id[2]??id[3]));
   url=link.href;
  }else if(trecho)partes.push({trecho,html,origem:{tipo:'pagina',titulo,rotulo,url}});
 }
 const tags=/<(\/?)(h[1-6]|p|li|blockquote|pre)(\s[^<>]{0,512})?>/gi;
 for(const m of limpo.matchAll(tags)){
  const [,fim,tag,attrs='']=m;
  if(!fim){fechar(m.index);bloco={tag:tag.toLowerCase(),attrs,inicio:m.index+m[0].length};}
  else if(bloco?.tag===tag.toLowerCase())fechar(m.index);
 }
 fechar(limpo.length);
 if(!partes.length&&textoDo(limpo))partes.push({trecho:textoDo(limpo),html:limpo,origem:{tipo:'pagina',titulo,rotulo,url}});
 return partes;
}

export async function buscarOrigem(pedido, {carregar=lerPaginaPublica,lerDocumento}) {
 const Q=pedido?.consulta, f=pedido?.fonte, palavras=termos(Q);
 if(typeof Q!=='string'||Q.trim().length>160||palavras.length<1||palavras.length>16||!f||Array.isArray(f))throw falha(400,'entrada_invalida');
 let partes;
 if(f.tipo==='documento') {
  const d=lerDocumento(f);
  partes=d.blocos.flatMap((b,i)=>String(b.texto??'').split(/\n{2,}/).map(t=>({trecho:texto(t,900),origem:{tipo:'documento',id:d.docId,rev:d.rev,bloco:i+1,titulo:d.titulo,rotulo:'Bloco '+(i+1)}})));
 }else if(f.tipo==='pagina') {
  const url=urlDePagina(f.url);
  try{partes=pagina(await carregar(url),url);}catch(e){
   if(e?.codigo==='origem_url_invalida')throw e;
   throw falha(502,'origem_indisponivel');
  }
 }else throw falha(400,'entrada_invalida');
 const resultados=partes.flatMap(p=>{
  const tem=new Set(termos(p.trecho));
  return palavras.every(a=>tem.has(a))?[p]:[];
 }).slice(0,5).map(({html,...p})=>{
  const links=html?linksDoTrecho(html,p.origem.url):[];
  return links.length?{...p,links}:p;
 });
 return {resultados};
}
