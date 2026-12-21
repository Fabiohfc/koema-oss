import test from 'node:test';
import assert from 'node:assert/strict';
import { comporSistema, elegivelOdNext } from '../servidor/estudio/estudio.mjs';

test('OD003: slim e classic portam âncoras OD e não são OD Next nem entre si', () => {
  const slim = comporSistema({ legado: 'slim' });
  const classic = comporSistema({ legado: 'classic' });
  const next = comporSistema({ politica: true, cenarioAuto: true, agenteDeFabrica: true });
  assert.ok(slim.includes('# OpenDesign Charter'));
  assert.ok(slim.includes('senior digital product designer'));
  assert.ok(classic.includes('You are an expert designer working with the user as a manager'));
  assert.ok(classic.includes('Do not divulge technical details of your environment'));
  assert.notEqual(slim, classic);
  assert.ok(!slim.includes('OD Next Core Strategy'));
  assert.ok(!classic.includes('OD Next Core Strategy'));
  assert.ok(next.includes('OD Next Core Strategy'));
});

test('OD002: tabela-verdade dos três critérios e overrides do projeto/legado', () => {
  const t = [
    [true, 'automatic', 'factory', undefined, undefined, true],
    [true, true, true, undefined, undefined, true],
    [false, true, true, undefined, undefined, false],
    [true, false, true, undefined, undefined, false],
    [true, true, false, undefined, undefined, false],
    ['enabled', 'automatic', 'factory', undefined, undefined, true],
    [true, true, true, false, undefined, false],
    [false, false, false, true, undefined, true],
    [true, true, true, true, 'classic', false],
  ];
  for (const [politica, cenarioAuto, agenteDeFabrica, overrideProjeto, legado, esperado] of t) {
    assert.equal(elegivelOdNext({ politica, cenarioAuto, agenteDeFabrica, overrideProjeto, legado }), esperado);
  }
});
