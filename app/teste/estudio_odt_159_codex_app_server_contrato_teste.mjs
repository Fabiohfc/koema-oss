// Casos de apps/daemon/tests/codex-app-server-protocol-contract.test.ts, todos pulados (§1.4).
import { describe, it } from './fixtures/od_vitest_compat.mjs';

const MOTIVO = 'motivo: roda o binário `codex` real instalado (`codex app-server generate-ts`), processo externo;'
  + ' no próprio OD o describe vira skip quando não há codex. A Koema cobre os mesmos campos/métodos pelos casos'
  + ' de sessão e normalizador com servidor falso (estudio_odt_159_codex_app_server_teste.mjs e _normalize_teste.mjs).';

describe('OD159 · codex app-server protocol contract', () => {
  it.skip(`generated bindings for the installed codex — ${MOTIVO}`, () => {});
  it.skip(`still declares every request this transport sends — ${MOTIVO}`, () => {});
  it.skip(`still declares every notification this transport reads — ${MOTIVO}`, () => {});
  it.skip(`still carries every field this transport reads or writes — ${MOTIVO}`, () => {});
  it.skip(`declares the optional patch preview API on releases that enable it — ${MOTIVO}`, () => {});
  it.skip(`cleans up the generated tree — ${MOTIVO}`, () => {});
});
