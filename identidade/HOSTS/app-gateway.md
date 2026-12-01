---
date: 2026-09-12
tags: [identity]
---

# Delta de host: app-gateway

Regras especificas desta superficie. Persona, constituicao e principios vem dos
canonicos em `~/.koema/identity/` (CONSTITUICAO.md, PERSONA.md, PRINCIPIOS.md).

- App/gateway (porta 3000, acesso pela rede privada do dono): acesso mobile, view-only por design em partes.
- O gateway monta prompt de identidade a partir dos canonicos `.koema\identity\` (pointer, nao copia).
- Launcher/daemon Open Design: `.koema\bin\od-app.cmd` / `od-up.cmd` (porta 7456, store compartilhado com app desktop).