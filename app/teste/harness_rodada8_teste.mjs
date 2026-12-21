// Rodada 8 · o que fecha os achados do auditor no servidor: "Nesta sessão" visível e cancelável, texto da regra com os nomes da tela,
// última medida de contexto guardada depois de compactar. MOTOR SIMULADO, relógio e casa de mentira em pasta temporária (não é apagada).
// Rodar: node --test teste/harness_rodada8_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarnessContinuo } from '../servidor/harness/contexto/contexto.mjs';
import { orcamento } from '../servidor/harness/contexto/contexto.mjs';
import { Recusa, exigeConfirmacao } from '../servidor/onda2/comum.mjs';
import { clica } from './_confirmacao.mjs';

const BASE = fs.realpathSync(fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'harness-rodada8-teste-')));
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });
const diz = (t) => ({ tipo: 'texto', delta: t });
function mundo() {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), raiz = path.join(casa, 'Koema-area'), relogio = { t: 1_800_000_000_000 }, passos = [];
  for (const d of ['.koema', 'Koema-area']) fs.mkdirSync(path.join(casa, d));
  fs.writeFileSync(path.join(casa, '.koema/trust.json'), '{"confiado":["kernel"]}\n');
  const motor = async function* () { for (const parte of passos.shift() ?? [diz('(fim)')]) yield parte; };
  const h = criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz, home: casa, leitura: {}, efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true, dado: {} }) },
    agora: () => relogio.t++, sincronizadas: { pastas: [], falhas: [] }, tarefas: false, sempre: true, motor });
  const m = { h, raiz, relogio, p: (s) => h.desde(s).projecoes };
  m.sessao = () => { const { sessao } = h.novaSessao(); h.definirModo(sessao, 'escrita_aprovada'); return sessao; };
  m.grava = async (s, nome) => { passos.length = 0; passos.push([chama('gravar_arquivo', { caminho: nome, conteudo: 'texto\n' })], [diz('feito')]); h.enviar(s, 'grave'); await h.espera(s); return m.p(s).aprovacoes.find((a) => a.estado === 'pendente'); };
  m.responde = async (s, a, escolha) => { respondeAprov(h, a.id, { escolha }); await h.espera(s); };
  return m;
}
const erro = (f) => { try { f(); } catch (e) { return e; } return assert.fail('esperava recusa'); };
// Onda 18e · o clique: sem confirmação o servidor volta 428 com `pedido`; o diálogo libera o token de uso único.
const tokenDo = (f) => { const e = erro(f); if (e?.status !== 428 || !e.extra?.pedido) throw e; return clica(e.extra); };
const respondeAprov = (h, id, corpo = {}, ...resto) => { try { return h.responderAprovacao(id, { ...corpo, texto: undefined }, ...resto); } catch (e) { if (e?.status !== 428 || !e.extra?.pedido) throw e; return h.responderAprovacao(id, { ...corpo, texto: clica(e.extra) }, ...resto); } };

test('"Nesta sessão": fica à vista (o quê e desde quando), aparece na lista de regras, e cancelar devolve o cartão', async () => {
  const m = mundo(), s = m.sessao(), outra = m.sessao();
  const a = await m.grava(s, 'a.md'); assert.ok(a, 'a primeira escrita pede o cartão');
  const antes = m.relogio.t;
  await m.responde(s, a, 'sessao');
  const p = m.p(s);
  assert.deepEqual(p.concessoes, ['gravar_arquivo']);
  assert.ok(p.concessoes_desde.gravar_arquivo >= antes && p.concessoes_desde.gravar_arquivo < m.relogio.t, 'a hora da permissão é a da resposta');
  assert.deepEqual(m.h.regras().nesta_sessao.map((x) => [x.sessao, x.ferramentas, x.desde]), [[s, ['gravar_arquivo'], p.concessoes_desde.gravar_arquivo]], 'a lista de regras mostra a conversa com "Nesta sessão"; a outra conversa não entra');
  assert.equal(await m.grava(s, 'b.md'), undefined, 'com a permissão em vigor a segunda escrita passa sem cartão');
  assert.ok(await m.grava(outra, 'c.md'), 'a permissão não vale em outra conversa');
  // cancelar
  const r = m.h.cancelarConcessoes(s);
  assert.deepEqual(r.canceladas, ['gravar_arquivo']);
  const ev = m.h.desde(s).eventos.at(-1);
  assert.deepEqual([ev.type, ev.origin], ['approval.session_revoked', 'tela'], 'o cancelamento é um evento da tela no registro');
  assert.deepEqual([m.p(s).concessoes, m.p(s).concessoes_desde, m.h.regras().nesta_sessao], [[], {}, []]);
  assert.ok(await m.grava(s, 'd.md'), 'depois de cancelar, a escrita volta a pedir o cartão');
  // cancelar sem nada em vigor não grava evento
  const n = m.h.desde(outra).eventos.length, e = erro(() => m.h.cancelarConcessoes(outra));
  assert.ok(e instanceof Recusa && e.status === 409);
  assert.equal(m.h.desde(outra).eventos.length, n);
});

test('cancelar nunca concede: o evento de cancelamento forjado no registro só tira permissão', async () => {
  const m = mundo(), s = m.sessao();
  m.h.logDe(s).acrescenta('approval.session_revoked', { ferramentas: ['gravar_arquivo'] }, { origem: 'servidor' });
  assert.deepEqual(m.p(s).concessoes, []);
  assert.ok(await m.grava(s, 'a.md'), 'continua pedindo o cartão');
});

test('texto da regra "Sempre": nomes da tela, sem nome técnico de ferramenta', async () => {
  const m = mundo(), s = m.sessao(), a = await m.grava(s, 'ata.md');
  const texto = tokenDo(() => m.h.responderAprovacao(a.id, { escolha: 'sempre', regra: { alcance: 'arquivo' } })); // clique no cartão
  const previa = erro(() => m.h.responderAprovacao(a.id, { escolha: 'sempre', texto, regra: { alcance: 'arquivo' } }));
  assert.equal(previa.status, 428, previa.message);
  const t = previa.extra.resumo;
  for (const trecho of ['Criar regra "Sempre" para gravar arquivo', `só o arquivo ${path.join(m.raiz, 'ata.md')}`, 'aparece em "Precisa de você"', 'Não vale em conversa que leu conteúdo de fora', 'Revogar: Configurações › Regras.']) assert.ok(t.includes(trecho), `o texto diz: ${trecho}\n${t}`);
  for (const fora of ['gravar_arquivo', 'precisa de mim', 'sessão']) assert.ok(!t.includes(fora), `o texto não usa "${fora}"`);
  // a confirmação continua presa ao texto exato: outro texto não cria a regra
  const outro = erro(() => m.h.responderAprovacao(a.id, { escolha: 'sempre', texto, regra: { alcance: 'arquivo' }, confirmacao_regra: tokenDo(() => exigeConfirmacao({}, t.replace('gravar arquivo', 'gravar_arquivo'))) }));
  assert.equal(outro.status, 409, 'texto diferente do que o servidor montou é recusado');
  assert.equal(erro(() => m.h.responderAprovacao(a.id, { escolha: 'sempre', texto, regra: { alcance: 'arquivo' }, confirmacao_regra: t })).status, 428, 'o eco do texto exato também não cria');
  assert.equal(m.h.regras().vigentes.length, 0);
});

test('medidor: depois de compactar, a última medida do motor continua disponível, com a hora e marcada como anterior', () => {
  const ev = [{ seq: 1, ts: 1000, type: 'step.end', payload: { contexto: 900, janela: 1000 } }];
  const antes = orcamento(ev);
  assert.deepEqual([antes.estado !== 'nao_medido', antes.ultima], [true, { uso: 900, fracao: 0.9, em: 1000, atual: true }]);
  const depois = orcamento([...ev, { seq: 2, ts: 2000, type: 'context.compacted', payload: {} }]);
  assert.deepEqual([depois.estado, depois.fracao, depois.ultima], ['nao_medido', null, { uso: 900, fracao: 0.9, em: 1000, atual: false }], 'o estado continua "não medido" (nunca estima), mas a última medida fica');
  assert.equal(orcamento([]).ultima, null);
});

test('"não lida" é resposta nova: o que a pessoa faz na tela depois de ler (cancelar "Nesta sessão", exportar) não marca a conversa de novo', async () => {
  const m = mundo(), s = m.sessao(), lida = () => m.h.precisaDeMim().sessoes.find((x) => x.sessao === s).lida;
  await m.responde(s, await m.grava(s, 'a.md'), 'sessao');
  assert.equal(lida(), false, 'resposta nova: não lida');
  m.h.marcarLida(s); assert.equal(lida(), true);
  m.h.cancelarConcessoes(s); m.h.exportarTrajetoria(s); m.h.logDe(s).acrescenta('ui.modelo', { linha: 'x' }, { turno: 1 });
  assert.equal(lida(), true, 'ações da tela e anotações da ponte não desmarcam a leitura');
  await m.responde(s, await m.grava(s, 'b.md'), 'uma_vez');
  assert.equal(lida(), false, 'outra resposta: não lida de novo');
});
