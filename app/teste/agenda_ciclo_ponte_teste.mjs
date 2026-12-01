import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { criarCicloAgendaPonte } from '../servidor/plataforma/ciclo-agenda.mjs';

test('Agenda nativa · ponte atesta e revoga gerações independentemente', () => {
    const p = criarCicloAgendaPonte();
    const a = randomUUID(), b = randomUUID(), nova = randomUUID();
    assert.equal(p.vigente(a), false);
    assert.equal(p.registrar(a), true);
    assert.equal(p.registrar(b), true);
    assert.equal(p.vigente(a), true);
    p.revogar(a);
    assert.equal(p.vigente(a), false);
    assert.equal(p.registrar(nova), true);
    p.revogar(a);
    assert.equal(p.vigente(nova), true);
    assert.equal(p.vigente(b), true);
});

test('Agenda nativa · perder a autoridade encerra as associações da ponte', () => {
    const p = criarCicloAgendaPonte();
    const a = randomUUID();
    assert.equal(p.registrar(a), true);
    p.encerrar();
    assert.equal(p.vigente(a), false);
    assert.equal(p.registrar(randomUUID()), false);
});
