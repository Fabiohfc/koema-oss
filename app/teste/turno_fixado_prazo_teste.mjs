import { test } from 'node:test';
import assert from 'node:assert/strict';
import { turnoFixado } from '../servidor/modelos/espera.mjs';

// Missão 02/12 (turnos 8 e 9): o turno voltava do cartão, o harness zerava o relógio, mas o prazo do modelo fixado
// seguia o início do turno e estourava "teto de tempo por turno" logo depois do envio aprovado.
test('modelo fixado: o tempo parado esperando o dono estende o prazo do turno', () => {
  const agora = performance.now(), sinal = new AbortController().signal;
  const fixo = turnoFixado({ modelo: 'm', inicio: agora - 700_000, prazoTurno: agora - 100_000, carga() {} });
  assert.throws(() => fixo.tentativa(sinal, { passo: 5 }), /teto de tempo por turno/);
  const t = fixo.tentativa(sinal, { passo: 5, pausadoMs: 160_000 });
  t.conferir(); t.fechar();
  assert.throws(() => fixo.tentativa(sinal, { passo: 6, pausadoMs: 0 }), /teto de tempo por turno/);
});
