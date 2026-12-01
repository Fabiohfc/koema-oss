// D887-6 · cada mutação tem de derrubar a prova. Restaura sempre. Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/d887_6_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const T = ['teste/d887_6_skills_teste.mjs'], C = 'servidor/caminhos_koema.mjs';
const M = [
  ['lugar antigo vence o da Koema', C, "if (existe(novo)) return { caminho: novo, origem: 'koema' };\n  if (existe(antigo)) return { caminho: antigo, origem: 'legado' };", "if (existe(antigo)) return { caminho: antigo, origem: 'legado' };\n  if (existe(novo)) return { caminho: novo, origem: 'koema' };", T],
  ['KOEMA_SKILLS relativo vale', C, "typeof forcada === 'string' && path.isAbsolute(forcada)", "typeof forcada === 'string'", T],
  ['ambiente ignorado', C, "if (typeof forcada === 'string' && path.isAbsolute(forcada)) return", "if (false) return", T],
  ['nome de skill não validado (caminho)', C, "if (!NOME_SKILL.test(nome ?? '') || !ARQ_SKILL.test(arquivo)) throw", "if (false) throw", T],
  ['arquivo de skill não validado', C, "|| !ARQ_SKILL.test(arquivo)) throw", ") throw", T],
  ['nome não validado na migração', C, "if (!NOME_SKILL.test(nome ?? '')) throw new Error('nome de skill inválido');", "", T],
  ['origem link simbólico é copiada', C, "if (!st || !st.isDirectory()) return", "if (!st) return", T],
  ['copia .git', C, "path.basename(o) !== '.git' && !fs.lstatSync(o).isSymbolicLink()", "!fs.lstatSync(o).isSymbolicLink()", T],
  ['copia link simbólico interno', C, "path.basename(o) !== '.git' && !fs.lstatSync(o).isSymbolicLink()", "path.basename(o) !== '.git'", T],
  ['sobrescreve quem chegou antes (sem reserva)', C, "try { fs.mkdirSync(novo, { mode: 0o700 }); } catch (e) { if (e.code === 'EEXIST') perdeu = true; else throw e; }\n    if (!perdeu) {\n      const reserva", "fs.rmSync(novo, { recursive: true, force: true });\n    if (!perdeu) {\n      const reserva", T],
  ['não checa a identidade da reserva', C, "if (!nossa()) perdeu = true;", "if (false) perdeu = true;", T],
  ['temporário sobra', C, "} finally { fs.rmSync(tmp, { recursive: true, force: true }); }\n  return { skill: nome", "} finally { }\n  return { skill: nome", T],
  ['portão de cópia ignora o caminho resolvido', 'servidor/predador/entrega.mjs', "const alvo = script ?? cleanroomCheck({ casa, env }).caminho;", "const alvo = script ?? '/x/cleanroom_check.py';", T],
  ['portão de cópia resolve só na criação (não na hora)', 'servidor/predador/entrega.mjs', "export const copiaPorCleanroom = ({ casa = os.homedir(), env = process.env, script = null, rodar = roda } = {}) => async ({ saida, referencias }) => {\n  const alvo = script ?? cleanroomCheck({ casa, env }).caminho;", "export const copiaPorCleanroom = ({ casa = os.homedir(), env = process.env, script = null, rodar = roda } = {}, alvo0 = script ?? cleanroomCheck({ casa, env }).caminho) => async ({ saida, referencias }) => {\n  const alvo = alvo0;", T],
  ['limpeza apaga instalação concorrente', C, "try { fs.rmdirSync(novo); } catch { /* não vazio", "try { fs.rmSync(novo, { recursive: true, force: true }); } catch { /* não vazio", T],
  ['permissão negada vira sem_origem', C, "if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw e;", "return null;", T],
  ['Forja só liga o portão se o verificador existir na subida', 'servidor/koema-ui.mjs', "...(!ENSAIO ? { portaoCopia:", "...(!ENSAIO && fs.existsSync(cleanroomCheck({ casa: HOME }).caminho) ? { portaoCopia:", T],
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
