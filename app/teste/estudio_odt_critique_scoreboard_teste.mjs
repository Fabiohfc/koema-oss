import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeComposite,
  criarRegistroDegradado,
  decideRound,
  selectFallbackRound,
} from '../servidor/estudio/critica/critica.mjs';

const pesos = {
  designer: 0,
  critic: 0.4,
  brand: 0.2,
  a11y: 0.2,
  copy: 0.2,
};

test('OD139 · computeComposite port: sem notas retorna zero', () => {
  assert.equal(computeComposite({}, pesos), 0);
});

test('OD139 · computeComposite port: aplica pesos aos papéis presentes', () => {
  const notas = { designer: 10, critic: 8, brand: 6, a11y: 9, copy: 7 };
  assert.ok(Math.abs(computeComposite(notas, pesos) - 7.6) < 1e-9);
});

test('OD139 · computeComposite port: redistribui peso entre papéis presentes', () => {
  assert.equal(computeComposite({ critic: 9, brand: 6 }, pesos), 8);
});

test('OD139 · computeComposite port: um papel com peso positivo mantém nota', () => {
  assert.equal(computeComposite({ critic: 7 }, pesos), 7);
});

test('OD139 · computeComposite port: papel de peso zero retorna zero', () => {
  assert.equal(computeComposite({ designer: 9 }, pesos), 0);
});

test('OD139 · computeComposite port: pesos e notas fracionários', () => {
  const w = { designer: 0.1, critic: 0.35, brand: 0.15, a11y: 0.25, copy: 0.15 };
  const s = { designer: 8.5, critic: 7.25, brand: 9.1, a11y: 6.4, copy: 8 };
  assert.ok(Math.abs(computeComposite(s, w) - 7.5525) < 1e-9);
});

test('OD140 · decideRound aceita limiar exato e epsilon de ponto flutuante', () => {
  assert.equal(decideRound(8, 0, { scoreThreshold: 8 }), 'ship');
  assert.equal(decideRound(8 - 5e-10, 0, { scoreThreshold: 8 }), 'ship');
});

test('OD140 · decideRound continua abaixo do limiar ou com must-fix', () => {
  assert.equal(decideRound(7.99, 0, { scoreThreshold: 8 }), 'continue');
  assert.equal(decideRound(9, 1, { scoreThreshold: 8 }), 'continue');
});

test('OD140 · decideRound exige contador must-fix numérico igual a zero', () => {
  assert.equal(decideRound(9, '0', { scoreThreshold: 8 }), 'continue');
});

test('OD141 · fallback retorna null em lista vazia e política fail', () => {
  assert.equal(selectFallbackRound([]), null);
  assert.equal(selectFallbackRound([{ n: 1, composite: 9 }], 'fail'), null);
});

test('OD141 · fallback ship_last escolhe a rodada mais recente', () => {
  const rounds = [{ n: 1, composite: 9 }, { n: 2, composite: 4 }];
  assert.equal(selectFallbackRound(rounds, 'ship_last'), rounds[1]);
});

test('OD141 · fallback ship_best escolhe o maior composite', () => {
  const rounds = [{ n: 1, composite: 7 }, { n: 2, composite: 9 }];
  assert.equal(selectFallbackRound(rounds, 'ship_best'), rounds[1]);
});

test('OD141 · fallback ship_best desempata pela rodada mais alta', () => {
  const rounds = [{ n: 1, composite: 8 }, { n: 3, composite: 8 }];
  assert.equal(selectFallbackRound(rounds, 'ship_best'), rounds[1]);
});

test('OD141 · fallback considera composites dentro do epsilon como empate', () => {
  const rounds = [{ n: 1, composite: 8 }, { n: 2, composite: 8 + 5e-10 }];
  assert.equal(selectFallbackRound(rounds, 'ship_best'), rounds[1]);
});

test('OD145 · adapter-degraded port: marca por TTL padrão e lê a entrada', () => {
  let now = 1_000_000;
  const registry = criarRegistroDegradado({ agora: () => now });
  const entry = registry.markDegraded('pi-rpc', 'malformed_block');
  assert.equal(entry.reason, 'malformed_block');
  assert.equal(entry.markedAtMs, now);
  assert.equal(entry.expiresAtMs, now + 24 * 60 * 60 * 1000);
  assert.equal(registry.isDegraded('pi-rpc'), true);
  assert.equal(registry.getDegradedEntry('pi-rpc')?.source, 'conformance');
});

test('OD145 · adapter-degraded port: aceita TTL curto configurado', () => {
  let now = 1_000_000;
  const registry = criarRegistroDegradado({ agora: () => now });
  registry.markDegraded('codex', 'oversize_block', 60_000, 'orchestrator');
  assert.equal(registry.isDegraded('codex'), true);
  now += 59_999;
  assert.equal(registry.isDegraded('codex'), true);
  now += 2;
  assert.equal(registry.isDegraded('codex'), false);
});

test('OD145 · adapter-degraded port: leitura expirada remove e não lista', () => {
  let now = 1_000_000;
  const registry = criarRegistroDegradado({ agora: () => now });
  registry.markDegraded('claude-code', 'adapter_unsupported', 10_000);
  now += 11_000;
  assert.equal(registry.getDegradedEntry('claude-code'), null);
  assert.deepEqual(registry.listDegraded(), []);
});

test('OD145 · adapter-degraded port: nova marca substitui a anterior', () => {
  let now = 1_000_000;
  const registry = criarRegistroDegradado({ agora: () => now });
  registry.markDegraded('cursor-agent', 'malformed_block', 60_000);
  now += 1000;
  const renewed = registry.markDegraded('cursor-agent', 'oversize_block', 60_000);
  assert.equal(renewed.reason, 'oversize_block');
  assert.equal(renewed.markedAtMs, now);
});

test('OD145 · adapter-degraded port: clear retorna se havia marca', () => {
  const registry = criarRegistroDegradado({ agora: () => 1_000_000 });
  registry.markDegraded('gemini-cli', 'protocol_version_mismatch');
  assert.equal(registry.clearDegraded('gemini-cli'), true);
  assert.equal(registry.isDegraded('gemini-cli'), false);
  assert.equal(registry.clearDegraded('gemini-cli'), false);
});

test('OD145 · adapter-degraded port: lista só entradas vivas em ordem de inserção', () => {
  let now = 1_000_000;
  const registry = criarRegistroDegradado({ agora: () => now });
  registry.markDegraded('a', 'malformed_block', 60_000);
  registry.markDegraded('b', 'oversize_block', 60_000);
  registry.markDegraded('c', 'missing_artifact', 30_000);
  now += 31_000;
  assert.deepEqual(registry.listDegraded().map(entry => entry.adapterId), ['a', 'b']);
});

test('OD145 · adapter-degraded port: recusa id vazio e TTL não positivo', () => {
  const registry = criarRegistroDegradado({ agora: () => 1_000_000 });
  assert.throws(() => registry.markDegraded('', 'malformed_block'));
  assert.throws(() => registry.markDegraded('codex', 'malformed_block', 0));
  assert.throws(() => registry.markDegraded('codex', 'malformed_block', -1));
  assert.throws(() => registry.markDegraded('codex', 'malformed_block', Number.NaN));
});
