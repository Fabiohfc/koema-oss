# Piso numérico de qualidade visual

> Origem: Open Design `core-system-prompt.md:210-383` (commit ac47678). Adaptado ao esquema JSON do Koema Canvas (quadro 1920×1080, caixa absoluta `[x,y,w,h]`, tokens nomeados).

Estas são as regras mínimas. O sistema de design ou o pedido do usuário podem definir valores diferentes, mas qualquer desvio deve ser justificado.

## Contraste

- Texto de corpo contra fundo: razão ≥ 4,5:1.
- Texto grande (≥ 36px no quadro), ícones e gráficos essenciais: razão ≥ 3:1.
- Nunca assuma que o modo escuro funciona porque o claro funciona; audite cada um separadamente.

## Tipografia

- Corpo legível: tamanho mínimo de 24px no quadro 1920×1080 (equivalente a ~16px em tela real).
- Altura de linha: 1,5–1,75 para corpo; 1,0–1,15 para títulos display.
- Comprimento de linha: 65–75 caracteres para corpo corrido; 35–60 para colunas estreitas.
- Títulos display em lâminas: ≥ 48px; números de destaque: ≥ 80px.
- Use APENAS os tokens de tipo do contrato (`display`, `titulo`, `subtitulo`, `sobretitulo`, `corpo_grande`, `corpo`, `legenda`, `numero`). Não invente tamanhos intermediários.

## Espaçamento e ritmo

- Todo espaçamento (margens, paddings, gaps entre elementos) é múltiplo de 8px no quadro.
- Posições `x` e `y` da caixa `[x,y,w,h]` devem ser múltiplos de 8.
- Largura `w` e altura `h` devem ser múltiplos de 8.
- Sem valores arbitrários como 13px ou 37px.

## Área segura

- Conteúdo essencial (título, KPIs, chamada, marca) dentro dos 70–80% centrais do quadro.
- Margem mínima de 80px de cada borda do quadro 1920×1080.
- Nada importante nos cantos ou faixas laterais de 10%.

## Ícones

- Uma única família de ícones por peça, com espessura de traço e raio consistentes.
- Nunca misture ícones preenchidos e contornados no mesmo nível hierárquico.
- Nunca use emoji como ícone funcional.

## Hierarquia de prioridades

Quando dimensões visuais conflitam, decida nesta ordem:
1. Legível e acessível
2. Usável (interação clara)
3. Hierarquia de informação
4. Expressão estilística
5. Densidade decorativa