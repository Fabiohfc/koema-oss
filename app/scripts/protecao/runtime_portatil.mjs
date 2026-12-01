// Recurso local preparado pelo responsável pelo build. Nenhum download/execução aqui.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SHA = /^[a-f0-9]{64}$/;
const PLATAFORMAS = new Set(['linux','win32','darwin']);
const MANIFESTO = 'manifesto.json';
const TETO = 64 * 1024;
const checksum = b => crypto.createHash('sha256').update(b).digest('hex');
async function checksumArquivo(p) {
 const h=crypto.createHash('sha256');
 for await (const b of fs.createReadStream(p,{highWaterMark:1024*1024})) h.update(b);
 return h.digest('hex');
}
const relativo = p => typeof p==='string' && p.length<=240 && /^[a-zA-Z0-9._/-]+$/.test(p) && p.split('/').every(x=>x && x!=='.' && x!=='..');

export function opcoesRuntime(args) {
 const a=['--runtime-portatil=','--sha-runtime-portatil='].map(k=>args.filter(x=>x.startsWith(k)).map(x=>x.slice(k.length)));
 if(a.every(x=>!x.length)) return null;
 const [[plataforma],[sha]]=a;
 if(a.some(x=>x.length!==1) || !PLATAFORMAS.has(plataforma) || !SHA.test(sha||'')) throw Error('O pacote local exige plataforma e SHA aprovado do manifesto.');
 return {plataforma,sha};
}

export async function copiarRuntimeAprovado({origem,destino,plataforma,sha}) {
 if(!PLATAFORMAS.has(plataforma)||typeof sha!=='string'||!SHA.test(sha))throw Error('Identidade de build do pacote local inválida.');
 const base=fs.realpathSync(origem);
 const arquivo=path.join(base,MANIFESTO);
 const st=fs.lstatSync(arquivo);
 if(!st.isFile() || st.size>TETO) throw Error('Manifesto local não é arquivo regular ou excede o teto.');
 const bytes=fs.readFileSync(arquivo);
 if(bytes.length>TETO||checksum(bytes)!==sha) throw Error('SHA do manifesto do pacote local não coincide com o SHA aprovado.');
 const m=JSON.parse(bytes.toString('utf8'));
 if(m.aprovado!==true||m.driver!=='llama-server'||m.plataforma!==plataforma||!Array.isArray(m.arquivos)||m.arquivos.length<2||m.arquivos.length>80) throw Error('Manifesto do runtime local inválido para o build.');
 if(m.arquivos.filter(x=>x?.tipo==='runtime').length!==1||m.arquivos.filter(x=>x?.tipo==='modelo').length!==1) throw Error('O pacote deve ter exatamente um executável e um modelo.');
 const nomes=new Set(), arquivos=[];
 for(const item of m.arquivos) {
  const {tipo,arquivo:rel,sha256}=item||{};
  if(!['runtime','modelo','dependencia'].includes(tipo)||!relativo(rel)||rel.toLowerCase()===MANIFESTO||nomes.has(rel.toLowerCase())||!SHA.test(sha256||'')) throw Error('Entrada de recurso local inválida ou duplicada.');
  if(tipo==='runtime'&&plataforma==='win32'&&!rel.toLowerCase().endsWith('.exe')) throw Error('Executável Windows precisa ter extensão .exe.');
  nomes.add(rel.toLowerCase());
  const arquivoReal=fs.realpathSync(path.join(base,...rel.split('/')));
  if(!arquivoReal.startsWith(base+path.sep)||!fs.statSync(arquivoReal).isFile()||(await checksumArquivo(arquivoReal))!==sha256) throw Error('Bytes de recurso do runtime local ausentes ou divergentes.');
  arquivos.push({tipo,rel,sha256,arquivoReal});
 }
 // O destino é um novo filho da saída protegida. A cópia não inclui irmãos,
 // arquivos de estado, cache ou quaisquer bytes sem SHA no manifesto.
 fs.mkdirSync(destino,{mode:0o700});
 for(const f of arquivos) {
  const saida=path.join(destino,...f.rel.split('/'));
  fs.mkdirSync(path.dirname(saida),{recursive:true,mode:0o700});
  fs.copyFileSync(f.arquivoReal,saida,fs.constants.COPYFILE_EXCL);
  if(await checksumArquivo(saida)!==f.sha256) throw Error('Cópia do pacote local divergiu durante o build.');
  if(f.tipo==='runtime'&&plataforma!=='win32')fs.chmodSync(saida,0o755);
 }
 fs.writeFileSync(path.join(destino,MANIFESTO),bytes,{flag:'wx',mode:0o600});
 return sha;
}
