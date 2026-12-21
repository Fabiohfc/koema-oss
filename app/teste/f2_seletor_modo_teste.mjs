// Fatia F2 (D959) · Seletor de modo sempre visível na barra inferior da conversa.
// Testa os 3 modos, a recusa com motivo e as opções de prazo exibidas no seletor.
// Rodar: node --test teste/f2_seletor_modo_teste.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness, MODOS } from '../servidor/harness/harness.mjs';
import { textoDeLigar, PRAZOS } from '../servidor/harness/controle.mjs';
import { clica } from './_confirmacao.mjs';

const tokenDo = (f) => { try { f(); } catch (e) { if (e?.status === 428 && e.extra?.pedido) return clica(e.extra); throw e; } return assert.fail('devia pedir confirmação'); };

function mundo() {
 const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'f2-teste-')));
 const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), raiz = path.join(casa, 'Koema-area'), work = path.join(casa, 'work');
 for (const d of ['Koema-area', 'work/projeto', '.ssh']) fs.mkdirSync(path.join(casa, d), { recursive: true });
 const relogio = { t: 1_800_000_000_000 };
 const motor = async function* () { yield { tipo: 'texto', delta: 'ok' }; };
 const dir = path.join(casa, 'estado-harness');
 const h = criarHarness({ dir, raiz, home: casa, motor, agora: () => relogio.t, sincronizadas: { pastas: [], falhas: [] }, efeitos: { kernel: null } });
 const liga = (sessao, prazo = 'conversa') => h.definirModo(sessao, 'controle_total', { prazo, confirmacao: tokenDo(() => h.definirModo(sessao, 'controle_total', { prazo })) });
 const m = { casa, raiz, work, h, liga, BASE };
 return m;
}

test('MODOS exporta os 3 modos válidos', () => {
 assert.deepEqual(MODOS, ['leitura', 'escrita_aprovada', 'controle_total']);
});

test('nova sessão começa em leitura (padrão de fábrica)', () => {
 const m = mundo();
 const { sessao } = m.h.novaSessao();
 assert.equal(m.h.desde(sessao).projecoes.modo, 'leitura');
 fs.rmSync(m.BASE, { recursive: true, force: true });
});

test('trocar para escrita_aprovada funciona e o estado reflete', () => {
 const m = mundo();
 const { sessao } = m.h.novaSessao();
 m.h.definirModo(sessao, 'escrita_aprovada');
 assert.equal(m.h.desde(sessao).projecoes.modo, 'escrita_aprovada');
 fs.rmSync(m.BASE, { recursive: true, force: true });
});

test('ligar controle_total sem confirmação é recusado com motivo (428)', () => {
 const m = mundo();
 const { sessao } = m.h.novaSessao();
 assert.throws(() => m.h.definirModo(sessao, 'controle_total'), (e) => {
 if (e.status !== 428 || !e.extra?.resumo) return false;
 assert.ok(e.extra.resumo.includes('Controle total'), 'motivo deve mencionar Controle total');
 assert.ok(e.extra.resumo.includes('Sempre com cartão'), 'motivo deve listar exceções');
 return true;
 });
 fs.rmSync(m.BASE, { recursive: true, force: true });
});

test('ligar controle_total com confirmação válida ativa o modo e mostra prazo', () => {
 const m = mundo();
 const { sessao } = m.h.novaSessao();
 m.liga(sessao, 'conversa');
 const estado = m.h.desde(sessao).projecoes;
 assert.equal(estado.modo, 'controle_total');
 assert.ok(estado.controle, 'deve ter objeto de controle com prazo e pastas');
 assert.ok(estado.controle.ate > Date.now(), 'prazo deve estar no futuro');
 fs.rmSync(m.BASE, { recursive: true, force: true });
});

test('prazo inválido na ativação do controle_total é recusado', () => {
 const m = mundo();
 const { sessao } = m.h.novaSessao();
 assert.throws(() => m.h.definirModo(sessao, 'controle_total', { prazo: 'invalido', confirmacao: 'x' }), /prazo inválido|inválida/i);
 fs.rmSync(m.BASE, { recursive: true, force: true });
});

test('PRAZOS contém as opções válidas exibidas no seletor', () => {
 assert.ok(PRAZOS.conversa, 'deve ter opção "até fechar a conversa"');
 assert.ok(PRAZOS['1h'], 'deve ter opção "1 hora"');
 assert.ok(PRAZOS['8h'], 'deve ter opção "8 horas"');
 assert.ok(PRAZOS.app, 'deve ter opção "até fechar o app"');
 for (const [id, p] of Object.entries(PRAZOS)) {
 assert.ok(p.nome, `prazo ${id} deve ter nome`);
 assert.ok(p.ms > 0, `prazo ${id} deve ter duração positiva`);
 }
});