import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import { build } from 'esbuild';
import { criarEscolhaAssinatura } from '../servidor/assinaturas/escolha.mjs';
import { abrirLog } from '../servidor/harness/log.mjs';
const a = 's_0000000000000001', b = 's_0000000000000002';
const conta = { id: 'claude-8', nome: 'Claude Code · claude-8', nuvem: true };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seletor-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
test('retorno tardio de um turno legado não substitui clique explícito', async () => {
  const log = abrirLog(path.join(dir,'log.jsonl'), {sessao:a});
  const escolha = criarEscolhaAssinatura({ logDe: () => log, catalogo: async () => ({ assinaturas:[conta] }) });
  await escolha.definir({sessao:a,assinatura:null});
  log.acrescenta('ui.assinatura', {id:conta.id,estado:'fim'});
  assert.equal((await escolha.ler(a)).escolha, null);
});
async function carregarLoja(nome) {
  const alvo = path.join(dir, nome + '.cjs');
  await build({entryPoints:[fileURLToPath(new URL('../src/v2/conversas.ts', import.meta.url))], bundle:true, outfile:alvo, platform:'node',format:'cjs'});
  globalThis.window = {addEventListener(){}, setTimeout, clearTimeout, localStorage:{ getItem:()=>null }, location:{hash:'#/conversa'}};
  globalThis.document = {querySelector:()=>null};
  globalThis.location = { href: 'http://127.0.0.1:24664/' };
  return createRequire(import.meta.url)(alvo);
}

test('envio local espera escolha e a resposta do POST pertence à sessão clicada', async () => {
  const {loja, escolheAssinatura, enviar} = await carregarLoja('pendente');
  loja.id = a;
  let libera, bateu;
  const iniciada = new Promise(ok => { bateu = ok; });
  const rotas = [];
  globalThis.fetch = async url => {
    rotas.push(String(url));
    if(String(url).endsWith('/a/escolher')) {
      bateu(); await new Promise(ok=>{libera=ok;});
      return Response.json({escolha:conta});
    }
    return Response.json({}, {status:404});
  };
  const troca = escolheAssinatura(conta);
  await iniciada;
  await enviar('Mensagem com o seletor ainda salvando');
  loja.id = b;
  libera(); await troca;
  assert.deepEqual({fila:rotas.some(x=>x.endsWith('/fila/adicionar')), a:loja.assinatura[a]?.id, b:loja.assinatura[b]?.id},
    {fila:false,a:conta.id,b:undefined});
});

for (const assinatura of [false, true]) test('troca de conversa na abertura do envio ' + (assinatura ? 'de assinatura' : 'local'), async () => {
  const {loja, enviar, enviarAssinatura} = await carregarLoja('troca-' + assinatura);
  loja.id = a;
  if (assinatura) loja.assinatura[a] = conta;
  const posts = [];
  globalThis.fetch = async (url, init) => {
    if (init?.method === 'POST') posts.push(String(url));
    return Response.json({erro:'ensaio'}, {status:404});
  };
  const envio = assinatura ? enviarAssinatura('Texto de A') : enviar('Texto de A');
  loja.id = b;
  const resultado = await envio;
  assert.deepEqual(posts, []);
  assert.equal(resultado, false);
});

for (const antigaPrimeiro of [true, false]) test('abrir outra conversa conserva a escolha ao terminar primeiro a leitura ' + (antigaPrimeiro ? 'antiga' : 'nova'), async t => {
  const respostas = new Map();
  t.mock.method(globalThis, 'fetch', async url => {
    const u = new URL(url, 'http://127.0.0.1:24664');
    if (u.pathname.endsWith('/a/escolha')) {
      return new Promise(ok => respostas.set(u.searchParams.get('conversa'), () => ok(Response.json({escolha:conta}))));
    }
    if (u.pathname.endsWith('/h/sessao')) return Response.json({eventos:[], projecoes:{status:'idle', turnos:[], mensagens:[], ultimo_seq:0}});
    return Response.json({erro:'rota fora do ensaio'}, {status:404});
  });
  globalThis.EventSource = class { addEventListener() {} close() {} };
  const {abreConversa, loja, conferindoAssinatura} = await carregarLoja('abertura-' + antigaPrimeiro);
  const antiga = abreConversa(a);
  const nova = abreConversa(b);
  assert.equal(conferindoAssinatura(), true);
  if (antigaPrimeiro) {
    respostas.get(a)(); assert.equal(await antiga, null, 'abertura trocada não é falha');
    assert.equal(loja.id, b);
    assert.equal(conferindoAssinatura(), true);
    respostas.get(b)(); assert.equal(await nova, true);
  } else {
    respostas.get(b)(); assert.equal(await nova, true);
    respostas.get(a)(); assert.equal(await antiga, null, 'abertura trocada não é falha');
  }
  assert.equal(loja.id, b);
  assert.equal(loja.assinatura[b]?.id, conta.id);
  assert.equal(conferindoAssinatura(), false);
});
