// D887-3 · cada mutação tem de derrubar a prova. Restaura sempre. Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/d887_3_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const T = ['teste/d887_3_codex_esquema_teste.mjs'];
const M = [
  ['Codex deixa de receber --output-schema', 'servidor/assinaturas/tabela.mjs', "...(esquemaArquivo ? ['--output-schema', esquemaArquivo] : []),", "", T],
  ['arquivo do esquema legível por outros', 'servidor/assinaturas/assinaturas.mjs', "JSON.stringify(corpo.esquema), { mode: 0o600 }", "JSON.stringify(corpo.esquema), { mode: 0o644 }", T],
  ['instrução de sistema não vai ao Codex', 'servidor/assinaturas/assinaturas.mjs', "a.familia === 'codex' && corpo.esquema && typeof corpo.sistema === 'string'", "false && typeof corpo.sistema === 'string'", T],
  ['instrução de sistema vai ao Codex mesmo sem esquema', 'servidor/assinaturas/assinaturas.mjs', "a.familia === 'codex' && corpo.esquema && typeof corpo.sistema === 'string'", "a.familia === 'codex' && typeof corpo.sistema === 'string'", T],
  ['esquema aceito para qualquer família', 'servidor/assinaturas/assinaturas.mjs', "!['claude', 'codex'].includes(a.familia)) recusa(422, 'saída estruturada", "false) recusa(422, 'saída estruturada", T],
  ['esquema deixa de ser entregue ao lançador', 'servidor/assinaturas/assinaturas.mjs', "esquema: corpo.esquema, esquemaArquivo }", "esquema: corpo.esquema }", T],
  ['servidor volta a exigir Claude', 'servidor/koema-ui.mjs', "if (!EXECUTA_AGENTE.has(LANCADOR[corpo.assinatura]?.familia))", "if (LANCADOR[corpo.assinatura]?.familia !== 'claude')", T],
  ['esquema com controle total abre escrita (workspace-write)', 'servidor/assinaturas/tabela.mjs', "!esquemaArquivo && modo === 'controle_total' && pastas.length ?", "modo === 'controle_total' && pastas.length ?", T],
  ['esquema com controle total leva --add-dir', 'servidor/assinaturas/tabela.mjs', "...(!esquemaArquivo && modo === 'controle_total' ?", "...(modo === 'controle_total' ?", T],
  ['esquema gravado fora do try (pasta sobra na falha)', 'servidor/assinaturas/assinaturas.mjs', "    let fd, filho, esquemaArquivo = null;\n    try {\n      if (corpo.esquema && a.familia === 'codex') {", "    let fd, filho, esquemaArquivo = null; if (corpo.esquema && a.familia === 'codex') {", T],
  ['lista de executores sem Codex', 'servidor/assinaturas/tabela.mjs', "new Set(['claude', 'codex'])", "new Set(['claude'])", T],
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
