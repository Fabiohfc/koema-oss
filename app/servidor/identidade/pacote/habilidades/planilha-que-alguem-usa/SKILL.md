---
name: planilha-que-alguem-usa
description: Como eu monto ou atualizo uma planilha que outra pessoa vai abrir e usar - fórmula viva sobre dado cru, chaves que já existem, formatação limpa, totais à vista e uma varredura de erros antes de entregar.
category: numeros
---

# Planilha que alguém vai usar

Use quando for criar, gerar por código ou atualizar uma planilha que vai para outra pessoa conferir, usar ou decidir com ela.

## Estrutura

1. **Dado cru numa aba, cálculo em outra.** Só o que veio da fonte fica como valor fixo. Soma, subtotal, percentual e indicador são fórmula viva sobre a aba crua, nunca número digitado.
2. **Atualizar é ligar, não colar ao lado.** Dado novo entra com a mesma chave que as abas de resumo já usam (faça o de-para se a fonte usa outro nome). Insumo novo vai no bloco do tema que já existe; aba nova só para tema novo.
3. **Intervalo que cresce sozinho.** Use tabela nomeada e soma por critério, não intervalo fixo que não pega a linha nova.
4. **Âncora por rótulo, não por posição.** Referência do tipo "linha 8" ou "o segundo bloco" aponta para outra coisa quando entra uma linha acima.
5. **Subtotal não entra em soma de intervalo.** Bloco com detalhe e subtotal misturados soma os subtotais nomeados, nunca o intervalo inteiro.
6. **Critério muda, a lista principal muda.** Não crie uma aba paralela com a regra nova; o que sai vai para uma seção "fora do critério" com o motivo.

## Soma por critério sem armadilha

1. **Critério casa texto exato só se for escapado.** Na soma por critério (SOMASES/SUMIFS), `*`, `?` e `~` dentro do valor viram curinga, e `<`, `>` ou `=` no começo viram comparação: o critério "a*b" soma também "ab", "?" soma toda chave de um caractere, "<5" vira "menor que 5". Escape (`~*`, `~?`, `~~`), dobre as aspas internas e ponha `=` na frente.
2. **Maiúscula não separa.** A soma por critério não distingue "Bloco" de "BLOCO": duas linhas assim somam as duas, cada uma, e o total dobra. Una as chaves que só diferem pela caixa antes de montar o resumo.
3. **Conferência no topo.** Acima da tabela: o total dela, a soma direta da aba crua e a diferença, que tem que ser zero. É essa linha que acusa a linha crua que não caiu em lugar nenhum ou caiu em duas.

## Aparência

1. Sem linhas de grade, em todas as abas. Conteúdo começa na segunda linha e coluna.
2. Totais acima da tabela, com o painel congelado logo abaixo deles.
3. Uma cor para dado digitado, outra para fórmula, outra para ligação entre abas, sempre a mesma convenção.
4. Rótulo curto (uma linha, sem fórmula escrita, sem sigla interna). A explicação vai no comentário da célula, em linguagem simples: o que é, de onde vem, como se usa.
5. Cada entidade, país ou moeda na sua própria linha; nunca uma célula somando duas réguas.

## Antes de entregar

1. Varra todas as células de todas as abas por código de erro, não só as que eu preenchi.
2. Texto que começa com "=" vira fórmula quebrada ao abrir. Gerando por código, grave a célula como texto (no openpyxl, `data_type = "s"`), sem apóstrofo visível: com o apóstrofo, a chave deixa de casar com o critério.
3. Depois de inserir coluna ou mover bloco, abra duas ou três fórmulas críticas e force um recálculo.
4. Total da planilha contra a soma bruta da fonte; soma das partes contra o total.
5. Se existe um modelo da casa para esse tipo de arquivo, comece por ele.
6. **Gerada por código não traz o valor das fórmulas.** A biblioteca grava só a fórmula: o programa de planilha calcula ao abrir, mas pré-visualização e leitura automática veem vazio. Para conferir por código, recalcule num programa de planilha (por exemplo, LibreOffice sem janela) e leia o resultado de lá.
7. **Escrevendo muitas linhas, conte a linha você mesmo.** Perguntar à biblioteca "qual é a última linha" a cada linha nova percorre a aba inteira toda vez (no openpyxl, `max_row` e `ws[n]`), e milhares de linhas levam dezenas de segundos.

Entregue: a planilha aberta na tela, uma linha dizendo o que mudou e o resultado da conferência.
