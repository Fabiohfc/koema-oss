// Casos do OD que exercitam attachAcpSession através do ciclo de corrida COMPLETO do daemon
// (apps/daemon/src/server.ts: startServer, POST /api/runs, store de corridas, close handler, SSE,
// analytics via posthog-node). A Koema não usa o server.ts do OD: o ciclo de corrida e a API HTTP
// são os do servidor da Koema (app/servidor/estudio/estudio.mjs + runtimes/index.mjs, testados em
// estudio_a5_runtimes_teste.mjs e estudio_odt_147_154_teste.mjs). Pela REGRA_FIDELIDADE §1.4
// (recurso de plataforma que a Koema substitui) ficam em test.skip, um por caso do OD, com o motivo.
// O comportamento do próprio attachAcpSession que esses casos dirigem (handshake recusado, falha de
// serviço, resume_failed, watchdog de estágio) está coberto nos outros estudio_odt_156_acp_*_teste.mjs.
import { describe, test } from 'node:test';

const MOTIVO = ' — motivo: exige o ciclo de corrida do server.ts do OD (HTTP, store, close handler, analytics),'
  + ' que a Koema substitui pelo próprio servidor (estudio.mjs/runtimes/index.mjs)';

describe('OD156 · acp-handshake-failure-wiring.test.ts', () => {
  test.skip('names the refusal with an error code and structured identity, leaving the agent line verbatim' + MOTIVO, () => {});
  test.skip('persists the failure code, so a reload still renders the same card' + MOTIVO, () => {});
  test.skip('does not re-run a handshake rejection — the same CLI build refuses again' + MOTIVO, () => {});
  test.skip('does not blame the CLI version when the agent says the user is signed out' + MOTIVO, () => {});
  test.skip('does not blame the CLI version when the agent says the request was too large' + MOTIVO, () => {});
  test.skip('keeps a bundled runtime that never started retryable, and does not blame the CLI' + MOTIVO, () => {});
});

describe('OD156 · acp-service-failure-wiring.test.ts', () => {
  test.skip('names a mid-turn provider overload as an upstream outage' + MOTIVO, () => {});
  test.skip('names a signed-out CLI as an auth failure, not a generic execution failure' + MOTIVO, () => {});
  test.skip('leaves an unexplained handshake refusal to the CLI-version verdict' + MOTIVO, () => {});
});

describe('OD156 · amr-session-resume.test.ts', () => {
  test.skip('safely converges compaction continuation: success' + MOTIVO, () => {});
  test.skip('safely converges compaction continuation: pending' + MOTIVO, () => {});
  test.skip('safely converges compaction continuation: legacy' + MOTIVO, () => {});
  test.skip('safely converges compaction continuation: missing' + MOTIVO, () => {});
  test.skip('safely converges compaction continuation: mismatch' + MOTIVO, () => {});
  test.skip('safely converges compaction continuation: limit' + MOTIVO, () => {});
  test.skip('captures the durable handle on turn 1 and resumes it via session/load on turn 2' + MOTIVO, () => {});
  test.skip('transparently auto-reseeds within the same turn when the resumed session is gone' + MOTIVO, () => {});
  test.skip('does not flash a client-visible error event during the transparent reseed' + MOTIVO, () => {});
  test.skip('opens a fresh session next turn when turn 1 yields no durable handle' + MOTIVO, () => {});
  test.skip('clears a resumed AMR session after request_too_large so the next turn starts fresh' + MOTIVO, () => {});
  test.skip('persists the concrete resolved model for a default turn (equivalent explicit follow-up resumes)' + MOTIVO, () => {});
  test.skip('resolves an explicit default model to the live catalog default before spawning AMR' + MOTIVO, () => {});
  test.skip('uses the catalog default model for omitted AMR model selections, skipping disabled catalog heads' + MOTIVO, () => {});
  test.skip('rejects explicit AMR default when every catalog model is disabled' + MOTIVO, () => {});
  test.skip('reseeds a fresh session (no resume) when the model changes between turns' + MOTIVO, () => {});
});

describe('OD156 · runtimes/acp-stall-last-progress-age.test.ts', () => {
  test.skip('reports the real silence in last_progress_age_ms when the ACP stage watchdog ends a stalled run' + MOTIVO, () => {});
  test.skip('reports the real silence when the stalled turn had an open tool the failure path flushes' + MOTIVO, () => {});
  test.skip('reports the real silence when the agent logs to stderr while shutting down' + MOTIVO, () => {});
  test.skip('keeps acp_stage_timeout attribution when the child outlives the first SIGTERM' + MOTIVO, () => {});
  test.skip('publishes run_finished only after the stalled ACP process group is silent' + MOTIVO, () => {});
  test.skip('keeps acp_stage_timeout attribution when the child keeps logging and refuses to die' + MOTIVO, () => {});
});
