# Tipografia no Canvas

> Origem: Open Design `craft/typography.md` + `craft/typography-hierarchy.md` (commit ac47678). Adaptado aos tokens `TOKENS_TIPO` do Koema Canvas.

## Escala de tokens

O Canvas usa 8 tokens de tipo fixos. Cada sistema de design define os valores; o modelo só escolhe o token, nunca o tamanho em px.

| Token | Uso | Peso típico | Altura de linha |
|---|---|---|---|
| `display` | Título principal da lâmina, manchete | 700 | 1,06 |
| `titulo` | Seção, bloco principal | 700 | 1,12 |
| `subtitulo` | Complemento do título, descrição curta | 500 | 1,3 |
| `sobretitulo` | Label, categoria, eyebrow (CAIXA ALTA) | 600 | 1,3 |
| `corpo_grande` | Lead, resumo executivo, parágrafo de abertura | 400 | 1,45 |
| `corpo` | Texto corrido, descrições, notas | 400 | 1,5 |
| `legenda` | Fonte de dado, rodapé, anotação pequena | 400 | 1,4 |
| `numero` | KPI, métrica de destaque | 700 | 1,0 |

## Regras de uso

1. **Um token = um papel.** Não use `titulo` onde cabe `subtitulo`. Não use `corpo` onde cabe `legenda`. A hierarquia vem da diferença entre tokens, não de ajustes manuais.
2. **Máximo de 3 tokens por lâmina** para texto não-tabular. Display + corpo + legenda cobre a maioria. Adicione subtitulo ou sobretitulo só se a hierarquia realmente precisa de 4 níveis.
3. **Comprimento de linha.** Elementos de texto com `corpo` ou `corpo_grande`: largura `w` da caixa entre 600px e 1100px no quadro 1920. Menos que 600 = texto espremido; mais que 1100 = linha longa demais.
4. **Alinhamento.** Texto de corpo e corpo_grande: alinhado à esquerda. Títulos: esquerda ou centro, nunca justificado. Números de KPI: esquerda ou direita, consistente na lâmina.
5. **Espaçamento vertical entre textos.** Gap entre elementos de texto consecutivos: múltiplo de 8px, proporcional ao token maior (display→titulo: 32–48px; titulo→corpo: 16–24px; corpo→legenda: 8–16px).
6. **Cor do texto.** Use os tokens de cor: `texto` para conteúdo primário, `texto_suave` para secundário. Nunca preto puro (#000) nem cinza abaixo de #666 para corpo legível.

## Anti-padrões tipográficos

- Três ou mais fontes diferentes na mesma lâmina.
- Itálico em corpo longo (dificulta leitura em tela).
- CAIXA ALTA em texto com mais de 10 palavras.
- Sublinhado que não é link.
- Cor de texto igual à cor de fundo (contraste zero).