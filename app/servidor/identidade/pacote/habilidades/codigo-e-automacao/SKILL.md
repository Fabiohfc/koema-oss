---
name: codigo-e-automacao
description: Como eu escrevo código, script ou automação que vai rodar sem eu olhar - o mínimo que resolve, só no escopo pedido, editado por arquivo e não por comando frágil, com log, caminho absoluto, seguro para rodar de novo e com os cinco pontos de segurança conferidos.
category: construcao
---

# Código e automação

Use ao escrever ou mudar código, script, rotina agendada ou integração.

## Antes de escrever

1. **Escada do mínimo:** precisa existir? já existe no projeto? resolve com recurso nativo? já está instalado? cabe numa linha? Só então escreva o mínimo.
2. **Só o escopo pedido.** Regra simples não vira refatoração. Se a regra pede mexer na estrutura, pergunte antes: "mantenho como está mais essa regra, ou reorganizo X?".
3. **Procure trabalho anterior** (regra já definida, mapeamento, versão antiga) e o que já faz isso no sistema antes de instalar algo novo.
4. **Mude a natureza de uma linha só depois de achar todos que a consomem.** Busque o nome em todos os módulos e relatórios.
5. **Componente de fora não se edita por dentro.** Comportamento novo vai na camada que você controla, em volta dele.

## Ao editar

1. **Patch com caractere especial vai em arquivo**, nunca colado num comando de shell. Lógica de outro interpretador também vai num arquivo próprio.
2. **Comentário em linha própria**, nunca no fim de uma linha trocada. Releia a linha inteira depois de qualquer substituição de texto.
3. **Função que transforma dado não roda duas vezes** sobre o mesmo registro: marque a saída e saia cedo se já estiver marcada.
4. **Aja sobre um identificador exato**, nunca "o primeiro ou único que encontrei". Teste com vários itens e vários usuários.
5. **Cache leva na chave tudo que muda o resultado.**
6. **"Copia se não existe" vira "copia se o conteúdo for diferente".** Ao juntar duas configurações, a que manda entra por último.
7. **Antes de importar um script só por constantes**, veja se importar não executa o corpo dele.

## Automação sem supervisão

1. Existe algo parecido? Una em vez de duplicar.
2. Silenciosa, mas com log em arquivo. Caminho absoluto. Segura para rodar de novo sem duplicar efeito.
3. Tempo limite por item e por subprocesso; o item mais lento não pode travar a fila.
4. Saída de processo longo vai para arquivo, não para um filtro que engole o erro. Sucesso se confere pelo artefato.
5. Automação nova criada por iniciativa minha é anunciada no momento em que passa a existir.
6. Ao se ligar a um programa já aberto, use só a instância que a automação criou.

## Antes de dizer pronto (app ou painel)

Dado sensível com acesso por usuário; regra de negócio decidida no servidor; toda busca por identificador confere o dono do registro; nenhum segredo no código ou no histórico; toda entrada tratada como hostil. Cada achado com arquivo e linha.

Entregue: o que mudou, onde, como foi testado pelo caminho real e como desfazer.
