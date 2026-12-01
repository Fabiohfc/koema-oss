import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarModelos } from '../servidor/modelos/loja.mjs';

test('instalação nova pode ler o catálogo sem política pessoal, mas não inventa roteamento', async contexto => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-modelos-virgem-'));
  contexto.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const politica = path.join(dir, 'politica.json');
  const modelos = criarModelos({ dir, politica, filas: () => [], buscar: async () => new Response('{}', { status: 404 }) });
  const catalogo = await modelos.telaCatalogo();
  assert.equal(catalogo.padrao, null);
  assert.ok(catalogo.modelos.some(modelo => modelo.id === 'inkling-26b'));
  assert.ok(catalogo.avisos.some(aviso => aviso.includes('guia')));
  assert.equal(fs.existsSync(politica), false);
  assert.throws(() => modelos.politica(), /política de modelos/);
  fs.writeFileSync(politica, '{"corrompida":true}');
  await assert.rejects(() => modelos.telaCatalogo(), /política de modelos/);
});
