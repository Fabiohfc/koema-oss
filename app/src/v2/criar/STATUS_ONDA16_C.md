## Onda 16 · braço C

Entrou: Criar abre em “Faça algo novo”, com seis cartões por tipo (Lâmina/Imagem funcionais; Deck/Design system/Quadro/Animação em breve), busca, Todos/Seus/Compartilhados, grade com miniaturas reais/título/data, atualizar e paginação. Projetos abrem o editor existente. Escolha Local/Nuvem agora é respeitada também no pedido de refinamento.

Automações abre pela conversa, com grafo do mesmo rascunho ao lado, seleção e edição dos passos. O agente recebe a definição atual e respostas anteriores; catálogo/validação vêm do servidor. O gerador antes desconectado agora usa o harness em leitura. Propor não salva nem liga. Modo avançado preserva gatilhos, Lista/Grafo, parâmetros, referências, ajustes, prévias, dados fixados, Testar/Ligar/Salvar, histórico e arquivar. Lista anterior, avisos e agendamentos ficam em “Suas automações”. Catálogo explica descrição, entrada, saída e disponibilidade real.

Arquivos: `src/v2/criar/{Criar.tsx,cliente.ts,modelo.ts,criar.css,ONDA16_C.md,STATUS_ONDA16_C.md}`, `src/v2/Automacoes{.tsx,.css}`, `servidor/fluxos/{pedir,motor,rotas}.mjs`, `teste/{criar_fluxos_teste.mjs,onda16_C_teste.mjs,onda16_C_tela.py}`. Paridade antes/depois e evidência: `src/v2/criar/ONDA16_C.md`. Nenhuma função antiga removida no diff; auditor independente conferiu. Motor D578 e CanvasLamina intactos.

Verificação: tsc app rc 0; build web rc 0; oito baterias completas com 75 pass, 0 fail, 1 skip de Chrome. Bateria adicional do motor: 22 pass e 4 falhas por `listen EPERM`. Build completo falhou no empacotador (`No JSON content found in output`), após compilar web/Electron. Suíte global bloqueada por `spawnSync git EPERM`/`listen EPERM`; `git EPERM` reproduzido na cópia-base. Não há aceite global sem regressão.

Ficou fora: conectores novos de e-mail, SAP, WhatsApp, agenda, web e planilhas (não existem no registro executável deste servidor; são informados como indisponíveis). Arquivos usam a leitura de texto em raiz liberada já existente. Compartilhamento continua sem serviço no backend; filtro vazio honesto. Sem geração de personagens ou cópia de visuais de terceiros.

Prints: **não gerados**, sandbox recusa `socket.socket()` antes do Chrome. Roteiro em `teste/onda16_C_tela.py`, via ensaio oficial, preparado para `~/work/koema_claude8/prints_onda16_C/` (R10_DIR na subpasta `ensaio`; KOEMA_PRINTS na pasta de prints), em 1280/390 claro/escuro e 768 nas entradas. Tentativa/log em `/tmp/prints_onda16_C` e `/tmp/onda16_C_tela.log`. Auditoria visual REPROVADA/BLOQUEADA até renderização; auditoria estática sem bloqueador material restante.

Esta seção ficou na cópia porque o sandbox não permite escrever `~/work/koema_claude8/STATUS.md`. Boot/route locais funcionaram; close snapshot falhou, sem continuidade final registrada pelo kernel.

Design pack: usei tokens do app, frontend-design, Impeccable audit, Vercel, fixing-accessibility e auditor independente; prints/revisão renderizada bloqueados pelo sandbox; nenhuma animação nova.
