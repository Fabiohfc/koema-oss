# Koema

Koema é uma assistente pessoal que roda no seu computador. O nome vem do tupi *coema* (amanhecer), grafado com K.

A ideia central: a Koema é uma entidade persistente. O modelo de linguagem, a CLI, o app e o canal de conversa são motores e superfícies trocáveis; a identidade (constituição, voz, princípios) e a memória ficam do lado dela, em arquivos que qualquer superfície lê.

Este repositório tem duas partes:

| Pasta | O que é |
|---|---|
| `app/` | O app desktop (Electron + React/Vite) e o servidor local (`app/servidor/`, Node.js puro, ESM) que faz a ponte com motores de IA, memória, terminal, design, agenda, canais e módulos. |
| `identidade/` | Quem a Koema é: `CONSTITUICAO.md`, `PERSONA.md`, `PRINCIPIOS.md`, o contrato universal `KOEMA.md`, os deltas por superfície em `HOSTS/` e as notas de memória sobre a pessoa com quem ela trabalha em `memoria/`. |

## Como rodar

Requisitos: Node.js (testado com 22) e npm. Python 3 só para alguns scripts de teste de tela.

```bash
cd app
npm ci

# servidor local (porta 3030 por padrão; KOEMA_UI_PORT troca)
node servidor/koema-ui.mjs

# interface web em desenvolvimento (outro terminal)
npm run dev:web

# app desktop
npm run dev          # renderer em modo dev
npm run build        # build completo + electron-builder
```

Instância de ensaio, que não toca nenhum dado seu (grava tudo numa pasta temporária, só leitura, sem GPU):

```bash
cd app && ./subir_teste.sh 3031
```

Testes (rodam em HOME e TMPDIR isolados; nunca aponte para o seu HOME real):

```bash
cd app
mkdir -p /tmp/koema-teste/home
HOME=/tmp/koema-teste/home TMPDIR=/tmp/koema-teste node --test teste/*_teste.mjs
```

Variáveis de ambiente: ver `.env.example` na raiz.

## Arquitetura curta

- **Servidor (`app/servidor/koema-ui.mjs`)**: HTTP + WebSocket em `127.0.0.1`. Cada área do app é um módulo em subpasta (`harness/`, `memoria/`, `modelos/`, `design/`, `criar/`, `canais/`, `cofre/`, `navegador3/`, `navegador4/`, `predador/`, `reunioes_*`, `tarefas/`...). O servidor escuta só em loopback; o navegador do agente passa por um proxy com lista de domínios proibidos (`servidor/navegador3/nunca.mjs`).
- **Harness (`servidor/harness/`)**: laço de conversa com escolha de modelo por classe de pedido (`servidor/modelos/escolher.mjs`), marca de conteúdo confidencial que só sobe e nunca desce, conselho de modelos e controle de ferramentas.
- **Memória (`servidor/memoria*/`)**: notas em Markdown com frontmatter (`date`, `tags`) e `[[wikilinks]]`, compatível com um vault Obsidian. Fato novo entra por quarentena, não direto na memória canônica.
- **Identidade empacotada (`servidor/identidade/pacote/`)**: `IDENTIDADE.md` e habilidades que o app instala na primeira execução. `scripts/protecao/termos_proibidos_time.*` é um portão que reprova o pacote se aparecer nome de empresa, pessoa ou máquina listados ali (troque os exemplos pelos seus).
- **Electron (`app/electron/`)**: janela, captura, atalhos e runtimes opcionais (OpenBot, Open Design). Binários de terceiros não estão no repositório; `npm run build:predador-tools` e os scripts em `app/scripts/` montam o que for preciso.
- **Interface (`app/src/`)**: React 19 + Vite + Tailwind; a v2 da interface fica em `src/v2/`.

## Estado

Projeto pessoal, em evolução rápida, com comentários e nomes de código em português. Muitos comentários citam rodadas e decisões internas (`D###`, `onda##`, `rodada##`): são o histórico de construção, não dependência externa.

## Licença

MIT (proposta, **a confirmar pelo dono**). Ver `LICENSE`.
