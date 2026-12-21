// A forma compacta existe somente no pedido do motor-base local. Log, histórico e releitura não mudam.
import { mascara } from './contexto/contexto.mjs';

const CAMPOS = ['terminal','rotulo','lancador','pasta','espera_tecla','tela'], OPCIONAIS = ['situacao','aviso','anotar']; // situacao/aviso: terminal_ler 1.1.21; sistema (objeto): 1.1.45
const MIN_BYTES = 950;
function reduzir(content, seq) {
  if (typeof content !== 'string' || content.length > 3500 || Buffer.byteLength(content)<MIN_BYTES) return content;
  let d;
  try { d=JSON.parse(content); } catch { return content; }
  if(!d || Array.isArray(d) || !Object.keys(d).every(k=>CAMPOS.includes(k)||OPCIONAIS.includes(k)&&typeof d[k]==='string'||k==='sistema'&&d[k]&&typeof d[k]==='object') ||
    !CAMPOS.every(k=>Object.hasOwn(d,k)&&typeof d[k]===(k==='espera_tecla'?'boolean':'string')) ||
    JSON.stringify(d)!==content || d.tela.includes('\r')) return content;
  const linhas=d.tela.split('\n'), colapsadas=[], grupos=[];
  for(let i=0;i<linhas.length;){
    const l=linhas[i];
    let j=i+1;
    if(/^(?:DEBUG|INFO) \S/.test(l)) while(j<linhas.length&&linhas[j]===l) j++;
    colapsadas.push(l);
    if(j-i>=4) grupos.push({inicio_original:i+1,ocorrencias:j-i});
    else for(let k=i+1;k<j;k++) colapsadas.push(l);
    i=j;
  }
  if(!grupos.length)return content;
  const novo=JSON.stringify({...d,tela:colapsadas.join('\n'),compactacao_da_visao:{
    tipo:'linhas_consecutivas_identicas',seq_original:seq,grupos,
  }});
  return Buffer.byteLength(novo)*5<=Buffer.byteLength(content)*4?novo:content;
}

export function pedidoTerminalLocal(pedido,{local,eventos}={}){
  const t=pedido?.turnoAtivo;
  if(local!==true||!t||typeof t.id!=='string'||!Number.isSafeInteger(t.turno)||t.turno<1||
     !Array.isArray(pedido.mensagens)||!Array.isArray(eventos)||eventos[0]?.session_id!==t.id) return pedido;
  const ini=new Map(), fim=new Map();
  const anota=(m,id,e)=>m.set(id,m.has(id)?null:e);
  for(const e of eventos){
    if(e.session_id!==t.id||e.turn!==t.turno||e.origin!=='servidor')continue;
    const id=e.payload?.call_id;
    if(typeof id!=='string'||!id)continue;
    if(e.type==='tool.start') anota(ini,id,e);
    if(e.type==='tool.end') anota(fim,id,e);
  }
  const quantidade=new Map();
  for(const m of pedido.mensagens) if(m?.role==='tool')quantidade.set(m.tool_call_id,(quantidade.get(m.tool_call_id)||0)+1);
  let alterou=false;
  const mensagens=pedido.mensagens.map(m=>{
    if(m?.role!=='tool'||quantidade.get(m.tool_call_id)!==1)return m;
    const a=ini.get(m.tool_call_id), e=fim.get(m.tool_call_id);
    if(a?.payload.name!=='terminal_ler'||e?.payload.ok!==true||e.payload.negado||
       !Number.isSafeInteger(e.seq)||!Number.isSafeInteger(a.seq)||a.seq<1||e.seq<=a.seq||
       typeof e.payload.saida!=='string'||mascara(e.payload.saida)!==m.content)return m;
    const content=reduzir(m.content,e.seq);
    if(content===m.content)return m;
    alterou=true;return {...m,content};
  });
  return alterou?{...pedido,mensagens}:pedido;
}
