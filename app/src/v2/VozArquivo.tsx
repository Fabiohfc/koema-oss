import { useEffect, useRef, useState } from 'react';
import { FileAudio } from 'lucide-react';
import { erroLegivel, manda } from './api';
import { criarRevisaoAudio } from './vozArquivoRevisao.mjs';

export interface EstadoVozArquivo {
 transcrever: { disponivel: boolean };
 limites: { audio_bytes: number; formatos: string[] };
}
const lerArquivo=(arquivo:Blob)=>new Promise<string>((ok,falha)=>{
 const leitor=new FileReader();
 leitor.onload=()=>ok(String(leitor.result).split(',')[1]||'');
 leitor.onerror=()=>falha(Error('Não consegui ler este áudio.'));
 leitor.readAsDataURL(arquivo);
});
export default function VozArquivo({voz,inserir}:{
 voz:EstadoVozArquivo|null|undefined;
 inserir:(t:string)=>void;
}) {
 const input=useRef<HTMLInputElement>(null), botao=useRef<HTMLButtonElement>(null);
 const [revisao]=useState(()=>criarRevisaoAudio({ler:lerArquivo,transcrever:(p:unknown)=>manda<{texto:string;duracao_s?:number}>('voz/transcrever',p)}));
 const [espera,setEspera]=useState(false),[erro,setErro]=useState(''),[previa,setPrevia]=useState<{texto:string;duracao:number|null}|null>(null);
 useEffect(()=>()=>revisao.cancelar(),[revisao]);
 const disponivel=voz?.transcrever.disponivel===true;
 async function escolhe(arquivo:File|undefined){
  if(!arquivo||!disponivel||!voz)return;
  setPrevia(null);setErro('');setEspera(true);
  try{
   const r=await revisao.preparar(arquivo,voz.limites);
   if(r){setPrevia(r);setEspera(false);}
  }catch(e){setErro(erroLegivel(e));setEspera(false);}
 }
 const limpar=()=>{revisao.cancelar();setPrevia(null);setErro('');setEspera(false);};
 return <div className="relative shrink-0" data-voz-arquivo>
  <input data-arquivo-voz ref={input} type="file" hidden accept=".wav,.ogg,.webm,.mp3,.m4a,audio/*"
    onChange={e=>{const arq=e.currentTarget.files?.[0];e.currentTarget.value='';void escolhe(arq);}} />
  <button ref={botao} type="button" className="k-icone" aria-label="Transcrever arquivo de áudio"
    aria-expanded={espera||!!previa||!!erro} title={disponivel?'Transcrever arquivo de áudio neste computador':'Transcritor local indisponível'}
    disabled={!disponivel||espera} onClick={()=>input.current?.click()}><FileAudio size={16} aria-hidden="true" /></button>
  {(espera||previa||erro) && <section aria-label="Revisar áudio local"
    className="k-shell absolute z-20 bottom-full left-0 mb-2 w-[min(310px,calc(100vw-88px))] p-3 space-y-2 text-k-sm">
    {espera && <p role="status">Transcrevendo neste computador…</p>}
    {erro && <p role="alert" className="text-koema-danger">{erro}</p>}
    {previa && <>
     <p className="k-label">Transcrição local</p>
     {previa.duracao!=null && <p className="k-meta">Duração {previa.duracao.toLocaleString('pt-BR',{maximumFractionDigits:1})} s</p>}
     <textarea aria-label="Transcrição editável" value={previa.texto} rows={3} className="w-full bg-koema-side p-2" onChange={e=>setPrevia({...previa,texto:e.target.value})} />
    </>}
    <div className="flex flex-wrap gap-1.5">
     {previa && <button type="button" className="k-btn k-btn-sm k-btn-primary" disabled={!previa.texto.trim()}
       onClick={()=>{inserir(previa.texto);limpar();}}>Inserir no rascunho</button>}
     <button type="button" className="k-btn k-btn-sm" onClick={()=>{limpar();botao.current?.focus();}}>Descartar</button>
    </div>
   </section>}
 </div>;
}
