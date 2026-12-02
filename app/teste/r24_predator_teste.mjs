import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as area from '../servidor/plataforma/area_trabalho.mjs';
import { pastasSincronizadas } from '../servidor/harness/ferramentas.mjs';
import { FAMILIAS } from '../servidor/assinaturas/tabela.mjs';
import { criarAssinaturas, gravadorLogin } from '../servidor/assinaturas/assinaturas.mjs';

test('abertura portátil cria área sem consultar Claude, mas abertura só leitura não cria', t => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'r24-abertura-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const casa = path.join(base, 'perfil');
  fs.mkdirSync(casa);
  const opc = { casa, env: {}, sincronizadas: { pastas: [], falhas: [] } };
  assert.equal(area.areaNaAbertura({ ...opc, soLeitura: true }).pronta, false);
  assert.equal(fs.existsSync(path.join(casa, 'Koema-area')), false);
  const falha = area.areaNaAbertura({ ...opc, io: { ...fs, mkdirSync() { throw Object.assign(new Error(), { code: 'EACCES' }); } } });
  assert.equal(falha.pronta, false);
  assert.equal(falha.preparar, false, 'falha de criação não anuncia escrita disponível');
  assert.equal(area.areaNaAbertura(opc).pronta, true);
  assert.equal(fs.statSync(path.join(casa, 'Koema-area')).isDirectory(), true);
  const ponte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(ponte, /const AREA_INICIAL = PARTIDA.portatil \? areaNaAbertura\(OPC_AREA\)/);
});

test('janela 1280x820 em x=320 cabe em 1024x768, inclusive monitor deslocado', async () => {
  const { encaixarJanela } = await import('../electron/janela.ts');
  const saved = { x: 320, y: 80, width: 1280, height: 820 };
  assert.deepEqual(encaixarJanela(saved, { x: 0, y: 0, width: 1024, height: 768 }, { width: 900, height: 700 }),
    { x: 0, y: 0, width: 1024, height: 768, minWidth: 900, minHeight: 700 });
  const r = encaixarJanela(saved, { x: -800, y: 20, width: 800, height: 600 }, { width: 900, height: 700 });
  assert.deepEqual(r, { x: -800, y: 20, width: 800, height: 600, minWidth: 800, minHeight: 600 });
  const principal = fs.readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8');
  assert.match(principal, /\.\.\.encaixarJanela\(guardado, area, /);
});

test('diagnóstico de pasta sincronizada só nomeia a marca no modo dono', () => {
  const home = 'C:\\Perfil', local = 'C:\\Perfil\\AppData';
  const config = path.win32.join(local, 'Syncthing/config.xml');
  const io = { lstatSync(p) { if (p !== config) throw Object.assign(new Error(), { code: 'ENOENT' }); },
    readFileSync: () => '<folder path="C:\\Pasta"/>', realpathSync: p => p };
  const opc = { home, plataforma: 'win32', env: { APPDATA: local }, io };
  assert.doesNotMatch(JSON.stringify(pastasSincronizadas(opc)), /syncthing/i);
  assert.match(JSON.stringify(pastasSincronizadas({ ...opc, modoDono: true })), /Syncthing/);
  const comFalha = { ...opc, io: { ...io, lstatSync() { throw Object.assign(new Error(), { code: 'EACCES' }); } } };
  assert.doesNotMatch(JSON.stringify(pastasSincronizadas(comFalha)), /syncthing/i);
});

test('Claude lê primeiro objeto JSON válido no stdout com BOM e aviso', () => {
  assert.equal(FAMILIAS.claude.estado.le('\uFEFFaviso {inválido}\n{\n"loggedIn":true,"nested":{"x":"}"}\n}\naviso'), true);
  assert.equal(FAMILIAS.claude.estado.le('aviso\n{"loggedIn":false}'), false);
  assert.equal(FAMILIAS.claude.estado.le('aviso\n{"status":"?"}\n{"loggedIn":true}'), null);
});

test('Claude win32 registra falha real, prazo, ambiente e stderr com privacidade', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r24-auth-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = 'C:\\npm\\claude.exe';
  const arquivo = path.join(dir, 'Koema', 'logs', 'assinaturas.log');
  const motor = criarAssinaturas({
    lancadores: [{ id: 'claude', nome: 'Claude Code', bin }], instalado: () => true,
    base: path.join(dir, 'cwd'), ambiente: { Path: 'C:\\npm' }, plataforma: 'win32',
    diagnosticoLogin: gravadorLogin(arquivo),
    executarEstado(cmd, args, op, cb) {
      assert.equal(cmd, bin);
      assert.deepEqual(args, ['auth', 'status']);
      assert.equal(op.env.PATH, 'C:\\npm');
      assert.equal(op.env.APPDATA, undefined);
      assert.equal(op.timeout, 8000);
      cb(Object.assign(new Error('timeout'), { code: 7, killed: true }), '',
        'timeout\nemail=pessoa@exemplo.test\norganization: Empresa Teste\nquarta linha');
    },
  });
  assert.equal((await motor.testar({ id: 'claude' })).teste.ok, false);
  const linha = fs.readFileSync(arquivo, 'utf8').trim();
  assert.doesNotThrow(() => JSON.parse(linha));
  assert.match(linha, /claude\.exe.*auth.*status/);
  assert.match(linha, /"codigo":7/);
  assert.match(linha, /timeout/i);
  assert.doesNotMatch(linha, /pessoa@|Empresa Teste|quarta linha/);
});

test('Claude win32: rejeição do cwd dentro do perfil é distinguida da falha do executável', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'r24-auth-cwd-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  let diagnostico;
  const motor = criarAssinaturas({
    lancadores: [{ id: 'claude', nome: 'Claude Code', bin: 'C:\\npm\\claude.exe' }],
    instalado: () => true, home, base: path.join(home, 'assinaturas'), plataforma: 'win32',
    ambiente: { APPDATA: 'C:\\Perfil\\AppData' }, diagnosticoLogin: d => { diagnostico = d; },
    executarEstado() { assert.fail('não deve chegar a executar'); },
  });
  assert.equal((await motor.testar({ id: 'claude' })).teste.ok, false);
  assert.equal(diagnostico.etapa, 'cwd');
  assert.equal(diagnostico.pathPresente, false);
  assert.equal(diagnostico.appDataPresente, true);
});
