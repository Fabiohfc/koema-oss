<p align="center">
  <img src="assets/banner.svg" alt="Koema — a assistente que roda no seu computador" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Fabiohfc/koema-oss/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Fabiohfc/koema-oss/ci.yml?branch=main&style=for-the-badge&label=CI%20%C2%B7%20macOS%20%C2%B7%20Linux%20%C2%B7%20Windows" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-2ea44f?style=for-the-badge" alt="Licença MIT"></a>
  <img src="https://img.shields.io/badge/Electron-40-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 40">
  <img src="https://img.shields.io/badge/Node.js-22+-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 22+">
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19">
  <img src="https://img.shields.io/badge/local--first-127.0.0.1-f2a65a?style=for-the-badge" alt="local-first">
  <a href="README.en.md"><img src="https://img.shields.io/badge/Lang-English-blue?style=for-the-badge" alt="English"></a>
</p>

<p align="center">
  <img src="app/src/assets/personagens/av_koema_512.png" width="64" alt="Koema">
  <img src="app/src/assets/personagens/av_predador_512.png" width="64" alt="Predador">
  <img src="app/src/assets/personagens/av_memoria_512.png" width="64" alt="Memória">
  <img src="app/src/assets/personagens/av_reunioes_512.png" width="64" alt="Reuniões">
  <img src="app/src/assets/personagens/av_criar_512.png" width="64" alt="Criar">
  <img src="app/src/assets/personagens/av_automacoes_512.png" width="64" alt="Automações">
  <img src="app/src/assets/personagens/av_agentes_512.png" width="64" alt="Agentes">
  <img src="app/src/assets/personagens/av_revisor_512.png" width="64" alt="Revisor">
  <img src="app/src/assets/personagens/av_pesquisa_512.png" width="64" alt="Pesquisa">
  <img src="app/src/assets/personagens/av_financas_512.png" width="64" alt="Finanças">
  <img src="app/src/assets/personagens/av_canais_512.png" width="64" alt="Canais">
  <img src="app/src/assets/personagens/av_terminal_512.png" width="64" alt="Terminal">
</p>

**Koema é uma assistente pessoal que mora no seu computador.** O servidor escuta só em `127.0.0.1`, e toda ação que escreve, apaga ou envia passa por um **cartão de aprovação** que mostra o comando exato. O modelo de linguagem é um motor trocável: modelo local, assinatura (Claude Code, Codex e outros CLIs) ou qualquer API compatível. A identidade e a memória ficam do lado dela, em arquivos Markdown que qualquer superfície lê.

> O nome vem do tupi *coema*, **amanhecer**, grafado com K.

<table>
<tr><td width="72"><img src="app/src/assets/personagens/av_koema_512.png" width="64"></td><td><b>Uma entidade, vários motores</b><br>A Koema é a mesma no app, no terminal e nos canais. Troque de modelo no meio da conversa: constituição, voz, princípios e memória continuam os mesmos (<a href="identidade/">identidade/</a>).</td></tr>
<tr><td><img src="app/src/assets/personagens/av_revisor_512.png" width="64"></td><td><b>Nada sem o seu cartão</b><br>Escrita, comando de terminal e envio pedem aprovação com o resumo exato do que vai acontecer. Plano revisável antes de executar, "desfazer turno" e regra "sempre" opcional por pasta.</td></tr>
<tr><td><img src="app/src/assets/personagens/av_memoria_512.png" width="64"></td><td><b>Memória que você lê</b><br>Notas em Markdown com <code>[[wikilinks]]</code>, compatíveis com Obsidian. Fato novo entra por quarentena; conteúdo marcado como confidencial nunca desce para um motor de nuvem.</td></tr>
<tr><td><img src="app/src/assets/personagens/av_terminal_512.png" width="64"></td><td><b>Terminal de verdade dentro do app</b><br>xterm.js sobre tmux (Linux) ou ConPTY via node-pty (Windows), com busca, divisão em dois painéis e leitura da tela pela própria Koema.</td></tr>
<tr><td><img src="app/src/assets/personagens/av_agentes_512.png" width="64"></td><td><b>Fila e enxame</b><br>Escreva enquanto ela responde: as mensagens entram na fila e saem em ordem, ou "Enviar já" interrompe e redireciona. Sessões de agentes em paralelo, cada uma na sua frente.</td></tr>
<tr><td><img src="app/src/assets/personagens/av_predador_512.png" width="64"></td><td><b>Predador</b><br><code>/predador &lt;alvo&gt;</code> abre um caso de engenharia reversa: briefing, evidências e veredito num caderno próprio.</td></tr>
<tr><td><img src="app/src/assets/personagens/av_pesquisa_512.png" width="64"></td><td><b>Navegador do agente</b><br>Pesquisa e navegação passam por um proxy local com lista de domínios proibidos e bloqueio de rede privada.</td></tr>
<tr><td><img src="app/src/assets/personagens/av_reunioes_512.png" width="64"></td><td><b>Agenda e reuniões</b><br>Leitor ICS, reservas com remarcação e lotação, transcrição local de áudio e notas de voz.</td></tr>
<tr><td><img src="app/src/assets/personagens/av_criar_512.png" width="64"></td><td><b>Criar e documentos</b><br>Documentos em blocos, design e criação de artefatos, com integração opcional ao Open Design.</td></tr>
<tr><td><img src="app/src/assets/personagens/av_automacoes_512.png" width="64"></td><td><b>Automações e fluxos</b><br>Tarefas agendadas e fluxos de ferramentas encadeadas, com o mesmo portão de aprovação.</td></tr>
<tr><td><img src="app/src/assets/personagens/av_canais_512.png" width="64"></td><td><b>Canais</b><br>Fale com ela pelo Telegram, com fila durável de envio e reenvio.</td></tr>
<tr><td><img src="app/src/assets/personagens/av_financas_512.png" width="64"></td><td><b>Números com fonte</b><br>Planilha <code>.xlsx</code> lida por aba e intervalo, e regra de casa: todo número sai com arquivo, aba e período.</td></tr>
</table>

---

## Começo rápido

Roda em **macOS, Linux e Windows** (a CI prova os três a cada push). Requisito: **Node.js 22+** e git.

**macOS / Linux**
```bash
curl -fsSL https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.sh | bash
cd ~/koema-oss/app && npm start
```

**Windows (PowerShell)**
```powershell
iex (irm https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.ps1)
cd ~\koema-oss\app; npm start
```

**Manual (qualquer sistema)**
```bash
git clone https://github.com/Fabiohfc/koema-oss.git
cd koema-oss/app
npm ci
npm start          # gera a interface na primeira vez, sobe em http://127.0.0.1:3030 e abre o navegador
```

O instalador não usa sudo nem instala nada no sistema: confere Node e git e diz como instalar o que faltar. Os seus dados ficam na pasta de app do sistema (`~/.local/share/koema-canvas`, `~/Library/Application Support/koema-canvas` ou `%APPDATA%\koema-canvas`), nunca dentro do repositório.

| Recurso | Linux | macOS | Windows |
|---|:-:|:-:|:-:|
| Servidor, interface e conversa | ✅ | ✅ | ✅ |
| Terminal completo | ✅ tmux ou PTY | ✅ PTY | ✅ ConPTY |
| App desktop (`npm run build`) | AppImage, deb | dmg, zip | instalador NSIS |
| Isolamento extra (bwrap, cgroup) | ✅ | — | — |

Para desenvolver:

```bash
cd app
npm run dev:web    # interface com recarga ao vivo (outro terminal: node servidor/koema-ui.mjs)
npm run build      # app desktop + electron-builder
npm run fumaca     # o mesmo teste de fumaça da CI
```

Testes (sempre com HOME e TMPDIR isolados; nunca aponte para o seu HOME real):

```bash
cd app && mkdir -p /tmp/koema-teste/home
HOME=/tmp/koema-teste/home TMPDIR=/tmp/koema-teste node --test teste/*_teste.mjs
```

Alguns testes de ponta a ponta servem a interface já construída: rode `npm run build:web` antes. Variáveis de ambiente: ver [`.env.example`](.env.example).

## Como é por dentro

```
koema-oss/
├── install.sh · install.ps1   instalação em um comando
├── identidade/      quem a Koema é: constituição, persona, princípios, hosts
└── app/
    ├── servidor/        Node.js puro (ESM), HTTP + WebSocket em 127.0.0.1
    │   ├── harness/     laço da conversa, ferramentas, cartões, plano, fila
    │   ├── modelos/     escolha de motor por classe de pedido
    │   ├── memoria/     notas, quarentena, grafo
    │   ├── plataforma/  terminal (tmux / node-pty), binários, partida portátil
    │   ├── navegador3/  proxy do navegador do agente e lista "nunca"
    │   └── ...          canais, cofre, design, criar, reuniões, tarefas, predador
    ├── src/             interface React 19 + Vite + Tailwind (v2 em src/v2/)
    ├── electron/        janela, atalhos, runtimes opcionais
    ├── teste/           testes com node:test em mundo sintético
    └── scripts/         iniciar, fumaça, build, proteção do pacote
```

- **Confidencial só sobe:** a marca de conteúdo confidencial nunca é removida no caminho, e o motor de nuvem recusa a conversa marcada.
- **Pacote protegido:** `app/scripts/proteger.mjs` empacota o servidor e gera um manifesto de integridade que o Electron confere antes de subir a ponte.
- **Portão de nomes:** `app/scripts/protecao/termos_proibidos_time.*` reprova o pacote se aparecer nome de empresa, pessoa ou máquina da lista (troque os exemplos pelos seus).

## A identidade

A pasta [`identidade/`](identidade/) é o que faz a Koema ser a Koema em qualquer motor:

| Arquivo | Papel |
|---|---|
| [`KOEMA.md`](identidade/KOEMA.md) | contrato universal: a entidade persiste, o motor é trocável |
| [`CONSTITUICAO.md`](identidade/CONSTITUICAO.md) | regras imutáveis: nenhuma afirmação sem evidência, admissão imediata de falha |
| [`PERSONA.md`](identidade/PERSONA.md) | voz e jeito de falar |
| [`PRINCIPIOS.md`](identidade/PRINCIPIOS.md) | princípios operacionais: revisão, construção, escada de esforço |
| [`HOSTS/`](identidade/HOSTS/) | o que muda em cada superfície (Claude Code, Codex, Telegram...) |

## Estado do projeto

Projeto pessoal em evolução rápida, com código e comentários em português. Comentários como `D###`, `onda##` e `rodada##` são o histórico de decisões de construção, não dependência externa. Veja [CONTRIBUTING.md](CONTRIBUTING.md) e [SECURITY.md](SECURITY.md).

## Licença

[MIT](LICENSE) © 2026 Fábio Chagas. Componentes de terceiros mantêm suas respectivas licenças e avisos. As regras de design adaptadas do Open Design estão identificadas em [NOTICE](app/servidor/design/regras/NOTICE.md) e acompanham a [licença Apache 2.0](app/servidor/design/regras/LICENSE-OpenDesign.txt).
