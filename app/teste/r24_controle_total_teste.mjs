// r24 (A) · Controle total no perfil limpo do time (portátil: a pasta de trabalho nasce depois; sem caixa de areia do Linux).
// Rodar: node --test teste/r24_controle_total_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { PRAZOS, textoDeLigar } from '../servidor/harness/controle.mjs';
import { Recusa } from '../servidor/onda2/comum.mjs';
import { clica } from './_confirmacao.mjs';

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'r24ct-')); after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });
const tokenDo = (f) => { try { f(); } catch (e) { if (e?.status === 428 && e.extra?.pedido) return clica(e.extra); throw e; } return assert.fail('devia pedir confirmação'); };
// A casa do time: só a casa; ~/Koema-area NÃO existe ainda (o primeiro uso a cria). Sem caixa de areia (efeitos.caixa ausente), como no Windows.
function perfilDoTime() {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), raiz = path.join(casa, 'Koema-area'), relogio = { t: 1_800_000_000_000 }, passos = [];
  const motor = async function* () { for (const p of passos.shift() ?? [{ tipo: 'texto', delta: 'ok' }]) yield p; };
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa, portatil: true, prepararRaiz: () => fs.mkdirSync(raiz, { recursive: true }), motor, agora: () => relogio.t, sincronizadas: { pastas: [], falhas: [] }, leitura: {}, efeitos: {} });
  return { casa, raiz, relogio, passos, h, liga: (s, prazo = '1h') => h.definirModo(s, 'controle_total', { prazo, confirmacao: tokenDo(() => h.definirModo(s, 'controle_total', { prazo })) }) };
}

test('A · pasta de trabalho ainda não existe: o Controle total fica indisponível, com o motivo, e não liga', () => {
  const p = perfilDoTime(), e = p.h.estado();
  assert.equal(e.escrita, true, 'a escrita (com aprovação) já vale: a pasta nasce na primeira gravação');
  assert.equal(e.controle.disponivel, false); assert.equal(e.controle.caixa, false);
  assert.ok(e.controle.fora.some((x) => /não existe/.test(x.motivos.join(' '))), JSON.stringify(e.controle.fora));
  const { sessao } = p.h.novaSessao();
  assert.throws(() => p.h.definirModo(sessao, 'controle_total', { prazo: '1h' }), (x) => x instanceof Recusa && x.status === 403 && /nenhuma pasta permitida/.test(x.message));
  assert.equal(p.h.desde(sessao).projecoes.modo !== 'controle_total', true);
});

test('A · a pasta é criada DEPOIS (primeiro uso): o Controle total fica disponível sem reiniciar o serviço', () => {
  const p = perfilDoTime(); assert.equal(p.h.estado().controle.disponivel, false);
  fs.mkdirSync(p.raiz, { recursive: true }); // o que `concluir()` faz no primeiro uso
  const e = p.h.estado();
  assert.equal(e.controle.disponivel, true, 'defeito r23: a lista de pastas era conferida só na partida e ficava vazia');
  assert.deepEqual(e.controle.pastas, [fs.realpathSync(p.raiz)]); assert.deepEqual(e.controle.prazos.map((z) => z.id), ['conversa', '1h', '8h', 'app']);
});

test('A · liga só por escolha, com prévia (428 com o texto exato) e cartão; vem DESLIGADO por padrão; sem caixa, escrever arquivo funciona', async () => {
  const p = perfilDoTime(); fs.mkdirSync(p.raiz, { recursive: true });
  const { sessao } = p.h.novaSessao(); assert.notEqual(p.h.desde(sessao).projecoes.modo, 'controle_total', 'padrão: desligado');
  assert.throws(() => p.h.definirModo(sessao, 'controle_total', { prazo: '1h' }), (x) => x.status === 428 && x.extra.resumo === textoDeLigar({ pastas: p.h.estado().controle.pastas, prazo: '1h', caixa: false }));
  assert.throws(() => p.h.definirModo(sessao, 'controle_total', { prazo: '1h', confirmacao: 'sim' }), (x) => x.status === 428);
  p.liga(sessao, '1h'); const pr = p.h.desde(sessao).projecoes;
  assert.equal(pr.modo, 'controle_total'); assert.equal(pr.controle.ate, p.relogio.t + PRAZOS['1h'].ms);
  p.passos.push([chama('gravar_arquivo', { caminho: 'nota.md', conteudo: 'oi' })], [{ tipo: 'texto', delta: 'feito' }]);
  p.h.enviar(sessao, 'grave'); await p.h.espera(sessao);
  assert.equal(p.h.desde(sessao).projecoes.aprovacoes.length, 0, 'em Controle total gravar arquivo de texto não pede cartão');
  assert.equal(fs.readFileSync(path.join(p.raiz, 'nota.md'), 'utf8'), 'oi');
});

test('A · o prazo acaba e a conversa volta ao modo anterior, com o motivo', () => {
  const p = perfilDoTime(); fs.mkdirSync(p.raiz, { recursive: true });
  const { sessao } = p.h.novaSessao(); p.h.definirModo(sessao, 'escrita_aprovada'); p.liga(sessao, '1h');
  p.relogio.t += PRAZOS['1h'].ms - 1000; assert.equal(p.h.desde(sessao).projecoes.modo, 'controle_total');
  p.relogio.t += 2000; const pr = p.h.desde(sessao).projecoes;
  assert.equal(pr.modo, 'escrita_aprovada'); assert.equal(pr.controle, null); assert.match(pr.controle_fim.motivo, /prazo/);
});

test('A · tela: a opção aparece, diz por que está travada e como destravar; o cartão e o prazo continuam', () => {
  const fonte = fs.readFileSync(new URL('../src/v2/Conversa.tsx', import.meta.url), 'utf8'), conv = fs.readFileSync(new URL('../src/v2/conversas.ts', import.meta.url), 'utf8');
  assert.match(fonte, /opcao\('controle_total', 'Controle total'/); assert.match(fonte, /data-controle-travado/);
  assert.match(fonte, /Para destravar, use "Preparar pasta de trabalho"/); assert.match(fonte, /Para destravar, ajuste a pasta de trabalho em Configurações/);
  assert.match(fonte, /pega<EstadoH>\('h\/estado'\)\.then\(setEstadoConferido/, 'depois de preparar a pasta a tela relê o estado');
  assert.match(fonte, /O Controle total vale/); assert.match(fonte, /Desligar agora/);
  assert.match(conv, /Ligar o Controle total\?/); assert.match(conv, /confirmacao: previa\.d\.resumo/); assert.match(conv, /perigo: true/);
});
