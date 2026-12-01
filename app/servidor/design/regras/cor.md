# Cor no Canvas

> Origem: Open Design `craft/color.md` (commit ac47678). Adaptado aos tokens `TOKENS_COR` do Koema Canvas.

## Tokens de cor

O Canvas define 12 tokens semânticos. O sistema de design dá o valor hex; o modelo escolhe pelo papel, nunca pelo hex.

| Token | Papel |
|---|---|
| `texto` | Conteúdo primário, títulos, corpo |
| `texto_suave` | Conteúdo secundário, legendas, metadados |
| `acento` | Ação primária, links, destaque positivo |
| `acento_forte` | Ênfase máxima, KPIs, números de destaque |
| `positivo` | Sucesso, crescimento, variação positiva |
| `negativo` | Erro, perda, variação negativa |
| `alerta` | Atenção, pendência, aviso |
| `fundo` | Background da lâmina |
| `superficie` | Cards, painéis, áreas elevadas |
| `superficie_alt` | Superfície alternativa, zebrado sutil |
| `linha` | Bordas, divisores, grades |
| `sobre_acento` | Texto sobre fundo de acento (botões, badges## Regras de uso

1. **Contraste primeiro.** Qualquer combinação texto/fundo deve passar ≥ 4,5:1 para corpo e ≥ 3:1 para texto grande. Na dúvida, use `texto` sobre `fundo` ou `sobre_acento` sobre `acento`.
2. **Uma cor de acento por lâmina.** `acento` e `acento_forte` são variações da mesma família. Não introduza uma terceira cor de acento sem motivo ligado à marca ou ao dado.
3. **Cores semânticas para dados.** Em gráficos e tabelas: `positivo` para bom/crescimento, `negativo` para ruim/queda, `alerta` para atenção. Nunca inverta esses papéis.
4. **Séries em gráficos.** Use as cores `serie1` a `serie6` do sistema de design, na ordem. Não invente cores de série.
5. **Fundo.** Padrão é `fundo` (branco/neutro). `superficie` e `superficie_alt` criam profundidade sem adicionar cor. Evite fundos coloridos saturados.
6. **Sem degradê decorativo.** Degradê só quando transmite informação (heat map, gauge) ou quando o sistema de design da marca o define explicitamente.

## Anti-padrões de cor

- Arco-íris: mais de 4 cores distintas numa lâmina sem sistema.
- Cor de fundo saturada com texto branco fino (falha de contraste).
- Vermelho e verde como única distinção (inacessível para daltônicos); sempre combine com forma, rótulo ou posição.
- Opacidade baixa sobre fundo complexo (perde legibilidade).
- Cor de acento usada como fundo de área grande (cansa e perde significado).