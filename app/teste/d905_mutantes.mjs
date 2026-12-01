// D905 · cada mutação tem de derrubar a prova. Restaura sempre (NUNCA matar no meio). Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/d905_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const T = ['teste/d905_grafo_teste.mjs'], G = 'servidor/memoria/grafo_skills.mjs', S = 'servidor/memoria_servico.mjs';
const M = [
  ['strip do JS (trim)', G, "export const pyStrip = (s) => s.replace(RE_ESP, '');", "export const pyStrip = (s) => s.trim();", T],
  ['comprimento em UTF-16', G, "export const cpLen = (s) => { let n = 0; for (const _ of s) n++; return n; };", "export const cpLen = (s) => s.length;", T],
  ['fatia em UTF-16', G, "export const cpSlice = (s, n) => { let i = 0, k = 0; for (const c of s) { if (k >= n) break; i += c.length; k++; } return s.slice(0, i); };", "export const cpSlice = (s, n) => s.slice(0, n);", T],
  ['ordem por UTF-16', G, "const ordenado = (it) => Array.from(it).sort(cmp);", "const ordenado = (it) => Array.from(it).sort();", T],
  ['splitlines só em \\n', G, "else if ('\\n\\v\\f\\x1c\\x1d\\x1e\\x85\\u2028\\u2029'.includes(c))", "else if (c === '\\n')", T],
  ['JSON sem espaços do Python', G, "if (Array.isArray(v)) return `[${v.map(pyJson).join(', ')}]`;", "if (Array.isArray(v)) return `[${v.map(pyJson).join(',')}]`;", T],
  ['JSON de objeto sem espaço', G, "return `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${pyJson(x)}`).join(', ')}}`;", "return `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}:${pyJson(x)}`).join(', ')}}`;", T],
  ['pasta oculta entra no glob', G, "if (!ehPasta(dir, e) || e.name.startsWith('.')) continue;", "if (!ehPasta(dir, e)) continue;", T],
  ['symlink de pasta não é seguido', G, "if (e.isSymbolicLink()) return fs.statSync(junta(dir, e.name)).isDirectory();", "if (e.isSymbolicLink()) return false;", T],
  ['glob não conta link quebrado', G, "try { fs.lstatSync(f); yield f; }", "try { fs.statSync(f); yield f; }", T],
  ['glob em pós-ordem', G, "const p = junta(dir, e.name); yield p; yield* rec(p);", "const p = junta(dir, e.name); yield* rec(p); yield p;", T],
  ['BOM removido na leitura', G, "{ fatal: true, ignoreBOM: true }", "{ fatal: true }", T],
  ['newline universal ausente', G, "return t.replace(/\\r\\n?/g, '\\n');", "return t;", T],
  ['$ do regex em qualquer quebra', G, "(?![^\\\\n])`, 'g');", "$`, 'gm');", T],
  ['ponto do regex sem \\n', G, "(description|category)[${WS}]*:[${WS}]*[\"']?([^\\\\n]+?)", "(description|category)[${WS}]*:[${WS}]*[\"']?(.+?)", T],
  ['hífen \\b ASCII', G, "const HYPH = /(?<![\\p{L}\\p{N}_])[a-z0-9]+(?:-[a-z0-9]+)+(?![\\p{L}\\p{N}_])/gu;", "const HYPH = /\\b[a-z0-9]+(?:-[a-z0-9]+)+\\b/g;", T],
  ['safe por unidade UTF-16', G, "nome.replace(/[^A-Za-z0-9._-]/gu, '_')", "nome.replace(/[^A-Za-z0-9._-]/g, '_')", T],
  ['aresta declarada assimétrica', G, "for (const h of hits) { conj(declared, n).add(h); conj(declared, h).add(n); }", "for (const h of hits) { conj(declared, n).add(h); }", T],
  ['utilitária vira clique', G, "if (UTIL.has(a) && !UTIL.has(b)) continue; ", "", T],
  ['MCP aura some', G, "conj(curated, m).add(`mcp:${mcp}`);", "void m;", T],
  ['temático dirigido', G, "inc(ns[i], ns[j]); inc(ns[j], ns[i]);", "inc(ns[i], ns[j]);", T],
  ['sem bônus de prefixo', G, "(pref.get(a) === pref.get(b) ? PREFIX_BONUS : 0.0)", "0.0", T],
  ['top-k a mais', G, "cand.slice(0, TOP_K)", "cand.slice(0, TOP_K + 1)", T],
  ['ordem do candidato invertida', G, "cand.sort((x, y) => (y[0] - x[0]) || cmp(y[1], x[1]));", "cand.sort((x, y) => (y[0] - x[0]) || cmp(x[1], y[1]));", T],
  ['temático duplica forte', G, "if (d.has(x) || c.has(x)) t.delete(x);", "", T],
  ['fallback sem desempate', G, "for (const [b, c] of [...vizinhos].sort((x, y) => cmp(x[0], y[0])))", "for (const [b, c] of [...vizinhos])", T],
  ['fallback para quem tem aresta', G, "if ((declared.get(a)?.size) || (curated.get(a)?.size) || (thematic.get(a)?.size)) continue;", "if ((declared.get(a)?.size) || (curated.get(a)?.size)) continue;", T],
  ['corpo sem o começo no token', G, "baseTxt += ` ${cpSlice(corpo, 600)}`;", "", T],
  ['ramo não herda por empate', G, "else if (hops.get(m) === hops.get(n) + 1) for (const x of label.get(n)) label.get(m).add(x);", "", T],
  ['trilha não entra como família', G, "...conf.trails.map(([b, p]) => [`trilha-${b}`, [...p]])], g = construir(skills, familias);", "], g = construir(skills, familias);", T],
  ['duplicata por caixa mantém a menor', G, "cpLen(skills.get(b).body) - cpLen(skills.get(a).body)", "cpLen(skills.get(a).body) - cpLen(skills.get(b).body)", T],
  ['categoria pela pasta de cima some', G, "(pai !== 'skills' ? pai : '')", "''", T],
  ['sobra do índice some', G, "skills.set(nome, { desc, category: '', body: '', src: 'index' });", "void desc;", T],
  ['notas velhas não saem', G, "for (const f of antigas) if (!arquivos.has(`skills/${f}`)) fsx.rmSync(junta(raiz, 'skills', f), { force: true });", "", T],
  ['sai nota nova também', G, "if (!arquivos.has(`skills/${f}`)) fsx.rmSync(", "if (true) fsx.rmSync(", T],
  ['sem trava de escrita', G, "const pegar = () => { fsx.writeFileSync(trava, corpoTrava(), { flag: 'wx' }); };", "const pegar = () => { };", T],
  ['trava recente é ignorada', G, "if (agora() - t < 600000) throw recusa('outra regeneração do grafo está em andamento (trava .grafo.lock)', 'em_andamento');", "", T],
  ['trava velha nunca expira', G, "if (agora() - t < 600000) throw recusa('outra", "if (true) throw recusa('outra", T],
  ['retomada da trava não é exclusiva', G, "try { fsx.renameSync(trava, `${trava}.vencida-${meu}`); } catch { throw recusa('outra regeneração do grafo está em andamento (a trava vencida foi retomada por outro)', 'em_andamento'); }", "try { fsx.unlinkSync(trava); } catch { /* ok */ }", T],
  ['apaga a trava dos outros', G, "if (JSON.parse(fsx.readFileSync(trava, 'utf8')).token === meu) fsx.unlinkSync(trava);", "fsx.unlinkSync(trava);", T],
  ['trava não é solta', G, "finally { try { if (JSON.parse(fsx.readFileSync(trava, 'utf8')).token === meu) fsx.unlinkSync(trava); } catch { /* ausente ou de outro: não é minha */ } }", "finally { void 0; }", T],
  ['falha no meio não devolve o que trocou', G, "for (const { alvo, bak } of feitos.reverse()) { try { fsx.unlinkSync(alvo); } catch { /* não chegou a existir */ } if (bak) { try { fsx.renameSync(bak, alvo); } catch { /* o backup fica ao lado: .bak */ } } }", "", T],
  ['não guarda o arquivo anterior', G, "if (tinha) fsx.renameSync(alvo, bak);", "", T],
  ['backup fica depois do sucesso', G, "for (const { bak } of feitos) if (bak) { try { fsx.unlinkSync(bak); } catch { /* backup que sobrou não muda o grafo */ } }", "", T],
  ['temporários ficam na falha', G, "for (const t of tmps) if (t) { try { fsx.unlinkSync(t); } catch { /* já foi */ } }\n    for (const { alvo, bak }", "\n    for (const { alvo, bak }", T],
  ['link criado durante a escrita', G, "    verificarDestino({ hub, arquivos: [...arquivos.keys()], fsx });   // nada virou link enquanto escrevia\n", "", T],
  ['planejar não olha o destino', G, "try { verificarDestino({ hub, extras: [arqSig] }); } catch (e) { return { feito: false, motivo: e.motivo ?? 'destino_inseguro', frase: e.message }; }", "", T],
  ['planejar não olha a assinatura link', G, "verificarDestino({ hub, extras: [arqSig] })", "verificarDestino({ hub })", T],
  ['assinatura segue link', G, "gravarAtomico(plano.arqSig, plano.sig, fsx);", "fsx.writeFileSync(plano.arqSig, plano.sig, 'utf8');", T],
  ['falha da assinatura some', G, "catch (e) { return { arquivos: n, frase: `skills graph regenerated (${plano.sig}), mas a assinatura não foi gravada", "catch (e) { throw e; void `skills graph regenerated (${plano.sig}), mas a assinatura não foi gravada", T],
  ['arquivo-alvo link é seguido', G, "if (lst(junta(raiz, rel))?.isSymbolicLink()) throw recusa(`${rel} no hub", "if (false) throw recusa(`${rel} no hub", T],
  ['velhas apagadas antes de gravar', G, "const antigas = fsx.readdirSync(junta(raiz, 'skills')).filter((f) => /^skill_.*\\.md$/.test(f));", "const antigas = fsx.readdirSync(junta(raiz, 'skills')).filter((f) => /^skill_.*\\.md$/.test(f)); for (const f of antigas) fsx.rmSync(junta(raiz, 'skills', f));", T],
  ['skills/ que é link é usado', G, "if (lst(junta(raiz, 'skills'))?.isSymbolicLink()) throw", "if (false) throw", T],
  ['serviço não repassa forcar', S, "forcar: corpo.forcar === true", "forcar: false", T],
  ['serviço deixa estourar a escrita', S, "try { r = aplicarRefresh({ plano }); } catch (e) {", "try { r = aplicarRefresh({ plano }); } catch (e) { throw e;", T],
  ['qualquer máquina escreve', G, "if (!ehEscritor({ env, lerMachineId }))", "if (false)", T],
  ['escritor por qualquer id', G, ".slice(0, 16) === ID_ESCRITOR", ".slice(0, 16) !== ''", T],
  ['planejar grava a assinatura', G, "const r = gerarGrafo({ casa, indice }); return { feito: true,", "const r = gerarGrafo({ casa, indice }); fs.writeFileSync(arqSig, sig); return { feito: true,", T],
  ['fresco regera', G, "if (!forcar && sig === velha && fs.existsSync(junta(hub, 'skills_codep.json')))", "if (false)", T],
  ['meio arredonda para cima', G, "d > 0.5 ? r + 1 : d < 0.5 ? r : (r % 2 === 0 ? r : r + 1)", "d >= 0.5 ? r + 1 : r", T],
  ['assinatura sem a raiz local', G, ", junta(casa, '.claude', 'skills')]) {", "]) {", T],
  ['serviço js sem cartão', S, "exige(corpo, `Refrescar o grafo de skills pelo gerador em Node (D905)", "void (corpo, `Refrescar o grafo de skills pelo gerador em Node (D905)", T],
  ['serviço js grava sem escritor', S, "if (!plano.feito) return { feito: false, motor: 'js',", "if (false) return { feito: false, motor: 'js',", T],
  ['serviço js usa o .py', S, "if (corpo?.motor === 'js') {", "if (false) {", T],
];
const roda = (t) => spawnSync(process.execPath, ['--test', ...t], { cwd: raiz, encoding: 'utf8', timeout: 200000, env: process.env });
const base = roda(T); if (base.status !== 0 || /^not ok/m.test(base.stdout || '')) { console.log('ABORTADO: a prova não está verde sem mutação'); process.exit(2); }
let vivos = 0;
for (const [nome, arq, de, para, testes] of M) {
  const f = raiz + arq, orig = fs.readFileSync(f, 'utf8');
  if (!orig.includes(de)) { console.log(`INVÁLIDO   ${nome}`); vivos++; continue; }
  let morto = false; try { fs.writeFileSync(f, orig.replace(de, () => para)); const r = roda(testes); morto = r.status !== 0 && (/^not ok/m.test(r.stdout || '') || r.signal === 'SIGTERM' || r.error?.code === 'ETIMEDOUT'); } finally { fs.writeFileSync(f, orig); }
  if (!morto) vivos++; console.log(`${morto ? 'MORTO     ' : 'SOBREVIVEU'} ${nome}`);
}
console.log(`# mutantes: ${M.length}, sobreviventes/inválidos: ${vivos}`); process.exit(vivos ? 1 : 0);
