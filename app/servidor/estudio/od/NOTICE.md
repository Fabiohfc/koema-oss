# Aviso de origem

Conteúdo copiado do Open Design, repositório `nexu-io/open-design`, commit `ac476788b` (conforme a especificação Onda 1a), licenciado sob Apache-2.0. A cópia foi feita em 2026-12-07 e modificada pela Koema.

Arquivos copiados: `assets/**` do cenário `plugins/_official/scenarios/od-next-strategy`, `open-design.json`, todos os arquivos de `craft/**` e `LICENSE`.

Também copiados (OD021, em 2026-12-07) os arquivos de semente/layouts/checklist que o Open Design resolve por skill no legado: `design-templates/web-prototype/{assets/template.html,references/layouts.md,references/checklist.md}` e `design-templates/simple-deck/{assets/template.html,references/layouts.md,references/checklist.md}`, gravados sem alteração em `skills/web-prototype/**` e `skills/simple-deck/**`.

Na Onda 1c (2026-12-09), foram portados para `../estudio/legado.mjs` os textos dos prompts slim (`apps/daemon/src/prompts/core-slim.ts`) e classic (`apps/daemon/src/prompts/official-system.ts`, selecionado pelo composer de `system.ts`). Os textos mantêm licença Apache-2.0; a cola de runtime foi adaptada para o Estúdio e está identificada por comentários `porta de ...` no módulo.

Na Onda 4 (2026-12-09), foram copiadas sem alteração as 169 skills de `skills/**` do mesmo commit. Também foram copiadas as 466 descrições `plugins/_official/**/open-design.json`; os corpos de plugins não foram importados. O catálogo lê frontmatter e JSON como dados não confiáveis e a ativação é limitada ao projeto do Estúdio. O repositório-fonte é Apache-2.0; os metadados de cada plugin conservam seu próprio campo `license`, e os arquivos `LICENSE` relevantes permanecem junto aos assets licenciados do OD.

A crítica da Onda 4 porta os contratos e a fórmula de `docs/critique-theater.md` e `apps/daemon/src/critique/{config.ts,parser.ts,parsers/v1.ts,scoreboard.ts,run-registry.ts,orchestrator.ts,persistence.ts,adapter-degraded.ts,conformance-history.ts}`. A persistência local é JSON atômico com permissões privadas; SQLite, telemetria e SSE do daemon não foram copiados.

`od/memoria.mjs` é uma implementação nativa independente, baseada nos contratos de `apps/daemon/src/memory.ts`, `memory-rules.ts`, `memory-extractions.ts`, `memory-llm.ts`, `memory-verify.ts`, `memory-cleanup.ts` e `memory-connectors.ts`. A memória fica no diretório do projeto e aceita extrator/LLM/verificador injetáveis.

A lógica de crítica em `../estudio/critica/critica.mjs` é reescrita em `.mjs` a partir da estrutura de `apps/daemon/src/critique/` (config, parser, placar, registro e orquestrador); não copia persistência SQLite, telemetria ou API SSE do daemon.

A lógica de runtime não é copiada: foi reescrita em módulos `.mjs` próprios.
- 09/12 (Koema, revisão da onda 1c): os literais slim/classic ficam em `od/legado/core-slim.md` e `od/legado/classic.md`, lidos por `estudio/legado.mjs`.
- 10/12 (OD205): `od/skills.mjs` porta `apps/daemon/src/skills.ts`, `design-systems/frontmatter.ts` e `SKILLS_CWD_ALIAS`/`skillCwdAliasSegment` de `cwd-aliases.ts` (Apache-2.0); o fixture de teste em `app/teste/fixtures/od-design-templates/` tem seu próprio NOTICE.

Onda 2 (2026-12-09): copiado `design-systems/**` do mesmo repositório e commit. Inclui os sistemas de fábrica, seus documentos e assets (incluídos apenas os dois PNG existentes na fonte); nenhum arquivo de fonte foi copiado. Conteúdo mantido conforme a licença Apache-2.0.
