// r24 · "Adicionar modelo": detecção em loopback, teste de uma resposta curta, cartão do endereço de fora, trava de confidencial.
// Servidores falsos em 127.0.0.1; nada sai desta máquina. Rodar: node --test teste/r24_modelo_local_teste.mjs
import { clica } from './_confirmacao.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarFontes, RECUSA_CONFIDENCIAL } from '../servidor/fontes/fontes.mjs';
import { cofreDeMemoria } from '../servidor/fontes/cofre.mjs';
import { criarLocais, PORTAS, HOSTS_LOOPBACK, LIMITES, lerLimitado } from '../servidor/fontes/locais.mjs';
import { subirFalso } from './_modelo_falso.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'r24-modelo-')); after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };
const novo = (extra = {}, locaisExtra = {}) => { const arquivo = path.join(TMP, `f-${Math.random().toString(36).slice(2)}.json`);
  const f = criarFontes({ arquivo, cofre: cofreDeMemoria(), ...extra }); return { f, arquivo, l: criarLocais({ fontes: f, hosts: ['127.0.0.1'], limites: { deteccaoMs: 300, testeMs: 600 }, ...locaisExtra }) }; };
const abertos = []; const sobe = async (o) => { const s = await subirFalso(o); abertos.push(s); return s; }; after(async () => { for (const s of abertos) await s.fecha(); });
const portaFechada = async () => { const s = await subirFalso(); const p = s.porta; await s.fecha(); return p; };

test('constantes: portas usuais e só loopback', () => {
  for (const p of [11434, 1234, 8080, 8000, 8091, 1337]) assert.ok(PORTAS.some((x) => x.porta === p), `falta a porta ${p}`);
  assert.deepEqual([...HOSTS_LOOPBACK], ['127.0.0.1', '[::1]']);
});

test('detectar: acha o servidor que fala /v1/models, ignora porta fechada, redirecionador, gigante e lento', async () => {
  const bom = await sobe({ modelos: ['a', 'b'] }), redir = await sobe({ modo: 'redireciona' }), grande = await sobe({ modo: 'enorme' }), lento = await sobe({ modo: 'lento' });
  const { l } = novo({}, { portas: [bom, redir, grande, lento].map((s, i) => ({ porta: s.porta, programa: `P${i}` })).concat([{ porta: await portaFechada(), programa: 'Fechado' }]) });
  const t0 = Date.now(), r = await l.detectar();
  assert.ok(Date.now() - t0 < 2000, 'a detecção tem de ser rápida (prazo curto)');
  assert.deepEqual(r.achados.map((a) => a.programa), ['P0']);
  assert.deepEqual(r.achados[0].modelos, ['a', 'b']); assert.equal(r.achados[0].base, `http://127.0.0.1:${bom.porta}/v1`); assert.equal(r.achados[0].cadastrado, null);
  assert.equal(redir.pedidos.length >= 1, true);
});

test('detectar: só fala com loopback (todo endereço pedido é 127.0.0.1 ou ::1) e nunca com a porta do próprio app', async () => {
  const urls = []; const espia = async (u) => { urls.push(String(u)); throw new Error('sem rede'); };
  const f = criarFontes({ arquivo: path.join(TMP, 'espia.json'), cofre: cofreDeMemoria() });
  const l = criarLocais({ fontes: f, buscar: espia, exceto: [8080] });
  const r = await l.detectar(); assert.equal(r.achados.length, 0);
  assert.equal(urls.length, (PORTAS.length - 1) * 2);
  for (const u of urls) assert.match(u, /^http:\/\/(127\.0\.0\.1|\[::1\]):\d+\/v1\/models$/);
  assert.ok(!urls.some((u) => u.includes(':8080')), 'a própria porta do app foi sondada');
});

test('detectar: marca o que a pessoa já cadastrou', async () => {
  const s = await sobe({}); const { f, l } = novo({}, { portas: [{ porta: s.porta, programa: 'X' }] });
  const a = await f.adicionar({ nome: 'Meu', tipo: 'local', base: `http://127.0.0.1:${s.porta}/v1` });
  assert.equal((await l.detectar()).achados[0].cadastrado, a.fonte.id);
});

test('testar: uma resposta curta em frase de leigo; texto do modelo é dado (chave que ele ecoar sai mascarada)', async () => {
  const s = await sobe({ modelos: ['llama-falso'] }); const { f, l } = novo();
  const a = await f.adicionar({ nome: 'Meu', tipo: 'local', base: `http://127.0.0.1:${s.porta}/v1`, modelo: 'llama-falso' });
  const r = await l.testar({ id: a.fonte.id });
  assert.equal(r.teste.ok, true); assert.match(r.teste.explicacao, /^Funcionou: 127\.0\.0\.1:\d+ respondeu em /); assert.equal(r.teste.resposta, 'ok');
  const corpo = JSON.parse(s.pedidos.find((p) => p.metodo === 'POST').corpo); assert.equal(corpo.max_tokens, 16); assert.equal(corpo.stream, false);
  const s2 = await sobe({ modo: 'injecao', modelos: ['m'] }); const b = await f.adicionar({ nome: 'Inj', tipo: 'local', base: `http://127.0.0.1:${s2.porta}/v1`, modelo: 'm' });
  const ri = await l.testar({ id: b.fonte.id }); assert.equal(ri.teste.ok, true); assert.ok(!ri.teste.resposta.includes('FALSA1234567890'), 'chave ecoada pelo modelo apareceu'); assert.ok(ri.teste.resposta.length <= LIMITES.textoMax);
});

test('testar: sem modelo escolhido, modelo que não existe, lento, gigante, redirecionamento, porta fechada — frases claras, sem caminho', async () => {
  const { f, l } = novo(); const cad = async (s, modelo) => (await f.adicionar({ nome: `S${Math.random().toString(36).slice(2, 6)}`, tipo: 'local', base: `http://127.0.0.1:${s.porta}/v1`, ...(modelo ? { modelo } : {}) })).fonte.id;
  const bom = await sobe({ modelos: ['m1'] });
  assert.equal((await l.testar({ id: await cad(bom) })).teste.classe, 'modelo');
  const sem = await l.testar({ id: await cad(bom, 'nao-existe') }); assert.equal(sem.teste.classe, 'modelo'); assert.match(sem.teste.explicacao, /não conhece o modelo/);
  const lento = await sobe({ modo: 'lento', modelos: ['m'] }), rl = await l.testar({ id: await cad(lento, 'm') }); assert.equal(rl.teste.classe, 'sem_resposta'); assert.match(rl.teste.explicacao, /Sem resposta em/);
  const gr = await sobe({ modo: 'enorme', modelos: ['m'] }), rg = await l.testar({ id: await cad(gr, 'm') }); assert.equal(rg.teste.classe, 'grande'); assert.equal(rg.teste.ok, false);
  const fora = await sobe({ modelos: ['m'] }), redir = await sobe({ modo: 'redireciona', modelos: ['m'], destinoRedirect: `http://127.0.0.1:${fora.porta}/v1/chat/completions` });
  const rr = await l.testar({ id: await cad(redir, 'm') }); assert.equal(rr.teste.classe, 'endereco'); assert.match(rr.teste.explicacao, /nada foi seguido/); assert.equal(fora.pedidos.length, 0, 'o redirecionamento foi seguido');
  const morta = await portaFechada(), id = (await f.adicionar({ nome: 'Morta', tipo: 'local', base: `http://127.0.0.1:${morta}/v1`, modelo: 'm' })).fonte.id, rm = await l.testar({ id });
  assert.equal(rm.teste.ok, false); assert.match(rm.teste.explicacao, /Não há nada escutando/);
  for (const r of [rl, rg, rr, rm]) assert.ok(!/\/home|\/tmp|node_modules|at .*:\d+:\d+|Error:/.test(r.teste.explicacao), `vazou caminho/pilha: ${r.teste.explicacao}`);
});

test('testar: só endereço cadastrado (não vira varredura de endereço solto)', async () => {
  const { l } = novo(); const e = await pega(() => l.testar({ id: 'nao-existe' })); assert.equal(e.status, 404);
  const e2 = await pega(() => l.testar({ base: 'http://127.0.0.1:1/v1' })); assert.equal(e2.status, 404);
});

test('endereço que NÃO é deste computador pede o cartão; loopback não; confidencial nunca usa o de fora', async () => {
  const { f } = novo({ marcaDe: (c) => (c === 'conf' ? ['confidencial'] : []) });
  const loc = await f.adicionar({ nome: 'Aqui', tipo: 'local', base: 'http://127.0.0.1:11434/v1' }); assert.equal(loc.fonte.local, true);
  for (const base of ['http://192.168.0.20:1234/v1', 'http://servidor-da-sala:8000/v1', 'http://127.0.0.1.exemplo.com:1234/v1', 'http://localhost.exemplo.com/v1']) {
    const p = await pega(() => f.adicionar({ nome: `R${base.length}`, tipo: 'local', base })); assert.equal(p.status, 428, base);
    assert.match(p.extra.resumo, /NÃO é deste computador/); assert.match(p.extra.resumo, /ENVIADO para o outro computador/); assert.match(p.extra.resumo, /confidencial nunca usa/);
  }
  assert.equal((await pega(() => f.adicionar({ nome: 'Rx', tipo: 'local', base: 'http://192.168.0.20:1234/v1', confirmacao: 'sim' }))).status, 428, 'confirmação inventada não vale');
  const p = await pega(() => f.adicionar({ nome: 'Remoto', tipo: 'local', base: 'http://192.168.0.20:1234/v1' }));
  const ok = await f.adicionar({ nome: 'Remoto', tipo: 'local', base: 'http://192.168.0.20:1234/v1', confirmacao: clica(p.extra) }); assert.equal(ok.fonte.local, false);
  await f.ligar({ id: ok.fonte.id, ligada: true }); await f.ligar({ id: loc.fonte.id, ligada: true });
  const e = await pega(() => f.exigeUso({ fonte: ok.fonte.id, conversa: 'conf' })); assert.equal(e.status, 403); assert.equal(e.message, RECUSA_CONFIDENCIAL);
  assert.equal(f.exigeUso({ fonte: loc.fonte.id, conversa: 'conf' }).local, true);
  const cat = await f.catalogo({ conversa: 'conf' }); assert.ok(!cat.grupos.some((g) => g.id === ok.fonte.id), 'o servidor de fora aparece em conversa confidencial');
});

test('adicionar: nome do modelo digitado vira a lista inicial; nome inválido é recusado; servidor local não leva chave', async () => {
  const { f } = novo(); const a = await f.adicionar({ nome: 'Com modelo', tipo: 'local', base: 'http://127.0.0.1:8080/v1', modelo: 'qwen2.5:7b' });
  assert.deepEqual(a.fonte.modelos.map((m) => m.id), ['qwen2.5:7b']);
  assert.equal((await pega(() => f.adicionar({ nome: 'Ruim', tipo: 'local', base: 'http://127.0.0.1:8080/v1', modelo: 'a b;rm -rf' }))).status, 400);
  assert.equal((await pega(() => f.adicionar({ nome: 'Chave', tipo: 'local', base: 'http://127.0.0.1:8080/v1', chave: 'abcdefghijk' }))).status, 400);
});

test('nenhuma chave em lugar nenhum: o arquivo de cadastro de uma fonte local não tem campo de chave', async () => {
  const { f, arquivo } = novo(); await f.adicionar({ nome: 'Aqui', tipo: 'local', base: 'http://127.0.0.1:1234/v1', modelo: 'm' });
  const txt = fs.readFileSync(arquivo, 'utf8'); assert.ok(!/chave|secret|token|authorization/i.test(txt.replace(/"tem_chave"/g, '')), txt);
});

test('teto de leitura sem rede: corpo maior não é retornado', async () => {
  assert.deepEqual(await lerLimitado(new Response('abcde'), 4), { grande: true });
  assert.deepEqual(await lerLimitado(new Response('abcd'), 4), { texto: 'abcd' });
});
