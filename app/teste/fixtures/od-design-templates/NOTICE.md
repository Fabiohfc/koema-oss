# Aviso de origem

Fixture do teste OD205 (`app/teste/estudio_odt_skills_teste.mjs`). Arquivos copiados sem alteração de
`design-templates/` do Open Design (`nexu-io/open-design`, commit `ac476788b`, Apache-2.0) em 2026-12-10:

- `live-artifact/SKILL.md`, `live-artifact/references/*`
- `html-ppt/SKILL.md`, `html-ppt/LICENSE`, `html-ppt/scripts/render.sh`
- `dcf-valuation/SKILL.md`, `dcf-valuation/references/sector-wacc.md`
- `x-research/SKILL.md`
- `last30days/SKILL.md`, `last30days/LICENSE` (MIT), `last30days/references/save-html-brief.md`

Recorte: só os arquivos que `skills.test.ts` lê (corpo do SKILL.md, presença de arquivos laterais e
`render.sh`). Os demais assets dessas pastas não são usados pelo Estúdio.
