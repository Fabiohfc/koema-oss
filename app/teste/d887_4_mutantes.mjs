// D887-4 · cada mutação tem de derrubar a prova. Restaura sempre. Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/d887_4_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const T = ['teste/d887_4_memoria_servico_teste.mjs'], S = 'servidor/memoria_servico.mjs';
const M = [
  ['aplicar ignora a prévia (prévia escreve)', S, "    if (aplicar) {\n      const tmp", "    if (true) {\n      const tmp", T],
  ['segue link simbólico', S, "if (st.isSymbolicLink()) { r.ignoradas.simbolico++; continue; }", "", T],
  ['regrava nota que já tem date', S, "if (FM_DATA.test(fm)) return null;", "", T],
  ['sobrescreve tags existentes', S, "if (!FM_TAGS.test(fm)) linhas.push", "if (true) linhas.push", T],
  ['modo do arquivo vira 0600', S, "fs.chmodSync(tmp, st.mode & 0o777);", "", T],
  ['não confere se a nota mudou', S, "if (!mesmoConteudo(arq, bytes)) { r.ignoradas.mudou++; continue; }", "", T],
  ['confere a mudança ANTES de gravar o temporário (janela do R1)', S, "        _antesDeRenomear?.(arq);\n", "", T],
  ['leitura segue link (sem O_NOFOLLOW)', S, "fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch (e) {", "fs.constants.O_RDONLY | fs.constants.O_NONBLOCK); } catch (e) {", T],
  ['sem nenhum teto de leitura', S, "if (st.size > TETO_NOTA) { r.ignoradas.grande++; continue; }\n      const buf = Buffer.alloc(Math.min(st.size, TETO_NOTA) + 1); let n = 0, k; while (n < buf.length && (k = fs.readSync(fd, buf, n, buf.length - n, n)) > 0) n += k;\n      if (n > TETO_NOTA) { r.ignoradas.grande++; continue; }", "const buf = fs.readFileSync(fd), n = buf.length;", T],
  ['abre sem O_NONBLOCK (FIFO trava)', S, "fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch (e) {", "fs.constants.O_NOFOLLOW); } catch (e) {", T],
  ['recheca só por tamanho (conteúdo não conta)', S, "n === esperado.length && b.equals(esperado)", "n === esperado.length", T],
  ['grava reconvertendo o texto (não-UTF-8 vira U+FFFD)', S, "Buffer.concat([Buffer.from(p.prefixo), bytes.subarray(p.corte)])", "p.novo", T],
  ['gerador buscado de novo na execução', S, "limpa, achado: a }); // roda exatamente", "limpa }); // roda exatamente", T],
  ['hub sumido depois da confirmação vira sucesso', S, "      if (!f.existe) return { feito: false, motivo: 'sem_hub', frase: 'O hub de memória sumiu depois da confirmação: nada foi feito.' };\n", "", T],
  ['"---" dentro do valor fecha o frontmatter', S, "FECHA = /^---[ \\t]*$/m", "FECHA = /---/", T],
  ['"---" colado ao texto vira frontmatter', S, "ABRE = /^---[ \\t]*\\r?\\n/", "ABRE = /^---/", T],
  ['sem teto de 120 s no gerador', S, "{ timeout: 120000 }", "{}", T],
  ['ensaio herda KOEMA_GRAFO_SCRIPT', 'servidor/koema-ui.mjs', "env: ENSAIO ? { KOEMA_GRAFO_SCRIPT: process.env.KOEMA_UI_GRAFO_ENSAIO, KOEMA_PYTHON: process.env.KOEMA_PYTHON } : process.env", "env: process.env", T],
  ['data ignora o nome do arquivo', S, "DATA.exec(nome)?.[1] ?? MOD", "MOD", T],
  ['etiqueta ignora type:', S, "if (t) tag = sanea(t[1]);", "", T],
  ['gerador: lugar antigo vence o da Koema', S, "if (existe(novo)) return { script: novo, origem: 'koema' };\n  if (existe(antigo)) return { script: antigo, origem: 'legado' };", "if (existe(antigo)) return { script: antigo, origem: 'legado' };\n  if (existe(novo)) return { script: novo, origem: 'koema' };", T],
  ['ambiente inexistente cai para outro', S, "return existe(forcado) ? { script: path.normalize(forcado), origem: 'ambiente' } : null;", "if (existe(forcado)) return { script: path.normalize(forcado), origem: 'ambiente' };", T],
  ['saída do gerador sem limpeza de segredo', S, "const corta = (s) => limpa(String(s ?? ''))", "const corta = (s) => String(s ?? '')", T],
  ['saída do gerador sem corte', S, ".slice(0, 2000).trim()", ".trim()", T],
  ['fiar escreve antes de confirmar', S, "      exige(corpo, resumoFiar(p)); const f", "      const f0 = fiarHub({ hub, aplicar: true }); exige(corpo, resumoFiar(p)); const f", T],
  ['grafo roda antes de confirmar', S, "      exige(corpo, `Refrescar o grafo", "      refrescarGrafo({ casa, env, existe, roda, limpa }); exige(corpo, `Refrescar o grafo", T],
  ['rota de fiar sem confirmação no servidor', 'servidor/koema-ui.mjs', "exige: exigeConfirmacao, limpa });\nONDA2.leitura('/api/k/o2/memoria/servico'", "exige: () => {}, limpa });\nONDA2.leitura('/api/k/o2/memoria/servico'", T],
  ['ensaio procura o gerador na casa real', 'servidor/koema-ui.mjs', "casa: ENSAIO ? path.join(DADOS, 'koema_home') : HOME, env:", "casa: HOME, env:", T],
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
