# Aprovar pelo celular (F24, S08) · desenho

**Só desenho.** Nada foi mudado: bind, firewall, Tailscale e serviços estão como estavam. A tela de decisão já funciona a 390 px; o que falta é o celular alcançar a ponte, que hoje só ouve em `127.0.0.1:3030`.

## Estado medido (12/11/2026)

- A ponte aceita só `Host` `127.0.0.1:3030` ou `localhost:3030`, e `Origin` `http://` + um desses.
- O token de escrita vai dentro do HTML: quem carrega a página recebe o token.
- Tailscale 1.104.2 instalado e `tailscaled` ativo, mas a máquina está **deslogada** da tailnet, e nesta rede a conexão com o servidor de controle foi recusada. Sem `serve` configurado.
- Fora do loopback só ouvem 5355 (resolução de nomes), 1716 (KDE Connect) e 22000 (Syncthing).

## Opções

| | Como | Abre porta? | Exposição | Veredito |
|---|---|---|---|---|
| **A** | `tailscale serve` no maquina-a: HTTPS da tailnet → `127.0.0.1` | não (a ponte segue em loopback) | só aparelhos da tailnet do Fábio | **recomendada** |
| B | ponte ouvindo no IP da tailnet | sim (bind novo + firewall) | tailnet, em HTTP puro | não: muda bind e perde TLS |
| C | botões de aprovar no bot do Telegram | não | o texto da decisão passa por terceiro | não: decisão do BP é confidencial |
| D | `tailscale funnel` ou túnel público | — | internet | fora de questão |

## Desenho recomendado (A)

1. **Superfície mínima.** O celular não recebe o app inteiro. Uma segunda escuta da ponte, em outra porta de loopback (ex.: `127.0.0.1:3034`), serve só: a página de decisões, `GET /api/k/hoje` e `POST /api/k/decisao`. Onda 2 (arquivos, modelo, sessões, terminal), conversa e repasse ao gateway **não existem** nessa porta. O `tailscale serve` aponta para ela, não para a 3030.
2. **Host e Origin.** Na porta do celular, a lista aceita exatamente `<maquina-a>.<tailnet>.ts.net` e `Origin` `https://` + esse nome. A checagem de Origin de hoje só tira `http://`; precisa aceitar `https://` nessa lista. A porta 3030 não muda.
3. **Quem é.** O `serve` acrescenta `Tailscale-User-Login` a cada pedido. A porta do celular exige que seja o login do Fábio e recusa o resto. Como ela só ouve em loopback, esse cabeçalho só chega de fora pelo `serve`.
4. **Aparelho pareado.** Só a tailnet não basta (qualquer aparelho dela carregaria a página e o token). Primeiro acesso: o maquina-a mostra um código de 6 dígitos na tela do app, válido por 2 minutos; o celular digita e recebe um cookie de aparelho (`HttpOnly`, `Secure`, `SameSite=Strict`). O servidor guarda só o hash. Lista de aparelhos e "revogar" na tela do maquina-a.
5. **Travas que ficam iguais.** Token por inicialização, "título e proposta vistos" no fechamento, kernel como único escritor, modo só leitura.
6. **ACL da tailnet.** Regra que permite só o celular do Fábio falar com o maquina-a na porta do `serve`.

## Risco

| Risco | Tamanho | Contenção |
|---|---|---|
| Celular perdido ou desbloqueado na mão de outro | aprova ou recusa decisão em nome do Fábio | superfície mínima (só decisão), revogar aparelho, bloqueio de tela do celular; opção de exigir o código de novo a cada N horas |
| Outro aparelho da tailnet | nenhum sem o pareamento | item 4 + ACL |
| Texto de decisão confidencial fora do maquina-a | trafega cifrado ponta a ponta (WireGuard + TLS); fica na tela do celular | a página do celular não guarda nada em disco (`no-store`) |
| Alguém liga o `serve` na 3030 por engano | exporia terminal e arquivos | a 3030 continua recusando qualquer Host que não seja loopback |
| maquina-a dormindo ou fora da rede | celular não alcança | é limite, não risco: avisar na página |

## O que precisa de ação ou decisão do Fábio

- Logar o maquina-a e o celular na tailnet (hoje deslogado; nesta rede o controle não respondeu).
- Aprovar o pareamento de aparelho: é um segredo novo guardado pela ponte (hash do cookie), então encosta na revisão de "chaves e segredos".
- Rodar `tailscale serve` (muda a rede: fica com ele).

Esforço estimado, sem medição: escuta mínima e travas de Host/Origin P; pareamento M.
