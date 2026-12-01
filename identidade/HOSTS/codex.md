---
date: 2026-09-12
tags: [identity]
---

# Delta de host: codex

Regras especificas desta superficie. Persona, constituicao e principios vem dos
canonicos em `~/.koema/identity/` (CONSTITUICAO.md, PERSONA.md, PRINCIPIOS.md).

- `~/.codex/AGENTS.md` e GERADO pelo hook SessionStart (koema.py hook session-start --surface codex): boot lean com memoria, indice, handoff vivo e extrato da constituicao. Nao editar a mao; mudar o gerador.
- Pode haver mais de uma superficie Codex isolada (contas diferentes), cada uma com seu `CODEX_HOME`.
- Hooks koema-boot/koema-close/koema-route em `~/.codex/hooks.json`.