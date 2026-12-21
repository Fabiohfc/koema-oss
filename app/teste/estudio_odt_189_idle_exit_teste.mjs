import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  _createMcpIdleExitController,
  _resolveMcpStdioIdleExitMs,
} from '../servidor/estudio/mcp/idle-exit.mjs';

test('OD189 · timeout de inatividade usa 30 minutos por padrão', () => {
  assert.equal(_resolveMcpStdioIdleExitMs({}), 30 * 60 * 1_000);
});

test('OD189 · timeout de inatividade normaliza override e limita a 24 horas', () => {
  assert.equal(
    _resolveMcpStdioIdleExitMs({ OD_MCP_STDIO_IDLE_EXIT_MS: '1234.9' }),
    1_234,
  );
  assert.equal(
    _resolveMcpStdioIdleExitMs({
      OD_MCP_STDIO_IDLE_EXIT_MS: String(48 * 60 * 60 * 1_000),
    }),
    24 * 60 * 60 * 1_000,
  );
});

test('OD189 · timeout zero desativa a saída por inatividade', () => {
  assert.equal(
    _resolveMcpStdioIdleExitMs({ OD_MCP_STDIO_IDLE_EXIT_MS: '0' }),
    0,
  );
});

test('OD189 · timeout inválido volta ao padrão', () => {
  for (const value of ['', '   ', '-1', 'not-a-number']) {
    assert.equal(
      _resolveMcpStdioIdleExitMs({ OD_MCP_STDIO_IDLE_EXIT_MS: value }),
      30 * 60 * 1_000,
    );
  }
});

test('OD189 · controlador encerra ao fim da janela de inatividade', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let chamadas = 0;
    _createMcpIdleExitController({ idleMs: 1_000, onIdle: () => chamadas++ });

    mock.timers.tick(999);
    assert.equal(chamadas, 0);
    mock.timers.tick(1);
    assert.equal(chamadas, 1);
    mock.timers.tick(1_000);
    assert.equal(chamadas, 1);
  } finally {
    mock.timers.reset();
  }
});

test('OD189 · atividade reinicia a janela de inatividade', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let chamadas = 0;
    const idleExit = _createMcpIdleExitController({
      idleMs: 1_000,
      onIdle: () => chamadas++,
    });

    mock.timers.tick(750);
    idleExit.noteActivity();
    mock.timers.tick(999);
    assert.equal(chamadas, 0);
    mock.timers.tick(1);
    assert.equal(chamadas, 1);
  } finally {
    mock.timers.reset();
  }
});

test('OD189 · controlador aguarda chamada em voo antes de encerrar', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let chamadas = 0;
    let resolver;
    const idleExit = _createMcpIdleExitController({
      idleMs: 1_000,
      onIdle: () => chamadas++,
    });
    const request = idleExit.trackRequest(() => new Promise(resolve => {
      resolver = resolve;
    }));

    await mock.timers.tick(1_000);
    assert.equal(chamadas, 0);
    resolver();
    await request;
    await mock.timers.tick(999);
    assert.equal(chamadas, 0);
    await mock.timers.tick(1);
    assert.equal(chamadas, 1);
  } finally {
    mock.timers.reset();
  }
});

test('OD189 · descarte cancela a saída pendente', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let chamadas = 0;
    const idleExit = _createMcpIdleExitController({
      idleMs: 1_000,
      onIdle: () => chamadas++,
    });

    idleExit.dispose();
    mock.timers.tick(1_000);
    assert.equal(chamadas, 0);
  } finally {
    mock.timers.reset();
  }
});

test('OD189 · timeout desativado não agenda saída', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let chamadas = 0;
    let timersAgendados = 0;
    const idleExit = _createMcpIdleExitController({
      idleMs: 0,
      onIdle: () => chamadas++,
      setTimeoutImpl: (...args) => {
        timersAgendados++;
        return setTimeout(...args);
      },
    });

    assert.equal(timersAgendados, 0);
    idleExit.noteActivity();
    await idleExit.trackRequest(async () => undefined);
    await mock.timers.tick(24 * 60 * 60 * 1_000);
    assert.equal(timersAgendados, 0);
    assert.equal(chamadas, 0);
  } finally {
    mock.timers.reset();
  }
});
