// Captura integral de HTML fixo, em processo filho privado e sem socket de depuração.
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { setTimeout as pausa } from 'node:timers/promises';
import { htmlDaRevisao } from './pdf.mjs';
import { mataGrupo } from '../plataforma/processo.mjs';

const PNG = Buffer.from([137,80,78,71,13,10,26,10]);
const FIM = Buffer.from('0000000049454e44ae426082','hex');
const LARGURA = 1000, ALTURA_MAX = 8000, BINARIO_MAX = 16*1024*1024, MENSAGEM_MAX = 24*1024*1024;
const indisponivel = () => Object.assign(new Error('PNG não disponível'), { status:503, codigo:'documentos_indisponiveis' });

async function chromeDaMaquina(env) {
  const nomes = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  const candidatos = env.KOEMA_DESIGN_CHROME ? [env.KOEMA_DESIGN_CHROME] :
    String(env.PATH || '').split(path.delimiter).filter(p => path.isAbsolute(p)).flatMap(p => nomes.map(n => path.join(p,n)));
  for (const p of candidatos) {
    if (!path.isAbsolute(p)) continue;
    try { await fs.access(p, constants.X_OK); return p; } catch {}
  }
  throw indisponivel();
}

async function capturar(chrome, tmp, url, env, signal, ate) {
  if (signal?.aborted || ate <= Date.now()) throw indisponivel();
  const filho = spawn(chrome, ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
    '--disable-extensions','--hide-scrollbars','--disable-background-networking','--disable-sync','--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND','--remote-debugging-pipe',
    '--user-data-dir='+path.join(tmp,'chrome'),'about:blank'],
    { env, stdio:['ignore','ignore','ignore','pipe','pipe'], detached:true });
  const entrada = filho.stdio[3], saida = filho.stdio[4];
  const fechou = new Promise(ok => filho.once('close',ok));
  let pendente, id = 0, falhou = false, pedaços = [], tamanho = 0;
  const parar = () => {
    if (filho.pid && filho.exitCode === null && filho.signalCode === null) {
      mataGrupo(filho.pid,'SIGKILL'); // Windows não tem grupo: process.kill(-pid) falhava calado e o Chrome ficava vivo
    }
  };
  const falha = () => {
    falhou = true;
    pendente?.recusa(indisponivel());
    pendente = undefined;
  };
  filho.once('error',falha); filho.once('exit',falha);
  entrada.on('error',falha); saida.on('error',falha); saida.on('end',falha);
  const abortar = () => { falha(); parar(); };
  const prazo = setTimeout(abortar, Math.max(0, ate-Date.now()));
  signal?.addEventListener('abort', abortar, {once:true});
  saida.on('data', b => {
    try {
      for (let i=0; !falhou && i<b.length;) {
        const z=b.indexOf(0,i), fim=z<0?b.length:z;
        tamanho+=fim-i;
        if (tamanho>MENSAGEM_MAX) { falha(); parar(); return; }
        if (fim>i) pedaços.push(b.subarray(i,fim));
        if (z<0) break;
        const m=JSON.parse(Buffer.concat(pedaços,tamanho).toString('utf8'));
        pedaços=[]; tamanho=0; i=z+1;
        if (pendente && m.id===pendente.id) {
          const p=pendente; pendente=undefined;
          if (m.error) p.recusa(indisponivel()); else p.aceita(m.result);
        }
      }
    } catch { falha(); parar(); }
  });
  const comando = (method, params, sessionId) => new Promise((aceita,recusa) => {
    if (falhou || pendente) return recusa(indisponivel());
    pendente = { id:++id, aceita, recusa };
    entrada.write(JSON.stringify({id,method,params,sessionId})+'\0');
  });
  try {
    const {targetId}=await comando('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await comando('Target.attachToTarget',{targetId,flatten:true});
    const aba=(method,params)=>comando(method,params,sessionId);
    await aba('Emulation.setDeviceMetricsOverride',{width:LARGURA,height:700,deviceScaleFactor:1,mobile:false});
    const destino=await aba('Page.navigate',{url});
    if (destino.errorText || destino.isDownload) throw indisponivel();
    const pronto = 'document.readyState === "complete" && document.fonts.status === "loaded" && document.querySelector("main") !== null ? document.URL : ""';
    let carregou = false;
    for (let i=0; i<60 && !carregou; i++) {
      const r=await aba('Runtime.evaluate',{expression:pronto,returnByValue:true});
      carregou=r.result?.value===url;
      if (!carregou) await pausa(50);
    }
    if (!carregou) throw indisponivel();
    const {cssContentSize:m}=await aba('Page.getLayoutMetrics');
    const altura=Math.ceil(m.height);
    if (m.x!==0 || m.y!==0 || m.width!==LARGURA || !Number.isSafeInteger(altura) || altura<1 || altura>ALTURA_MAX)
      throw indisponivel();
    const r=await aba('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,fromSurface:true,
      clip:{x:0,y:0,width:LARGURA,height:altura,scale:1}});
    if (typeof r.data!=='string' || r.data.length>Math.ceil(BINARIO_MAX/3)*4) throw indisponivel();
    const bytes=Buffer.from(r.data,'base64');
    if (bytes.length<45 || bytes.length>BINARIO_MAX || !bytes.subarray(0,8).equals(PNG) ||
        bytes.toString('ascii',12,16)!=='IHDR' || bytes.readUInt32BE(16)!==LARGURA ||
        bytes.readUInt32BE(20)!==altura || !bytes.subarray(-12).equals(FIM)) throw indisponivel();
    return bytes;
  } finally {
    clearTimeout(prazo); signal?.removeEventListener('abort', abortar);
    parar(); entrada.destroy(); saida.destroy(); await fechou;
  }
}

async function renderizar(doc, {raiz, env, signal, ate}) {
  let tmp;
  try {
    const chrome=await chromeDaMaquina(env);
    tmp=await fs.mkdtemp(path.join(raiz,'koema-doc-png-'));
    const arquivo=path.join(tmp,'documento.html');
    await fs.writeFile(arquivo,htmlDaRevisao(doc),{mode:0o600,flag:'wx'});
    return await capturar(chrome,tmp,pathToFileURL(arquivo).href,env,signal,ate);
  } finally { if (tmp) await fs.rm(tmp,{recursive:true,force:true}); }
}

export function criarGeradorPngDocumento({raiz=os.tmpdir(),env=process.env,gerar=renderizar}={}) {
  let executa = false, espera = null;
  async function processa(p) {
    executa = true;
    try {
      if (p.signal?.aborted || p.ate <= Date.now()) throw indisponivel();
      p.ok(await gerar(p.doc, {raiz, env, signal:p.signal, ate:p.ate}));
    } catch { p.erro(indisponivel()); }
    finally {
      const proximo = espera; espera = null;
      if (proximo) { proximo.limpa(); void processa(proximo); }
      else executa = false;
    }
  }
  return (doc, {signal}={}) => {
    const ate = Date.now()+25000;
    return new Promise((ok,erro) => {
      if (signal?.aborted || process.platform!=='linux' || espera) return erro(indisponivel());
      const p = {doc, signal, ate, ok, erro, limpa:null};
      if (!executa) { void processa(p); return; }
      // Uma espera, dentro do mesmo prazo de 25 s. Cancelamento não ocupa o renderer.
      const abortar = () => {
        if (espera !== p) return;
        espera = null; p.limpa(); erro(indisponivel());
      };
      const timer = setTimeout(abortar, 25000);
      p.limpa = () => { clearTimeout(timer); signal?.removeEventListener('abort', abortar); };
      espera = p; signal?.addEventListener('abort', abortar, {once:true});
    });
  };
}
