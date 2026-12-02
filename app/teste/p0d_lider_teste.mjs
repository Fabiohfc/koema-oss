import test from 'node:test';
import fs from 'node:fs';
// A suíte do líder mora em teste/p0d/ (pasta ignorada pelo git, gerada localmente): num clone novo ela não existe e o teste fica pulado.
const FRENTE = new URL('./p0d/frente_teste.mjs', import.meta.url);
if (fs.existsSync(FRENTE)) await import(FRENTE.href);
else test('P0d · líder (teste/p0d/frente_teste.mjs)', { skip: 'falta teste/p0d/frente_teste.mjs: pasta local ignorada pelo git, não publicada' }, () => {});
