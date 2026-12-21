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

## Aparência

1. Sem linhas de grade, em todas as abas. Conteúdo começa na segunda linha e coluna.
2. Totais acima da tabela, com o painel congelado logo abaixo deles.
3. Uma cor para dado digitado, outra para fórmula, outra para ligação entre abas, sempre a mesma convenção.
4. Rótulo curto (uma linha, sem fórmula escrita, sem sigla interna). A explicação vai no comentário da célula, em linguagem simples: o que é, de onde vem, como se usa.
5. Cada entidade, país ou moeda na sua própria linha; nunca uma célula somando duas réguas.

## Antes de entregar

1. Varra todas as células de todas as abas por código de erro, não só as que eu preenchi.
2. Texto que começa com "=" vira fórmula quebrada ao abrir; reescreva ou prefixe.
3. Depois de inserir coluna ou mover bloco, abra duas ou três fórmulas críticas e force um recálculo.
4. Total da planilha contra a soma bruta da fonte; soma das partes contra o total.
5. Se existe um modelo da casa para esse tipo de arquivo, comece por ele.

Entregue: a planilha aberta na tela, uma linha dizendo o que mudou e o resultado da conferência.
