// N7 · numeração de listas numeradas por sequência: cada nível conta os `numerado` seguidos; qualquer bloco fora de lista zera tudo,
// voltar a um nível mais raso zera os mais fundos e um marcador zera o próprio nível. Usado por Markdown, PDF e contexto da IA.
export const ehLista = (b) => b.tipo === 'marcador' || b.tipo === 'numerado';
export function numeracao(blocos) {
  let cont = [0, 0, 0, 0];
  return blocos.map((b) => {
    if (!ehLista(b)) { cont = [0, 0, 0, 0]; return null; }
    for (let k = b.nivel + 1; k < 4; k++) cont[k] = 0;
    if (b.tipo === 'marcador') { cont[b.nivel] = 0; return null; }
    return ++cont[b.nivel];
  });
}
/** Cerca de código maior que qualquer sequência de crases do conteúdo, para o texto sair literal. */
export const cerca = (texto) => '`'.repeat(Math.max(3, ...[...texto.matchAll(/`+/g)].map((m) => m[0].length + 1)));
