# Avaliação sintética de memória

A bancada `node scripts/avaliar_memoria_sintetica.mjs` (executada em `app/`) mede a função BM25 usada pela memória local com notas e perguntas inventadas. Ela informa os resultados individuais e o número de acertos no primeiro resultado e entre os cinco primeiros, para termos compartilhados e paráfrases.

Há dois modos: BM25 exato (usado como ranking de texto no adaptador do recall combinado) e BM25 com radicalização por prefixo (usado pela busca da memória local portátil). As opções e o corpus nesta bancada são controlados; isso não executa a aplicação, não testa o grafo, não verifica autorização nem mede o caminho de recuperação completo.

Este conjunto inicial é pequeno, inclui somente casos positivos e foi desenhado para expor uma limitação lexical. Os números não estimam a qualidade geral nem substituem avaliação cega com dados variados, ambiguidades, consultas sem resposta e dados multilíngues. Não use dados pessoais ou confidenciais nas fixtures.

Antes de adicionar ou promover busca semântica:
- Compare o fluxo completo atual e o candidato nas mesmas notas e perguntas, inclusive relações de grafo e controles de escopo, e inclua casos negativos e conflitantes.
- Meça recuperação correta, falsos positivos, latência, uso de recursos e falhas de modelo/índice.
- Identifique o provedor e o modelo efetivamente carregados. Vetores simulados ou aleatórios são apenas fixtures de teste: não podem produzir resultados rotulados como busca semântica real.
- Exija prova de que nenhuma nota de outro usuário, workspace ou conteúdo não autorizado seja indexada ou retornada; teste revogação, exclusão e reindexação.
- Explicite o destino dos dados de indexação: embeddings locais e nuvem são opções diferentes; nunca envie notas para serviço externo implicitamente.
- Mantenha a busca disponível sem download ou serviço externo quando o mecanismo opcional falhar.
