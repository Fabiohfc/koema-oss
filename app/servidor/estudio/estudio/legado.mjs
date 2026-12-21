// Literais do OpenDesign 0.25.1 (Apache-2.0), em od/legado/*.md como os demais textos do OD.
// slim: apps/daemon/src/prompts/core-slim.ts:77-438.
// classic: apps/daemon/src/prompts/official-system.ts:16-203; base do composer clássico de apps/daemon/src/prompts/system.ts:899-986.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ler = (nome) => fs.readFileSync(fileURLToPath(new URL(`../od/legado/${nome}`, import.meta.url)), 'utf8');
export const CORE_SLIM_OD = ler('core-slim.md');
export const CLASSIC_OD = ler('classic.md');
