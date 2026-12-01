# Anti-clichê: padrões proibidos ("cara de IA")

> Origem: Open Design `craft/anti-ai-slop.md` + `core-system-prompt.md:248-265` (commit ac47678). Adaptado e expandido para lâminas do Koema Canvas.

Estes padrões leem como "gerado por máquina" e são **proibidos por padrão** em toda peça, salvo quando o sistema de design da marca ou uma referência explícita do usuário exige algum deles.

## Cores e fundos

- Fundo bege / creme / pêssego / marrom-alaranjado como padrão de página ou lâmina. Comece de branco, cinza neutro ou cor derivada da marca.
- Degradê roxo em qualquer superfície.
- Degradê aplicado a todo fundo de camada sem propósito funcional.
- Paleta monocromática cinza sem nenhum acento de cor (parece wireframe, não design).

## Tipografia

- Inter, Roboto, Arial ou outra fonte genérica de UI como fonte de título/display. Elas são aceitáveis para corpo, nunca para display.
- Mais de duas famílias tipográficas na mesma lâmina.
- Tamanhos de fonte aleatórios fora da escala de tokens do sistema.

## Layout e componentes

- Card arredondado com borda colorida à esquerda como padrão de callout.
- Ícone ao lado de todo título ou cabeçalho.
- Múltiplos botões sólidos para a mesma ação no mesmo viewport.
- Elementos sobrepostos sem propósito (texto cobrindo texto, caixas empilhadas).
- Caixas com sombra pesada e difusa em tudo.

## Interação e estados

- Hover que torna texto cinza ou mais claro (perde contraste).
- Animação decorativa sem função (bounce, pulse, spin gratuito).

## Ilustrações e imagens

- Pessoas SVG desenhadas à mão como decoração genérica.
- Placeholder cinza sem legenda nem explicação do que deveria estar ali.
- Imagem gerada por IA fingindo ser foto real de um referente real (marca, produto, lugar, pessoa nomeada).

## Texto e dados

- Métricas inventadas ("10× mais rápido", "99,9% de uptime") sem fonte. Use placeholders honestos e rotulados: "[valor]", "[fonte]", "[ano]".
- Lorem ipsum ou texto filler em peça final.
- Jargão vazio ("solução inovadora", "sinergia", "transformação digital") sem conteúdo concreto.
- Título genérico ("Dashboard", "Relatório", "Apresentação") sem contexto específico.

## Regra geral

Se parece algo que um modelo geraria sem pensar, provavelmente é. Cada escolha visual deve ter uma razão ligada ao conteúdo, à marca ou ao público — nunca "porque ficou bonito".