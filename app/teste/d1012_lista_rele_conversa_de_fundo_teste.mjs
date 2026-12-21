// D1012: conversa nova que muda em segundo plano entra na lista da lateral (senão o aviso "N mudaram" não conta ela).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/layout/Sidebar.tsx', import.meta.url), 'utf8');

test('lateral relê a lista quando a caixa tem não lida fora dela, uma vez por conjunto de ids (sem laço)', () => {
  assert.match(src, /import \{[^}]*carregaSessoes[^}]*\} from '..\/..\/v2\/conversas'/);
  assert.match(src, /const faltam = \[\.\.\.naoLidas\]\.filter\(\(s\) => !lista\.some\(\(x\) => x\.id === s\)\)\.sort\(\)\.join\(','\)/);
  assert.match(src, /useEffect\(\(\) => \{ if \(faltam\) void carregaSessoes\(\); \}, \[faltam\]\)/);
});
