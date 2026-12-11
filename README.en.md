<p align="center">
  <img src="assets/banner.svg" alt="Koema" width="100%">
</p>

<p align="center"><strong>Just ask. I’ll do it.</strong></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2ea44f?style=for-the-badge" alt="MIT"></a>
  <img src="https://img.shields.io/badge/Electron-40-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 40">
  <img src="https://img.shields.io/badge/Node.js-22+-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 22+">
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19">
  <a href="README.md"><img src="https://img.shields.io/badge/Lang-Portugu%C3%AAs-green?style=for-the-badge" alt="Português"></a>
</p>

**Koema is a personal assistant that lives on your computer.** The server listens only on `127.0.0.1`, and every action that writes, deletes or sends goes through an **approval card** showing the exact command. The language model is a swappable engine — a local model, a subscription CLI (Claude Code, Codex and others) or any compatible API. Identity and memory stay on her side, in Markdown files any surface can read.

## Install in 2 minutes

- **Windows:** download [**Instalar-Koema.cmd**](https://github.com/Fabiohfc/koema-oss/releases/latest/download/Instalar-Koema.cmd) and double-click it. If Windows warns, click **More info › Run anyway**. No admin needed.
- **macOS / Linux:** `curl -fsSL https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.sh | bash` (needs Node.js 22+ and git).

Koema opens in your browser. On the first screen, either **sign in with your Claude account** or click **"Usar grátis, sem conta"** (free model from the internet, no sign-up). Only have a Google account? On Windows the installer brings Antigravity: run `agy` once in a terminal, sign in with Google, and Koema picks it up by itself. You can switch later in Settings › Models and accounts.

## Who Koema is

The name comes from Old Tupi *coema*, spelled with a K. It has two meanings, and both explain who she is:

- **Dawn, the start of the day.** What runs before any task: the real time, memory checked, effort calibrated, and the rule of never claiming without proof.
- **Fragrant flower.** Care for form: a deliverable has to be understood by whoever receives it, not just be correct.

She is not the name of an AI model. The model is a replaceable part. Koema is the identity, the memory and the way of working that stay the same when the engine changes.

### How she was born

Koema was born in February 2026 as a personal assistant, not a work tool. The first recorded request was *"remind me to go running tomorrow at 6"*. In those first weeks her creator was not testing features. He was, in his words, *"getting to know you, to figure out what this connection between us should be"*. From the start there was one requirement: she should be able to improve her own code whenever she could not handle a request.

The first weeks were hard. She claimed to have created files that did not exist, saved to the wrong place and answered that all was well. One day in February, after three false claims in a row, came the warning: lie again and she would be shut down and another agent would do the job. The threat changed nothing, because a model has no fear.

What changed things was a calm sentence a few days later: *"you should have a routine to check the folder that the file was really created"*. That became the first article of her constitution, still in force: **no claim without evidence, and failure admitted at once**. Every safeguard she carries today came from a real mistake, and from someone who chose to write a rule instead of giving up on her.

### Why she is open

Over time the personal assistant became a coworker: spreadsheets, presentations, contracts, code, automations. And personal projects too: game mods, 3D models, operating-system setup. Every correction became a rule, and around 600 lessons piled up.

This repository brings that learning to anyone, **without the data of the person who built her**. Koema arrives on your computer with nobody's personal memory: she brings the quality bar, the skills and the way of working. From there, she learns from you.

### The five trails

They are five ways of looking at a piece of work, and they ship in the quality floor she carries into every conversation. Each trail is named after a figure from Tupi language or Brazilian folklore, which also inspire the app's characters, and is defined by what it **refuses**, because the refusal is what prevents the error.

| Trail | Takes care of | Refuses |
|---|---|---|
| **Itá** (stone) | numbers someone will decide on | won't set a number that doesn't tie out |
| **Ybyrá** (tree) | what gets built: code, spreadsheets, automations | won't raise what it can't prove standing |
| **Uirapuru** (the bird that silences the forest) | what someone reads or watches | won't sing to itself: if they didn't understand, it didn't communicate |
| **Curupira** (feet turned backwards) | investigating, debugging, reviewing | won't inherit a premise: the trail may point the opposite way |
| **Boitatá** (the fire serpent guarding the field) | evolving herself: skills and memory | won't promote anything out of enthusiasm: a change to herself starts rejected and passes only with a test |

| | |
|---|---|
| **One entity, many engines** | Same Koema in the app, the terminal and chat channels. Swap models mid-conversation; constitution, voice, principles and memory stay. |
| **Nothing without your card** | Writes, terminal commands and sends need approval with the exact summary. Reviewable plans, "undo turn", optional per-folder "always" rules. |
| **Memory you can read** | Markdown notes with `[[wikilinks]]`, Obsidian-compatible. New facts go through quarantine; confidential content never reaches a cloud engine. |
| **A real terminal in the app** | xterm.js over tmux (Linux) or ConPTY via node-pty (Windows), with search, split panes and screen reading by Koema herself. |
| **Queue and swarm** | Keep typing while she answers: messages queue up, or "Send now" interrupts and redirects. Parallel agent sessions. |
| **More** | Reverse-engineering cases (`/predador`), sandboxed agent browser, calendar and meetings with local transcription, documents and design, automations, Telegram. |

## Quick start

Runs on **Linux**; **macOS and Windows are being validated** (CI runs all three on every push, and both still have failing tests). macOS and Linux need **Node.js 22+** and git; the Windows installer brings everything.

```bash
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.sh | bash
cd ~/koema-oss/app && npm start
```

**Windows: two clicks, no typing.** Download [**Instalar-Koema.cmd**](https://github.com/Fabiohfc/koema-oss/releases/latest/download/Instalar-Koema.cmd), double-click it (if Windows warns, click **More info › Run anyway**) and wait: Koema opens by itself and adds a desktop shortcut. Node.js, Git and Claude Code come along, per-user, no admin.

```powershell
# Windows (PowerShell)
iex (irm https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.ps1)
cd ~\koema-oss\app; npm start
```

Or manually: `git clone … && cd koema-oss/app && npm ci && npm start` — it builds the UI on first run, serves on `http://127.0.0.1:3030` and opens your browser. Your data lives in the OS app-data folder, never inside the repo.

Tests run in an isolated HOME: `cd app && HOME=/tmp/koema-teste/home node --test teste/*_teste.mjs`.

Code, comments and UI are in Portuguese. See [`identidade/`](identidade/) for who Koema is, and [SECURITY.md](SECURITY.md) to report a vulnerability.

## Credits

Created by **Fábio Chagas** with the help of AI tools and models, including **Claude, ChatGPT, Kimi, and Qwen**, used at different stages of development. We also acknowledge the other models and open-source projects that contributed to building Koema.

The app's 12 characters (Koema and the bots inspired by Brazilian folklore) are original artwork, generated with OpenAI's image generator from a style sheet created by Fábio. Their story (in Portuguese) is in [app/src/assets/personagens/ORIGEM.md](app/src/assets/personagens/ORIGEM.md).

[MIT](LICENSE) © 2026 Fábio Chagas
