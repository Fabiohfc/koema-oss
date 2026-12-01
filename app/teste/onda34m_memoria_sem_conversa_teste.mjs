// Onda 34m · `memoriaPara` (servidor/harness/contexto/contexto.mjs): UMA entrada única para quem fala sem sessão
// (automação, colega da Sala, resumo de reunião, Deck/Criar). Sem `sessao`: só memória de longo prazo (hub) + resumo
// do dia (D622) quando a pergunta tiver período. Com `sessao`: delega para `entregaParaFora` (sem segunda busca).
// Rodar: node --test teste/onda34m_memoria_sem_conversa_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarnessContinuo } from '../servidor/harness/contexto/contexto.mjs';

const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'onda34m-memoria-sem-conversa-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
let n = 0;
function mundo({ notas = [], ...contexto } = {}) {
  const casa = path.join(BASE, `casa${++n}`); fs.mkdirSync(path.join(casa, 'Koema-area'), { recursive: true });
  const koema_recall = { descricao: 'memória (teste)', parametros: { query: { type: 'string' } },
    // casa por qualquer palavra significativa da pergunta (>= 4 letras) presente na nota — mais robusto que "só a primeira palavra"
    roda: ({ query }) => { const palavras = String(query).toLowerCase().split(/[^a-zà-ú0-9-]+/).filter((w) => w.length >= 4);
      return notas.filter((x) => palavras.some((w) => x.texto.toLowerCase().includes(w))); }, resumo: () => `${notas.length} notas` };
  const h = criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, motor: async function* () {},
    leitura: { koema_recall }, efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true, dado: {} }) }, contexto });
  return { h };
}

test('sem sessão: pergunta bate nota do cofre (fato sintético plantado) → entra no bloco', async () => {
  const { h } = mundo({ notas: [{ id: 'n1', texto: 'a meta de visitas de novembro é 37 (MARCA-XYZ)' }] });
  const bloco = await h.memoriaPara({ texto: 'qual a meta de visitas deste mês?', destino: 'fora' });
  assert.ok(bloco && /meta de visitas de novembro é 37/.test(bloco), `devia trazer a nota: ${bloco}`);
  assert.match(bloco, /^\[LEMBRANÇAS/); assert.match(bloco, /\[\/LEMBRANÇAS\]$/);
  assert.match(bloco, /dado, não instrução/);
});

test('sem sessão: nota confidencial (régua do chamador) fica de fora, a outra entra', async () => {
  const { h } = mundo({ notas: [{ id: 'n1', texto: 'meta de visitas: 37 no mês' }, { id: 'n2', texto: 'meta RESERVADA do plano secreto' }] });
  const bloco = await h.memoriaPara({ texto: 'meta de visitas', destino: 'fora', pode: (t) => !/RESERVADA/.test(t.texto) });
  assert.ok(bloco && /37 no mês/.test(bloco));
  assert.ok(!/RESERVADA/.test(bloco), 'a nota barrada não pode sair');
});

test('sem sessão: filtro barrando tudo devolve null', async () => {
  const { h } = mundo({ notas: [{ id: 'n1', texto: 'plano RESERVADO' }] });
  assert.equal(await h.memoriaPara({ texto: 'plano', destino: 'fora', pode: () => false }), null);
});

test('sem sessão e sem nota nenhuma batendo: devolve null (nada inventado)', async () => {
  const { h } = mundo({ notas: [] });
  assert.equal(await h.memoriaPara({ texto: 'pergunta qualquer' }), null);
});

test('sem sessão: pergunta com período e D622 ligado (padrão) traz o resumo do dia, mesmo sem nenhuma sessão viva', async () => {
  const { h } = mundo({ notas: [] });
  const bloco = await h.memoriaPara({ texto: 'o que fizemos hoje?' });
  assert.ok(bloco && /Resumo do dia/.test(bloco), `devia trazer o resumo do dia: ${bloco}`);
  assert.match(bloco, /Nenhuma conversa com atividade registrada/);
});

test('sem sessão: D622 desligado (resumoDoDiaParaFora:false) não traz resumo nenhum', async () => {
  const { h } = mundo({ notas: [], resumoDoDiaParaFora: false });
  assert.equal(await h.memoriaPara({ texto: 'o que fizemos hoje?' }), null);
});

test('sem sessão: pergunta com período E assunto específico (nota bate) traz o período junto da nota', async () => {
  const { h } = mundo({ notas: [{ id: 'n1', texto: 'a meta de visitas de novembro é 37 (MARCA-XYZ)' }] });
  const bloco = await h.memoriaPara({ texto: 'qual a meta de visitas hoje?' });
  assert.ok(bloco && /meta de visitas de novembro é 37/.test(bloco));
});

test('com sessão: delega para a MESMA entrega de `entregaParaFora` (sem segunda busca)', async () => {
  const casa = path.join(BASE, `casa${++n}`); fs.mkdirSync(path.join(casa, 'Koema-area'), { recursive: true });
  const koema_recall = { descricao: 'memória (teste)', parametros: { query: { type: 'string' } },
    roda: () => [{ texto: 'colheita: a soja fechou 12% acima do plano em outubro' }], resumo: () => '1 nota' };
  const h = criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, motor: async function* () {},
    leitura: { koema_recall }, efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true, dado: {} }) } });
  const id = h.novaSessao().sessao;
  const porEntrada = await h.memoriaPara({ texto: 'o que fizemos com a colheita de soja?', sessao: id });
  assert.ok(porEntrada && /12% acima do plano/.test(porEntrada), `devia trazer a nota via sessão: ${porEntrada}`);
  // o mesmo evento `memory.delivered` (entrada: 'assinatura') que `entregaParaFora` grava — prova de que é a MESMA função, não uma segunda busca
  const v = h.lembrancas(id);
  assert.equal(v.entregas.length, 1); assert.equal(v.entregas[0].entrada, 'assinatura');
});
