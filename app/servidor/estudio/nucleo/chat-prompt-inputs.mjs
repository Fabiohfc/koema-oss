// Porta de apps/daemon/src/runtimes/chat-prompt-inputs.ts (Open Design @ac476788b, Apache-2.0).
// Recorte: só excludeAcpImagePathsAlreadyDeliveredAsResources e o que essas funções usam do mesmo arquivo.
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.

// porta de apps/daemon/src/runtimes/chat-prompt-inputs.ts:996
export function excludeAcpImagePathsAlreadyDeliveredAsResources(
  imagePaths,
  resourcePaths,
) {
  if (resourcePaths.length === 0) return imagePaths;
  const delivered = new Set(resourcePaths);
  return imagePaths.filter((imagePath) => !delivered.has(imagePath));
}
