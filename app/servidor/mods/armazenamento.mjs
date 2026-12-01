import fs from 'node:fs';
import path from 'node:path';
import { recusa } from '../onda2/comum.mjs';

// Conferir antes de mkdir/rename/write: nenhum ancestral existente pode
// redirecionar a pasta de dados. Não cria nada durante a prévia.
export function exigeArvoreSemLinks(destino) {
  let p = path.resolve(destino);
  for (;;) {
    try { if (fs.lstatSync(p).isSymbolicLink()) recusa(422, 'A pasta de dados contém um link. Nenhum arquivo foi alterado.'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    const pai = path.dirname(p); if (pai === p) return; p = pai;
  }
}
