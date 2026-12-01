type EntradaArquivo = Pick<File,'type'|'size'|'name'>;
type Limites = { audio_bytes:number; formatos:string[] };
type Pedido = { audio_base64:string; mime:string; origem:'arquivo'; onde:'local' };
type Resposta = { texto:string; duracao_s?:number|null };
export function criaMimeAudio(arquivo:EntradaArquivo):string;
export function anexaTranscricao(rascunho:string,texto:string):string;
export function criarRevisaoAudio(deps:{
 ler:(arquivo:File)=>Promise<string>;
 transcrever:(pedido:Pedido)=>Promise<Resposta>;
}):{
 cancelar:()=>void;
 preparar:(arquivo:File,limites:Limites)=>Promise<{texto:string;duracao:number|null}|null>;
};
