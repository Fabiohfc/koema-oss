---
name: painel-e-tela
description: Como eu monto um painel ou tela de ferramenta que alguém consulta para decidir - indicadores no topo, filtro que recorta de verdade ou o bloco sai, estado vazio explícito, total que fecha sob filtro e nada que mostre número velho com rótulo novo.
category: construcao
---

# Painel e tela de ferramenta

Use ao criar ou mudar um painel, um relatório interativo ou uma tela com filtros, indicadores e tabelas.

## Ordem da página

Alerta (uma linha, se houver), indicadores principais, gráficos principais, tabela de detalhe, contexto auxiliar, rodapé. Saudação e contexto pessoal nunca acima dos indicadores.

## Filtros honestos

1. **Um filtro recorta o dado ou o bloco sai da tela.** Bloco que "não segue o filtro" e continua visível é pior que removido. Recorte impossível ganha rótulo claro ("consolidado, não recorta por categoria"), nunca um valor que finge ter sido filtrado.
2. **Zero de verdade ou silêncio.** Variação zero quando o filtro nem foi aplicado é afirmação falsa.
3. **Filtro global só depois de todas as fontes entenderem o critério.** Troque o filtro e veja se todos os blocos mudam algum valor; bloco que não muda é suspeito.
4. **Grupo inteiro na métrica.** Aplique o filtro primeiro e depois expanda para o grupo num lugar só; classificação usa o valor do grupo, soma antes de dividir.
5. **Lista de cada bloco vem do próprio bloco.** Fonte comum só dá o peso; interseção vazia não inventa valor.

## Números na tela

1. Nome igual, valor igual em toda a tela. Indicadores vizinhos com perímetros diferentes não formam razão.
2. Acumulado que o leitor vai somar na mão fecha na escala exibida.
3. Campo "medido" se confere por linha contra a fonte, ordenando pela maior diferença; o total bater não prova as linhas.
4. Contagem de pendência mora no pedido, não em cada linha de aprovação paralela.

## Comportamento

1. Painel de pendências aparece mesmo vazio, com "nada pendente".
2. Tela redesenhada a cada atualização religa os eventos de clique dentro da função que redesenha.
3. Estado salvo no navegador leva versão; versão antiga é descartada e recriada.
4. Campo que o navegador restaura sozinho ao recarregar não pode disparar mudança de estado importante.
5. Integração nova se configura sozinha com padrões sensatos; só pede algo na tela se a tentativa automática falhar.

## Antes de entregar

Teste com os filtros reais ligados, com estado antigo salvo, rolando até o fim e em janela pequena, clicando de verdade. Olhe a tela renderizada.

Entregue: a tela aberta, o que foi testado e em que estado.
