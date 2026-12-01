// D903 · cada mutação tem de derrubar a prova. Restaura sempre (NUNCA matar no meio). Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/d903_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const T = ['teste/d903_predador_codex_teste.mjs', 'teste/predador_teste.mjs'], PR = 'servidor/predador/predador.mjs', TM = 'servidor/onda2/terminal.mjs', RT = 'servidor/predador/rotas.mjs';
const M = [
  ['Codex conta como local', PR, "codex: 'nuvem' });", "codex: 'local' });", T],
  ['Codex usa a frase do Claude', PR, "frase = codex ? FRASE_INICIAL_CODEX : FRASE_INICIAL;", "frase = FRASE_INICIAL;", T],
  ['terminal recebe a frase do Claude para Codex', PR, "frase: codex ? 'predador_codex' : 'predador' }", "frase: 'predador' }", T],
  ['briefing do Codex sem a seção', PR, "textoBriefing(p, presentes(c.dir), { codex }));", "textoBriefing(p, presentes(c.dir), {}));", T],
  ['skill fora de ~/.koema/skills', PR, "caminhoSkill({ nome: 'koema-predador', casa: home })", "caminhoSkill({ nome: 'koema-predador', casa: '/nao-existe' })", T],
  ['sem pulso no despacho', PR, "if (codex) pulso(c, 'working', 'estudo do caso');", "", T],
  ['parar não zera o pulso', PR, "const caso = grava(c, 'encerrado', {}); if (p.despacho?.lancador?.startsWith('codex')) pulso(c, 'idle', ''); // a sessão", "const caso = grava(c, 'encerrado', {}); // a sessão", T],
  ['concluir/descartar não zeram o pulso', PR, "const caso = grava(c, tipo, { motivo }); if (p.despacho?.lancador?.startsWith('codex')) pulso(c, 'idle', '');", "const caso = grava(c, tipo, { motivo });", T],
  ['pasta de atividade nasce aberta', PR, "F.mkdirSync(pasta_atividade, { recursive: true, mode: 0o700 });", "F.mkdirSync(pasta_atividade, { recursive: true, mode: 0o755 });", T],
  ['pulso leva dado do caso', PR, "doing: fazendo, since", "doing: fazendo + ' ' + c.dir, since", T],
  ['exec sem cartão', PR, "exigeConfirmacao(corpo, resumo);\n      const contexto", "const contexto", T],
  ['exec ignora nuvem fechada/confidencial', PR, "      if (!l.disponivel) recusa(403, `${l.nome}: ${l.motivo}`);\n      const outro = pastas().filter((x) => x.id !== c.id).map((x) => projetar(x.id, x.dir)).find((x) => x.em_andamento);\n      if (outro) { if (!p.na_fila) grava(c, 'na_fila', {}); recusa(409, `há um caso em andamento (${outro.pasta}); este fica na fila até ele terminar`, { fila: true, em_andamento: outro.id }); }\n      const resumo = `Rodar", "      const outro = pastas().filter((x) => x.id !== c.id).map((x) => projetar(x.id, x.dir)).find((x) => x.em_andamento);\n      if (outro) { if (!p.na_fila) grava(c, 'na_fila', {}); recusa(409, `há um caso em andamento (${outro.pasta}); este fica na fila até ele terminar`, { fila: true, em_andamento: outro.id }); }\n      const resumo = `Rodar", T],
  ['exec aceita resposta fora do esquema', PR, "|| Object.keys(ARQ_ESTUDO).some((k) => typeof o[k] !== 'string')) {", "|| false) {", T],
  ['exec aceita chave extra', PR, "Object.keys(o).sort().join() !== Object.keys(ARQ_ESTUDO).sort().join() ||", "", T],
  ['exec grava arquivo vazio', PR, ".filter(([k]) => o[k].trim()).map(", ".map(", T],
  ['exec sem teto de tamanho', PR, "if (grandes.length) {", "if (false) {", T],
  ['exec erro do Codex não para o caso', PR, "} catch (e) { parar(); recusa(502, `o Codex não devolveu", "} catch (e) { recusa(502, `o Codex não devolveu", T],
  ['exec resposta tardia grava mesmo com despacho mudado', PR, "if (!vivo()) recusa(409,", "if (false) recusa(409,", T],
  ['exec parar sem conferir despacho', PR, "const parar = () => { if (vivo()) {", "const parar = () => { if (true) {", T],
  ['exec grava direto (sem temporário)', PR, "for (const it of itens) escreve(it.tmp, it.texto);", "for (const it of itens) escreve(it.fim, it.texto);", T],
  ['exec não restaura a entrega anterior', PR, "if (tinha) tenta(() => F.renameSync(it.bak, it.fim)); }", "}", T],
  ['exec não guarda a entrega anterior', PR, "if (tinha) F.renameSync(it.fim, it.bak);", "", T],
  ['exec deixa backup no sucesso', PR, "for (const { it, tinha } of trocados) if (tinha) tenta(() => F.unlinkSync(it.bak));", "", T],
  ['exec falha de gravação não limpa temporários', PR, "for (const it of itens) { tenta(() => F.unlinkSync(it.tmp)); tenta(() => F.unlinkSync(it.bak)); }", "", T],
  ['exec manda o contexto sem envelope', PR, "${envelope(contexto, 'predador:contexto-do-alvo')}", "${contexto}", T],
  ['exec sem pulso working', PR, "pulso(c, 'working', 'estudo do caso (exec)');", "", T],
  ['exec não confere o plano aprovado', PR, "      if (!p.plano.aprovado) recusa(409, 'o plano de estudo ainda não foi aprovado');\n      planoConfere(p);\n      if (p.em_andamento) recusa(409, 'este caso já está em andamento: confira a entrega ou encerre antes de despachar de novo');\n      const l = seletor(p).lancadores.find((x) => x.id === 'codex')", "      const l = seletor(p).lancadores.find((x) => x.id === 'codex')", T],
  ['exec sem executor não recusa', PR, "if (typeof executarCodex !== 'function') recusa(503, 'o executor do Codex não está ligado neste app');", "", T],
  ['caminho do caso segue no texto', PR, "if (dir) x = x.replace(new RegExp(`${INI}${esc(dir)}${FIM}`, 'g'), '<pasta do caso>');", "", T],
  ['HOME segue no texto', PR, "for (const h of new Set(homes)) if (h && h !== '/') x = x.replace(new RegExp(`${INI}${esc(h)}${FIM}`, 'g'), '~');", "", T],
  ['/home/<usuário> segue no texto', PR, "return x.replace(/(?<![\\w:/.-])\\/home\\/[^/\\s`'\"<>)\\]]+/g, '~');", "return x;", T],
  ['file:// não é decodificado', PR, "return decodeURIComponent(c); } catch { return c; } });", "return c; } catch { return c; } });", T],
  ['/home/anabela vira ~bela', PR, "const esc = (x) => x.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&'), FIM = '(?![\\\\w.-])'", "const esc = (x) => x.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&'), FIM = ''", T],
  ['URL web com /home/ é mexida', PR, "INI = '(?<![\\\\w:/.-])';", "INI = '';", T],
  ['BRIEFING do Codex sai sem limpeza', PR, "return codex ? paraNuvem(r, p.dir) : r;", "return r;", T],
  ['BRIEFING do Claude também é limpo', PR, "return codex ? paraNuvem(r, p.dir) : r;", "return paraNuvem(r, p.dir);", T],
  ['contexto do alvo sem limpeza', PR, "const contexto = paraNuvem(tenta(() => lerTexto(F, path.join(c.dir, 'alvo', 'CONTEXTO_NAO_CONFIAVEL.md'), 64 * 1024)?.texto ?? '', ''), c.dir);", "const contexto = tenta(() => lerTexto(F, path.join(c.dir, 'alvo', 'CONTEXTO_NAO_CONFIAVEL.md'), 64 * 1024)?.texto ?? '', '');", T],
  ['rota despachar-exec some', RT, "  roteador.escrita(`${P}/despachar-exec`, (c) => predador.despacharExec(c)); // D903: estudo pelo Codex não interativo, somente leitura\n", "", T],
  ['terminal: frase do Codex vale para qualquer lançador', TM, "lancadores: /^codex$/", "lancadores: /.*/", T],
  ['terminal: frase do Codex com outro texto', TM, "siga-o; ele diz onde está a skill koema-predador e o contrato da sessão.', lancadores: /^codex$/", "siga-o.', lancadores: /^codex$/", T],
  ['terminal: lançador do Claude aceita a frase', TM, "lancadores: /^claude(-|$)/", "lancadores: /.*/", T],
  ['terminal: frase como argumento extra some', TM, "lancador.bin, ...(f ? [f.texto] : [])]", "lancador.bin]", T],
  ['terminal: exige BRIEFING some', TM, "if (f && !tenta(() => fs.lstatSync(path.join(pasta, f.exige)).isFile(), false)) recusa(409, `falta o ${f.exige} nesta pasta: gere o briefing antes de abrir`);", "", T],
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
