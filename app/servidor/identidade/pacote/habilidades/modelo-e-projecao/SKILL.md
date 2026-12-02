---
name: modelo-e-projecao
description: Como eu construo ou mexo num modelo de projeção (receita, custo, caixa, quadro de pessoas) - cada linha com motor rastreável, gerado a partir da fonte, rateio por dado medido, linha de fechamento desconfiada e cenário que simula de verdade.
category: numeros
---

# Modelo e projeção

Use ao montar, estender ou revisar um modelo que projeta números para a frente ou simula cenários.

## Construção

1. **Toda linha tem motor.** Diga qual base ela segue, onde essa base é medida e no último dado real. Linha parada só com decisão escrita.
2. **Projeção rastreia até a fonte; realizado fechado basta como está.** Premissa (escolha, não dado) fica numa aba de premissas com a origem anotada.
3. **Gerado, não editado à mão.** Modelo importante sai de código ou fórmula a partir da fonte validada; regra nova entra atrás de uma chave e só passa com diferença zero nas linhas que não deviam mudar.
4. **Semeie com o que a fonte já calcula.** Não tente re-derivar um total que a fonte já traz pronto; projete a partir dele.
5. **"Integrar tudo" é cada linha e cada módulo** escrevendo na mesma espinha de cálculo, com a ligação visível.
6. **Plano cruza com o registro real.** Base é quem está no cadastro mais recente; o plano só vale para quem tem correspondência nele.

## Rateio e razões

1. **Aloque pelo dado medido** (por cliente, por chamado, por pessoa). Rateio por peso só para o que não tem medida, rotulado e fechando contra o total.
2. **Driver não usa a métrica que ele divide** como denominador.
3. **Numerador e denominador** com o mesmo período, perímetro e critério. Média do período, não a foto do último dia.
4. **Denominador quase zero** não projeta nada; abaixo de um piso, use a régua do grupo maior, com as duas pontas da mesma fonte.
5. **Exclusão tem lado.** Decida se sai do numerador, do denominador ou dos dois, e prove rodando a conta ao contrário.
6. **Mover, não somar.** Valor que já está em outra linha do mesmo demonstrativo se migra; somar de novo duplica o total.

## Desconfie de

1. **Linha por diferença (fechamento):** a identidade fecha por construção e não testa nada. Perturbe cada entrada e veja se só o que devia mudar mudou.
2. **Valor batendo num piso ou teto** por vários períodos: é trava do modelo. Publique a variável que absorve a diferença.
3. **Cálculo circular estável:** rode com número ímpar de iterações; se muda, não convergiu.
4. **Regressão fora da amostra:** calcule o ponto mais distante e pergunte se ele poderia existir (custo fixo negativo não existe).
5. **Coluna "depois" ancorada num total que o cenário não move** só redistribui. Simule por diferença a partir do valor atual.
6. **Agregação pelo rótulo.** Teste soma, último, primeiro e média contra o modo anual do próprio modelo.

Entregue: o que o modelo projeta, o motor de cada bloco, as premissas com fonte, as travas que rodaram e as fragilidades.
