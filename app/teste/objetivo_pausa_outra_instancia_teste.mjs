// Regressão 19/12: a pausa durável chegava de uma instância NOVA do app (dono muda a cada partida) e o CLI recusava (código 3):
// o store ficava "aberto" embora o log da conversa estivesse pausado. A ponte assume antes de pausar.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { criarPonteObjetivo } from '../servidor/objetivos/duravel.mjs';

const CLI = path.join(os.homedir(), '.local/bin/koema-objetivo');
test('pausa vinda de outra instância do app chega ao store', { skip: !fs.existsSync(CLI) && 'koema-objetivo ausente' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obj-inst-')), env = { ...process.env, KOEMA_OBJETIVOS: dir };
  const cli = (...a) => execFileSync(CLI, a, { env, encoding: 'utf8' });
  cli('abrir', 'app-s_teste', 'objetivo', '--host', 'app'); cli('pegar', 'app-s_teste', 'app:velha');
  const ev = [{ seq: 1, type: 'task.marked', origin: 'tela', payload: { objetivo: true, proximo: 'objetivo' } },
    { seq: 2, type: 'objetivo.pausado', origin: 'servidor', payload: { motivo: 'privacidade' } }];
  const ponte = criarPonteObjetivo({ cli: CLI, dono: 'app:nova', env, eventos: () => ev, log: () => {} });
  ponte.ouvir('s_teste', ev[1]); await ponte.pronto();
  const o = JSON.parse(cli('ver', 'app-s_teste'));
  assert.equal(o.status, 'pausado'); assert.equal(o.dono, 'app:nova');
  fs.rmSync(dir, { recursive: true, force: true });
});
