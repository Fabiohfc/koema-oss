// Perfil de importação Markdown. A saída contém somente texto editável, não HTML.
export const TETO_MARKDOWN = 48 * 1024;
type Tipo = 'paragrafo' | 'subtitulo' | 'citacao';
type Bloco = { tipo: Tipo; texto: string } | { tipo: 'tarefa'; texto: string; feita: boolean };
const enc = new TextEncoder();
const tamanho = (s: string) => enc.encode(s).length;
const vazio = (s: string) => /^[ \t]*$/.test(s);
const heading = (s: string) => /^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(s);
const tarefa = (s: string) => /^ {0,3}[-*+][ \t]+\[([ xX])\][ \t]+(.*)$/.exec(s); // N3: item de lista de tarefas
const quote = (s: string) => /^ {0,3}>[ \t]?(.*)$/.exec(s);
const abreFence = (s: string) => /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(s);
const fechaFence = (s: string) => /^ {0,3}(\x60{3,}|~{3,})[ \t]*$/.exec(s);
export class ErroMarkdown extends Error {}
const erro = (mensagem: string): never => { throw new ErroMarkdown(mensagem); };

export function lerMarkdown(dados: Uint8Array) {
  if (dados.byteLength > TETO_MARKDOWN) erro('Markdown acima do limite de 48 KiB.');
  let texto: string;
  try { texto = new TextDecoder('utf-8', { fatal: true }).decode(dados); }
  catch { return erro('Markdown inválido. Escolha um arquivo UTF-8.'); }
  texto = texto.replace(/\r\n/g, '\n');
  const semEstrutura = texto.replace(/[\n\t]/g, '');
  if (/[\p{Cc}\u2028\u2029]/u.test(semEstrutura)) erro('Markdown contém caracteres de controle não permitidos.');
  const linhas = texto.split('\n');
  // A quebra final delimita a última linha, não acrescenta conteúdo ao último bloco.
  if (linhas.at(-1) === '') linhas.pop();
  let i = 0, titulo = 'Página importada';
  while (i < linhas.length && vazio(linhas[i])) i++;
  const h = heading(linhas[i] ?? '');
  if (h?.[1] === '#' && h[2].trim()) { titulo = h[2].trim(); i++; }
  if (tamanho(titulo) > 200) erro('O título do Markdown excede 200 bytes.');
  const blocos: Bloco[] = [];
  const incluir = (tipo: Tipo, ls: string[]) => {
    const textoBloco = ls.join('\n');
    if (tamanho(textoBloco) > 16 * 1024 || blocos.length >= 256)
      erro('Markdown excede 256 blocos ou 16 KiB em um bloco.');
    blocos.push({ tipo, texto: textoBloco });
  };
  let textoParagrafo: string[] = [];
  const fecharParagrafo = () => {
    if (textoParagrafo.length) incluir('paragrafo', textoParagrafo);
    textoParagrafo = [];
  };
  while (i < linhas.length) {
    const l = linhas[i++];
    const f = abreFence(l), nivel = heading(l), q = quote(l), t = tarefa(l);
    if (t && t[2].trim()) {
      fecharParagrafo();
      if (tamanho(t[2]) > 16 * 1024 || blocos.length >= 256) erro('Markdown excede 256 blocos ou 16 KiB em um bloco.');
      blocos.push({ tipo: 'tarefa', texto: t[2].trimEnd(), feita: t[1] !== ' ' });
    } else if (f) {
      fecharParagrafo();
      const bloco = [l];
      while (i < linhas.length) {
        const lf = linhas[i++];
        bloco.push(lf);
        const c = fechaFence(lf);
        if (c && c[1][0] === f[1][0] && c[1].length >= f[1].length) break;
      }
      incluir('paragrafo', bloco);
    } else if (nivel && nivel[2].trim()) {
      fecharParagrafo();
      incluir('subtitulo', [nivel[2].trim()]);
    } else if (q) {
      fecharParagrafo();
      const bloco = [q[1]];
      while (i < linhas.length) {
        const linha = quote(linhas[i]);
        if (!linha) break;
        bloco.push(linha[1]); i++;
      }
      incluir('citacao', bloco);
    } else if (vazio(l)) fecharParagrafo();
    else textoParagrafo.push(l);
  }
  fecharParagrafo();
  if (!blocos.some(b => b.texto.trim())) erro('O Markdown não tem blocos de texto para editar.');
  return { titulo, blocos };
}
