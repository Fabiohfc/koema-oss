# Texto variável e layout mecânico

> Origem: Open Design `core-system-prompt.md:346-366` (commit ac47678). Adaptado ao esquema JSON do Koema Canvas (caixa absoluta `[x,y,w,h]`).

## Destino do texto variável

Antes de escrever qualquer elemento de texto, decida UM destes três destinos para conteúdo que pode variar de tamanho:

1. **Quebra:** o texto flui dentro de uma caixa com altura definida; se transbordar, quebra em linhas adicionais. Use para corpo e corpo_grande quando o conteúdo pode ter 1–5 linhas.
2. **Corte:** o texto é truncado com reticências (…) em uma linha. Use para legendas, rótulos de gráfico e metadados onde o espaço é fixo e o excesso não é essencial.
3. **Divulgação:** o texto longo fica atrás de um elemento expansível (não aplicável a lâminas estáticas; use corte neste caso).

Nunca deixe texto transbordar sem destino declarado. Nunca use `overflow: hidden` silencioso no renderizador — se o texto não cabe, o erro deve ser corrigido no JSON, não escondido.

## Dois textos na mesma caixa

Quando dois textos compartilham uma caixa (rótulo sobre valor, título sobre subtítulo), são DOIS elementos separados no array `elementos`, cada um com sua própria caixa `[x,y,w,h]`. Nunca coloque dois papéis textuais no mesmo campo `texto`.

## Números e unidades

- Números de KPI (`tipo: "numero"`): use `white-space: nowrap` equivalente — o renderizador já trata. Nunca quebre número de unidade ("R$ 1.234" é um bloco).
- Tamanhos de número display: use token `numero` (≥ 80px no quadro). Não invente tamanhos intermediários.
- Alinhamento de números em tabelas: sempre à direita. Em KPIs: esquerda ou direita, consistente na lâmina.

## Posicionamento no quadro

- Elementos de texto nunca tocam a borda do quadro. Margem mínima: 80px de cada lado.
- Textos consecutivos verticalmente: gap múltiplo de 8px.
- Largura máxima de corpo corrido: 1100px. Se precisar de mais, divida em duas colunas com gap ≥ 32px.

## Anti-padrões de texto

- Texto centralizado em bloco de corpo longo (dificulta leitura).
- Linha órfã (1–2 palavras sozinhas na última linha) — ajuste a largura ou o texto.
- Título maior que o espaço disponível (transborda a caixa).
- Corpo menor que 24px no quadro (ilegível).