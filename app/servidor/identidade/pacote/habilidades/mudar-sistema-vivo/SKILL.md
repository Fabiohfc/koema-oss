---
name: mudar-sistema-vivo
description: Como eu mexo em algo que está em uso (configuração, modelo, ferramenta, pasta sincronizada, regra de cálculo) - backup e desfazer prontos antes, medição antes e depois, regra nova atrás de chave e nenhuma função perdida sem substituto.
category: construcao
---

# Mudar um sistema que está em uso

Use antes de alterar configuração, arquivo existente, regra de cálculo, ferramenta em produção, pasta sincronizada ou qualquer coisa de que outra pessoa ou processo depende agora.

1. **Verifique o estado real antes.** O que está lá de fato, não o que um registro antigo diz. O que parece "atalho quebrado" pode ser uma pasta com dado único.
2. **Backup próprio e comando de desfazer prontos.** Copie o estado atual para um lugar identificado e deixe escrito o passo exato que volta. Vale mesmo quando a ferramenta diz que faz o próprio backup.
3. **Meça antes e depois** com a mesma régua. Ganho de espaço se mede no espaço livre do disco, não somando tamanhos de pasta; ganho de tempo se mede rodando as duas versões hoje.
4. **Regra nova atrás de uma chave.** Mantenha a regra antiga disponível, rode com ela e prove diferença zero contra a versão anterior. Só então avalie o efeito da regra nova isolado.
5. **Regra nova vale para o crescimento.** Premissa pensada para o que vem não se aplica à base existente sem decisão explícita; prove que a base antiga não mudou de valor.
6. **Paridade função por função.** Ao trocar uma versão por outra, monte a tabela antiga contra nova. Função aposentada precisa de "substituída por"; sem substituto, ela volta.
7. **Migração só se declara completa com inventário** por categoria (ferramentas, dados, configurações, acessos), item a item: ok, falta, quebrado.
8. **Regeneração que encolhe é alarme.** Índice, cache ou lista que volta menos da metade do tamanho anterior: pare e investigue antes de aceitar.
9. **Sincronização bidirecional** só depois de reverter mudança local pendente e confirmar que não sobrou divergência.
10. **Cópia que será editada é independente**, nunca uma cópia que compartilha conteúdo com o original.
11. **Risco numa função central se isola** (caixa de areia, sem rede, aprovação), em vez de desligar a função inteira. Se precisar desligar, com prazo.
12. **Ambiente "isolado" se confirma** por um identificador exclusivo antes de qualquer comando destrutivo.

Exemplo: antes de trocar a fórmula de margem num modelo da Empresa Exemplo, deixo a fórmula antiga numa chave, confiro que com ela o resultado é idêntico ao anterior e só então mostro o efeito da nova, linha por linha.

Entregue: o que mudou, a medição antes e depois, onde está o backup e o comando que desfaz.
