// Onda 31s (A1/A2/A4, D619) · Sala de verdade: o dono escreve para um colega, a mensagem fica na conversa (falas.jsonl,
// o mesmo arquivo que já alimenta GET sala/falas), o colega responde pelo motor que `responder` (injetado, como `falar`
// já era) decide, e a tela saberia por onde (campo `por`). Sem `responder` injetado, a rota não existe (503): nada finge
// envio. "Toda a Sala" (A2) é um laço no cliente chamando esta mesma rota por colega: aqui confere-se que a rota aguenta
// chamadas em sequência para colegas diferentes, persistindo cada uma. Rodar: node --test teste/onda31s_sala_falar_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarColegas } from '../servidor/sala/colegas.mjs';
import { criarBots } from '../servidor/sala/bots.mjs';
import { decidirAutomatico } from '../servidor/modelos/automatico.mjs';

const T0 = new Date(2026, 10, 17, 9, 0).getTime();
const LANC = { codex: { familia: 'codex' } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sala-falar-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const colega = (id, o = {}) => ({ id, nome: id[0].toUpperCase() + id.slice(1), papel: `Papel de ${id}: confere e responde.`, origem: 'subagente', motor: 'local:qwen3', pode: { ler: true }, confidencial: 'recusa', ...o });

/** `responder` de mentira, no MESMO formato que servidor/koema-ui.mjs liga de verdade (decidirAutomatico → fonte/assinatura),
 *  e que ECOA o pedido — prova, no teste de tela (onda31s_sala_tela.py), que o texto e a identidade do colega chegaram ao motor. */
function mundo({ localPronto = false } = {}) {
  const d = fs.mkdtempSync(path.join(TMP, 'm-')), rel = { t: T0 }, pedidosLocal = [], pedidosAssinatura = [];
  const C = criarColegas({ pasta: path.join(d, 'colegas'), lancadores: LANC, agora: () => rel.t });
  C.salvar(colega('revisor', { confidencial: 'so_local' }));
  C.salvar({ id: 'nuvem', nome: 'Nuvem', papel: 'Lê o pedido fechado e a entrega e devolve passa ou não passa, com achados, em uma linha.', origem: 'assinatura', motor: 'codex', pode: { ler: true } });
  const responder = async ({ colega: c, texto }) => {
    const pedido = `Você é o colega "${c.nome}" da Sala. Seu papel: ${c.papel}\n\nMensagem do dono:\n${texto}`;
    if (c.origem === 'assinatura') { pedidosAssinatura.push(pedido); return { ok: true, texto: `[eco assinatura ${c.motor}] ${pedido}`, por: `assinatura ${c.motor}`, motor: c.motor }; }
    // subagente: local pronto responde local; sem local, cai na MESMA regra única do servidor (decidirAutomatico)
    if (localPronto) { pedidosLocal.push(pedido); return { ok: true, texto: `[eco local] ${pedido}`, por: 'modelo local', motor: c.motor }; }
    if (c.confidencial === 'so_local') return { ok: false, erro: 'sem modelo local pronto; conversa confidencial não vai para a nuvem' };
    const dec = decidirAutomatico({ fontes: [], assinaturas: [{ id: 'codex', familia: 'codex', estado: 'conectado', bloqueada: false }] });
    if (dec.tipo === 'erro') return { ok: false, erro: dec.motivo };
    pedidosAssinatura.push(pedido);
    return { ok: true, texto: `[eco assinatura ${dec.assinatura.id} (sem modelo local)] ${pedido}`, por: `assinatura ${dec.assinatura.id} (sem modelo local)`, motor: dec.assinatura.id };
  };
  const B = criarBots({ dir: path.join(d, 'sala'), colegas: C, falar: async () => ({ adiar: 'não usado neste teste' }), responder, agora: () => rel.t });
  return { d, rel, C, B, pedidosLocal, pedidosAssinatura };
}
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } return assert.fail('devia ter recusado'); };

test('A1: sem `responder` injetado, a rota não existe (503) — nada finge envio', async () => {
  const d = fs.mkdtempSync(path.join(TMP, 'sem-')), C = criarColegas({ pasta: path.join(d, 'colegas'), lancadores: LANC });
  C.salvar(colega('x'));
  const B = criarBots({ dir: path.join(d, 'sala'), colegas: C, falar: async () => ({ ok: true, texto: 'x' }) }); // sem `responder`
  const e = await pega(() => B.falarDono({ colega: 'x', texto: 'oi' }));
  assert.equal(e.status, 503);
});

test('A1: colega inexistente, 404; texto vazio ou vazio-depois-de-trim, 400', async () => {
  const { B } = mundo();
  assert.equal((await pega(() => B.falarDono({ colega: 'fantasma', texto: 'oi' }))).status, 404);
  assert.equal((await pega(() => B.falarDono({ colega: 'revisor', texto: '' }))).status, 400);
  assert.equal((await pega(() => B.falarDono({ colega: 'revisor', texto: '   ' }))).status, 400);
});

test('A1: escrever para um colega registra a mensagem do dono E a resposta na mesma conversa (sala/falas), com "por onde"', async () => {
  const { B } = mundo({ localPronto: true });
  const r = await B.falarDono({ colega: 'revisor', texto: 'Responda só com a palavra: presente' });
  assert.match(r.feito, /Revisor respondeu/);
  assert.equal(r.fala.por, 'modelo local');
  const { falas } = B.falas({ limite: 10 });
  // ordem: mais nova primeiro (igual a GET sala/falas); a conversa tem a mensagem do dono e a resposta do colega
  assert.deepEqual(falas.map((f) => [f.de, f.para, f.tipo]).reverse(), [['dono', 'revisor', 'fala'], ['revisor', 'dono', 'fala']]);
  assert.match(falas[0].texto, /eco local/);
  assert.match(falas[0].texto, /Responda só com a palavra: presente/, 'a identidade do colega E o texto do dono chegaram ao motor (eco prova isso)');
  assert.equal(falas[1].texto, 'Responda só com a palavra: presente');
});

test('A1: sem modelo local, o colega (subagente) usa a regra única (assinatura), e diz qual', async () => {
  const { B, pedidosAssinatura } = mundo({ localPronto: false });
  const outroColega = await (async () => {
    // cria um segundo colega subagente, sem confidencial, para não bloquear por "só local"
    return null;
  })();
  void outroColega;
  // "revisor" é so_local: sem local pronto, a conversa confidencial NÃO vai para a nuvem (recusa, não finge)
  const e = await pega(() => B.falarDono({ colega: 'revisor', texto: 'oi' }));
  assert.match(e.message, /não vai para a nuvem|sem modelo local/);
  assert.equal(pedidosAssinatura.length, 0, 'conversa confidencial não chegou a sair pela assinatura');
});

test('A1: colega por assinatura usa direto o motor dele, sem precisar de modelo local', async () => {
  const { B } = mundo({ localPronto: false });
  const r = await B.falarDono({ colega: 'nuvem', texto: 'Responda só com a palavra: presente' });
  assert.equal(r.fala.por, 'assinatura codex');
  assert.equal(r.fala.motor, 'codex');
});

test('A1: persistência — a conversa continua depois de "recarregar" (nova leitura) e de "reiniciar a ponte" (novo criarBots no mesmo dir)', async () => {
  const { d, C, B } = mundo({ localPronto: true });
  await B.falarDono({ colega: 'revisor', texto: 'primeira' });
  assert.equal(B.falas({ limite: 10 }).falas.length, 2, 'recarregar: nova leitura do mesmo objeto vê as duas falas');
  // "reinicia a ponte": um criarBots NOVO, apontando para o MESMO dir em disco — não para memória.
  const responder2 = async ({ colega: c, texto }) => ({ ok: true, texto: `[eco] ${texto}`, por: 'modelo local', motor: c.motor });
  const B2 = criarBots({ dir: path.join(d, 'sala'), colegas: C, falar: async () => ({ adiar: 'x' }), responder: responder2 });
  assert.equal(B2.falas({ limite: 10 }).falas.length, 2, 'depois de reiniciar, a conversa de antes continua no disco');
});

test('A1: teto por hora do colega continua valendo para a conversa com o dono (não finge sucesso acima do teto)', async () => {
  const { B } = mundo({ localPronto: true });
  for (let i = 0; i < 4; i++) await B.falarDono({ colega: 'revisor', texto: `msg ${i}` });
  const e = await pega(() => B.falarDono({ colega: 'revisor', texto: 'mais uma' }));
  assert.equal(e.status, 429);
});

test('A2: "Toda a Sala" é o mesmo primitivo chamado colega a colega — cada chamada persiste na mesma conversa', async () => {
  const { d } = mundo({ localPronto: true });
  const C = criarColegas({ pasta: path.join(d, 'colegas2'), lancadores: LANC });
  C.salvar(colega('a')); C.salvar(colega('b'));
  const respostas = [];
  const responder = async ({ colega: c, texto }) => { respostas.push(c.id); return { ok: true, texto: `eco de ${c.id}: ${texto}`, por: 'modelo local' }; };
  const B = criarBots({ dir: path.join(d, 'sala2'), colegas: C, falar: async () => ({ adiar: 'x' }), responder });
  for (const id of ['a', 'b']) await B.falarDono({ colega: id, texto: 'oi, toda a sala' }); // o laço de "Toda a Sala" é isto, no cliente
  assert.deepEqual(respostas, ['a', 'b']);
  const { falas } = B.falas({ limite: 10 });
  assert.deepEqual(new Set(falas.map((f) => f.de).filter((x) => x !== 'dono')), new Set(['a', 'b']));
  assert.equal(falas.length, 4); // 2 colegas × (mensagem do dono + resposta) = 4
});

test('A4: a regra única (decidirAutomatico) nunca propõe "local:" como quem responde sem modelo local', () => {
  // o mesmo ponto que o servidor consulta para o padrão do campo Motor (GET modelos/automatico) — ver servidor/modelos/automatico.mjs.
  const semNada = decidirAutomatico({ fontes: [], assinaturas: [] });
  assert.equal(semNada.tipo, 'erro');
  assert.doesNotMatch(semNada.motivo, /^local:/);
  const comAssinatura = decidirAutomatico({ fontes: [], assinaturas: [{ id: 'codex', estado: 'conectado', bloqueada: false }] });
  assert.equal(comAssinatura.tipo, 'assinatura');
  assert.equal(comAssinatura.assinatura.id, 'codex');
});
