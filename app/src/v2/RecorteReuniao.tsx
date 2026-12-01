import {useEffect,useRef,useState} from 'react';
import type {ComponentPropsWithRef,ReactNode} from 'react';
import {faixaDoAudio,fimDoTrecho} from './recorteReuniaoAudio';
import type {FaixaAudio} from './recorteReuniaoAudio';

type AudioControlado=Pick<ComponentPropsWithRef<'audio'>,
 'ref'|'onLoadedMetadata'|'onDurationChange'|'onTimeUpdate'|'onEnded'|'onSeeking'|'onPause'|'onError'>;
export default function RecorteReuniao({renderAudio}:{renderAudio:(props:AudioControlado)=>ReactNode}) {
 const audio=useRef<HTMLAudioElement>(null), ativa=useRef<FaixaAudio|null>(null);
 const [de,setDe]=useState(''),[ate,setAte]=useState(''),[duracao,setDuracao]=useState(0);
 const [tocando,setTocando]=useState(false),[aviso,setAviso]=useState(''),[erro,setErro]=useState('');
 const faixa=faixaDoAudio(de,ate,duracao);
 useEffect(()=>{
  const player=audio.current;
  return ()=>{ativa.current=null;player?.pause();};
 },[]);
 function termina(nota:string){
  ativa.current=null; audio.current?.pause(); setTocando(false);setAviso(nota);
 }
 function atualiza(){
  const a=audio.current, p=ativa.current;
  if(!a||!p)return;
  if(fimDoTrecho(p,a.currentTime)){
   termina('Trecho concluído.');
   a.currentTime=p.fim;
  }
 }
 async function reproduz(){
  const a=audio.current;
  if(!a||!faixa||ativa.current)return;
  ativa.current=faixa;setTocando(true);setErro('');setAviso('Reproduzindo o trecho local…');
  try{
   a.currentTime=faixa.inicio;
   await a.play();
  }catch{
   if(ativa.current===faixa){termina('');setErro('Não consegui reproduzir o trecho.');}
  }
 }
 return <div className="space-y-2" data-recorte-reuniao>
  {renderAudio({
   ref:audio,
   onLoadedMetadata:e=>{const t=e.currentTarget.duration;setDuracao(Number.isFinite(t)?t:0);setErro('');},
   onDurationChange:e=>{const t=e.currentTarget.duration;setDuracao(Number.isFinite(t)?t:0);},
   onTimeUpdate:atualiza, onEnded:atualiza,
   onSeeking:e=>{const f=ativa.current;if(f&&e.currentTarget.currentTime<f.inicio)termina('Posição alterada. Trecho interrompido.');},
   onPause:()=>{if(ativa.current)termina('Trecho pausado.');},
   onError:()=>{termina('');setDuracao(0);setErro('Não consegui ler o áudio local.');},
  })}
  <fieldset className="border-t border-koema-line/15 pt-2 space-y-2">
   <legend className="k-label">Ouvir um trecho</legend>
   {duracao>0?<p className="k-meta">Gravação local · {duracao.toLocaleString('pt-BR',{maximumFractionDigits:3})} s</p>:
    <p className="k-meta">Aguardando duração da gravação.</p>}
   <div className="flex flex-wrap items-end gap-2">
    <label className="text-k-xs">Início (s)<input type="number" min={0} max={duracao||undefined} step="0.001" value={de}
      className="block w-24 p-1 k-card" disabled={!duracao||tocando} onChange={e=>setDe(e.target.value)} /></label>
    <label className="text-k-xs">Fim (s)<input type="number" min={0} max={duracao||undefined} step="0.001" value={ate}
      className="block w-24 p-1 k-card" disabled={!duracao||tocando} onChange={e=>setAte(e.target.value)} /></label>
    <button type="button" className="k-btn k-btn-sm" disabled={!faixa||tocando} onClick={()=>void reproduz()}>Reproduzir trecho</button>
    {tocando&&<button type="button" className="k-btn k-btn-sm" onClick={()=>termina('Trecho interrompido.')}>Parar trecho</button>}
   </div>
   {de!==''&&ate!==''&&!faixa&&duracao>0&&<p className="k-meta">Escolha início anterior ao fim e dentro da duração.</p>}
  </fieldset>
  {aviso&&<p className="k-meta" role="status">{aviso}</p>}
  {erro&&<p className="k-meta text-koema-danger" role="alert">{erro}</p>}
 </div>;
}
