// D994 (1): com fonte de fora em "só texto", o seletor de permissão avisa que o bypass não vale ali.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const fonte = fs.readFileSync(new URL('../src/v2/Conversa.tsx', import.meta.url), 'utf8');
const modo = fonte.slice(fonte.indexOf('function Modo('), fonte.indexOf('\nfunction ', fonte.indexOf('function Modo(') + 1));

test('Modo lê a fonte da conversa e só avisa quando é de fora sem ferramentas', () => {
  assert.match(modo, /useFonte\(/);
  assert.match(modo, /soTextoFora = !!fonteModo && !fonteModo\.local && !fonteModo\.ferramentas/);
});

test('o aviso fica no diálogo de permissão, logo depois das opções, com o texto aprovado', () => {
  const aviso = modo.indexOf('data-bypass-nao-vale');
  assert.ok(aviso > modo.indexOf('data-modo-bypass'), 'aviso depois da opção de bypass');
  assert.ok(aviso < modo.indexOf('data-caixa-explica'), 'aviso antes da explicação da caixa de areia');
  assert.match(modo, /\{soTextoFora && <p data-bypass-nao-vale[^>]*>Não vale nesta fonte: ligue as ferramentas no seletor de modelo\.<\/p>\}/);
});
