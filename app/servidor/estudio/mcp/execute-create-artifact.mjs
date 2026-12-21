import { createProjectArtifactFile } from '../artefatos/criar.mjs';

// porta de apps/daemon/src/mcp.ts:3008-3022.
export function executarCriacaoArtefatoAprovada({ argumentos, projectDir }) {
  const artifact = createProjectArtifactFile({
    projectDir,
    fileName: argumentos.name,
    content: argumentos.content,
    encoding: argumentos.encoding === 'base64' ? 'base64' : 'utf8',
    manifest: argumentos.artifactManifest,
  });
  return { ok: true, texto: JSON.stringify(artifact) };
}
