import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pastasSincronizadas } from '../servidor/harness/ferramentas.mjs';
const fonte = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
test('Windows injetado: ausência de /proc não recusa raiz existente', () => {
 const s = pastasSincronizadas({ plataforma: 'win32', home: 'C:\\Users\\PessoaFicticia', env: {}, montes: '/coletor-ficticio-ausente', io: { lstatSync: () => { throw Object.assign(Error(), { code: 'ENOENT' }); } } });
 assert.deepEqual(s.falhas, []);
});
test('Linux: coletor ausente continua negando', () => assert.ok(pastasSincronizadas({ plataforma:'linux', home:'/fixture', montes:'/coletor-ficticio-ausente' }).falhas.length));
test('Conversa oferece preparo e seletor antes da primeira mensagem', () => {
 const s = fonte('src/v2/Conversa.tsx');
 assert.match(s, /Preparar pasta de trabalho/);
 assert.doesNotMatch(s, /\{[^\n]*h &&[^\n]*<Modo/);
});
test('partida portátil não cria raiz silenciosamente', () => assert.doesNotMatch(fonte('servidor/koema-ui.mjs'), /if \(PARTIDA.portatil && !SO_LEITURA\) tenta\(\(\) => fs.mkdirSync\(RAIZ_DA_KOEMA/));
