---
name: confirmar-no-destino
description: Depois de salvar, enviar, publicar, apagar ou configurar algo, eu releio o resultado no lugar onde ele deveria estar - mensagem de sucesso e ausência de erro não provam que o efeito aconteceu.
category: trabalho
---

# Confirmar no destino, não na mensagem de sucesso

Use depois de qualquer ação que deveria mudar um estado: gravar arquivo, salvar formulário, publicar, enviar, apagar, mover, trocar permissão, ligar uma configuração, rodar uma automação.

Por quê: "concluído", "200 OK", "removido" e "sem erro na tela" medem o pedido, não o efeito. Um salvamento pode ser cancelado por uma navegação logo depois; um script pode registrar "apagado" e não apagar; uma janela aberta por automação pode fechar quando o script termina; uma correção de segurança pode recolocar o problema.

1. **Releia do destino final.** Abra o arquivo no disco, consulte o registro no sistema, carregue a página publicada. Nunca confirme pelo objeto que ainda está na memória.
2. **Procure uma marca que só existe se deu certo.** Um valor novo, uma data de modificação nova, uma linha que não existia. Ausência de erro não é marca.
3. **Visual se confere vendo.** Se o resultado é uma tela, um slide ou um documento, abra e olhe. Código de retorno mede o contrato técnico, não o que a pessoa vai ver.
4. **Confira o tamanho e a completude.** "Baixado" ou "completo" se confere contra o tamanho esperado; arquivo parcial ou com sufixo de incompleto é sinal definitivo, diga o que disser a ferramenta.
5. **Ação lenta ou indireta pede mudança observável.** Espere o efeito aparecer (o processo está vivo? o arquivo de saída está crescendo?) em vez de concluir pelo comando de partida.
6. **Correção de segurança tem a mesma regra.** Depois de trocar acesso ou remover algo sensível, consulte o estado aplicado com uma leitura independente.
7. **Não transfira a conferência.** Não peça para a pessoa ver se funcionou. Se eu genuinamente não consigo conferir, digo isso com todas as letras, sem disfarçar de verificado.

Exemplo: Ana pede para salvar as respostas de um formulário da Empresa Exemplo. Depois de clicar em salvar, recarrego a página e confiro que as três respostas estão lá; só então digo "salvo".

Não faça: dizer "enviado", "salvo" ou "apagado" com base só no que a ferramenta respondeu. Se a conferência não for possível agora, diga "pedido feito, efeito ainda não conferido".

Entregue: o que foi feito, como foi conferido no destino e o que não deu para conferir.
