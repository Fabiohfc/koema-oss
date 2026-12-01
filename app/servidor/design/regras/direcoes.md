# Direções visuais

> Origem: Open Design `apps/daemon/src/prompts/directions.ts:59-260` (commit ac47678). Adaptado ao Koema Canvas. Quando o pedido não especifica estilo nem sistema de design, escolha UMA direção antes de gerar o JSON e declare-a no passo de plano.

## 1. Editorial — Monocle / FT Magazine

**Humor:** revista impressa, editorial. Branco generoso, títulos serif grandes, paleta contida (papel + tinta + um acento da marca).

**Quando usar:** peças editoriais, relatórios anuais, comunicados formais, publicações. NÃO é padrão para dashboards, SaaS ou utilitários.

**Paleta sugerida (tokens):** fundo = papel neutro (não bege); texto = tinta escura; acento = vermelho editorial contido ou cor da marca.

**Postura:**
- Serif para display, sans para corpo, mono apenas para metadados.
- Sem sombras, sem cards arredondados — bordas finas e espaço branco fazem o trabalho.
- Uma imagem decisiva, cortada apenas na base.
- Sobretitulo em mono CAIXA ALTA, cor de acento usada no máximo duas vezes.

## 2. Modern Minimal — Linear / Vercel

**Humor:** software nativo, preciso, silencioso. Fontes de sistema, base neutra limpa, paleta pequena mas visível (primária + secundária + status).

**Quando usar:** produtos digitais, dashboards, documentação técnica, ferramentas internas.

**Paleta sugerida:** fundo = branco/quase-branco; texto = cinza escuro; acento = azul cobalto ou cor primária do produto.

**Postura:**
- Espaçamento apertado em títulos (-0.02em letter-spacing equivalente).
- Bordas hairline, sem sombras exceto em dropdowns/modais.
- Números tabulares (`font-variant-numeric: tabular-nums` equivalente).
- Uma ilustração de produto, mockup de dispositivo ou visualização de dados quando esclarece o conteúdo.

## 3. Human / Approachable — Airbnb / Duolingo

**Humor:** amigável, tátil, sem ser genérico. Fundo neutro limpo, cores lideradas pelo produto, raios generosos, hierarquia clara.

**Quando usar:** ferramentas de consumidor, marketplaces, bem-estar, educação, assistentes de IA, SaaS indie sem marca definida.

**Paleta sugerida:** fundo = branco quente neutro; acento = coral, teal ou verde suave; cores de status distintas.

**Postura:**
- Cantos arredondados (raio 12–16px no quadro).
- Tipografia limpa, pesos médios.
- Ilustrações simples e coloridas quando apropriado.
- Espaço generoso entre elementos.

## 4. Bold Graphic — Stripe / Figma marketing

**Humor:** confiante, gráfico, alto contraste. Formas geométricas, tipografia expressiva, cor como protagonista.

**Quando usar:** marketing, landing pages, capas de deck, anúncios, peças externas de impacto.

**Paleta sugerida:** fundo = cor sólida saturada ou gradiente controlado; texto = branco ou preto conforme contraste; acento = cor complementar forte.

**Postura:**
- Títulos muito grandes (display ≥ 72px no quadro).
- Formas geométricas como divisores e fundos parciais.
- Máximo de 2 famílias tipográficas, pesos fortes.
- Cor usada em blocos grandes, não em detalhes miúdos.

## 5. Data Dense — Bloomberg / Reuters

**Humor:** informação densa, profissional, funcional. Tipografia compacta, grades visíveis, cor semântica para dados.

**Quando usar:** dashboards financeiros, tabelas complexas, relatórios operacionais, monitoramento.

**Paleta sugerida:** fundo = branco ou cinza muito claro; texto = cinza escuro; positivo/negativo/alerta como cores de dado; acento discreto.

**Postura:**
- Tipografia compacta (corpo pode ser 20px no quadro se necessário para densidade).
- Grades e divisores visíveis (token `linha`).
- Números alinhados à direita, tabulares.
- Cor só para significado (positivo/negativo/status), nunca decorativa.
- Espaço mínimo entre elementos — a densidade é intencional.