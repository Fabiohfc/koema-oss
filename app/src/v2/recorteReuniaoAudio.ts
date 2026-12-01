export interface FaixaAudio { inicio:number; fim:number }
export function faixaDoAudio(de:string, ate:string, duracao:number):FaixaAudio|null {
 const tempo=/^\d+(?:\.\d{1,3})?$/;
 if(!tempo.test(de)||!tempo.test(ate)||!Number.isFinite(duracao)||duracao<=0)return null;
 const inicio=Number(de),fim=Number(ate);
 return inicio>=0&&inicio<fim&&fim<=duracao?{inicio,fim}:null;
}
export function fimDoTrecho(faixa:FaixaAudio|null, atual:number):boolean {
 return faixa!==null&&Number.isFinite(atual)&&atual>=faixa.fim;
}
