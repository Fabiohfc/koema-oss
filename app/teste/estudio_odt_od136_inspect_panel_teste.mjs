import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { carregarTs } from './_carregar_ts.mjs';

const componente = fs.readFileSync(
  new URL('../src/v2/criar/EstudioArtefato.tsx', import.meta.url),
  'utf8',
);
const estilos = fs.readFileSync(
  new URL('../src/v2/criar/estudio.css', import.meta.url),
  'utf8',
);
const ponte = await carregarTs(
  new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
);

test('OD136 · comentário não expõe o inspect-panel', () => {
  assert.match(componente, /data-testid=\{commenting \? undefined : 'inspect-panel'\}/);
  assert.match(componente, /target && !commenting/);
});

test('OD136 · inspect-panel mostra controles do elemento selecionado', () => {
  assert.match(componente, /data-testid=\{commenting \? undefined : 'inspect-panel'\}/);
  assert.match(componente, /Cor do texto/);
  assert.match(componente, /Cor de fundo/);
  assert.match(componente, /Fonte/);
  assert.match(componente, /Tamanho da fonte \(8–160 px\)/);
  assert.match(componente, /Margem \(0–120 px\)/);
  assert.match(componente, /Espaçamento interno \(0–120 px\)/);
  assert.match(componente, /type="range"[\s\S]*?max="120"/);
  assert.match(componente, /send\('od-edit-preview-style'/);
  assert.match(componente, /send\('od-edit-preview-style'/);
});

test('OD136 · inspect-panel cabe em layouts estreitos', () => {
  const regra = estilos.match(/\.est-inspect-panel\s*\{[^}]+\}/)?.[0] ?? '';

  assert.match(regra, /width:\s*100%/);
  assert.match(regra, /min-width:\s*0/);
  assert.match(estilos, /@media \(max-width:\s*720px\)[\s\S]*?grid-template-columns:\s*1fr/);
});

test('OD136 · salva estilos selecionados no HTML sem aceitar CSS injetado', () => {
  const html = '<html><head></head><body><main data-od-id="hero">Hero</main></body></html>';
  const result = ponte.applyInspectOverridesToSource(html, {
    hero: {
      color: '#ff0000',
      margin: '12px',
      fontFamily: 'x</style><script>alert(1)</script>',
      position: 'fixed',
    },
  });

  assert.match(result, /data-koema-inspect-overrides/);
  assert.match(result, /color: #ff0000 !important/);
  assert.match(result, /margin: 12px !important/);
  assert.doesNotMatch(result, /<script/i);
  assert.doesNotMatch(result, /position: fixed/);
  assert.deepEqual(ponte.parseInspectOverridesFromSource(result), {
    hero: {
      color: '#ff0000',
      margin: '12px',
      fontFamily: 'x</style><script>alert(1)</script>',
    },
  });
  assert.equal(
    (ponte.applyInspectOverridesToSource(result, { hero: { color: 'blue' } })
      .match(/data-koema-inspect-overrides/g) || []).length,
    1,
  );
});

test('OD136 · remove overrides ao redefinir estilos', () => {
  const html = '<html><head></head><body>Hero</body></html>';
  const withStyle = ponte.applyInspectOverridesToSource(html, {
    hero: { color: 'red' },
  });

  assert.equal(ponte.applyInspectOverridesToSource(withStyle, {}), html);
});
