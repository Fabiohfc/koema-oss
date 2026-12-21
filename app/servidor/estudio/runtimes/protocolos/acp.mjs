// Barril do protocolo ACP: porta de apps/daemon/src/agent-protocol/index.ts:5-13 (só a parte ACP).
// A implementação fiel está em ./acp/*.mjs (um arquivo por arquivo do OD).
export { createJsonLineStream } from './json-line-stream.mjs';
export {
  attachAcpSession,
  buildAcpSessionNewParams,
  detectAcpModels,
  normalizeModels,
} from './acp/index.mjs';
