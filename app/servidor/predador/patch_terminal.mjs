// Predador P1 (D499) · o acréscimo mínimo proposto para `servidor/onda2/terminal.mjs`, em forma aplicável.
// NÃO é importado pela ponte e não edita nada: `aplicar(fonte)` devolve o texto novo, e o teste o exercita numa cópia temporária.
// Quem aplica de verdade é quem cuida do terminal (ver patch_terminal.md). Se uma âncora não bater, falha em vez de adivinhar.
export const TROCAS = [
  // 1. tabela fechada de frases iniciais, logo depois do catálogo de lançadores
  [`const instalado = (bin) =>`,
    `// Frase inicial: lista FECHADA do servidor. O cliente manda só o id; o texto nunca vem do pedido. Vira UM argumento do lançador (sem shell).
export const FRASES = Object.freeze({
  predador: Object.freeze({ texto: 'Leia o arquivo BRIEFING.md desta pasta e siga-o com a skill koema-predador.', lancadores: /^claude(-|$)/, exige: 'BRIEFING.md' }),
  // D903: lançador Codex (sem ganchos nem skills): o BRIEFING.md traz o caminho do SKILL.md e o contrato da sessão. Só o lançador codex exato (nuvem).
  predador_codex: Object.freeze({ texto: 'Leia o arquivo BRIEFING.md desta pasta e siga-o; ele diz onde está a skill koema-predador e o contrato da sessão.', lancadores: /^codex$/, exige: 'BRIEFING.md' }),
});
const instalado = (bin) =>`],
  // 2. o resumo confirmado passa a dizer a frase (só quando há frase: sem ela, o texto continua idêntico ao de hoje)
  ["    const resumo = `Abrir um terminal com ${lancador.nome} (${lancador.bin}) na pasta ${pasta}. Ele roda com os seus poderes nesta máquina.`;",
    "    const f = corpo.frase == null ? null : (typeof corpo.frase === 'string' && Object.hasOwn(FRASES, corpo.frase) ? FRASES[corpo.frase] : recusa(400, 'frase inicial fora da lista do servidor'));\n"
    + "    if (f && !f.lancadores.test(lancador.id)) recusa(400, 'essa frase inicial não vale para este lançador');\n"
    + "    if (f && !tenta(() => fs.lstatSync(path.join(pasta, f.exige)).isFile(), false)) recusa(409, `falta o ${f.exige} nesta pasta: gere o briefing antes de abrir`);\n"
    + "    const resumo = `Abrir um terminal com ${lancador.nome} (${lancador.bin}) na pasta ${pasta}${f ? `, já com a frase inicial fixa: \"${f.texto}\"` : ''}. Ele roda com os seus poderes nesta máquina.`;"],
  // 3. a frase entra como um argumento a mais, depois do binário
  [`const comando = ['new-session', ...envCli, '-d', '-s', nome, '-x', '120', '-y', '32', '-c', pasta,
        '--', '/usr/bin/env', lancador.bin];`, `const comando = ['new-session', ...envCli, '-d', '-s', nome, '-x', '120', '-y', '32', '-c', pasta,
        '--', '/usr/bin/env', lancador.bin, ...(f ? [f.texto] : [])];`],
];
export function aplicar(fonte) {
  fonte = fonte.replace('      // porta de servidor/onda2/terminal.mjs:114.\n', '');
  for (const [de, para] of TROCAS) {
    if (fonte.split(de).length !== 2) throw new Error(`âncora do patch não bate (0 ou mais de 1 ocorrência): ${de.slice(0, 60)}`);
    fonte = fonte.replace(de, () => para);
  }
  return fonte;
}
