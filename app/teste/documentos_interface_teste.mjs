import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as esperar } from 'node:timers/promises';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eSegredo, resolver } from '../servidor/onda1/arquivos.mjs';
import { conferirRaiz, nomeProibido, prepararGravacao } from '../servidor/harness/ferramentas.mjs';
import { planoDaCaixa } from '../servidor/areia/areia.mjs';
const SEM_COFRE = (process.platform === 'win32' && 'o cofre de Documentos confere dono e modo POSIX (uid, 0700/0600); no Windows ele recusa fechado (503) até haver conferência por ACL')
  || (process.platform === 'darwin' && 'o cofre de Documentos confere as montagens por /proc/self/mountinfo, que o macOS não tem; lá ele recusa fechado (503)');

const ponte = fileURLToPath(new URL('../servidor/koema-ui.mjs', import.meta.url));
const prefixo = '/api/k/docs/';
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const dbRel = dados => join('.koema','.koema-documentos-v1',createHash('sha256').update(realpathSync(dados)).digest('hex'),'documentos.db');
const paragrafo = (texto, blockId = randomUUID()) => ({ blockId, tipo: 'paragrafo', texto });
const op = () => randomUUID();

async function porta() {
  const s = createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const { port } = s.address();
  await new Promise(r => s.close(r));
  return port;
}

function bancada(t) {
  const pasta = mkdtempSync(join(tmpdir(), 'koema-docs-interface-'));
  const casa = join(pasta, 'casa'), dist = join(pasta, 'dist');
  for (const d of [casa, dist]) mkdirSync(d, { mode: 0o700 });
  writeFileSync(join(dist, 'index.html'), '<meta name="koema-token" content="__KOEMA_TOKEN__">');
  const filhos = [];
  t.after(async () => {
    for (const { p, saiu } of filhos) {
      if (p.exitCode === null && p.signalCode === null) p.kill('SIGTERM');
      await saiu;
    }
    rmSync(pasta, { recursive: true, force: true });
  });
  async function abre(nome = 'perfil', soLeitura = false) {
    const dados = join(pasta, nome), run = join(pasta, 'run-' + randomUUID());
    mkdirSync(dados, { recursive: true, mode: 0o700 }); mkdirSync(run, { mode: 0o700 });
    const port = await porta();
    const p = spawn(process.execPath, [ponte], { env: {
      HOME: casa, PATH: dirname(process.execPath) + ':/usr/bin:/bin', LANG: 'C.UTF-8',
      KOEMA_UI_DADOS: dados, KOEMA_UI_DIST: dist, KOEMA_UI_PORT: String(port),
      KOEMA_UI_SO_LEITURA: soLeitura ? '1' : '0', KOEMA_UI_SEM_GPU: '1', XDG_RUNTIME_DIR: run,
    } });
    const saiu = once(p, 'exit'); filhos.push({ p, saiu });
    let logs = ''; p.stdout.on('data', b => { logs += b; }); p.stderr.on('data', b => { logs += b; });
    const base = 'http://127.0.0.1:' + port;
    let token;
    for (let i = 0; i < 180 && !token; i++) {
      if (p.exitCode !== null) throw Error('ponte saiu: ' + logs.slice(-800));
      try { token = (await (await fetch(base + '/')).text()).match(/content="([a-f0-9]{64})"/)?.[1]; } catch {}
      if (!token) await esperar(25);
    }
    assert.ok(token, 'ponte e token de ensaio: ' + logs.slice(-800));
    return {
      dados, token, pid:p.pid, log: () => logs,
      db:join(casa,dbRel(dados)),
      parar:async (sinal='SIGTERM') => { if (p.exitCode===null && p.signalCode===null) p.kill(sinal); await saiu; },
      comHost(path, host) {
        // fetch/Undici substitui Host pelo da URL. Testar o cabeçalho no fio.
        return new Promise((resolve,reject) => {
          const req = request(base + prefixo + path, { headers:{host,'x-koema-token':token} }, res => {
            res.resume(); res.once('end', () => resolve(res.statusCode));
          });
          req.once('error',reject); req.end();
        });
      },
      async req(path, body, headers = {}, semToken = false) {
        const res = await fetch(base + prefixo + path, {
          method:body===undefined?'GET':'POST',
          headers:{origin:base,...(semToken?{}:{'x-koema-token':token}),'content-type':'application/json',...headers},
          body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),
        });
        return { status:res.status, json:await res.json(), headers:res.headers };
      },
    };
  }
  return { pasta, abre };
}
async function cria(b, titulo) {
  const r = await b.req('criar',{opId:op(),...(titulo===undefined?{}:{titulo})});
  assert.equal(r.status,201,JSON.stringify(r.json));
  assert.deepEqual(Object.keys(r.json).sort(),['docId','rev']);
  assert.equal(r.json.rev,1); return r.json;
}
const consulta = async (b, id, rev) => {
  const r=await b.req('ler?id='+id+(rev===undefined?'':'&rev='+rev));
  assert.equal(r.status,200,JSON.stringify(r.json)); return r.json;
};

test('I01: perfil vazio só ganha SQLite depois de iniciar documento válido', { skip: SEM_COFRE }, async t => {
  const h=bancada(t), a=await h.abre();
  const lista=await a.req('listar');
  assert.equal(lista.status,200);
  assert.equal(lista.headers.get('cache-control'),'no-store');
  assert.deepEqual(lista.json,{itens:[],proximoCursor:null});
  assert.equal(existsSync(join(a.dados,'documentos')),false);
  assert.equal(existsSync(dirname(a.db)),false);
  assert.equal((await a.req('criar',{opId:op(),titulo:null})).status,400);
  assert.equal((await a.req('salvar',{opId:op(),baseRev:1,titulo:'Fora',blocos:[paragrafo('')],docId:op()})).status,404);
  assert.equal(existsSync(join(a.dados,'documentos')),false);
  assert.equal(existsSync(dirname(a.db)),false);
  const {docId}=await cria(a);
  const d=await consulta(a,docId);
  assert.equal(d.titulo,'Sem título'); assert.equal(d.rev,1); assert.equal(d.schemaVersion,1);
  assert.equal(d.blocos.length,1); assert.equal(d.blocos[0].tipo,'paragrafo'); assert.equal(d.blocos[0].texto,'');
  assert.equal(existsSync(a.db),true);
});
test('I02/I05: ponte real reabre a mesma revisão, IDs e ordem após kill', { skip: SEM_COFRE }, async t => {
  const h=bancada(t), a=await h.abre(), {docId}=await cria(a);
  const {blocos:[antes]}=await consulta(a,docId);
  const blocos=[paragrafo('Segundo vê primeiro.'),paragrafo('Primeiro agora em segundo.',antes.blockId)];
  const pedido={opId:op(),docId,baseRev:1,titulo:'  Estação Lua  ',blocos};
  assert.deepEqual((await a.req('salvar',pedido)).json,{docId,rev:2});
  await a.parar('SIGKILL');
  const b=await h.abre();
  assert.notEqual(a.pid,b.pid);
  const l=(await b.req('listar')).json;
  assert.equal(l.itens[0].titulo,'Estação Lua');
  assert.equal(l.itens[0].rev,2);
  assert.deepEqual((await consulta(b,docId)).blocos,blocos);
  assert.equal((await consulta(b,docId,1)).blocos[0].blockId,antes.blockId);
  assert.deepEqual((await b.req('salvar',pedido)).json,{docId,rev:2});
});
test('I03: conflito sem sobrescrever, mesmo opId idêntico não grava segunda revisão', { skip: SEM_COFRE }, async t => {
  const b=await bancada(t).abre(), {docId}=await cria(b,'Caixa Sintética');
  const {blocos:[primeiro]}=await consulta(b,docId);
  const a={opId:op(),docId,baseRev:1,titulo:'A',blocos:[paragrafo('Guardado na primeira.',primeiro.blockId)]};
  const outro={...a,opId:op(),titulo:'B',blocos:[paragrafo('Precisa ficar local na segunda.',primeiro.blockId)]};
  const recibo=await b.req('salvar',a);
  assert.equal(recibo.status,200); assert.deepEqual(recibo.json,{docId,rev:2});
  const c=await b.req('salvar',outro);
  assert.equal(c.status,409); assert.deepEqual(c.json,{erro:'revisao_divergente'});
  assert.deepEqual((await b.req('salvar',a)).json,recibo.json);
  const diferente=await b.req('salvar',{...a,titulo:'C'});
  assert.equal(diferente.status,409); assert.deepEqual(diferente.json,{erro:'op_id_reutilizado'});
  assert.deepEqual((await consulta(b,docId)).blocos,a.blocos);
});
test('I04: token de cabeçalho, origem, layout privado, perfis e modo só leitura', { skip: SEM_COFRE }, async t => {
  const h=bancada(t), a=await h.abre(), outro=await h.abre('vizinho');
  const {docId}=await cria(a,'Título reservado da fixture');
  assert.equal((await a.req('listar',undefined,{},true)).status,403);
  assert.equal((await a.req('ler?id='+docId+'&kt='+a.token,undefined,{},true)).status,403);
  assert.equal((await a.req('ler?id='+docId,undefined,{origin:'https://example.invalid'})).status,403);
  assert.equal(await a.comHost('ler?id='+docId,'example.invalid'),403);
  assert.equal((await a.req('ler?id=..%2F..%2Fsegredo')).status,400);
  assert.equal((await a.req('ler?id='+docId+'&path=/tmp/x')).status,400);
  assert.equal((await a.req('criar','{"titulo":"'+ 'x'.repeat(512*1024) +'"}')).status,413);
  const invisivel=await outro.req('ler?id='+docId), inexistente=await outro.req('ler?id='+op());
  assert.equal(invisivel.status,404); assert.deepEqual(invisivel.json,inexistente.json);
  assert.equal(existsSync(outro.db),false);
  assert.ok(eSegredo('.koema-documentos-v1') && nomeProibido('.koema-documentos-v1'));
  const reservada=dirname(a.db);
  const casa=join(h.pasta,'casa');
  assert.throws(()=>resolver({casa},'casa',relative(casa,a.db)), e=>e.status===403);
  assert.throws(()=>resolver({interno:reservada},'interno','documentos.db'),e=>e.status===403);
  assert.equal(conferirRaiz(reservada,{home:casa,sincronizadas:{}}).ok,false);
  assert.throws(()=>prepararGravacao({raiz:reservada,home:casa,args:{caminho:'fixture.md',conteudo:'sintético'}}),e=>e.status===403);
  assert.throws(()=>planoDaCaixa({pastas:[reservada],cwd:reservada,home:casa,segredo:nomeProibido}),/Documentos/);
  assert.doesNotThrow(()=>planoDaCaixa({pastas:[a.dados],cwd:a.dados,home:casa,segredo:nomeProibido,documentosPrivados:reservada}));
  if(process.platform!=='win32'){
    process.platform !== 'win32' && assert.equal(statSync(reservada).mode & 0o777,0o700);
    process.platform !== 'win32' && assert.equal(statSync(a.db).mode & 0o777,0o600);
    const duro=join(h.pasta,'copia-link-sintetica');
    linkSync(a.db,duro);
    assert.equal((await a.req('ler?id='+docId)).status,503);
    unlinkSync(duro);
    assert.equal((await a.req('ler?id='+docId)).status,200);
  }
  await a.parar();
  const antes=sha(a.db), ro=await h.abre('perfil',true);
  const l=await ro.req('listar'), doc=await consulta(ro,docId);
  assert.equal(l.headers.get('x-koema-docs-somente-leitura'),'1'); assert.equal(l.status,200); assert.equal(doc.titulo,'Título reservado da fixture');
  const z=await ro.req('criar',{opId:op()});
  assert.equal(z.status,403); assert.deepEqual(z.json,{erro:'modo_somente_leitura'});
  assert.equal(sha(a.db),antes);
  const falso=join(h.pasta,'linkado'), fora=join(h.pasta,'fora');
  mkdirSync(falso,0o700); mkdirSync(fora,0o700); symlinkSync(fora,join(falso,'documentos'),'dir');
  const linkado=await h.abre('linkado');
  assert.equal((await linkado.req('listar')).status,503);
  assert.equal((await linkado.req('criar',{opId:op()})).status,503);
  assert.equal(existsSync(join(fora,'.koema-documentos-v1')),false);
});
test('I05/I06: metadados paginados, sem corpo, sem efeito no legado ou rota de importação', { skip: SEM_COFRE }, async t => {
  const h=bancada(t), base=join(h.pasta,'perfil');
  mkdirSync(base,0o700);
  const legados=['quadro.json','memoria-nota.md','artefato-fixture.html'].map(n=>join(base,n));
  for (const n of legados) writeFileSync(n,'LEGADO SINTÉTICO');
  const hashes=legados.map(sha), b=await h.abre();
  const doces=[];
  for (const nome of ['Mercúrio','Lua','Partícula']) doces.push(await cria(b,nome));
  const docId=doces[0].docId;
  assert.equal((await b.req('salvar',{opId:op(),docId,baseRev:1,titulo:'Mercúrio',blocos:[paragrafo('NAO_INCLUIR_NO_CATALOGO')]})).status,200);
  const todos=(await b.req('listar')).json.itens;
  assert.equal(todos.length,3);
  assert.equal(todos[0].docId,docId);
  assert.ok(!JSON.stringify(todos).includes('NAO_INCLUIR_NO_CATALOGO'));
  for (const m of todos) assert.deepEqual(Object.keys(m).sort(),['atualizadoEm','docId','frenteId','rev','titulo']);
  const paginados=[]; let cursor=null;
  do {
    const r=await b.req('listar?limite=1'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
    assert.equal(r.status,200);
    paginados.push(...r.json.itens); cursor=r.json.proximoCursor;
    assert.ok(paginados.length<=todos.length);
  } while(cursor);
  assert.deepEqual(paginados,todos);
  for (const q of ['limite=0','limite=101','limite=1&limite=2','cursor=lixo','projecao=corpo'])
    assert.equal((await b.req('listar?'+q)).status,400,q);
  const cursorNaoData=Buffer.from(JSON.stringify([{toString:42},docId])).toString('base64url');
  assert.equal((await b.req('listar?cursor='+cursorNaoData)).status,400);
  assert.equal((await b.req('importar',{arquivo:'externo.notion'})).status,404);
  assert.deepEqual(legados.map(sha),hashes);
  assert.ok(!b.log().includes('NAO_INCLUIR_NO_CATALOGO'));
});
