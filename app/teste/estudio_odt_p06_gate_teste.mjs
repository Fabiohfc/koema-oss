import test from 'node:test';
import assert from 'node:assert/strict';
import { configCritica } from '../servidor/estudio/critica/critica.mjs';

test('OD138–146 · gate de crítica segue aposentado fora do perfil de ensaio', () => {
  const config = configCritica({
    env: { KOEMA_ESTUDIO_CRITICA: '1' },
    projeto: { critica: { habilitada: true } },
  });
  assert.equal(config.habilitada, false);
});

test('OD138–146 · env e projeto habilitam o gate só no perfil temporário', () => {
  const config = configCritica({
    env: {
      R10_DIR: '/tmp/ensaio-sintetico',
      KOEMA_UI_AMBIENTE: 'ensaio',
      KOEMA_ESTUDIO_CRITICA: '1',
    },
    projeto: { critica: { habilitada: true } },
  });
  assert.equal(config.habilitada, true);
});

test('OD138–146 · R10_DIR sem ambiente de demonstração não abre o gate', () => {
  const config = configCritica({
    env: { R10_DIR: '/tmp/ensaio-sintetico', KOEMA_ESTUDIO_CRITICA: '1' },
    projeto: { critica: { habilitada: true } },
  });
  assert.equal(config.habilitada, false);
});

test('OD138–146 · projeto desligado mantém gate fechado mesmo no perfil de ensaio', () => {
  const config = configCritica({
    env: {
      R10_DIR: '/tmp/ensaio-sintetico',
      KOEMA_UI_AMBIENTE: 'ensaio',
      KOEMA_ESTUDIO_CRITICA: '1',
    },
    projeto: { critica: { habilitada: false } },
  });
  assert.equal(config.habilitada, false);
});
