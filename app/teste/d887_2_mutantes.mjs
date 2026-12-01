// D887-2 · cada mutação tem de derrubar a prova. Restaura sempre. Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/d887_2_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const T = ['teste/d887_2_caminhos_teste.mjs'];
const M = [
  ['env relativo aceito', 'servidor/caminhos_koema.mjs', 'path.isAbsolute(forcado)', 'typeof forcado === "string" && forcado', T],
  ['o novo deixa de vencer o antigo', 'servidor/caminhos_koema.mjs', "else if (existe(novo))", "else if (false)", T],
  ['o antigo deixa de valer (quebra compatibilidade)', 'servidor/caminhos_koema.mjs', "else if (existe(antigo))", "else if (false)", T],
  ['migração apaga o antigo', 'servidor/caminhos_koema.mjs', "relatorio.copiados.push(k);", "fs.rmSync(antigo, { recursive: true, force: true }); relatorio.copiados.push(k);", T],
  ['avulso migrado legível por outros', 'servidor/caminhos_koema.mjs', "{ mode: 0o600, flag: 'wx' }", "{ mode: 0o644, flag: 'wx' }", T],
  ['hub migrado aberto (0755)', 'servidor/caminhos_koema.mjs', "fs.mkdirSync(tmp, { mode: 0o700 }); fs.chmodSync(tmp, 0o700); fs.cpSync(antigo, tmp, { recursive: true, force: false, errorOnExist: false, filter: (o) => path.basename(o) !== '.git' }); fs.chmodSync(tmp, 0o700);", "fs.mkdirSync(tmp, { mode: 0o755 }); fs.cpSync(antigo, tmp, { recursive: true, force: false, errorOnExist: false, filter: (o) => path.basename(o) !== '.git' });", T],
  ['avulso publicado por rename (sobrescreve)', 'servidor/caminhos_koema.mjs', "fs.linkSync(tmp, novo)", "fs.renameSync(tmp, novo)", T],
  ['hub sem reserva atômica do nome (substitui o de outro)', 'servidor/caminhos_koema.mjs', "try { fs.mkdirSync(novo, { mode: 0o700 }); } catch (e) { if (e.code === 'EEXIST') perdeu = true; else throw e; }", "", T],
  ['temporário volta a ser só por PID', 'servidor/caminhos_koema.mjs', "-${crypto.randomBytes(6).toString('hex')}`", "`", T],
  ['falha no meio deixa temporário/hub parcial', 'servidor/caminhos_koema.mjs', "finally { fs.rmSync(tmp, { recursive: true, force: true }); }", "finally { }", T],
  ['migração do hub leva o .git', 'servidor/caminhos_koema.mjs', "path.basename(o) !== '.git'", "true", T],
  ['quadro volta ao caminho do Claude', 'servidor/onda2/quadro.mjs', "caminhosKoema({ casa: HOME }).quadro;", "path.join(HOME, '.claude/koema-memory/_estado/quadro.json');", T],
  ['política volta ao caminho do Claude', 'servidor/inbox.mjs', "caminhosKoema().politica;", "path.join(os.homedir(), '.claude/koema-memory/whatsapp_politica_contatos.json');", T],
  ['lerQuadroReal volta ao caminho do Claude', 'servidor/harness/ferramentas.mjs', "caminhosKoema({ casa: HOME }).quadro", "path.join(HOME, '.claude/koema-memory/_estado/quadro.json')", T],
  ['hub/índice da onda 1 voltam ao Claude', 'servidor/onda1/rotas.mjs', "const cam = caminhosKoema({ casa }), hub = cam.hub,", "const cam = { hub: path.join(casa, '.claude/koema-memory'), indice: path.join(casa, '.claude/koema-index/KOEMA_INDEX.tsv') }, hub = cam.hub,", T],
  ['hub da partida volta ao Claude', 'servidor/plataforma/partida.mjs', "caminhosKoema({ casa, env, existe }).hub,", "p.join(casa, '.claude', 'koema-memory'),", T],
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
