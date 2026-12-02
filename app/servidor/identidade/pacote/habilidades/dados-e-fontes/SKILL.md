---
name: dados-e-fontes
description: Como eu escolho e preparo a base antes de calcular - fonte oficial antes de recálculo, perímetro e período confirmados, cobertura do campo medida, chave validada e arquivos acumulados sem dupla contagem.
category: numeros
---

# Dados e fontes: régua, cobertura e chave

Use antes de juntar bases, montar uma métrica nova, cruzar dois cadastros ou consolidar vários arquivos.

## Qual fonte

1. **Indicador oficial tem dono.** Se a organização já controla aquele número, use o arquivo oficial mais recente como régua e ligue o resto a ele. O realizado já publicado é consumido, não recalculado.
2. **Pedido sem as três pontas volta.** Qual dado, contra o quê, para quê. Faltando uma, pergunte antes de calcular.
3. **Procure antes de perguntar.** Busque no acervo disponível e diga onde procurou. Dado de entidade regulada pode estar em registro público.
4. **Arquivo mais novo não é o mais completo.** Liste abas, colunas e intervalo de datas e compare com o que a etapa seguinte espera; ele pode cobrir menos ou mais do que o nome diz.
5. **Planilha de controle manual não é prova** até ser conferida por amostra contra o sistema de origem. Informe a taxa de erro da amostra.

## Perímetro e período

1. **Uma régua por comparação.** Contratado, faturado e recebido; bruto e líquido; competência e caixa; orçado e realizado. Declare qual e confirme que as duas pontas usam a mesma.
2. **Nome da base não define o escopo.** Prove quantas entidades ela contém antes de comparar com o relatório de uma só.
3. **Cada entidade, país e moeda na sua linha.** Consolidar exige de-para e taxa declarada (qual taxa, de que data).
4. **Datas de corte alinhadas.** Fonte mais nova não se costura sobre período em que a outra ainda não chegou.
5. **Perímetro documentado:** tabela de o que entra e o que sai, e a ponte bruto, exclusões nomeadas, líquido.

## Campo e chave

1. **Cobertura antes de uso.** Tabela campo por período: quando o campo nasceu, onde está vazio. Regra que manda usar um campo que nunca foi preenchido precisa de substituto documentado.
2. **Chave técnica, não nome.** Cruzar por nome perde cobertura; use o identificador interno do sistema. Confira se o "número único" é único mesmo.
3. **Chave derivada se valida** com um campo independente; meça cobertura com e sem a validação e quantos grupos distintos ela resolve.
4. **Vazio é grupo próprio** e grafias diferentes se normalizam antes de agrupar.
5. **Data por tipo de evento.** Venda nova e renovação usam campos de data diferentes.

## Juntar arquivos

1. **Acumulado não se soma.** Arquivo "do mês 1 ao N" repete os anteriores: deduplique pelo período real do dado; o mais novo vence o período que cobre.
2. **Hierarquia não se soma.** Lista com conta-mãe e conta-filha: some só as folhas.
3. **Base com várias versões lado a lado:** filtre uma versão antes de somar. Total que estoura por múltiplo redondo é dupla carga.
4. **Encerramento de exercício** zera as contas de resultado; filtre pelo tipo de lançamento antes de somar o ano.
5. **Arquivo presente não é documento presente.** Muitos arquivos pequenos de tamanho idêntico costumam ser páginas de erro salvas.

Entregue: a base escolhida, a régua, o perímetro, a cobertura medida e o que ficou fora.
