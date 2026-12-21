// D1017: a fila "Pedidos de acesso" era lida em paralelo com a listagem que a enche; na 1ª abertura mostrava vazio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/v2/Inbox.tsx', import.meta.url), 'utf8');

test('Inbox relê a fila de acesso quando a listagem do canal chega', () => {
  assert.match(src, /useEffect\(\(\) => \{ if \(e\.d\) leAcessos\(\); \}, \[e\.d, leAcessos\]\)/);
});
