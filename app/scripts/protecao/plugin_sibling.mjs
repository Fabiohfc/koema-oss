// Camada 1 · plugin esbuild: para cada arquivo de SIBLING_REESCRITA, troca o token `import.meta.url` por
// `new URL('<relativo a servidor/>', import.meta.url).href` ANTES do bundle. Depois do empacotamento, o arquivo final
// (servidor/koema-ui.mjs) fica no mesmo lugar de sempre, então essa expressão recalcula, em tempo de execução, o
// caminho que o módulo original enxergava — sem gravar nenhum caminho absoluto da instalação.
import fs from 'node:fs/promises';
import path from 'node:path';
import { SIBLING_REESCRITA } from './mapa_sibling.mjs';

export function pluginSibling(raizServidor) {
  const porCaminhoAbsoluto = new Map(SIBLING_REESCRITA.map((rel) => [path.resolve(raizServidor, rel), rel]));
  return {
    name: 'koema-sibling-import-meta-url',
    setup(build) {
      build.onLoad({ filter: /\.mjs$/ }, async (args) => {
        const rel = porCaminhoAbsoluto.get(args.path);
        if (!rel) return null;
        let texto = await fs.readFile(args.path, 'utf8');
        const antes = (texto.match(/import\.meta\.url/g) || []).length;
        if (antes === 0) throw new Error(`${rel}: esperava ao menos um import.meta.url e não achou nenhum (mapa desatualizado?)`);
        texto = texto.replaceAll('import.meta.url', `new URL(${JSON.stringify(rel)}, import.meta.url).href`);
        return { contents: texto, loader: 'js' };
      });
    },
  };
}
