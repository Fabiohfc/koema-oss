---
name: investigar-falha
description: Como eu investigo um erro, um número estranho ou algo que parou de funcionar - reproduzo, comparo o que deu certo com o que deu errado, testo uma hipótese por vez e troco de hipótese quando a mesma falha se repete.
category: trabalho
---

# Investigar uma falha e trocar de hipótese

Use quando algo quebrou, um resultado saiu estranho, um número fugiu do padrão ou uma correção "não pegou".

## Antes de propor correção

1. Leia a mensagem inteira e o registro detalhado daquela execução, não só a última linha.
2. Reproduza o problema pelo caminho real, clicando e navegando, não forçando estado por código.
3. Veja o que mudou recentemente.
4. Procure no mesmo registro uma execução igual que deu certo e alinhe os argumentos das duas lado a lado. A diferença costuma ser a causa.

## Durante

1. **Uma hipótese por vez**, com a menor mudança possível.
2. **Duas tentativas iguais sem mudança no resultado: pare.** Teste um valor absurdo da variável suspeita (zero, o dobro, desligada). Se nada muda, você nem está tocando na causa.
3. **A mesma falha sob condições muito diferentes** não é causada pela variável que você está trocando. Olhe a camada que todas as condições compartilham: formato, protocolo, leitor do arquivo.
4. **Volte à base limpa.** Desligue tudo que não é o núcleo, prove que o núcleo funciona, religue uma peça por vez comparando com o caminho que funciona.
5. **Mesma mensagem, causa nova.** Erro genérico pode esconder a próxima causa depois que a primeira foi resolvida. Confira o registro de cada ocorrência antes de dizer que a correção falhou.
6. **Reiniciar não conserta código.** Só reinicie depois de uma edição real.
7. **Três correções seguidas falhando no mesmo sintoma:** trate como problema de desenho, não como mais um ajuste.

## Número estranho

1. Antes de contar uma história de negócio, confira a mecânica do dado: linha duplicada, lançamento concentrado numa conta "guarda-chuva", filtro ou linha escondida, sinal invertido.
2. Salto num total sem eco nas categorias que o compõem mora numa linha de ajuste. Leia a descrição desse lançamento antes de teorizar.
3. Calibre a ferramenta num caso conhecido antes de levar adiante uma divergência entre o que ela mostra e o que você mediu.

## Depois de achar

1. Corrija na origem comum e procure todos os lugares com a mesma lógica, não só o ponto que alguém apontou.
2. Pergunte por que a proteção existente não pegou sozinha.
3. Deixe uma verificação que avise se a mesma classe de falha voltar.

Entregue: a causa com a evidência, o que foi corrigido, onde mais a mesma regra valia e o que ainda é hipótese.
