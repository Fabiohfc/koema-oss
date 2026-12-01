// Onda servidor 2 · "Koema do app sem menu de opções". MOTOR SIMULADO (roteiro), kernel e quadro de mentira, casa em pasta temporária.
// O que dá para provar sem modelo: (1) o texto das instruções que chega ao motor, em cada modo, no harness simples e no de contexto contínuo
// (o da ponte); (2) o caminho de registro da falta: em escrita a pendência só nasce pelo cartão; em só leitura não nasce.
// O que NÃO dá para provar aqui: que um modelo de verdade obedece à regra. As 5 perguntas de prova estão em PENDENTE_TELA.md.
// Rodar: node --test teste/harness_sem_menu_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness, SISTEMA, REGRA_FUNCAO_AUSENTE, REGISTRO_DA_FALTA } from '../servidor/harness/harness.mjs';
import { criarHarnessContinuo } from '../servidor/harness/contexto/contexto.mjs';
import { clica } from './_confirmacao.mjs';


const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sem-menu-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) }), diz = (t) => ({ tipo: 'texto', delta: t });
const FALTA = 'Função pedida que o app não tem: exportar a conversa em PDF';

function mundo(cria = criarHarness) {
  const casa = fs.mkdtempSync(path.join(TMP, 'casa-')), quadro = { pendencias: [] }, kernel = [], pedidos = [], passos = [];
  for (const d of ['.koema', '.claude', 'Koema-area']) fs.mkdirSync(path.join(casa, d), { recursive: true });
  const h = cria({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, sincronizadas: { pastas: [], falhas: [] },
    motor: async function* ({ mensagens, ferramentas }) { pedidos.push({ sistema: mensagens[0].content, ferramentas: ferramentas.map((f) => f.function.name) }); yield* (passos.shift() ?? [diz('(fim do roteiro)')]); },
    leitura: { quadro: { descricao: 'quadro (teste)', parametros: {}, roda: () => quadro, resumo: () => 'quadro lido' } },
    efeitos: { lerQuadro: () => structuredClone(quadro), kernel: async (nome, args) => { kernel.push({ nome, args }); if (nome === 'koema_quadro') quadro.pendencias.push({ texto: args.texto }); return { ok: true, dado: {} }; } } });
  const turno = async (s, ...p) => { passos.push(...p); h.enviar(s, 'dá para exportar a conversa em PDF?'); await h.espera(s); return h.desde(s).projecoes; };
  return { h, casa, quadro, kernel, pedidos, turno };
}

test('texto das instruções: a regra está nos três modos, com o caminho de registro certo em cada um, e não pede menu', () => {
  for (const modo of ['leitura', 'escrita_aprovada', 'controle_total']) {
    assert.ok(SISTEMA[modo].includes(REGRA_FUNCAO_AUSENTE), `${modo}: falta a regra`);
    assert.match(SISTEMA[modo], /função que este app não tem, responda em uma linha o que existe e o que falta/);
    assert.match(SISTEMA[modo], /Nunca termine a resposta com pergunta de múltipla escolha nem com lista de opções/);
  }
  assert.ok(SISTEMA.leitura.endsWith(REGISTRO_DA_FALTA.leitura)); assert.ok(!SISTEMA.leitura.includes('criar_pendencia'), 'em só leitura a instrução não manda registrar');
  for (const modo of ['escrita_aprovada', 'controle_total']) { assert.ok(SISTEMA[modo].endsWith(REGISTRO_DA_FALTA.escrita)); assert.match(SISTEMA[modo], /criar_pendencia \(o cartão de aprovação aparece na tela\)/); }
  assert.match(SISTEMA.controle_total, /Controle total está ligado/, 'o texto próprio do Controle total continua lá');
  const nova = REGRA_FUNCAO_AUSENTE + REGISTRO_DA_FALTA.leitura + REGISTRO_DA_FALTA.escrita;
  assert.match(nova, /o dono perguntar/); assert.ok(!/[~/\\]/.test(nova), 'a regra nova fala em "o dono" e não leva caminho');
});

for (const [nome, cria] of [['harness simples', criarHarness], ['harness de contexto contínuo (o da ponte)', criarHarnessContinuo]]) {
  test(`${nome} · só leitura: a regra chega ao motor; a pendência não é oferecida e, pedida mesmo assim, é recusada sem tocar no quadro`, async () => {
    const m = mundo(cria), s = m.h.novaSessao().sessao;
    const p = await m.turno(s, [chama('criar_pendencia', { texto: FALTA })], [diz('Exportar em PDF não existe; existe exportar a trajetória em texto. Não ficou registrado.')]);
    assert.ok(m.pedidos[0].sistema.includes(REGRA_FUNCAO_AUSENTE + REGISTRO_DA_FALTA.leitura), 'o bloco de sistema que o motor recebeu traz a regra do modo');
    assert.ok(!m.pedidos[0].ferramentas.includes('criar_pendencia'));
    assert.deepEqual(p.chamadas.map((c) => [c.nome, c.ok, c.codigo]), [['criar_pendencia', false, 403]]);
    assert.equal(p.aprovacoes.length, 0, 'nem cartão'); assert.deepEqual(m.quadro.pendencias, []); assert.deepEqual(m.kernel, []);
    assert.equal(p.turnos[0].estado, 'completed');
  });

  test(`${nome} · escrita com aprovação: a falta vira pendência só pelo cartão; negado, não nasce`, async () => {
    const m = mundo(cria), s = m.h.novaSessao().sessao; m.h.definirModo(s, 'escrita_aprovada');
    // o modelo pede a pendência (o turno para no cartão); respondido o cartão, fecha em uma linha
    const p1 = await m.turno(s, [chama('criar_pendencia', { texto: FALTA })], [diz('Exportar em PDF não existe; existe exportar a trajetória em texto. Ficou registrado como pendência.')]);
    assert.ok(m.pedidos[0].sistema.includes(REGRA_FUNCAO_AUSENTE + REGISTRO_DA_FALTA.escrita)); assert.ok(m.pedidos[0].ferramentas.includes('criar_pendencia'));
    assert.equal(p1.status, 'waiting_approval'); assert.deepEqual(m.quadro.pendencias, [], 'antes da resposta ao cartão nada existe');
    const a = p1.aprovacoes.find((x) => x.estado === 'pendente');
    assert.equal(a.ferramenta, 'criar_pendencia');
    // como a tela: a primeira resposta volta 428 com o texto exato do cartão; a segunda o devolve igual
    const responde = async (id, escolha) => { let texto, token; try { m.h.responderAprovacao(id, { escolha }); } catch (e) { assert.equal(e.status, 428); texto = e.extra.resumo; token = clica(e.extra); } m.h.responderAprovacao(id, { escolha, texto: token }); await m.h.espera(s); return texto; };
    assert.ok((await responde(a.id, 'uma_vez')).includes(FALTA), 'o cartão mostra o texto exato da pendência');
    assert.deepEqual(m.quadro.pendencias, [{ texto: FALTA }]); assert.deepEqual(m.kernel.map((k) => k.nome), ['koema_quadro']);
    assert.deepEqual(m.h.desde(s).projecoes.chamadas.at(-1).ok, true);
    // negado: não nasce
    const p2 = await m.turno(s, [chama('criar_pendencia', { texto: `${FALTA} (segunda)` })]);
    const b = p2.aprovacoes.find((x) => x.estado === 'pendente');
    await responde(b.id, 'negar');
    assert.equal(m.quadro.pendencias.length, 1); assert.equal(m.h.desde(s).projecoes.chamadas.at(-1).negado, true);
  });
}
