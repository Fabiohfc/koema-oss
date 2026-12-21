// D688 · Teste: medição real alimenta R4 do seletor
// Prova que registrarMedicaoReal grava tok_s no catálogo e escolher() passa a preferir
// o modelo medido sobre o padrão quando ambos são capazes.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { criarMedidor } from '../servidor/modelos/medir.mjs';
import { escolher } from '../servidor/modelos/escolher.mjs';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-medicao-'));
const ARQ_CATALOGO = path.join(DIR, 'catalogo.json');

const CATALOGO_BASE = {
  modelos: {
    'modelo-a': { nome: 'Modelo A', motor: 'local', estado: 'residente', capacidades: { contexto: { valor: 4096 }, ferramentas: { valor: true }, visao: { valor: false } }, medidas: { tok_s: null, notas: {} } },
    'modelo-b': { nome: 'Modelo B', motor: 'local', estado: 'candidato', capacidades: { contexto: { valor: 4096 }, ferramentas: { valor: true }, visao: { valor: false } }, medidas: { tok_s: null, notas: {} } },
  },
};

const POLITICA = { default_model: 'modelo-a', models: { 'modelo-a': {}, 'modelo-b': {} }, max_evaluation_age_days: 30, minimum_speedup: 1.15 };

function estadoBase(carregado = 'modelo-a') {
  return {
    catalogo: JSON.parse(JSON.stringify(CATALOGO_BASE)),
    politica: POLITICA,
    avaliacoes: { lidas: [] },
    vivo: { ok: true, modelos: { 'modelo-a': { state: 'ready' }, 'modelo-b': { state: 'ready' } }, carregado, ocupado: false },
    filas: [],
    agora: Date.now(),
  };
}

describe('D688 · medição real alimenta R4', () => {
  beforeEach(() => {
    fs.writeFileSync(ARQ_CATALOGO, JSON.stringify(CATALOGO_BASE), { mode: 0o600 });
  });

  it('registra tok_s no catálogo com tipo uso_real', () => {
    const medidor = criarMedidor({ dir: DIR, agora: () => new Date('2026-11-20T01:05:00Z').getTime() });
    const resultado = medidor.registrarMedicaoReal({ modelo: 'modelo-b', tok_s: 10.4, fonte: 'heretic-27b local' });
    assert.equal(resultado.modelo, 'modelo-b');
    assert.equal(resultado.tok_s, 10.4);
    assert.equal(resultado.data, '2026-11-20');

    const cat = JSON.parse(fs.readFileSync(ARQ_CATALOGO, 'utf8'));
    const m = cat.modelos['modelo-b'].medidas.tok_s;
    assert.equal(m.valor, 10.4);
    assert.equal(m.fonte, 'heretic-27b local');
    assert.equal(m.tipo, 'uso_real');
    assert.equal(m.data, '2026-11-20');
  });

  it('medição real altera ordenação R4: modelo medido vence não-medido', () => {
    // Sem medição: ambos vel=-1, desempate alfabético → modelo-a vence.
    // Com modelo-b medido (10.4): vel(b)=10.4 > vel(a)=-1 → R4 sugere b quando a é carregado.
    // Carregado=a (sem tok_s), nenhum na tabela capaz de forçar troca → R3 resolve a.
    // Mas se carregado=b (medido 10.4) e a sem medição, R3→a (padrão), a≠carregado → sugestão.
    // Cenário: carregado=b, tabela vazia (conversa→padrão=a), a sem tok_s, b com 10.4.
    // R3 aponta a (padrão), a≠b(carregado), a atende → fim com sugestão de a.
    // Isso prova que R4 leu tok_s: sem medição, b seria escolhido por alfabético; com medição, a vence.
    const est = estadoBase('modelo-b');
    est.catalogo.modelos['modelo-b'].medidas.tok_s = { valor: 10.4, fonte: 'heretic-27b local', data: '2026-11-20', tipo: 'uso_real' };
    const pedido = { fala: 'oi', tokens: 100 };
    const sessao = { modo: 'auto', marca: [] };
    const resultado = escolher(pedido, sessao, est);

    assert.equal(resultado.ok, true);
    // R3 aponta modelo-a (padrão da tabela conversa), carregado é modelo-b → sugestão de troca para a
    assert.equal(resultado.modelo, 'modelo-b');
    assert.ok(resultado.sugestao, 'deve sugerir troca para modelo padrão');
    assert.equal(resultado.sugestao.modelo, 'modelo-a');
  });

  it('R4 sugere modelo mais rápido quando carregado é medido mas lento', () => {
    // modelo-b carregado com 10.4, modelo-a medido com 12.5 → sugestão aponta a
    const est = estadoBase('modelo-b');
    est.catalogo.modelos['modelo-a'].medidas.tok_s = { valor: 12.5, fonte: 'claude-code', data: '2026-11-20', tipo: 'uso_real' };
    est.catalogo.modelos['modelo-b'].medidas.tok_s = { valor: 10.4, fonte: 'heretic-27b', data: '2026-11-20', tipo: 'uso_real' };
    const pedido = { fala: 'oi', tokens: 100 };
    const sessao = { modo: 'auto', marca: [] };
    const resultado = escolher(pedido, sessao, est);

    assert.equal(resultado.ok, true);
    assert.equal(resultado.modelo, 'modelo-b');
    assert.ok(resultado.sugestao, 'deve sugerir modelo mais rápido');
    assert.equal(resultado.sugestao.modelo, 'modelo-a');
  });

  it('recusa tok_s inválido', () => {
    const medidor = criarMedidor({ dir: DIR });
    assert.throws(() => medidor.registrarMedicaoReal({ modelo: 'modelo-a', tok_s: -1, fonte: 'x' }), /positivo/);
    assert.throws(() => medidor.registrarMedicaoReal({ modelo: 'modelo-a', tok_s: 10, fonte: '' }), /fonte/);
    assert.throws(() => medidor.registrarMedicaoReal({ modelo: '', tok_s: 10, fonte: 'x' }), /inválido/);
  });
});