// D994c: a listagem do predador diz quais argumentos são obrigatórios e o tipo de cada um (o Drael chutava `path` no inspect_artifact).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const fonte = fs.readFileSync(new URL('../servidor/predador/ferramentas.mjs', import.meta.url), 'utf8');

test('predador_ferramentas devolve obrigatorios e tipos tirados do schema de entrada', () => {
  assert.match(fonte, /obrigatorios: t\.entrada\?\.required \?\? \[\]/);
  assert.match(fonte, /tipos: Object\.fromEntries\(Object\.entries\(t\.entrada\?\.properties \?\? \{\}\)/);
});
