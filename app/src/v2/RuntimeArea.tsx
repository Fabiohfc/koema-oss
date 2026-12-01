import { useEffect, useState } from 'react';
import { pega, manda, erroLegivel } from './api';
import { mostraBotaoMotor } from './runtimeVisivel';
import { PastaAssinatura } from './PastaAssinatura';
type Estado = { apta: boolean; iniciando: boolean; motivo: string; incluido?: boolean };
/** Só aparece no portátil: o servidor do dono não registra esta rota. */
export function RuntimeArea() {
 const [estado,setEstado]=useState<Estado|null>(null),[ocupado,setOcupado]=useState(false);
 useEffect(()=>{let viva=true;void pega<Estado>('h/area/runtime').then(e=>{if(viva)setEstado(e);},()=>{});return()=>{viva=false;};},[]);
 if(!estado)return null;
 if(!mostraBotaoMotor(estado))return <PastaAssinatura />; // D917: esta versão não traz motor local; a pasta vai pela assinatura, com cartão
 const configurar=async()=>{setOcupado(true);try{setEstado(await manda<Estado>('h/area/runtime/iniciar',{}));}catch(e){setEstado({...estado,apta:false,motivo:erroLegivel(e)});}finally{setOcupado(false);}};
 return <section aria-label="Motor privado da área" className="my-2 px-2 text-k-sm">
  <p className="font-medium">Motor privado da área · {estado.apta?'verificado':'indisponível'}</p>
  <p role="status" className="k-meta">{estado.motivo}</p>
  <button disabled={ocupado||estado.iniciando} onClick={()=>void configurar()} className="text-koema-accent underline">{ocupado?'Verificando…':'Configurar motor local instalado'}</button>
 </section>;
}
