# NOTICE — Atribuição Open Design (Apache-2.0)

Este diretório contém regras de produção adaptadas do projeto **Open Design**
(https://github.com/nexu-io/open-design, commit `ac47678`, 22/10/2026),
licenciado sob **Apache License 2.0**.

## Arquivos copiados ou adaptados

| Arquivo neste diretório | Origem no Open Design | Tipo |
|---|---|---|
| `piso_numerico.md` | `plugins/_official/scenarios/od-next-strategy/assets/core-system-prompt.md:210-383` | Adaptado ao esquema JSON do Canvas |
| `anti_cliche.md` | `craft/anti-ai-slop.md` + `core-system-prompt.md:248-265` | Adaptado (lista traduzida e expandida para lâminas) |
| `tipografia.md` | `craft/typography.md` + `craft/typography-hierarchy.md` | Adaptado aos tokens do Canvas (`TOKENS_TIPO`) |
| `cor.md` | `craft/color.md` | Adaptado aos tokens do Canvas (`TOKENS_COR`) |
| `texto_variavel.md` | `core-system-prompt.md:346-366` (layout mechanics / variable-length text) | Adaptado ao elemento texto do JSON |
| `direcoes.md` | `apps/daemon/src/prompts/directions.ts:59-260` | 5 direções visuais com paleta e postura, adaptadas |

## Licença original

Copyright 2026 Open Design contributors. Licensed under the Apache License, Version 2.0.
A cópia integral da licença acompanha estas regras em [LICENSE-OpenDesign.txt](LICENSE-OpenDesign.txt).
You may obtain a copy at https://www.apache.org/licenses/LICENSE-2.0

## O que NÃO foi copiado

- Código do daemon, runtime, plugins, telemetria, store ou qualquer lógica de execução.
- Templates HTML/CSS/JS (o Canvas usa JSON declarativo).
- Imagens, assets ou fontes proprietárias.
- Prompts de skills específicas (web-clone, deck-export, etc.) que não se aplicam ao esquema do Canvas.

## Modificações significativas

Todos os textos foram reescritos em português e adaptados ao contrato JSON do
Koema Canvas (8 tipos de elemento, caixa absoluta `[x,y,w,h]`, tokens nomeados
sem valores no prompt). As regras numéricas (contraste ≥ 4.5:1, corpo ≥ 24px
no quadro 1920×1080, ritmo de 8px, área segura 70–80%) foram preservadas e
convertidas para as unidades do Canvas.
## Origem anterior: Refero

Os arquivos `craft/anti-ai-slop.md`, `craft/typography.md` e `craft/color.md` do Open Design indicam que foram adaptados de [refero_skill](https://github.com/referodesign/refero_skill), sob a licença MIT. Uma cópia da licença e do aviso de copyright publicado pelo projeto Refero acompanha estas regras em [LICENSE-Refero.txt](LICENSE-Refero.txt). A versão exata de Refero usada pelo Open Design não foi identificada.
