import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { areaPortatil, conferirArea, prepararArea } from '../servidor/plataforma/area_trabalho.mjs';
import { pastasSincronizadas } from '../servidor/harness/ferramentas.mjs';
fs.mkdirSync(path.resolve('teste/p0a'),{recursive:true}); // pasta de saída ignorada pelo git: num clone novo ela não existe
function bancada({ casa = 'C:\\Users\\PessoaFicticia', env = {}, bloqueio, link, canonical, sincronizadas = { pastas: [], falhas: [] } } = {}) {
 const dirs = new Set(['C:\\', 'C:\\Users', 'C:\\Users\\PessoaFicticia', 'C:\\Users\\PessoaFicticia\\AppData', 'C:\\Users\\PessoaFicticia\\AppData\\Local', casa]);
 const criadas = [];
 const io = {
  lstatSync(p) { if (p === bloqueio) throw Object.assign(Error('negado'), { code: 'EACCES' }); if (!dirs.has(p)) throw Object.assign(Error('ausente'), { code: 'ENOENT' }); return { isDirectory: () => true, isSymbolicLink: () => p === link }; },
  realpathSync(p) { this.lstatSync(p); return p === canonical ? 'C:\\Outro' : p; },
  mkdirSync(p, opts) { assert.equal(opts.recursive, undefined); assert.ok(dirs.has(path.win32.dirname(p))); assert.ok(!dirs.has(p)); criadas.push(p); dirs.add(p); },
 };
 return { opc: { casa, plataforma:'win32', env, io, sincronizadas, dados:'C:\\Users\\PessoaFicticia\\AppData\\Local\\koema-canvas' }, dirs, criadas };
}
test('Windows modelado: perfil comum, corpo vazio, criação única, repetição', () => {
 const b = bancada(); assert.equal(areaPortatil(b.opc).preparar, true);
 const r = prepararArea(b.opc); assert.equal(r.raiz, b.opc.casa + '\\Koema-area'); assert.match(r.feito, /Reabra.*leitura.*rascunho/);
 assert.equal(areaPortatil(b.opc).pronta, true); prepararArea(b.opc); assert.equal(b.criadas.length, 1);
});
test('Windows modelado: existente passa sem /proc e não recria', () => {
 const b = bancada(); b.dirs.add(b.opc.casa + '\\Koema-area');
 const s = pastasSincronizadas({ home:b.opc.casa, plataforma:'win32', env:{}, io:b.opc.io, montes:'/ausente' });
 assert.deepEqual(s.falhas, []); assert.equal(areaPortatil({...b.opc,sincronizadas:s}).pronta, true); prepararArea(b.opc); assert.equal(b.criadas.length,0);
});
test('Windows modelado: redirecionada só usa LOCALAPPDATA local validado', () => {
 const perfil = 'C:\\Users\\PessoaFicticia', local = perfil + '\\AppData\\Local';
 const b = bancada({ casa:perfil+'\\OneDrive', env:{USERPROFILE:perfil,LOCALAPPDATA:local} });
 assert.equal(prepararArea(b.opc).raiz, local+'\\Koema-area');
 for (const destino of [undefined, '\\\\servidor\\share', 'C:\\Windows', 'relativo', perfil+'\\OneDrive', perfil+'\\AppData\\Local\\koema-canvas']) {
  const n = bancada({casa:perfil+'\\OneDrive',env:{USERPROFILE:perfil,LOCALAPPDATA:destino}});
  assert.equal(areaPortatil(n.opc).preparar,false, destino); assert.throws(()=>prepararArea(n.opc)); assert.equal(n.criadas.length,0);
 }
});
test('negativas nunca criam: corpo, ocupado, leitura, override', () => {
 for (const tipo of ['corpo','ocupado','leitura','override']) {
  const b=bancada(); if(tipo==='leitura') b.opc.soLeitura=true; if(tipo==='override') b.opc.env.KOEMA_HARNESS_RAIZ=b.opc.casa+'\\Manual';
  assert.throws(()=>prepararArea(b.opc,{corpo:tipo==='corpo'?{caminho:'C:\\Outra'}:{},ocupado:tipo==='ocupado'})); assert.equal(b.criadas.length,0);
 }
});
test('negativas: junction pai/raiz, acesso, sincronização explícita e por nome', () => {
 const casa='C:\\Users\\PessoaFicticia';
 for(const o of [{link:casa},{canonical:casa},{bloqueio:casa},{sincronizadas:{pastas:[{caminho:casa,por:'OneDriveCommercial'}],falhas:[]}},{sincronizadas:{pastas:[],falhas:['Syncthing ilegível']}}]) {
  const b=bancada(o); assert.equal(areaPortatil(b.opc).preparar,false); assert.throws(()=>prepararArea(b.opc)); assert.equal(b.criadas.length,0);
 }
 const b=bancada({link:casa+'\\Koema-area'}); b.dirs.add(casa+'\\Koema-area'); assert.equal(areaPortatil(b.opc).pronta,false);
 for(const alvo of [casa,'C:\\Users','\\\\host\\share','\\\\?\\C:\\Users\\PessoaFicticia\\area',casa+'\\OneDrive\\area',casa+'\\.ssh\\area']) assert.equal(conferirArea(alvo,b.opc,true).ok,false,alvo);
});
test('coleta OneDrive pessoal/comercial e canônico; Syncthing ilegível fecha', () => {
 const b=bancada(); const od=b.opc.casa+'\\Sincronizada'; b.dirs.add(od);
 const io={...b.opc.io, realpathSync:p=>p===od?b.opc.casa+'\\Canonica':b.opc.io.realpathSync(p)};
 let s=pastasSincronizadas({home:b.opc.casa,plataforma:'win32',io,env:{OneDrive:od,OneDriveConsumer:od,OneDriveCommercial:od}});
 assert.equal(s.pastas.length,6); assert.ok(s.pastas.some(x=>x.caminho.endsWith('Canonica')));
 const config=b.opc.casa+'\\AppData\\Local\\Syncthing\\config.xml'; b.dirs.add(config);
 s=pastasSincronizadas({home:b.opc.casa,plataforma:'win32',io:{...io,readFileSync:()=>{throw Error('negado');}},env:{LOCALAPPDATA:b.opc.casa+'\\AppData\\Local'}});
 assert.ok(s.falhas.some(x=>/sincronização local/.test(x)));
});
test('Linux: symlink real no namespace sintético e coletor ilegível negam', () => {
 const base=fs.mkdtempSync(path.resolve('teste/p0a/link-')); const casa=path.join(base,'casa'); fs.mkdirSync(casa); fs.symlinkSync(casa,path.join(base,'atalho'));
 try { assert.equal(conferirArea(path.join(base,'atalho','area'),{casa:base,sincronizadas:{pastas:[],falhas:[]}},true).ok,false); if(process.platform==='linux') assert.ok(pastasSincronizadas({home:casa,montes:path.join(base,'ausente'),env:{}}).falhas.length); } // montes (/proc/mounts) só são lidos no Linux
 finally { fs.rmSync(base,{recursive:true}); }
});
test('Linux: preparo não cria sob código protegido', () => {
 const casa=fs.mkdtempSync(path.resolve('teste/p0a/protegido-'));
 try { const opc={casa,env:{},sincronizadas:{pastas:[],falhas:[]}}; assert.equal(areaPortatil(opc).preparar,false); assert.throws(()=>prepararArea(opc)); assert.equal(fs.existsSync(path.join(casa,'Koema-area')),false); }
 finally {fs.rmSync(casa,{recursive:true});}
});

test('roteador real: token/origem/leitura e recusas preservam status e motivo', async () => {
 const { criarRoteador } = await import('../servidor/onda2/comum.mjs');
 const { Readable } = await import('node:stream');
 const host='127.0.0.1:43621', token='sintetico';
 for(const caso of ['token','origem','leitura','corpo','ocupado','ok']) {
  const b=bancada(), router=criarRoteador({token,hosts:new Set([host]),soLeitura:caso==='leitura'});
  router.escrita('/api/k/h/area/preparar', c=>prepararArea(b.opc,{corpo:c,ocupado:caso==='ocupado'}));
  const req=Readable.from([JSON.stringify(caso==='corpo'?{caminho:'C:\\Outra'}:{})]);
  Object.assign(req,{url:'/api/k/h/area/preparar',method:'POST',headers:{host,origin:caso==='origem'?'http://fora.invalid':`http://${host}`,'x-koema-token':caso==='token'?'errado':token,'content-type':'application/json'}});
  let status, dado; await router.atende(req,{writeHead(s){status=s;},end(s){dado=JSON.parse(s);}});
  assert.equal(status,caso==='ok'?200:caso==='corpo'?400:caso==='ocupado'?409:403,caso+': '+JSON.stringify(dado));
  assert.equal(b.criadas.length,caso==='ok'?1:0);
 }
});

test('override existente permanece conferido, mas botão nunca altera', () => {
 const b=bancada(); const raiz=b.opc.casa+'\\Manual'; b.dirs.add(raiz); b.opc.env.KOEMA_HARNESS_RAIZ=raiz;
 assert.equal(areaPortatil(b.opc).pronta,true); assert.equal(areaPortatil(b.opc).preparar,false);
 assert.throws(()=>prepararArea(b.opc)); assert.equal(b.criadas.length,0);
});
test('revalidação pós-mkdir recusa alvo que passou a junction', () => {
 const b=bancada(); const mkdir=b.opc.io.mkdirSync;
 b.opc.io.mkdirSync=(p,o)=>{mkdir(p,o); b.opc.io.realpathSync=()=> 'C:\\Desviado';};
 assert.throws(()=>prepararArea(b.opc), /destino mudou/);
 assert.equal(b.criadas.length,1); // Não remove/regrava o que ficou: retorna falha e mantém escrita bloqueada.
});
test('onboarding portátil não cria nem pasta divergente da sugestão', async () => {
 const { criarPrimeira }=await import('../servidor/primeira/primeira.mjs');
 const base=fs.mkdtempSync(path.resolve('teste/p0a/primeira-'));
 try {
  const raiz=path.join(base,'divergente');
  const primeira=criarPrimeira({arquivo:path.join(base,'primeira.json'),dados:base,raizTrabalho:raiz,areaTrabalho:()=>({raiz:path.join(base,'sugerida'),pronta:false,motivos:['negada']})});
  primeira.padroes({aplicar:true});
  assert.equal(fs.existsSync(raiz),false); assert.equal(fs.existsSync(path.join(base,'sugerida')),false);
  assert.equal(primeira.padroes().itens.find(x=>x.id==='pasta').ok,false);
 } finally {fs.rmSync(base,{recursive:true});}
});

test('Saúde portátil revalida ociosidade antes de recarregar a ponte', async t => {
  const { criarSaude } = await import('../servidor/saude/saude.mjs');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let ocupado = true, reinicios = 0;
  const s = criarSaude({ dados: '/tmp/p0a-nao-toca', doApp: true, podeReiniciar: () => !ocupado, reiniciar: () => { reinicios++; } });
  await assert.rejects(s.consertar({ id: 'reiniciar' }), { status: 409 });
  ocupado = false;
  await s.consertar({ id: 'reiniciar' });
  ocupado = true;
  t.mock.timers.tick(500);
  assert.equal(reinicios, 0, 'novo turno cancela a recarga pendente');
  ocupado = false;
  await s.consertar({ id: 'reiniciar' });
  t.mock.timers.tick(500);
  assert.equal(reinicios, 1);
});

test('Windows modelado preserva área local existente já configurada em outra unidade', () => {
  const override = 'D:\\Trabalho Fictício';
  const b = bancada({ env: { KOEMA_HARNESS_RAIZ: override } });
  b.dirs.add('D:\\'); b.dirs.add(override);
  const area = areaPortatil(b.opc);
  assert.equal(area.pronta, true);
  assert.equal(area.preparar, false);
  assert.throws(() => prepararArea(b.opc), { status: 403 });
  assert.deepEqual(b.criadas, []);
});

test('Windows modelado não consulta armazenamento remoto para conferir o preparo local', () => {
  const remoto = '\\\\arquivo-ficticio\\Pessoal';
  const b = bancada({ casa: remoto });
  const tentativas = [];
  for (const nome of ['lstatSync', 'realpathSync']) {
    const original = b.opc.io[nome];
    b.opc.io[nome] = function (alvo) { if (alvo.startsWith('\\\\')) tentativas.push(nome); return original.call(this, alvo); };
  }
  const area = areaPortatil(b.opc);
  assert.equal(area.preparar, false);
  const s = pastasSincronizadas({ home: remoto, plataforma: 'win32', env: { OneDrive: remoto, APPDATA: remoto }, io: b.opc.io });
  assert.deepEqual(tentativas, []);
  assert.ok(s.falhas.length > 0);
  assert.deepEqual(b.criadas, []);
});
