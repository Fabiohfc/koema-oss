---
date: 2026-09-12
tags: [identity]
---

# Delta de host: bot-python

Regras especificas desta superficie. Persona, constituicao e principios vem dos
canonicos em `~/.koema/identity/` (CONSTITUICAO.md, PERSONA.md, PRINCIPIOS.md).

- `~/.koema/koema_drael.py` (REPL/one-shot no servidor drael, sem corpo local): o bloco IDENTIDADE lê os canonicos de `.koema\identity\` em runtime, com fallback ao texto embutido se faltar arquivo.