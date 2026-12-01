import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { lancadoresDoEnxame } from '../servidor/assinaturas/enxame_lancadores.mjs';

test('Gemini: pré-requisito ausente exclui lane até do catálogo interno', t => {
  const home=mkdtempSync(path.join(os.tmpdir(),'enx-gem-ausente-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const contas=lancadoresDoEnxame({ home, ambiente:{PATH:'/usr/bin:/bin'}, plataforma:'linux' });
  assert.deepEqual(contas.filter(x=>x.familia==='gemini'),[]);
});
