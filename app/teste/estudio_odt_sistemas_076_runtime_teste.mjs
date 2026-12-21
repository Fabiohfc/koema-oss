import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarAssinaturas } from '../servidor/assinaturas/assinaturas.mjs';
import { Recusa } from '../servidor/onda2/comum.mjs';
import { FAMILIAS } from '../servidor/assinaturas/tabela.mjs';

// Base fora de os.tmpdir(): com HOME=/tmp (sandbox), a guarda de assinaturas
// rejeita base dentro da home. Usa /var/tmp quando disponível; fallback no próprio tmpdir.
const BASE_ROOT = fs.existsSync('/var/tmp') ? '/var/tmp' : os.tmpdir();
const TMP = fs.mkdtempSync(path.join(BASE_ROOT, 'od076-runtime-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('OD076 · launcher de assinatura bloqueia argv que expande além do limite cmd.exe', async () => {
  const familia = {
    ...FAMILIAS.gemini,
    maxPromptArgBytes: 30_000,
  };
  const bin = 'C:\\Users\\Tester\\AppData\\Roaming\\npm\\gemini.cmd';
  const assinaturas = criarAssinaturas({
    lancadores: [{ id: 'gemini', nome: 'Gemini de ensaio', bin }],
    familias: { ...FAMILIAS, gemini: familia },
    base: path.join(TMP, 'base'),
    instalado: () => true,
    plataforma: 'win32',
  });

  await assert.rejects(
    assinaturas.conversar({
      assinatura: 'gemini',
      mensagens: [{ role: 'user', content: '"'.repeat(29_900) }],
    }),
    (error) => {
      assert.ok(error instanceof Recusa);
      assert.equal(error.status, 413);
      assert.equal(error.extra.code, 'AGENT_PROMPT_TOO_LARGE');
      assert.ok(error.extra.commandLineLength > error.extra.limit);
      assert.match(error.message, /cmd\.exe quote-doubling/);
      return true;
    },
  );
});
