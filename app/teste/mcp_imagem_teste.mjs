// Imagem devolvida por ferramenta MCP (ex.: koema-tela `tela_screenshot`) chega ao modelo como parte de imagem, ainda marcada como conteúdo
// de FORA (envelope + session.tainted). Servidor MCP SIMULADO local (teste/mcp_simulado_imagem.mjs) e motores falsos: sem rede, sem nuvem.
// Rodar: node --test teste/mcp_imagem_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clica } from './_confirmacao.mjs';
import { criarClienteMcp } from '../servidor/mcp/cliente.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { imagensDeFerramenta, AVISO_IMAGEM_FERRAMENTA } from '../servidor/fontes/visao.mjs';
import { paraAnthropic } from '../servidor/fontes/conversa.mjs';
import { motorAssinatura } from '../servidor/assinaturas/motor.mjs';

const SIM = fileURLToPath(new URL('./mcp_simulado_imagem.mjs', import.meta.url)), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-imagem-')), vivos = [];
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
after(() => { for (const c of vivos) c.encerrar(); });
const comToken = (fn, texto) => { let e; try { fn(texto); } catch (x) { e = x; } assert.equal(e?.status, 428, e?.message); return fn(clica(e.extra)); };
const confirma = async (fn, corpo) => { let e; try { await fn(corpo); } catch (x) { e = x; } assert.equal(e?.status, 428, e?.message); return fn({ ...corpo, confirmacao: clica(e.extra) }); };
async function mundo() {
  const dir = fs.mkdtempSync(path.join(TMP, 'm-'));
  const C = criarClienteMcp({ guardadas: () => ({ tela: { pedido: { tipo: 'local', comando: process.execPath, args: [SIM], variaveis: [] } } }), arquivo: path.join(dir, 'so_leitura.json'),
    limites: { inicioMs: 1500, chamadaMs: 1500, imagem: 1024 }, ambiente: { PATH: process.env.PATH, HOME: dir } });
  vivos.push(C); await confirma((c) => C.ligar(c), { nome: 'tela' });
  return { dir, C };
}
function harnessCom(m, passos) {
  const casa = fs.mkdtempSync(path.join(m.dir, 'casa-')); fs.mkdirSync(path.join(casa, 'Koema-area'));
  const pedidos = [];
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, sincronizadas: { pastas: [], falhas: [] }, leitura: m.C.leituras(),
    motor: async function* ({ mensagens }) { pedidos.push(structuredClone(mensagens)); for (const p of passos.shift() ?? [{ tipo: 'texto', delta: '(fim)' }]) yield p; },
    efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true }), mcp: m.C } });
  return { h, casa, pedidos, p: (s) => h.desde(s).projecoes };
}
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });
const semBase64NoDisco = (dir) => { for (const f of fs.readdirSync(dir, { recursive: true })) { const c = path.join(dir, f); if (fs.statSync(c).isFile()) assert.ok(!fs.readFileSync(c, 'latin1').includes(PNG.slice(0, 40)), `base64 da imagem gravado em ${f}`); } };

test('cliente: PNG válido sai como imagem (fora do texto); tipo falso, grande demais, base64 quebrado e GIF são recusados com aviso, sem quebrar', async () => {
  const m = await mundo(), chamar = (ferramenta) => m.C.chamar(m.C.confere({ servidor: 'tela', ferramenta }));
  const r = await chamar('tela');
  assert.equal(r.ok, true); assert.equal(r.imagens.length, 1); assert.equal(r.imagens[0].mime, 'image/png'); assert.equal(r.imagens[0].dados.toString('base64'), PNG);
  assert.match(r.texto, /^captura feita\n\[imagem 1: image\/png, 1 KiB, sha256 [0-9a-f]{12}\]$/); assert.ok(!r.texto.includes(PNG.slice(0, 20)), 'o base64 não entra no texto');
  for (const [f, motivo] of [['disfarce', /o conteúdo não é image\/png/], ['grande', /passa de 1 KiB/], ['b64ruim', /base64 inválido/], ['gif', /tipo "image\/gif"/]]) {
    const x = await chamar(f);
    assert.equal(x.ok, true, f); assert.equal(x.imagens, undefined, f); assert.match(x.texto, /^\[imagem recusada: /, f); assert.match(x.texto, motivo, f);
  }
  assert.equal(m.C.estado().conexoes[0].estado, 'conectado', 'recusa não derruba a conexão');
});

test('harness: mcp_chamar com imagem → a imagem chega ao motor na mensagem do resultado; envelope e session.tainted continuam; nada de base64 no disco', async () => {
  const m = await mundo();
  const x = harnessCom(m, [[chama('mcp_chamar', { servidor: 'tela', ferramenta: 'tela', argumentos: {} })], [{ tipo: 'texto', delta: 'vi a tela' }]]), s = x.h.novaSessao().sessao;
  x.h.definirModo(s, 'escrita_aprovada'); x.h.enviar(s, 'tire uma captura'); await x.h.espera(s);
  const a = x.p(s).aprovacoes[0]; comToken((t) => x.h.responderAprovacao(a.id, { escolha: 'uma_vez', texto: t }), a.texto); await x.h.espera(s);
  const p = x.p(s);
  assert.equal(p.status, 'idle'); assert.equal(p.contaminada, true); assert.deepEqual(p.fontes_externas, ['mcp:tela']);
  assert.ok(x.h.desde(s).eventos.some((e) => e.type === 'session.tainted' && e.payload.fonte === 'mcp:tela'));
  const tool = x.pedidos[1].find((msg) => msg.role === 'tool');
  assert.ok(Array.isArray(tool.content)); const [texto, imagem] = tool.content;
  assert.match(texto.text, /^⟦EXTERNO id=[a-f0-9]+ fonte=mcp:tela⟧\nConteúdo externo/); assert.match(texto.text, /captura feita/); assert.match(texto.text, /1 imagem\(ns\) deste resultado vai\(ão\) ao modelo/);
  assert.deepEqual(imagem, { type: 'image_url', image_url: { url: `data:image/png;base64,${PNG}` } });
  assert.ok(!p.chamadas[0].saida.includes(PNG.slice(0, 20)), 'o registro guarda só o texto');
  semBase64NoDisco(x.casa);

  // (1) OpenAI-compatível: o resultado fica texto e a imagem segue numa mensagem do usuário logo depois do bloco de resultados, com o aviso de fora
  const oa = imagensDeFerramenta(x.pedidos[1], 'mensagem').mensagens, i = oa.findIndex((msg) => msg.role === 'tool');
  assert.equal(typeof oa[i].content, 'string'); assert.match(oa[i].content, /imagem \(1\) segue na mensagem logo abaixo/); assert.match(oa[i].content, /⟦EXTERNO/);
  assert.deepEqual(oa[i + 1], { role: 'user', content: [{ type: 'text', text: AVISO_IMAGEM_FERRAMENTA }, imagem] }); assert.equal(oa.length, x.pedidos[1].length + 1);
  // (1) Anthropic: tool_result em texto e o bloco `image` em base64 na mesma mensagem do usuário
  const an = paraAnthropic(oa).messages.at(-1);
  assert.equal(an.role, 'user'); assert.equal(an.content[0].type, 'tool_result'); assert.match(an.content[0].content, /⟦EXTERNO/);
  assert.deepEqual(an.content.slice(1), [{ type: 'text', text: AVISO_IMAGEM_FERRAMENTA }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } }]);
  // motor que não lê imagem: só o texto, com o aviso; nenhuma parte de imagem sobra
  const sem = imagensDeFerramenta(x.pedidos[1], null).mensagens;
  assert.equal(sem.length, x.pedidos[1].length); assert.match(sem.find((msg) => msg.role === 'tool').content, /imagem não enviada: este motor não lê imagem/); assert.ok(!JSON.stringify(sem).includes('image_url'));
});

test('harness: mcp_ler (só leitura, sem cartão) também leva a imagem; o JSON da leitura não carrega os bytes', async () => {
  const m = await mundo(); await confirma(async (c) => m.C.soLeitura(c), { nome: 'tela', ferramenta: 'tela', so_leitura: true });
  const lida = await m.C.leituras().mcp_ler.roda({ servidor: 'tela', ferramenta: 'tela' });
  assert.equal(lida.imagens.length, 1); assert.ok(!JSON.stringify(lida).includes(PNG.slice(0, 20)), 'campo não enumerável: quem serializa não leva a imagem');
  const x = harnessCom(m, [[chama('mcp_ler', { servidor: 'tela', ferramenta: 'tela' })], [{ tipo: 'texto', delta: 'ok' }]]), s = x.h.novaSessao().sessao;
  x.h.enviar(s, 'olhe a tela'); await x.h.espera(s);
  const p = x.p(s), tool = x.pedidos[1].find((msg) => msg.role === 'tool');
  assert.equal(p.contaminada, true); assert.deepEqual(p.fontes_externas, ['mcp_ler']);
  assert.match(tool.content[0].text, /^⟦EXTERNO id=[a-f0-9]+ fonte=mcp_ler⟧/); assert.equal(tool.content[1].image_url.url, `data:image/png;base64,${PNG}`);
  semBase64NoDisco(x.casa);
  // turno seguinte: a imagem do turno anterior não volta a ser enviada
  x.h.enviar(s, 'e agora?'); await x.h.espera(s);
  assert.ok(!JSON.stringify(x.pedidos.at(-1)).includes('image_url'));
});

test('assinatura: Claude/Codex recebem a imagem do resultado como anexo (como as fotos do dono); lançador que não lê imagem fica só com o texto e o aviso', async () => {
  const historico = [{ role: 'user', content: 'tire uma captura' }, { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'mcp_chamar', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: [{ type: 'text', text: '⟦EXTERNO id=1 fonte=mcp:tela⟧ captura feita ⟦/EXTERNO id=1⟧' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${PNG}` } }] }];
  const roda = async (leImagem) => {
    const vistos = [];
    const assinaturas = { async* fluxo(corpo) { vistos.push(corpo); yield JSON.stringify({ texto: 'vi', chamadas: [] }); } };
    for await (const _ of motorAssinatura({ assinaturas, assinatura: 'claude', sessao: 's', leImagem })({ mensagens: historico, ferramentas: [] })) { /* consome */ }
    return vistos[0];
  };
  const com = await roda(true);
  assert.equal(com.imagens.length, 1); assert.equal(com.imagens[0].mime, 'image/png'); assert.equal(com.imagens[0].dados.toString('base64'), PNG);
  assert.match(com.mensagens[0].content, /imagem \(1\) vai anexada a este pedido/); assert.ok(!com.mensagens[0].content.includes(PNG.slice(0, 20)), 'o base64 não vai no texto do pedido');
  const sem = await roda(false);
  assert.deepEqual(sem.imagens, []); assert.match(sem.mensagens[0].content, /imagem não enviada: este motor não lê imagem/); assert.ok(!sem.mensagens[0].content.includes(PNG.slice(0, 20)));
});
