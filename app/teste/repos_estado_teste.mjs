// Onda 18c (P1-5) · Repositórios: "pasta não encontrada" deixa o estado AMARELO e conta; nunca verde com dado falso.
// Rodar: node --test teste/repos_estado_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { repositorios, resumoRepos } from '../servidor/onda1/repos.mjs';

test('uma pasta não encontrada: amarelo, contagem na frase, e o caminho volta para a tela', async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-estado-'));
  const r = await repositorios([{ nome: 'sumiu', caminho: path.join(T, 'nao-existe') }, { nome: 'outra', caminho: path.join(T, 'tambem-nao') }], { exec: async () => '' });
  assert.equal(r.tom, 'ambar'); assert.equal(r.faltando, 2); assert.match(r.frase, /^2 pastas não encontradas/);
  assert.equal(r.repos[0].caminho, path.join(T, 'nao-existe'));
});

test('regra pura: verde só com tudo lido e nada de fora; vazio é neutro; alerta e falta somam na frase', () => {
  assert.deepEqual(resumoRepos([{ existe: true }, { existe: true }], 0), { faltando: 0, tom: 'verde', frase: '2 repositórios lidos, nenhuma mudança recente de fora' });
  assert.equal(resumoRepos([], 0).tom, 'neutro');
  const misto = resumoRepos([{ existe: true }, { existe: false }], 3);
  assert.equal(misto.tom, 'ambar'); assert.match(misto.frase, /1 pasta não encontrada · 3 mudanças recentes/);
  assert.notEqual(resumoRepos([{ existe: false }], 0).tom, 'verde');
});

// Onda 18d (P1-5 resto): git que falha ou estoura o tempo não conta como "lido" nem deixa verde.
test('git que falha ou estoura o tempo: âmbar com o motivo, nunca "lido"', async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-erro-'));
  for (const n of ['quebrado', 'lento', 'bom']) fs.mkdirSync(path.join(T, n, '.git'), { recursive: true });
  const exec = (_c, a, _o, cb) => {
    const pasta = a[2];
    if (pasta.endsWith('quebrado')) { const e = new Error('x'); e.code = 128; e.stderr = 'fatal: not a git repository\n'; return cb(e); }
    if (pasta.endsWith('lento') && a.includes('log')) { const e = new Error('t'); e.killed = true; e.signal = 'SIGTERM'; return cb(e); }
    if (a.includes('rev-list')) { const e = new Error('sem upstream'); e.code = 128; return cb(e); } // sem @{u}: normal, não é falha
    cb(null, a.includes('rev-parse') ? 'main\n' : '');
  };
  const r = await repositorios(['quebrado', 'lento', 'bom'].map((nome) => ({ nome, caminho: path.join(T, nome) })), { exec });
  const [q, l, b] = r.repos;
  assert.match(q.erro, /falhou.*not a git repository/); assert.match(l.erro, /passou de 6 s em "log"/); assert.equal(b.erro, undefined);
  assert.equal(r.tom, 'ambar'); assert.equal(r.com_erro, 2);
  assert.match(r.frase, /2 repositórios não puderam ser lidos/); assert.doesNotMatch(r.frase, /lidos,/);
  assert.equal(resumoRepos([{ existe: true, erro: 'x' }]).tom, 'ambar');
  assert.equal(resumoRepos([{ existe: true, erro: 'x' }]).frase, '1 repositório não pôde ser lido');
});
