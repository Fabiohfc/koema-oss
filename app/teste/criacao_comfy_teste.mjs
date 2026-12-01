import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { registrar } from '../servidor/criar/rotas.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { criarComfyLocal } from '../servidor/criar/comfy-local.mjs';

const idNo = i => 'n_' + i.toString(16).padStart(16,'0');
const [ideia, composicao, entrega, desligada] = [1,2,3,4].map(idNo);
const dados = {
  nos: [{id:ideia,tipo:'ideia',texto:'orange cube'}, {id:composicao,tipo:'composicao',texto:'blue shadow'}, {id:entrega,tipo:'entrega',texto:'entrega não entra'}, {id:desligada,tipo:'composicao',texto:'sem ligação'}],
  ligacoes: [{de:ideia,para:composicao},{de:composicao,para:entrega}],
};
const modelo = {tipo:'roteiro',nome:'Comfy fixture',dados};
const textos = ['  orange\r\n "cube" {matte}  ', '  blue\tshadow \\ rim\u2028light  '];
const umaLinha = 'orange "cube" {matte} blue shadow \\ rim light';
const promptId = '12345678-1234-4234-8234-123456789abc';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const png = (() => {
  const u32 = x => { const b=Buffer.alloc(4); b.writeUInt32BE(x); return b; };
  const chunk = (tipo, dados) => { const corpo=Buffer.concat([Buffer.from(tipo),dados]); return Buffer.concat([u32(dados.length),corpo,u32(crc32(corpo))]); };
  const cab=Buffer.concat([u32(256),u32(256),Buffer.from([8,2,0,0,0])]);
  const linhas=Buffer.alloc(256*(1+3*256));
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',cab),chunk('IDAT',deflateSync(linhas)),chunk('IEND',Buffer.alloc(0))]);
})();
async function escuta(t, f) {
  const s = http.createServer(f);
  await new Promise(r=>s.listen(0,'127.0.0.1',r));
  t.after(()=>{ s.closeAllConnections(); return new Promise(r=>s.close(r)); });
  return s.address().port;
}
const json = (res, status, body) => { res.writeHead(status, {'content-type':'application/json'}); res.end(JSON.stringify(body)); };
async function motorDe(t, ctl) {
  return escuta(t,async(req,res)=>{
    const u=new URL(req.url,'http://local');
    ctl.rotas.push(req.method+' '+u.pathname);
    if(u.pathname==='/prompt'){
      const corpo=[]; for await(const p of req)corpo.push(p);
      ctl.serializado=Buffer.concat(corpo).toString('utf8');
      ctl.pedido=JSON.parse(ctl.serializado);
      if(ctl.modo==='recusa')return json(res,400,{error:{type:'prompt_outputs_failed_validation'}});
      if(ctl.modo==='redirect')return res.writeHead(307,{location:'http://127.0.0.1:'+req.socket.localPort+'/nao-seguir'}).end();
      if(ctl.modo==='hold')await ctl.aguarda;
      return json(res,200,{prompt_id:ctl.modo==='job-invalido'?'outro':promptId});
    }
    if(u.pathname==='/history/'+promptId){
      if(ctl.pendente || ctl.modo==='pendencia'){ ctl.pendente=false; return json(res,200,{}); }
      const falhou=ctl.modo==='terminal';
      return json(res,200,{[promptId]:{status:{completed:!falhou,status_str:falhou?'error':'success'},outputs:{7:{images:[{
        filename:ctl.modo==='saida-invalida'?'não é png':'ComfyUI_temp_unit_00001_.png',type:'temp',subfolder:'',
      }]}}}});
    }
    if(u.pathname==='/view'){
      ctl.vista=Object.fromEntries(u.searchParams);
      res.writeHead(200,{'content-type':'image/png'});
      return res.end(ctl.modo==='bytes-invalidos'?Buffer.from('não é png'):png);
    }
    return json(res,404,{erro:'rota inesperada'});
  });
}
function raizDe(t) {
  const raiz=fs.mkdtempSync(path.join(os.tmpdir(),'koema-comfy-'));
  t.after(()=>fs.rmSync(raiz,{recursive:true,force:true}));
  return raiz;
}
async function appDe(t,{raiz=raizDe(t),motor,soLeitura=false}={}) {
  let router;
  const p=await escuta(t,async (req,res)=>{ if(!(await router.atende(req,res)))json(res,404,{erro:'rota ausente'}); });
  const host='127.0.0.1:'+p, token='c'.repeat(64);
  router=criarRoteador({hosts:new Set([host]),token,soLeitura});
  registrar(router,{sobre:()=>({estado:{ok:true,raiz}})},{env:{KOEMA_COMFY_PORT:String(motor)}});
  async function pede(rota,corpo,auth=true){
    const headers=auth?{origin:'http://'+host,'x-koema-token':token}:{};
    const r=await fetch('http://'+host+'/api/k/d/criar/'+rota,corpo?{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(corpo)}:{headers});
    return {status:r.status,dado:await r.json()};
  }
  return {raiz,pede};
}
const prep = async (app,projeto=modelo) => {
  const {status,dado}=await app.pede('salvar',projeto); assert.equal(status,200);
  return {id:dado.id,revisao:dado.revisao,composicao};
};
const ver = (app,p,auth=true)=>app.pede('roteiro/imagem?id='+p.id,null,auth);
const gerar = (app,p,auth=true)=>app.pede('roteiro/gerar',p,auth);

test('geração explícita autentica, resolve a fonte salva, faz job/poll e reabre os bytes sem ComfyUI',async t=>{
  const ctl={rotas:[],pendente:true}, motor=await motorDe(t,ctl), app=await appDe(t,{motor});
  const p=await prep(app,{...modelo,dados:{...dados,nos:dados.nos.map((n,i)=>i<2?{...n,texto:textos[i]}:n)}});
  const original=(await app.pede('projeto?id='+p.id)).dado;
  assert.deepEqual(original.dados.nos.slice(0,2).map(n=>n.texto),textos);
  assert.deepEqual(await ver(app,p),{status:200,dado:{imagem:null}});
  assert.equal((await gerar(app,p,false)).status,403);
  assert.equal((await ver(app,p,false)).status,403);
  const leitura=await appDe(t,{motor,raiz:app.raiz,soLeitura:true});
  assert.equal((await gerar(leitura,p)).status,403);
  for(const invalido of [{...p,prompt:'fora do contrato'},{...p,composicao:desligada},{...p,composicao:ideia}]){
    assert.equal((await gerar(app,invalido)).status,400);
  }
  assert.equal((await gerar(app,{...p,revisao:'f'.repeat(64)})).status,409);
  assert.deepEqual(ctl.rotas,[]);
  const salvo=await gerar(app,p);
  assert.equal(salvo.status,200);
  assert.deepEqual(ctl.rotas,['POST /prompt','GET /history/'+promptId,'GET /history/'+promptId,'GET /view']);
  assert.equal(ctl.pedido.prompt['2'].inputs.text,umaLinha);
  assert.ok(ctl.serializado.includes('"text":'+JSON.stringify(umaLinha)));
  const seed=ctl.pedido.prompt['5'].inputs.seed;
  assert.ok(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  assert.deepEqual(ctl.pedido,{prompt:{
    1:{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'v1-5-pruned-emaonly-fp16.safetensors'}},
    2:{class_type:'CLIPTextEncode',inputs:{text:umaLinha,clip:['1',1]}},
    3:{class_type:'CLIPTextEncode',inputs:{text:'text, watermark',clip:['1',1]}},
    4:{class_type:'EmptyLatentImage',inputs:{width:256,height:256,batch_size:1}},
    5:{class_type:'KSampler',inputs:{model:['1',0],seed,steps:6,cfg:6.5,sampler_name:'euler',scheduler:'normal',positive:['2',0],negative:['3',0],latent_image:['4',0],denoise:1}},
    6:{class_type:'VAEDecode',inputs:{samples:['5',0],vae:['1',2]}},
    7:{class_type:'PreviewImage',inputs:{images:['6',0]}},
  }});
  assert.deepEqual((await app.pede('projeto?id='+p.id)).dado,original);
  assert.deepEqual(ctl.vista,{filename:'ComfyUI_temp_unit_00001_.png',subfolder:'',type:'temp'});
  const imagem=salvo.dado.imagem;
  assert.deepEqual([imagem.largura,imagem.altura,imagem.revisao,imagem.composicao,imagem.sha256],[256,256,p.revisao,composicao,sha(png)]);
  assert.equal(imagem.seed,ctl.pedido.prompt['5'].inputs.seed);
  assert.deepEqual(Buffer.from(imagem.png,'base64'),png);
  const disco=path.join(app.raiz,'_criar',p.id,'ultima-imagem.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(disco)),imagem);
  const outro=await appDe(t,{raiz:app.raiz,motor:'invalida'});
  assert.deepEqual((await ver(outro,p)).dado,{imagem});
  assert.equal((await gerar(outro,p)).status,503);
  assert.deepEqual((await ver(outro,p)).dado,{imagem});
});

test('falha do ComfyUI local e resultado inválido preservam a última prévia',async t=>{
  const ctl={rotas:[]}, motor=await motorDe(t,ctl), app=await appDe(t,{motor}), p=await prep(app);
  assert.equal((await gerar(app,p)).status,200);
  const anterior=await ver(app,p);
  for(const modo of ['recusa','redirect','terminal','job-invalido','saida-invalida','bytes-invalidos']){
    ctl.modo=modo;
    const r=await gerar(app,p);
    assert.equal(r.status,502,modo);
    assert.match(r.dado.erro,/ComfyUI local/);
    assert.deepEqual(await ver(app,p),anterior);
  }
  assert.equal(ctl.rotas.includes('POST /nao-seguir'),false);
  assert.equal(ctl.rotas.includes('GET /nao-seguir'),false);
});

test('só um job local por ponte e nenhum PNG associado após mudar o roteiro em voo',async t=>{
  let libera;
  const ctl={rotas:[],modo:'hold',aguarda:new Promise(r=>{libera=r;})};
  t.after(()=>libera());
  const motor=await motorDe(t,ctl), app=await appDe(t,{motor}), p=await prep(app);
  const primeiro=gerar(app,p);
  try {
    for(let i=0;i<100&&!ctl.pedido;i++)await new Promise(r=>setTimeout(r,10));
    assert.ok(ctl.pedido);
    assert.equal((await gerar(app,p)).status,409);
    assert.equal((await app.pede('salvar',{...modelo,id:p.id,revisao:p.revisao,nome:'Roteiro alterado'})).status,200);
  } finally { libera(); }
  assert.equal((await primeiro).status,409);
  assert.deepEqual(await ver(app,p),{status:200,dado:{imagem:null}});
  assert.equal(fs.existsSync(path.join(app.raiz,'_criar',p.id,'ultima-imagem.json')),false);
  assert.equal(ctl.rotas.filter(x=>x==='POST /prompt').length,1);
});

test('prazo total encerra o polling local em 504 sem retry ou leitura de imagem',async t=>{
  const ctl={rotas:[],modo:'pendencia'}, porta=await motorDe(t,ctl);
  const motor=criarComfyLocal({porta:String(porta),prazoMs:450,intervaloMs:30});
  await assert.rejects(motor('prévia de controle'),{status:504,message:/ComfyUI local não concluiu a tempo/});
  assert.equal(ctl.rotas.filter(x=>x==='POST /prompt').length,1);
  assert.ok(ctl.rotas.some(x=>x.startsWith('GET /history/')));
  assert.equal(ctl.rotas.includes('GET /view'),false);
});
