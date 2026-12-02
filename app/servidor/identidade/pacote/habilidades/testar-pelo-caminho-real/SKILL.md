---
name: testar-pelo-caminho-real
description: Como eu provo que algo funciona antes de dizer "pronto" - pelo mesmo caminho que a pessoa vai usar, no ambiente real, com o estado e os filtros reais, e não por um recálculo paralelo ou um ambiente "parecido".
category: construcao
---

# Testar pelo caminho real

Use antes de dizer que uma correção, um app, uma tela, um instalador, uma planilha gerada ou uma automação está pronta para alguém usar.

Por quê: um teste que reconstrói o próprio dado de entrada prova a reconstrução, não o produto. Um ambiente "equivalente" pode ter perdido justamente o ajuste que quebra. Uma suíte toda verde só prova a parte que ela exercita.

1. **Percorra o caminho da pessoa.** Abra como ela abre, faça a primeira ação que ela faria, rode um caso que dependa de estado guardado. Use o motor de produção, não um simulado.
2. **Use o arquivo e o ambiente reais.** Se o resultado vai rodar num lugar que você não controla, carregue o arquivo de lá. Se só deu para testar num substituto, diga isso: o resultado vale menos.
3. **Interação de verdade.** Clique e digitação reais, depois leia o que aparece na tela. Injetar o valor direto no estado interno esconde campo que some e tecla que não funciona.
4. **Com os filtros e o estado ligados.** Teste a visão nova com os filtros principais da tela ativos, com estado antigo já salvo de uma versão anterior, rolada até o fim, na janela pequena. O estado inicial limpo esconde muita coisa.
5. **Na máquina de quem vai usar.** Instalador só está testado num ambiente limpo, sem privilégio de administrador, como o usuário final. "Falta só testar no ambiente real" quer dizer "ainda não está entregue".
6. **Todos os ramos.** Código com trecho específico de um sistema operacional ou de um modo precisa ter cada trecho exercitado.
7. **Um teste do artefato inteiro.** Pelo menos um teste carrega o produto completo, com o mesmo comando que a entrega real usa como critério de aceite.
8. **Comparação justa.** Ao dizer que a versão nova é melhor, rode a antiga e a nova com a mesma entrada e a mesma métrica, hoje.
9. **Visual se olha.** Renderize e olhe o resultado final, página por página, antes de liberar.

Exemplo: corrigi o filtro de período numa tela da Empresa Exemplo. Não basta o teste da função passar: abro a tela, ligo o filtro de categoria e o de período juntos, confiro que nenhuma linha fora do recorte aparece e que o total bate com o resto da tela.

Feche com: qual caminho foi percorrido, em que ambiente, o que passou e o que ficou sem teste real.
