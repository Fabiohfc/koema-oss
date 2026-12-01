import { recusa } from './onda2/comum.mjs';
const TETO_SRT=2*1024*1024, FALAS_MAX=4000, DIA=86400000;
const semTempos=()=>recusa(409,'Sem tempos suficientes para exportar esta transcrição em SRT.');
function ms(n){
 if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>=86400)return semTempos();
 return Math.round(n*1000);
}
const fmt=(n)=>{
 const p=(x,min)=>String(x).padStart(min,'0');
 return p(Math.floor(n/3600000),2)+':'+p(Math.floor(n/60000)%60,2)+':'+p(Math.floor(n/1000)%60,2)+','+p(n%1000,3);
};
export function formatarSrt(d){
 if(!d||typeof d!=='object'||Array.isArray(d))return semTempos();
 const fim=ms(d.duracao_s);
 if(fim<=0||fim>=DIA||!Array.isArray(d.falas)||!d.falas.length)return semTempos();
 if(d.falas.length>FALAS_MAX)recusa(413,'A transcrição tem falas demais para este exportador.');
 let anterior=-1,bytes=0;
 const esc=Object.freeze({'&':'&amp;','<':'&lt;','>':'&gt;'});
 const f=d.falas.map(x=>{
  const a=ms(x?.t);
  if(a<=anterior||a>=fim||typeof x.txt!=='string')return semTempos();
  const txt=x.txt.replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').replace(/\s+/g,' ').trim().replace(/[&<>]/g,c=>esc[c]);
  if(!txt)return semTempos();
  bytes+=Buffer.byteLength(txt)+48;
  if(bytes>TETO_SRT)recusa(413,'A legenda é grande demais para este exportador.');
  anterior=a; return {a,txt};
 });
 return f.map((x,i)=>[i+1,fmt(x.a)+' --> '+fmt(f[i+1]?.a??fim),x.txt].join('\n')).join('\n\n')+'\n';
}
