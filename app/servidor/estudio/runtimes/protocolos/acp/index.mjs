// Porta de apps/daemon/src/agent-protocol/acp/index.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
/** @module agent-protocol/acp
 * Public barrel for the ACP (Agent Client Protocol) JSON-RPC subprocess
 * transport. Re-exports the surface consumed by runtime adapter definitions
 * (detectAcpModels, normalizeModels, ModelOption) and the daemon's
 * connection-test and chat-server entry points (attachAcpSession,
 * buildAcpSessionNewParams, AcpMcpServerInput).
 */
export { buildAcpSessionNewParams } from './session-params.mjs';
export { normalizeModels, detectAcpModels } from './models.mjs';
export { attachAcpSession } from './session.mjs';
