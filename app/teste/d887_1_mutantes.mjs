// D887-1 · cada mutação tem de derrubar a prova. Restaura sempre. Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/d887_1_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const UNI = ['teste/d887_1_mcp_koema_teste.mjs'], INT = ['teste/d887_1_integracao_teste.mjs'];
const M = [
  ['textos e criação do zero do destino koema desligados', 'servidor/onda2/mcp.mjs', "const K = destino === 'koema';", "const K = false;", UNI],
  ['config da Koema criada sem pasta privada', 'servidor/onda2/mcp.mjs', "if (K) fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });", "", UNI],
  ['desfazer devolve arquivo vazio (inválido) quando a config nasceu da adição', 'servidor/onda2/mcp.mjs', "grava(K && antes === '' ? CONFIG_VAZIA : antes)", "grava(antes)", UNI],
  ['conversão da config ignora http', 'servidor/mcp/config_koema.mjs', "else if (v.type === 'http'", "else if (false", UNI],
  ['config devolve variáveis de ambiente por VALOR', 'servidor/mcp/config_koema.mjs', "variaveis: Object.keys(v.env && typeof v.env === 'object' ? v.env : {}).filter((k) => VAR.test(k))", "variaveis: Object.values(v.env && typeof v.env === 'object' ? v.env : {})", UNI],
  ['app volta a gravar no destino Claude', 'servidor/koema-ui.mjs', "destino: 'koema' });\n// Conselho 3", "destino: 'claude' });\n// Conselho 3", INT],
  ['cliente próprio deixa de ler a config da Koema', 'servidor/koema-ui.mjs', "guardadas: () => ({ ...lerConfigKoema(ARQ_MCP_KOEMA), ", "guardadas: () => ({ ", INT],
];
const roda = (t) => spawnSync(process.execPath, ['--test', ...t], { cwd: raiz, encoding: 'utf8', timeout: 240000, env: process.env });
let vivos = 0;
for (const [nome, arq, de, para, testes] of M) {
  const f = raiz + arq, orig = fs.readFileSync(f, 'utf8');
  if (!orig.includes(de)) { console.log(`INVÁLIDO   ${nome}`); vivos++; continue; }
  let morto = false; try { fs.writeFileSync(f, orig.replace(de, () => para)); const r = roda(testes); morto = r.status !== 0 && /^not ok/m.test(r.stdout || ''); } finally { fs.writeFileSync(f, orig); }
  if (!morto) vivos++; console.log(`${morto ? 'MORTO     ' : 'SOBREVIVEU'} ${nome}`);
}
console.log(`# mutantes: ${M.length}, sobreviventes/inválidos: ${vivos}`); process.exit(vivos ? 1 : 0);
