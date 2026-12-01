<p align="center">
  <img src="assets/banner.svg" alt="Koema" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2ea44f?style=for-the-badge" alt="MIT"></a>
  <img src="https://img.shields.io/badge/Electron-40-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 40">
  <img src="https://img.shields.io/badge/Node.js-22+-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 22+">
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19">
  <a href="README.md"><img src="https://img.shields.io/badge/Lang-Portugu%C3%AAs-green?style=for-the-badge" alt="Português"></a>
</p>

**Koema is a personal assistant that lives on your computer.** The server listens only on `127.0.0.1`, and every action that writes, deletes or sends goes through an **approval card** showing the exact command. The language model is a swappable engine — a local model, a subscription CLI (Claude Code, Codex and others) or any compatible API. Identity and memory stay on her side, in Markdown files any surface can read.

> The name comes from Tupi *coema*, **dawn**, spelled with a K.

| | |
|---|---|
| **One entity, many engines** | Same Koema in the app, the terminal and chat channels. Swap models mid-conversation; constitution, voice, principles and memory stay. |
| **Nothing without your card** | Writes, terminal commands and sends need approval with the exact summary. Reviewable plans, "undo turn", optional per-folder "always" rules. |
| **Memory you can read** | Markdown notes with `[[wikilinks]]`, Obsidian-compatible. New facts go through quarantine; confidential content never reaches a cloud engine. |
| **A real terminal in the app** | xterm.js over tmux (Linux) or ConPTY via node-pty (Windows), with search, split panes and screen reading by Koema herself. |
| **Queue and swarm** | Keep typing while she answers: messages queue up, or "Send now" interrupts and redirects. Parallel agent sessions. |
| **More** | Reverse-engineering cases (`/predador`), sandboxed agent browser, calendar and meetings with local transcription, documents and design, automations, Telegram. |

## Quick start

Runs on **macOS, Linux and Windows** (CI checks all three on every push). Needs **Node.js 22+** and git.

```bash
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.sh | bash
cd ~/koema-oss/app && npm start
```

```powershell
# Windows (PowerShell)
iex (irm https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.ps1)
cd ~\koema-oss\app; npm start
```

Or manually: `git clone … && cd koema-oss/app && npm ci && npm start` — it builds the UI on first run, serves on `http://127.0.0.1:3030` and opens your browser. Your data lives in the OS app-data folder, never inside the repo.

Tests run in an isolated HOME: `cd app && HOME=/tmp/koema-teste/home node --test teste/*_teste.mjs`.

Code, comments and UI are in Portuguese. See [`identidade/`](identidade/) for who Koema is, and [SECURITY.md](SECURITY.md) to report a vulnerability.

[MIT](LICENSE) © 2026 Fábio Chagas
