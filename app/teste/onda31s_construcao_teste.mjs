// node --test teste/onda31s_construcao_teste.mjs
// B1 (D619): a régua pura do menu da versão do time — um arquivo só (src/v2/sala/construcaoDados.ts), sem React nem DOM,
// decide o estado de cada área. Este teste importa o .ts direto (Node 22 lê TypeScript simples sem passo de build) e confere
// a régua: time esconde área em construção, dono mostra com marca, e o padrão de uma área não listada é "pronto".
import test from 'node:test';
import assert from 'node:assert/strict';
import { ESTADO_AREAS, estadoDaArea, emConstrucao, escondidaNoTime } from '../src/v2/sala/construcaoDados.ts';

test('B1: estado inicial da lista é exatamente o da decisão do dono (D619)', () => {
  assert.deepEqual(ESTADO_AREAS, { criar: 'em_construcao', sala: 'em_construcao', reunioes: 'em_construcao', predador: 'pronto' }); // 24/11: Predador liberado pelo Fábio
});

test('B1: área não listada é "pronto" por padrão', () => {
  for (const slug of ['hoje', 'agentes', 'automacoes', 'memoria', 'arquivos', 'atividade', 'canais', 'terminal', 'repositorio', 'saude', 'conversa', 'config'])
    assert.equal(estadoDaArea(slug), 'pronto', `${slug} devia ser pronto`);
  assert.equal(emConstrucao('hoje'), false);
});

test('B1: mudar o estado de uma área é editar a linha dela, nada mais (regra única em um Record)', () => {
  // Confere a mecânica: emConstrucao() lê sempre de ESTADO_AREAS, sem outra fonte de verdade.
  for (const slug of Object.keys(ESTADO_AREAS)) assert.equal(emConstrucao(slug), ESTADO_AREAS[slug] === 'em_construcao');
});

test('B1: time esconde área em construção; dono mostra (escondidaNoTime)', () => {
  // time (portatil === true): esconde só o que está em construção
  assert.equal(escondidaNoTime('criar', true), true);
  assert.equal(escondidaNoTime('sala', true), true);
  assert.equal(escondidaNoTime('hoje', true), false); // pronto: nunca esconde, nem no time
  // dono (portatil === false): nunca esconde, mesmo em construção (ele vê com a marca, na tela)
  assert.equal(escondidaNoTime('criar', false), false);
  assert.equal(escondidaNoTime('sala', false), false);
  // ainda não se sabe (undefined): não decide nada com isso — não esconde
  assert.equal(escondidaNoTime('criar', undefined), false);
});

test('B1: rota direta (itemDoSlug) precisa achar a área mesmo em construção, para mostrar a tela honesta', () => {
  // a régua em si não impede achar a área (quem filtra o MENU é outra camada, em cima disto): aqui só confere
  // que emConstrucao não torna a área "inexistente" — ela continua endereçável, só marcada.
  assert.equal(typeof emConstrucao('criar'), 'boolean');
  assert.equal(estadoDaArea('criar') !== undefined, true);
});

test('retomada 18/11: o que só existe na casa do dono (WhatsApp, uso do computador, código da Koema) some no time e fica no dono', () => {
  for (const s of ['canais', 'whatsapp', 'permissoes', 'filas', 'computador', 'repos']) {
    assert.equal(escondidaNoTime(s, true), true, `${s} devia sumir no time`);
    assert.equal(escondidaNoTime(s, false), false, `${s} devia ficar no dono`);
  }
  for (const s of ['repositorio', 'terminal', 'memoria', 'automacoes', 'sistema', 'conectores']) assert.equal(escondidaNoTime(s, true), false, `${s} fica no time`);
});
