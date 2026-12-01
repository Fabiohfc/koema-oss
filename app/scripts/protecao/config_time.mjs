// Configuração do pacote do time = a configuração normal (package.json › build) com os recursos trocados pelos protegidos.
// "extends": "package.json" não serve: o electron-builder lê o package.json inteiro como configuração e recusa.
import fs from 'node:fs';
const base = JSON.parse(fs.readFileSync('package.json', 'utf8')).build;
const { extraResources } = JSON.parse(fs.readFileSync('scripts/protecao/electron-builder.time.json', 'utf8'));
if (!base || !Array.isArray(extraResources) || !extraResources.some((r) => r.from === 'build/servidor_protegido')) throw new Error('configuração do time sem a ponte protegida');
fs.writeFileSync('build/electron-builder.time.json', JSON.stringify({ ...base, extraResources,
  // as do próprio win (runtime do Predador: build/predador-tools/win-x64) continuam; o Open Design entra só no pacote do time
  win: { ...base.win, extraResources: [...(base.win?.extraResources ?? []), { from: 'build/opendesign-win', to: 'opendesign-win' }] },
}, null, 1));
