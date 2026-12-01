---
date: 2026-09-12
tags: [identity]
---

# Delta de host: opencode (motor drael-v1)

Regras especificas desta superficie. Persona, constituicao e principios vem dos
canonicos em `~/.koema/identity/` (carregados via instructions).

- Esta superficie TEM acesso a disco, MCPs koema-kernel/koema-matrix/koema-memory,
  hub de memoria e arsenal de skills. Diferente do REPL one-shot de `koema_drael.py`,
  que roda no servidor do drael sem corpo local.
- Escopo de acesso: barreira de dados da empresa definida em
  `~/.config/opencode/koema-scope.md` (parar e confirmar antes de tocar).
- Writes de memoria duravel so via `koema_propose` (quarentena); permissoes `ask`
  ja configuradas no opencode.json.
- Chaves de motor em `~/.koema/secrets/` (nunca em plaintext no config).