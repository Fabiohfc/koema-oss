// D1025 · produção 05/12: pastas permitidas de fábrica = ~/Koema-area + ~/work; `~/work` com milhões de pastas estourava o teto de pastas
// visitadas a cada comando e NENHUM comando rodava na caixa (o harness mostrava só "a escrita falhou"). Agora só a pasta permitida que contém
// a pasta atual entra na caixa; a grande fica fora e o comando roda. Rodar: node --test teste/d1025_caixa_so_monta_pasta_atual_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { conferirCaixa, planoDaCaixa, rodarNaCaixa, LIMITES_AREIA } from '../servidor/areia/areia.mjs';

const BASE = fs.realpathSync(fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'd1025-')));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const pronto = conferirCaixa(), pula = pronto.ok ? false : `caixa de areia indisponível: ${pronto.motivo}`;
const casa = path.join(BASE, 'casa'), area = path.join(BASE, 'area'), grande = path.join(BASE, 'grande');
fs.mkdirSync(casa); fs.mkdirSync(area); fs.writeFileSync(path.join(area, 'oi.txt'), 'oi\n');
// mais pastas que o teto, em um nível (o levantamento conta cada uma)
for (let i = 0; i <= LIMITES_AREIA.pastas; i++) fs.mkdirSync(path.join(grande, `d${i}`), { recursive: true });
fs.writeFileSync(path.join(grande, 'segredo_da_grande.txt'), 'nao deve ser visto\n');

test('pasta grande que NÃO contém a pasta atual fica fora da caixa e não trava o comando', { skip: pula }, async () => {
  const plano = planoDaCaixa({ pastas: [area, grande], cwd: area, home: casa });
  assert.deepEqual(plano.pastas, [area]);
  const r = await rodarNaCaixa(`cat oi.txt; cat ${grande}/segredo_da_grande.txt || echo FORA`, { pastas: [area, grande], cwd: area, home: casa });
  assert.equal(r.erro, undefined); assert.match(r.saida, /^oi\n/); assert.match(r.saida, /FORA/); assert.doesNotMatch(r.saida, /nao deve ser visto/);
});

test('com a pasta atual DENTRO da grande, o teto vira recusa com motivo (não "a escrita falhou")', { skip: process.platform !== 'linux' && 'caixa de areia (bwrap) só existe no Linux' }, () => {
  assert.throws(() => planoDaCaixa({ pastas: [area, grande], cwd: grande, home: casa }), (e) => e.status === 413 || /grande demais para conferir/.test(e.message));
});
