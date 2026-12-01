# Criar: arquitetura baseada no OpenDesign observado

## Estado e limite desta investigação

Investigação iniciada em 23/11/2026 por pedido do Fábio. Não é declaração de paridade nem de substituição concluída do Criar.

Alvo: `/home/usuario/src/open-design-v0.27.2`, commit `d9691d7a8ba21ab57c52916dcf07ea87598e04fc`, checkout sem mudanças na consulta. O daemon executa o build em `apps/daemon/dist`. A identidade desse diretório observada pelo REA é `87c6cdc269ef30229d467a9e310ce8f940d71d41ba13b1a5582310e61e4b2892`.

O REA examinou 19 arquivos JavaScript selecionados, em três conjuntos: composição e artefatos; estratégia e rotas de projeto; execução e exportação. A cobertura do aplicativo continua parcial. Imports externos, frontend, navegador interno, todos os templates e caminhos de exportação não foram integralmente percorridos.

Evidências retidas:

- `ev_572b5ce0577e9975714dbfd30ea914a37edc64e9af75647e5ce1618a59ee5e46`: lançamento, prompt e arquivos produzidos.
- `ev_e6d2b214002b8fb37055b64e4710dafb8be4479e1069496b29d4c0732ae42475`: estratégia OD Next, prompt congelado e artefatos.
- `ev_cc9445cb23a72e9fe1625a0dbd331eec9e91d3969eaa1975ea122e4da2ec0e4a`: runs, ciclo de execução e exportação.
- `ev_165201491faaedcacbfda54e2b0ebe969da5dc9ffd362baf2a062bd064f96a53`: captura de navegador pelo REA; onboarding em perfil novo e GET de projetos com HTTP 200. Não foi uma geração nova nem um teste completo do editor.

Bundle: `/home/usuario/work/tmp_testes/rea-opendesign-20261123/evidencias.json`.

## Diferença que muda a implementação

O Deck atual do Criar pede roteiro e objetos JSON tipados ao modelo. Seu vocabulário visual é o catálogo do renderizador. O gerador de Artefatos pede um único campo HTML, também por resposta estruturada.

O caminho filesystem do OpenDesign entrega um projeto ao agente. O agente usa ferramentas para ler e escrever arquivos; o daemon acompanha execução, snapshots, arquivos efetivamente produzidos e resultado. A resposta textual não é o próprio arquivo entregue.

Não se corrige essa diferença apenas alterando o prompt, trocando cores ou retirando o molde de quatro páginas.

## Contratos observados e consequência para o Criar

| Camada | Evidência no OpenDesign | Consequência proposta |
| --- | --- | --- |
| Projeto | `docs/orchestrator-workspaces.md`: projetos próprios ou pasta externa, distinguindo pasta do usuário e workspace descartável do orquestrador | Projeto de criação com fontes, arquivos, revisões e identidade; não uma chamada isolada que retorna slides |
| Direção | `plugins/_official/scenarios/od-next-strategy/assets/task-profiles/ppt.md`: público, propósito, fontes, narrativa, orçamento de páginas, identidade visual e Design Spec | Preservar decisões editoriais e visuais durante toda a edição |
| Composição | `prompts/system.js` possui desvio para OD Next; `strategies/od-next/initial-prompt-bundle-service.js` separa receita, skills congeladas e identidade dos anexos | Não copiar só o prompt legado: registrar qual composição realmente foi usada |
| Produção | `prompts/system.js` exige ferramentas de arquivo no perfil filesystem; `runtimes/invocation.js` e `chat-run-lifecycle.js` tratam o runtime | Executor de projeto com ferramentas explícitas, progresso, cancelamento e retomada |
| Artefato | `run-artifacts.js` cruza tool use/result; `run-produced-files.js` verifica existência e vínculo com o projeto | Sucesso do processo não basta: arquivo precisa existir e abrir |
| Prévia | `packages/contracts/src/prompts/deck-framework.ts` estabelece paginação, escala, impressão e protocolo com o host | HTML autoral com protocolo estável, não HTML arbitrário acoplado à tela |
| Entrega | `/api/runs/:id/result-package` reúne execução, projeto, artefatos e eventos | Resultado inspecionável associado à versão e à conversa |
| Exportação | `deck-export.js` diferencia PPTX de screenshots e opções de renderização; `import-export-routes.js` usa capacidades do runtime | Declarar exportação editável ou visual corretamente; não fingir exportação quando falta o runtime |

A aplicação atual mantém vantagens que não devem ser descartadas: gráficos nativos no PPTX, referências de dados, proteção das fontes, versões e conferência de números. A apresentação visual não precisa ficar limitada a esse catálogo para preservar essas capacidades.

## Execução histórica conferida

O endpoint local de resultado retornou o run `4bb9f0f5-9b07-4d09-88da-3be5eec6319d`, agente `codex`, status `succeeded`, artefato `aurora-piloto-deck.html` e estratégia `od-next-strategy` versão `3.3.8`, rota `full_plan`.

O registro de 20/11 contém seis chamadas Bash e duas TodoWrite. Há leitura do framework, aquisição de fonte e escrita do HTML. Não encontrei chamadas de screenshot entre essas ferramentas: não afirmar que esse run executou crítica visual no navegador. A consulta de hoje recupera uma execução histórica; não a transforma em teste novo da versão atual.

## Modelo de execução a implementar

1. Receber pedido e identificar fontes reais. Distinguir fonte ausente de pedido criativo sem fonte.
2. Criar workspace próprio; copiar somente fontes autorizadas com identidade e confidencialidade preservadas.
3. Resolver narrativa e direção visual; registrar escolhas e suposições.
4. Executar o agente no workspace com leitura, escrita e renderização controladas. Sem reduzir a entrega a um JSON de caixas.
5. Observar os arquivos produzidos e renderizar a entrada. Validar conteúdo, legibilidade, paginação e overflow.
6. Editar a versão existente, mantendo a fonte autoral e comparando mudanças fora do escopo.
7. Entregar manifesto, prévia e exportações realmente geradas; associar tudo à conversa e ao histórico.

Reutilizar o motor e os contratos existentes do OpenDesign por uma fronteira de projeto é uma alternativa a reconstruir seu executor dentro da Koema. O repositório inclui LICENSE Apache 2.0. Qualquer incorporação deve preservar a licença e os avisos aplicáveis. Essa alternativa ainda precisa de prova integrada e decisão de implementação; não foi instalada como dependência do Criar nesta investigação.

## Provas necessárias antes de chamar de substituição

- Mesmo pedido e mesmas fontes nos dois produtos; identificar runtime e modelo de cada execução.
- Geração pela interface com arquivos produzidos, não apenas resposta de um endpoint.
- Inspeção visual das páginas, não só contagem de slides ou testes de esquema.
- Edição localizada e comparação de conteúdo, números e arquivos fora do alvo.
- Reabertura e retomada após recarga.
- Exportações nos leitores finais com identificação do que é nativamente editável.
- Dados corporativos nunca enviados a outro provedor por conveniência.

## Próxima fronteira de investigação

Registrar uma execução nova completa no OpenDesign, incluindo composição efetiva e ferramentas; percorrer a edição no mesmo projeto e as capacidades reais de exportação no host disponível. O perfil novo do navegador entrou em onboarding; a API local e os projetos existentes continuaram acessíveis. Não confundir esse estado de UI com indisponibilidade do motor nem com prova de que o fluxo completo foi exercitado.
