const TETO_LOCAL=256*1024;
const extensoes=Object.freeze({wav:'audio/wav',ogg:'audio/ogg',webm:'audio/webm',mp3:'audio/mpeg',m4a:'audio/mp4'});
const aliases=Object.freeze({'audio/x-wav':'audio/wav','audio/wave':'audio/wav','audio/x-m4a':'audio/mp4'});
export function criaMimeAudio(arquivo) {
 const tipo=String(arquivo.type||'').split(';')[0].trim().toLowerCase();
 if (tipo) return Object.hasOwn(aliases,tipo)?aliases[tipo]:tipo;
 const nome=String(arquivo.name||'');
 const ext=nome.split('.').at(-1)?.toLowerCase();
 return Object.hasOwn(extensoes,ext)?extensoes[ext]:'';
}
export function anexaTranscricao(rascunho, texto) {
 const trecho=texto.trim();
 return !trecho ? rascunho : !rascunho ? trecho : rascunho+(rascunho.endsWith('\n')?'':'\n')+trecho;
}
export function criarRevisaoAudio({ler,transcrever}) {
 let versao=0;
 return {
  cancelar(){versao++;},
  async preparar(arquivo, limites){
   const minha=++versao;
   const teto=Number.isSafeInteger(limites?.audio_bytes)?Math.min(TETO_LOCAL,limites.audio_bytes):0;
   if(!Number.isSafeInteger(arquivo?.size)||arquivo.size<=0)throw Error('O arquivo de áudio está vazio.');
   if(arquivo.size>teto)throw Error('O áudio excede o limite local.');
   const mime=criaMimeAudio(arquivo);
   if(!Object.values(extensoes).includes(mime)||!limites?.formatos?.includes(mime))throw Error('Formato de áudio não aceito pelo transcritor local.');
   try{
    const b64=await ler(arquivo);
    if(minha!==versao)return null;
    if(typeof b64!=='string'||!b64)throw Error('Não consegui ler este áudio.');
    const r=await transcrever({audio_base64:b64,mime,origem:'arquivo',onde:'local'});
    if(minha!==versao)return null;
    const texto=typeof r?.texto==='string'?r.texto.trim():'';
    if(!texto)throw Error('O transcritor não devolveu texto.');
    return {texto,duracao:Number.isFinite(r.duracao_s)&&r.duracao_s>=0?r.duracao_s:null};
   }catch(e){if(minha!==versao)return null;throw e;}
  },
 };
}
