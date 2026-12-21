import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { comporSistema } from '../servidor/estudio/estudio.mjs';
import { criarSistemasEstudioOD } from '../servidor/estudio/sistemas-od.mjs';

const FABRICA = fileURLToPath(new URL('../servidor/estudio/od/design-systems/', import.meta.url));

describe('OD071 · blocosSistemaOD', () => {
  test('sistema ativo define direção visual e dispensa outro seletor', () => {
    const prompt = comporSistema({
      politica: true,
      cenarioAuto: true,
      agenteDeFabrica: true,
      kind: 'prototype',
      designSystem: {
        sistema: { id: 'comfyui', title: 'ComfyUI', disponivel: true },
        design: '# ComfyUI\n\n--accent: #ffd500',
      },
    });

    assert.match(prompt, /## Active design system — ComfyUI/);
    assert.match(prompt, /Active design system exception/);
    assert.match(prompt, /the active design system is the visual direction for this project/);
    assert.match(prompt, /Do not ask the user to pick a separate theme color/);
    assert.match(prompt, /Do not emit a direction question-form/);
    assert.doesNotMatch(prompt, /<question-form id="direction"/);
    assert.doesNotMatch(prompt, /Pick a visual direction/);
  });
});

// r48 c22: no caminho vivo o Estúdio recebe `sistemas.pegar(id)`; o cabeçalho tem de usar o título do catálogo
// (server.ts:10779, summary.title) e a seção de uso o USAGE.md do DS. O adaptador lia `system.nome` (inexistente) e o
// cabeçalho caía no id cru (`— airtable`).
describe('OD071 · caminho vivo (sistemas.pegar → blocosSistemaOD)', () => {
  test('cabeçalhos com o título do catálogo e USAGE.md na seção de uso', t => {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'od071-'));
    t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
    const ds = criarSistemasEstudioOD({ fabrica: FABRICA, raiz }).pegar('airtable');
    const prompt = comporSistema({
      politica: true,
      kind: 'prototype',
      designSystem: { sistema: ds, design: ds.design, uso: ds.uso },
    });
    const usage = fs.readFileSync(path.join(FABRICA, 'airtable', 'USAGE.md'), 'utf8').trim();
    assert.equal(ds.nome, 'Airtable');
    assert.match(prompt, /## Active design system — Airtable\n/);
    assert.ok(prompt.includes(`## How to use this design system — Airtable\n\n${usage}`));
  });
});
