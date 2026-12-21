// Porta de apps/daemon/src/agent-protocol/acp/emission-provenance.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
/** Out-of-band origin of an ACP bridge emission, never part of its payload. */

const hostSynthesizedEmissions = new WeakSet();

/**
 * Retain host provenance on the live payload identity even when a consumer only
 * stores { event, data }. Weak references neither retain transcripts nor add
 * fields to SSE, persisted JSON, or Langfuse. Deserialized legacy events have
 * no provenance and keep the existing pairing behavior.
 */
// porta de apps/daemon/src/agent-protocol/acp/emission-provenance.ts:14
export function withAcpEmissionProvenance(
  payload,
  meta,
) {
  if (meta?.hostSynthesized === true) hostSynthesizedEmissions.add(payload);
  return payload;
}

// porta de apps/daemon/src/agent-protocol/acp/emission-provenance.ts:22
export function isHostSynthesizedAcpEmission(payload) {
  return hostSynthesizedEmissions.has(payload);
}
