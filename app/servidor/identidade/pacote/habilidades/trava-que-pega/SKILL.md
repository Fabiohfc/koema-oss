---
name: trava-que-pega
description: Como eu crio um teste, uma checagem automática ou um portão que de fato protege - provo que ele reprova com o defeito plantado, que libera o caso certo, que cobre os dois lados e o que o leitor vê primeiro.
category: construcao
---

# Trava que pega de verdade

Use ao criar ou mudar um teste, uma verificação automática, uma regra de conformidade ou um portão de liberação, e quando alguém disser "isso não dá para provar".

Por quê: uma trava que nunca reprovou nada não protege; ela só parece proteger. Uma trava que reprova o que já estava certo é pior ainda, porque manda criar o defeito.

1. **Prove o vermelho.** No mesmo momento em que a trava nasce, plante de propósito o defeito que ela deveria pegar (pontual, sem apagar tudo) e confirme que ela acusa. Depois corrija e confirme o verde.
2. **Prove que libera.** Monte também um caso real que deveria passar e confirme que passa. Trava só testada no "bloqueia" pode estar emperrada.
3. **Os dois lados do fluxo.** Entrada e saída, criação e leitura, estado novo e antigo: cada lado tem a sua verificação e o seu teste.
4. **Conheça os caminhos certos.** Uma regra de conformidade enumera com o mesmo cuidado as formas legítimas de estar certo, inclusive as antigas. Antes de "consertar" o que ela apontou, leia o processo inteiro.
5. **Comece pelo que o leitor vê.** Mapa de cobertura parte dos números de maior destaque na tela e desce para o detalhe. Item publicado sem entrada no mapa é erro da trava, não aprovação.
6. **Compare duas fontes, não a mesma.** "A contagem é igual à lista que gerou a contagem" nunca falha. Compare com uma expectativa escrita em outro lugar.
7. **Direção conhecida vira assert.** Se pela lógica "o cenário com reajuste nunca fica abaixo do realizado", escreva isso como checagem que roda sempre.
8. **Limites que se cruzam.** Dois parâmetros sobre o mesmo grupo: escreva a relação entre eles antes de calibrar cada um.
9. **Trava que envelhece.** Quando a regra coberta ou o código mudam, reintroduza o defeito antigo e exija que o teste volte a falhar. Se passar, o teste morreu.
10. **Trava ligada.** Variável escrita e nunca lida, teste escrito e fora da lista que roda: é meia proteção. Confira que ela entra no comando que roda de verdade.
11. **Mesmo ambiente.** Varredura de dado sensível roda com a mesma leitura de texto que vai processar o arquivo final.
12. **Prova permanente.** Diante de "não dá para provar", troque a conferência pontual por uma checagem que compara as duas rotas a cada execução e acusa quando divergem.

Entregue: o que a trava cobre, a prova do vermelho e do verde, e o que ela não cobre.
