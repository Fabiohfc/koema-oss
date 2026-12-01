// D887-7 · cada mutação tem de derrubar a prova. Restaura sempre. Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/d887_7_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const T = ['teste/d887_7_fontes_teste.mjs'], U = 'servidor/koema-ui.mjs';
const M = [
  ['listagem ignora a configuração da Koema', 'servidor/onda1/mcp.mjs', "if (koema) { fontes.koema = koemaJson;", "if (false) { fontes.koema = koemaJson;", T],
  ['listagem rotula a Koema como Claude', 'servidor/onda1/mcp.mjs', "deObjeto('koema', koema.mcpServers)", "deObjeto('claude', koema.mcpServers)", T],
  ['padrão sem koemaJson', 'servidor/onda1/rotas.mjs', "mcp: { koemaJson: path.join(casa, '.koema/mcp.json'), ", "mcp: { ", T],
  ['carga ignora o rótulo da Koema', 'servidor/personalizar/mcp_massa.mjs', "`já existe uma conexão com esse nome na configuração ${deQuem}, com outro conteúdo`", "`já existe uma conexão com esse nome na configuração do Claude Code, com outro conteúdo`", T],
  ['rota de listagem sem a Koema', U, "koemaJson: ARQ_MCP_KOEMA }, // D887-7", "}, // D887-7", T],
  ['carga em massa volta a olhar o Claude', U, "const CARGA_MCP = criarCargaMcp({ deQuem: 'da Koema', arquivo: ARQ_MCP_KOEMA,", "const CARGA_MCP = criarCargaMcp({ deQuem: 'da Koema', arquivo: ARQ_MCP_CLAUDE,", T],
  ['catálogo volta a olhar o Claude', U, "  cargaMcp: criarCargaMcp({ deQuem: 'da Koema', arquivo: ARQ_MCP_KOEMA,", "  cargaMcp: criarCargaMcp({ deQuem: 'da Koema', arquivo: ARQ_MCP_CLAUDE,", T],
  ['atalho "trazer do agente" dispensa a colisão sempre', 'servidor/personalizar/mcp_massa.mjs', "!(c.trazer_do_agente && origemEhArquivo)", "!c.trazer_do_agente", T],
  ['configuração truncada vira "sem conflito"', 'servidor/personalizar/mcp_massa.mjs', "catch { return recusa(409, `a configuração ${deQuem} não pôde ser lida (JSON inválido ou truncado): confira o arquivo antes de carregar`); }", "catch { return {}; }", T],
  ['erro de leitura (não ENOENT) vira "sem conflito"', 'servidor/personalizar/mcp_massa.mjs', "if (e.code === 'ENOENT') return {}; return recusa(409,", "return {}; return recusa(409,", T],
  ['Descobrir fala "do Claude Code"', U, "  cargaMcp: criarCargaMcp({ deQuem: 'da Koema',", "  cargaMcp: criarCargaMcp({ deQuem: 'do Claude Code',", T],
  ['a carga escreve na configuração', 'servidor/personalizar/mcp_massa.mjs', "      grava(desligadas, novo);", "      grava(arquivo, novo);", T],
  ['produção perde as fontes externas', U, "padroesOnda1(HOME).mcp), koemaJson", "{}), koemaJson", T],
  ['mcpServers array vira "sem conflito"', 'servidor/personalizar/mcp_massa.mjs', ": recusa(409, `a configuração ${deQuem} está fora do formato", ": ({}) || recusa(409, `a configuração ${deQuem} está fora do formato", T],
  ['listagem vaza args/env', 'servidor/onda1/mcp.mjs', "return { nome, origem, tipo: url ? 'remoto' : 'local',", "return { nome, origem, args: c?.args, env: c?.env, tipo: url ? 'remoto' : 'local',", T],
];
const roda = (t) => spawnSync(process.execPath, ['--test', ...t], { cwd: raiz, encoding: 'utf8', timeout: 240000, env: process.env });
const base = roda(T); if (base.status !== 0 || /^not ok/m.test(base.stdout || '')) { console.log('ABORTADO: a prova não está verde sem mutação (falha de ambiente?)'); process.exit(2); }
let vivos = 0;
for (const [nome, arq, de, para, testes] of M) {
  const f = raiz + arq, orig = fs.readFileSync(f, 'utf8');
  if (!orig.includes(de)) { console.log(`INVÁLIDO   ${nome}`); vivos++; continue; }
  let morto = false; try { fs.writeFileSync(f, orig.replace(de, () => para)); const r = roda(testes); morto = r.status !== 0 && /^not ok/m.test(r.stdout || ''); } finally { fs.writeFileSync(f, orig); }
  if (!morto) vivos++; console.log(`${morto ? 'MORTO     ' : 'SOBREVIVEU'} ${nome}`);
}
console.log(`# mutantes: ${M.length}, sobreviventes/inválidos: ${vivos}`); process.exit(vivos ? 1 : 0);
