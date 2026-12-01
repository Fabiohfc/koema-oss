import fs from 'node:fs';
import ts from 'typescript';
// Classificadores sem imports: usa o compilador já instalado, sem iniciar esbuild.
export const carregarTs = (arquivo) => import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(fs.readFileSync(arquivo, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText).toString('base64'));
