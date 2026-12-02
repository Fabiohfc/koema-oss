import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { criarCofreDocumentos } from '../servidor/documentos/cofre.mjs';
import { criarCorpusTxt } from '../servidor/documentos/corpus_txt.mjs';
const SEM_COFRE = (process.platform === 'win32' && 'o cofre de Documentos confere dono e modo POSIX (uid, 0700/0600); no Windows ele recusa fechado (503) até haver conferência por ACL')
  || (process.platform === 'darwin' && 'o cofre de Documentos confere as montagens por /proc/self/mountinfo, que o macOS não tem; lá ele recusa fechado (503)');

const codifica = (nome, texto, opId=randomUUID()) => ({ nome, opId, base64:Buffer.from(texto).toString('base64') });
const status = n => e => e.status === n;
const sha = s => createHash('sha256').update(s).digest('hex');
function fixture(t) {
 const raiz=fs.mkdtempSync(path.join(os.tmpdir(),'corpus-teste-'));
 const home=path.join(raiz,'casa');
 fs.mkdirSync(home, { mode:0o700 });
 t.after(()=>fs.rmSync(raiz,{recursive:true,force:true}));
 return (id,options={})=>{
  const dados=path.join(raiz,id);
  if(!fs.existsSync(dados))fs.mkdirSync(dados,{mode:0o700});
  const cofre=criarCofreDocumentos({home,dados}), tarefas=[];
  t.after(()=>cofre.fechar());
  const corpus=criarCorpusTxt({cofre,agendar:f=>tarefas.push(f),...options});
  const passo=()=>{ assert(tarefas.length); tarefas.shift()(); };
  const drenar=()=>{ let n=0; while(tarefas.length){assert(++n<100);passo();} };
  return {corpus,tarefas,passo,drenar,arq:()=>path.join(cofre.perfil(),'corpus-txt-v1.json')};
 };
}

test('retira um TXT por revisão sem perder o controle e restaura em geração nova', { skip: SEM_COFRE },t=>{
 const abre=fixture(t), {corpus,drenar}=abre('a');
 const pedido=codifica('alvo.txt','alvo original');
 const d=corpus.ingerir(pedido), controle=corpus.ingerir(codifica('controle.txt','controle original'));
 const req={id:d.id,revisao:1};
 assert.throws(()=>corpus.retirar(req),status(409));
 drenar();
 const antes=corpus.trechos(controle.id,1,0);
 assert.throws(()=>corpus.retirar({...req,revisao:99}),status(409));
 const r=corpus.retirar(req);
 assert.deepEqual(r,{id:d.id,nome:'alvo.txt',revisao:2});
 assert.equal(corpus.ingerir(pedido).fase,'retirada');
 assert.throws(()=>corpus.trechos(d.id,1,0),status(404));
 assert.throws(()=>corpus.reindexar({id:d.id,revisao:2}),status(404));
 const frio=abre('a'), somente=abre('a',{somenteLeitura:true}), outro=abre('b');
 assert.deepEqual(frio.corpus.listar().documentos.map(x=>x.id),[controle.id]);
 assert.deepEqual(frio.corpus.trechos(controle.id,1,0),antes);
 assert.deepEqual(frio.corpus.listar().retirados,[r]);
 assert.throws(()=>somente.corpus.restaurar({id:d.id,revisao:2}),status(403));
 assert.throws(()=>outro.corpus.restaurar({id:d.id,revisao:2}),status(404));
 assert.throws(()=>frio.corpus.restaurar(req),status(409));
 const restaurado=frio.corpus.restaurar({id:d.id,revisao:2});
 assert.equal(restaurado.sha,d.sha);
 assert.equal(restaurado.id,d.id);
 frio.drenar();
 assert.throws(()=>frio.corpus.trechos(d.id,1,0),status(409));
 assert.equal(frio.corpus.trechos(d.id,3,0).itens[0].texto,'alvo original');
 assert.deepEqual(frio.corpus.trechos(controle.id,1,0),antes);
});

test('publicação atômica por geração e ponto de código, fila em série e opId idempotente', { skip: SEM_COFRE },t=>{
 const {corpus,passo,tarefas,drenar,arq}=fixture(t)('a');
 const puro='Á'.repeat(999)+'🍂\n'+('a'.repeat(999)+'\n').repeat(8)+'lima';
 const p=codifica('mesmo.txt','\ufeff'+puro.replaceAll('\n','\r\n'));
 const d=corpus.ingerir(p);
 assert.equal(d.sha,sha(puro));
 assert.equal(d.fase,'na_fila');
 process.platform !== 'win32' && assert.equal(fs.statSync(arq()).mode&0o777,0o600);
 process.platform !== 'win32' && assert.equal(fs.statSync(path.dirname(arq())).mode&0o777,0o700);
 assert.deepEqual(corpus.ingerir(codifica(p.nome,puro,p.opId)),d);
 assert.throws(()=>corpus.ingerir(codifica(p.nome,'outro',p.opId)),status(409));
 const e=corpus.ingerir(codifica('outro.txt','um'));
 assert.equal(tarefas.length,1);
 assert.throws(()=>corpus.trechos(d.id,1,0),status(409));
 passo();
 assert.deepEqual(corpus.listar().documentos.map(x=>x.fase),['processando','na_fila']);
 passo();
 const anterior=corpus.trechos(d.id,1,0), resto=corpus.trechos(d.id,1,anterior.proximo);
 assert.equal(anterior.itens.length,8);
 assert.equal(anterior.itens.map(x=>x.texto).join('')+resto.itens.map(x=>x.texto).join(''),puro);
 assert(anterior.itens[0].texto.endsWith('🍂'));
 assert.equal(resto.proximo,null);
 assert(!JSON.stringify(corpus.listar()).includes('🍂'));
 const r=corpus.reindexar({id:d.id,revisao:1});
 assert.deepEqual([r.id,r.revisao,r.indexada,r.sha,r.fase],[d.id,2,1,d.sha,'na_fila']);
 assert.throws(()=>corpus.reindexar({id:d.id,revisao:1}),status(409));
 assert.throws(()=>corpus.reindexar({id:d.id,revisao:2}),status(409));
 assert.deepEqual(corpus.trechos(d.id,1,0),anterior);
 drenar();
 assert.equal(corpus.listar().documentos[1].id,e.id);
 assert.throws(()=>corpus.trechos(d.id,1,0),status(409));
 assert.equal(corpus.trechos(d.id,2,0).itens[0].id,d.id+':2:1');
 assert.notEqual(corpus.ingerir(codifica(p.nome,puro)).id,d.id);
 drenar();
});

test('TXT inválido não cria slot e teto por bytes e documentos é respeitado', { skip: SEM_COFRE },t=>{
 const {corpus,arq,drenar}=fixture(t)('a');
 for(const p of [codifica('a.txt',Buffer.from([0xff])),codifica('a.txt','x\x00y'),codifica('a.txt','\ufeff\r\n '),
  codifica('a/b.txt','ok'),codifica('a.md','ok'),codifica(' '.repeat(81)+'.txt','ok'),
  {...codifica('a.txt','ok'),dir:'/lugar'}, {...codifica('a.txt','ok'),base64:' eA=='}]) {
  assert.throws(()=>corpus.ingerir(p),status(400));
 }
 assert.throws(()=>corpus.ingerir(codifica('a.txt','é'.repeat(32769))),status(413));
 assert(!fs.existsSync(path.dirname(arq())));
 corpus.ingerir(codifica('max.txt','é'.repeat(32768)));
 for(let i=1;i<24;i++)corpus.ingerir(codifica('a.txt','linha '+i));
 assert.throws(()=>corpus.ingerir(codifica('25.txt','ok')),status(409));
 drenar();assert.equal(corpus.listar().documentos.length,24);
});

test('perfil, somente leitura e restart preservam último índice sem reiniciar sozinhos', { skip: SEM_COFRE },t=>{
 const abre=fixture(t), a=abre('a');
 const d=a.corpus.ingerir(codifica('a.txt','folha'));
 a.drenar();
 a.corpus.reindexar({id:d.id,revisao:1});
 a.passo();
 const antes=fs.readFileSync(a.arq());
 const anterior=a.corpus.trechos(d.id,1,0);
 const ro=abre('a',{somenteLeitura:true});
 assert.equal(ro.corpus.listar().documentos[0].fase,'interrompida');
 assert.deepEqual(ro.corpus.trechos(d.id,1,0),anterior);
 assert.throws(()=>ro.corpus.reindexar({id:d.id,revisao:2}),status(403));
 assert.throws(()=>ro.corpus.ingerir(codifica('nova.txt','ok')),status(403));
 assert.deepEqual(fs.readFileSync(a.arq()),antes);
 const b=abre('b');
 assert.equal(b.corpus.listar().documentos.length,0);
 assert.throws(()=>b.corpus.trechos(d.id,1,0),status(404));
 assert(!fs.existsSync(b.arq()));
 const volta=abre('a');
 assert.equal(volta.corpus.listar().documentos[0].fase,'interrompida');
 assert.deepEqual(volta.corpus.trechos(d.id,1,0),anterior);
 assert.equal(volta.tarefas.length,0);
 assert.equal(volta.corpus.reindexar({id:d.id,revisao:2}).revisao,3);
 volta.drenar();
 assert.equal(volta.corpus.trechos(d.id,3,0).itens[0].texto,'folha');
 a.drenar();
 assert.equal(a.corpus.listar().documentos[0].indexada,3);
});

test('rename recusado não publica trechos parciais e permite tentativa manual', { skip: SEM_COFRE },t=>{
 const {corpus,passo,drenar,arq}=fixture(t)('a');
 const d=corpus.ingerir(codifica('falha.txt','mimo'));
 drenar();
 const anterior=corpus.trechos(d.id,1,0);
 corpus.reindexar({id:d.id,revisao:1});
 passo();
 const bytes=fs.readFileSync(arq());
 const mock=t.mock.method(fs,'renameSync',()=>{throw Object.assign(Error('fixture EIO'),{code:'EIO'});});
 try { passo(); } finally { mock.mock.restore(); }
 assert.deepEqual(fs.readFileSync(arq()),bytes);
 assert.equal(corpus.listar().documentos[0].fase,'falhou');
 assert.deepEqual(corpus.trechos(d.id,1,0),anterior);
 assert.throws(()=>corpus.trechos(d.id,2,0),status(409));
 assert.deepEqual(fs.readdirSync(path.dirname(arq())),[path.basename(arq())]);
 corpus.reindexar({id:d.id,revisao:2});drenar();
 assert.equal(corpus.trechos(d.id,3,0).itens[0].texto,'mimo');
});

test('arquivo de estado com tipo inesperado ou índice inconsistente é recusado sem sobrescrever', { skip: SEM_COFRE },t=>{
 const {corpus,drenar,arq}=fixture(t)('a');
 const d=corpus.ingerir(codifica('a.txt','conteúdo'));
 drenar();
 const corrompido=JSON.parse(fs.readFileSync(arq(),'utf8'));
 corrompido.docs[0].indice.partes=[[1,corrompido.docs[0].texto.length]];
 fs.writeFileSync(arq(),JSON.stringify(corrompido));
 assert.throws(()=>corpus.reindexar({id:d.id,revisao:1}),status(503));
 assert.equal(fs.readFileSync(arq(),'utf8'),JSON.stringify(corrompido));
 fs.renameSync(arq(),arq()+'.reserva');
 fs.symlinkSync(arq()+'.reserva',arq());
 assert.throws(()=>corpus.listar(),status(503));
 assert(fs.lstatSync(arq()).isSymbolicLink());
});
