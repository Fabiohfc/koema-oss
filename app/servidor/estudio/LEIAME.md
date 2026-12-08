# Onda 1a · Estúdio nativo

Implementação feita em `estudio.mjs`, assets licenciados em `od/` e ligação mínima na ponte `koema-ui.mjs`. Projetos são criados em `<DADOS>/estudio/projetos/<uuid>`; estado do Estúdio fica em `<DADOS>/estudio/estado.json`. Raiz e projetos usam modo `0700`; estado e arquivos novos usam `0600`. Sessões do harness recebem o modo `escrita_aprovada` e a escrita passa pelo cartão MCP `estudio/escrever_arquivo`.

O módulo nativo não chama o daemon Open Design, não usa rede e não lança outro agente. A integração Open Design já existente em Criar continua intocada; ela não participa destas rotas.

## Cobertura OD001–OD031

| Requisito | Entrega e estado |
|---|---|
| OD001 | `comporSistema` escolhe OD Next quando os três sinais são verdadeiros e legado nos demais casos. |
| OD002 | Elegibilidade implementada como AND de política, cenário automático e agente de fábrica. |
| OD003 | Legado slim padrão e classic explícito. |
| OD004 | Ordem fixa das dez seções OD Next; teste confere a sequência. |
| OD005 | Contexto estável em tags `od-next-context` fact/instruction para metadados, template, exemplo, moldura, memória, instruções, direção, sistema de design e craft. |
| OD006 | Núcleo lido de `od/assets/core-system-prompt.md`. |
| OD007 | Piso numérico lido do mesmo núcleo. |
| OD008 | Regras anti-clichê lidas do mesmo núcleo. |
| OD009 | Regras de imagem lidas do mesmo núcleo. |
| OD010 | Geometria e mecânica de layout lidas do mesmo núcleo. |
| OD011 | Fase de plano pede objetivo, entregas, direção, passos, suposições e marcador final. |
| OD012 | O prompt de orquestração pede Design Spec e anúncio da direção visual. |
| OD013 | Marcador válido em resposta concluída inicia produção automaticamente na mesma sessão; teste usa harness simulado. |
| OD014 | Produção usa ship-on-write e não recebe ferramenta de preview/teste; o prompt encerra após os arquivos serem gravados. |
| OD015 | Pedido curto com arquivo existente é classificado como edição direta e não reabre plano. |
| OD016 | Perfis presentes para os 13 tipos solicitados; `motion` usa o perfil `motion-design`. |
| OD017 | Perfil discovery carregado por tipo. |
| OD018 | Perfil web-clone carregado por tipo. |
| OD019 | Molduras iPhone, Android e neutra copiadas como recursos do perfil prototype. |
| OD020 | Perfil ppt recebe o contrato de deck v1: atributo de protocolo, evento de estado, stage e impressão. |
| OD021 | Legado compõe dos arquivos reais copiados do OD (`skills/web-prototype` e `skills/simple-deck`: template.html, layouts.md, checklist.md); semente compacta só como reserva. |
| OD022 | Autocrítica nas cinco dimensões, com correção abaixo de 3/5. |
| OD023 | Parser valida blocos question-form e `GET /api/k/estudio/projeto` expõe as perguntas reconhecidas. |
| OD024 | Cinco direções embutidas com paleta, tipos e postura. |
| OD025 | A direção pode ser perguntada com `direction-cards` contendo as cinco opções. |
| OD026 | Sistema selecionado via `design/sistemas.mjs`; bloco de uso padrão com os literais do composer do OD; DESIGN.md, uso e ficha de componentes derivados dos tokens quando o sistema não traz os arquivos. |
| OD027 | Craft é escolhido por tipo e incorporado ao contexto. |
| OD028 | `resolverSkill({catalogo, kind, texto})` dentro do Estúdio escolhe pelo tipo do projeto e pelo pedido; a ponte só passa o catálogo. |
| OD029 | Memória é consultada novamente a cada envio pelo provider injetável e, por padrão, por `HARNESS.memoriaPara`. |
| OD030 | Skills compostas e `SKILL.md` local de plugin (dentro de HOME, sem symlink) entram como `## Composed skill — <nome>`. |
| OD031 | Portão implementado: produção, projeto, env `KOEMA_ESTUDIO_CRITICA=1`, marca/sistema, skill, adaptador plain e tipo fora de mídia; o teatro não foi incluído. |

## Rotas

- `POST /api/k/estudio/projeto` cria projeto e sessão.
- `POST /api/k/estudio/enviar` compõe contexto, envia o turno e retorna sessão, turno e fase.
- `GET /api/k/estudio/projeto?id=` devolve metadados, arquivos, fase e perguntas.
- `GET /api/k/estudio/prompt?projeto=&fase=` devolve a composição atual para inspeção.

Ferramentas de leitura/listagem são `estudio_ler_arquivo` e `estudio_listar`. A gravação é mediada por `mcp_chamar` no servidor local `estudio`, ferramenta `escrever_arquivo`, para reaproveitar a confirmação real do harness. Guardas bloqueiam travessia, absoluto, NUL, symlink, arquivos de controle/credenciais e extensões não textuais.

## Verificação e limites

- `node --check` passou para o módulo, a ponte e o teste.
- `node --test app/teste/estudio_*_teste.mjs`: passou, cobrindo cada OD001–OD031 por título.
- `bash app/scripts/testar.sh`: executou 393 testes; 279 passaram, 112 falharam e 2 foram cancelados. Entre as falhas observadas estão `EPERM` ao criar listeners loopback e processos filhos, além de timeouts em testes de outras áreas. O teste `agente_opendesign_teste.mjs` confirma a causa de ambiente: dois casos passam e o caso que sobe listener falha com `listen EPERM`. A suíte completa não foi aceita como verde neste ambiente.
- Não houve build, instalação, commit, push nem chamada de rede pela implementação nativa; o módulo do Estúdio não contém cliente de rede nem dependência de runtime do OD.
- O teste de continuação automática é determinístico com harness simulado. A integração no processo vivo e a aprovação real pela UI não foram exercitadas porque os testes locais de ponte não podem abrir listener TCP neste sandbox.


## Prova (07/12/2026)
- `node teste/estudio_od_teste.mjs`: 39 passou / 0 falhou.
- `bash scripts/testar.sh` (suíte inteira): 3134 passou / 0 falhou / 37 pulados.
- Prova viva em instância de ensaio (perfil fictício): projeto → envio → prompt OD (~154 mil caracteres) como sistema da sessão → `mcp_chamar estudio/escrever_arquivo` → cartão + confirmação forte → arquivo gravado (0600) → turno `completed`.
- O prompt composto vai como sistema da sessão (`efeitos.sistemaDaSessao` no harness); a mensagem do turno é só o pedido (teto 8000 do harness). Orçamento por sessão: 320000 bytes, igual ao agente OpenDesign.
- A raiz `DADOS/estudio` nasce no primeiro projeto; subir a ponte não cria nada.
## Onda 1b · tela Criar › Estúdio (08/12/2026)
- Tela `src/v2/criar/Estudio.tsx` + `estudio.css`, entrada "Estúdio" nos formatos do Criar. Novo projeto (nome, tipo do motor com nome em PT, sistema opcional), conversa lendo `h/sessao`, cartão de aprovação reusado da Conversa (`CartaoAprovacao` exportado), question-form e direction-cards, lista de arquivos e prévia em iframe `sandbox="allow-scripts"`.
- Rotas novas de leitura: `GET estudio/projetos` (lista + tipos) e `GET /api/k/estudio/arquivo` (rota crua, CSP_PREVIEW, guardas `alvo`/extensão, teto 1 MiB).
- Revisão Koema sobre o rascunho do Drael: (1) a prévia levava o token da sessão na URL (`kt`) e o HTML da prévia roda script e pode navegar o próprio frame — trocado por `k = HMAC(token, "estudio-previa:<projeto>")`, entregue em `chavePrevia` no GET estudio/projeto; token da sessão só pelo cabeçalho. (2) A rota ficava depois do `portaoDaApi`, que exige o token global e respondia com `frame-ancestors 'none'` — movida para antes do portão, como a prévia de artefatos. (3) Falas da Koema passam pelo `Md` do kit (antes saía `**1**` cru).
- Teste de tela: `teste/estudio_tela.py` (portas 3572/3573/9853). Playwright do sistema não existe para o python 3.15: rodar com `uv run --no-project --with playwright==1.64.1 python teste/estudio_tela.py`.
