# Onda 16 · braço C

Direção: Fábio escolhe o tipo e retoma um projeto; “Faça algo novo” é o destaque.
Automações: descrever uma rotina é a ação inicial; o grafo acompanha o rascunho.
Variação 2 · movimento 0 · densidade 5. Tokens e fontes do app, sem identidade paralela.

## Paridade registrada antes da edição

| Tela | Antes | Depois previsto |
|---|---|---|
| Criar | Lâmina / Imagem; Deck futuro | Cartões por tipo; tipos não implementados com “em breve” |
| Criar | Recentes com miniatura HTML/imagem e data | Grade inicial com busca e Todos/Seus/Compartilhados |
| Criar | Paginação de imagens e atualizar | Mesmas operações na grade inicial |
| Criar | Conversa, refazer pedido, cancelar geração, progresso e resultados múltiplos | Editor atual ao escolher tipo ou abrir projeto |
| Criar | Brief, sistema, modelo Local/Nuvem, disponibilidade | Mesmos controles no editor |
| Criar | Seleção, mover, redimensionar, texto, zoom, salvar/descartar | Canvas atual preservado |
| Criar | Versões, diferença, PNG/PDF, copiar, proveniência, guarda de saída | Editor atual preservado |
| Automações | Lista, ligar/desligar, rodar, avisos, arquivadas, agendado fora | “Suas automações”, acessível na entrada e no editor |
| Automações | Nome, gatilhos, limites, atraso | Modo avançado |
| Automações | Lista/Grafo, acrescentar, mover, tirar, parâmetros, referências | Modo avançado; grafo também junto à conversa |
| Automações | Entrada/Saída, prévia real, fixar dado e ajustes | Mesmo painel de passo, acessível nos dois modos |
| Automações | Validação, salvar incompleto, Testar, Ligar, histórico, arquivar, guarda de saída | Mesmas operações; conversa só altera o rascunho em memória |

## Limites medidos

- Cópia sem `.git`; backup dos originais em `/tmp/onda16_C_backup`.
- Servidor tem quatro tipos e oito fontes, sem conectores de e-mail/SAP/WhatsApp/agenda/web/planilha. Expor disponibilidade real; não inventar conectores.
- Motor D578 de design fora da alteração.
- O sandbox permite escrever só nesta cópia e em `/tmp`; STATUS e pasta de prints externos precisam de integração pelo cérebro.

## Paridade depois da alteração

| Tela | Funções antes | Onde continuam depois | Evidência |
|---|---|---|---|
| Criar | Tipos, recentes, miniaturas, atualizar, paginação | Entrada `#/criar`; cartões Lâmina/Imagem abrem editor; paginação também no editor | 17 testes `criar_fluxos_teste.mjs`; miniatura HTML/imagem original reutilizada |
| Criar | Conversa, progresso, cancelar, refazer, resultados múltiplos | `#/criar/lamina`, `#/criar/imagem` e projetos abertos | Diff: handlers de geração/cancelamento mantidos |
| Criar | Brief, sistema e Local/Nuvem | Dobra “Brief e sistema de design”; modelo enviado na geração e no refinamento | Teste novo do corpo `d/pedir` Local/Nuvem |
| Criar | Canvas, versões, zoom, salvar/descartar, comparar, exportar/copiar, ficha e guarda de saída | Editor de projeto; botão “Voltar aos projetos” | 11 testes D2 + contrato de geração→edição→exportação; CanvasLamina intacto |
| Automações | Lista, ligar/desligar, rodar, avisos, arquivadas, fora do app | Dobra “Suas automações · avisos e agendamentos” na entrada | Auditor independente conferiu os handlers preservados |
| Automações | Nome, gatilhos, teto, atraso, Lista/Grafo, adicionar/reordenar/remover | Nome e ações no topo; gatilhos/Lista/Grafo no “Modo avançado”; ações de passos também junto à conversa | Mesmo `def` em ambos os modos; 7 testes de grafo e 4 de eventos |
| Automações | Parâmetros, referências, ajustes, Entrada/Saída, prévia e fixar | Painel ao selecionar um passo no grafo; abas originais preservadas | VerDado original preservado; catálogo passa a explicar entrada e saída |
| Automações | Validar/salvar incompleto, Testar/Ligar, histórico, arquivar, guarda de saída | Ações do editor preservadas; erro de campo abre o avançado para foco visível | Testes do motor e auditoria estática; não há aprovação visual |

A conversa é o modo inicial e o grafo acompanha cada proposta validada. Proposta inválida preserva o rascunho anterior. O pedido seguinte inclui o rascunho editado e até 12 falas anteriores, com limites no servidor. Modelo indisponível/ocupado/falha de turno vira erro legível. Nada é salvo ou ativado pelo gerador. O modo avançado mantém a mesma definição, sem conversão.

## Verificação e limites do aceite

- `npx tsc -p tsconfig.app.json --noEmit`: rc 0.
- `npm run build:web`: rc 0. `npm run build`: compilação web/Electron passou; empacotamento rc 1 (`electron-builder`: `No JSON content found in output`). Não foi alterado package.json nem o empacotador para mascarar o erro.
- Oito baterias completas executadas diretamente: 75 pass, 0 fail, 1 skip (PDF/Chrome opt-in). Arquivos: criar_fluxos (17), fluxos_pedir (6), fluxos_evento (4), fluxos_grafo (7), design (11+1 skip), design_d2 (11), design_tela (11), onda16_C (8).
- A execução exigida `node --test teste/*_teste.mjs` foi tentada e interrompida após bloquear em subprocessos/rede. Erros observados: `spawnSync git EPERM` e `listen EPERM`. O `git EPERM` foi reproduzido também na cópia-base intacta. Não há afirmação de suíte global sem regressão.
- Bateria adicional `fluxos_teste.mjs`: 22 pass e 4 falhas por `listen EPERM`. Tentativa de filtragem com os flags desta versão do Node não excluiu os casos de rede; o resultado não foi contado como aprovação completa. Log: `/tmp/onda16_C_motor_filtrado.log`.
- Ensaio oficial: `teste/onda16_C_tela.py`, via `teste/ensaio_tela.py`. Falhou antes do Chrome em `socket.socket()` com `PermissionError: [Errno 1] Operation not permitted`. **Nenhum PNG gerado.** Tentativa em `/tmp/prints_onda16_C`; destino de integração: `~/work/koema_claude8/prints_onda16_C/`.
- Roteiro inclui 1280/390 claro/escuro, 768 nas entradas, peça semeada pelo acervo real, miniatura real, abrir projeto, editores, busca/filtro vazios, conversa, proposta sintética declarada, Lista/Grafo, salvar sem ligar e catálogo. Semente foi executada isoladamente e validada; Python compilou. Interações do roteiro não puderam ser verificadas no navegador.
- Auditor independente `/root/auditor_hostil`: revisão estática sem bloqueador material após correções (Local/Nuvem e catálogo do gerador). Visual **REPROVADO/BLOQUEADO**, pois não há renderização. Contraste final, corte, sobreposição e gestos não foram medidos.
- Comparação de `src` e `servidor` com a cópia-base encontrou alterações só no escopo C. Motor D578 (`servidor/design`) e `CanvasLamina.tsx` intactos. Backups em `/tmp/onda16_C_backup`.
- Boot e route locais funcionaram após recusa de aprovação do MCP. Close local em snapshot falhou (`local snapshot exited with 1; no legacy fallback`); continuidade de encerramento não registrada pelo kernel.

## Integração pelo cérebro

O sandbox impede gravar o STATUS externo. A seção para anexar está em `src/v2/criar/STATUS_ONDA16_C.md`. Copiar essa seção e executar fora deste sandbox:

```bash
npx tsc -p tsconfig.app.json --noEmit
npm run build
node --test teste/*_teste.mjs
R10_TMUX_DIR=/tmp/onda16_C_tmux R10_DIR=~/work/koema_claude8/prints_onda16_C/ensaio KOEMA_PRINTS=~/work/koema_claude8/prints_onda16_C python3 teste/onda16_C_tela.py
```

Design pack: usei sistema do app, frontend-design, Impeccable audit, Vercel, fixing-accessibility e auditor independente; revisão renderizada e prints bloqueados por sockets proibidos; sem animação nova e sem mudança do motor de design.
