# Calendário pelo Outlook (F23) · bloqueado: falta permissão de calendário

**Não implementado.** Nenhum acesso que já existe nesta máquina lê a agenda sem guardar credencial nova. Medido em 12/11/2026.

## O que foi testado

| Caminho | Resultado | Evidência |
|---|---|---|
| `az` logado (`~/.koema/venv-sp/bin/az`, conta de usuário, cache em `~/.azure`) | **403 `ErrorAccessDenied`** em `GET /me/calendarView` | o token do Azure CLI para o Graph traz 12 escopos (diretório, grupos, aplicações, usuários); nenhum é `Calendars.Read` |
| App `APP-FPA-Koema-SharePoint` (token app-only, Key Vault) | não serve | o grant é `Sites.Selected` no `/sites/Finance`; o pedido ao TI de agosto excluiu caixa postal de propósito (nota `project_pedido_ti_m365_automacao`) |
| Conector Microsoft 365 do Claude (`m365-ged`, tem busca de calendário) | não serve para a ponte | só funciona dentro de uma sessão do Claude; o token é do Claude Code, falar com ele pela ponte seria copiar credencial de outro programa |
| Contas online do GNOME / Evolution | não existe | sem `~/.config/goa-1.0/accounts.conf`; o Evolution só tem calendários locais |
| `koema_reuniao.py agenda` | só Windows | usa o Outlook clássico por COM |

O teste do `az` foi uma leitura (`calendarView` de hoje, 1 item, só o assunto); devolveu 403, então nada foi lido. O token não foi impresso nem gravado.

## O que falta (uma destas, à escolha do Fábio)

1. **Permissão delegada `Calendars.Read`** num aplicativo que o Fábio já usa (ou num registro novo), com consentimento do próprio usuário. Exige guardar um token de atualização: cai na decisão de "chaves e segredos" (`../REVISAO_SEGURANCA_PENDENTE.md`), que a D484 deixou para depois.
2. **`Calendars.Read` app-only restrito à caixa do Fábio** (política de acesso a aplicativo no Exchange) no app do Key Vault. É pedido ao TI e contraria o escopo estreito combinado em agosto.
3. **Sem credencial na ponte**: uma rotina dentro de sessão do Claude (onde o conector já lê a agenda) grava de tempos em tempos um arquivo local só com assunto, início, fim e local; a ponte lê esse arquivo. Não guarda segredo, mas a agenda fica tão fresca quanto a última rodada e depende de uma sessão estar ativa.

## Quando destravar

O contrato da leitura fica como a D484 pediu: `GET /api/k/o3/agenda?dia=AAAA-MM-DD` devolvendo `[{ assunto, inicio, fim, local }]`, sem corpo nem participantes, só leitura. No Graph: `GET /me/calendarView?startDateTime=…&endDateTime=…&$select=subject,start,end,location`.
