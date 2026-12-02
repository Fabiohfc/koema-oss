import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { abrirLog } from '../servidor/harness/log.mjs';
import { criarRegras } from '../servidor/harness/regras.mjs';
import { sobe } from './_servidor_vivo.mjs';
import { fabricaFalso } from './_programa_falso.mjs';

const id = n => 's_' + n.toString(16).padStart(16, '0');
const origem = { id: 'janela-fixture', tipo: 'janela do app' };
const linha = (s, seq, type, payload, turn = null, origin = 'servidor') => ({ session_id: s, seq, ts: 1_700_000_000_000 + seq, type, turn, origin, parent_id: null, payload });
const escolha = (s, seq, o) => linha(s, seq, 'ui.escolha_assinatura', { id: null }, null, o);
const final = (s, o = origem) => [linha(s, 1, 'session.meta', { mode: 'leitura' }), linha(s, 2, 'turn.start', {}, 1),
  linha(s, 3, 'message.user', { text: 'Pergunta sintética' }, 1), escolha(s, 4, o), linha(s, 5, 'turn.end', { reason: 'completed' }, 1)];
const jsonl = rows => rows.map(x => JSON.stringify(x) + '\n').join('');
const novo = t => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'agenda-r4b-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const dir = path.join(raiz, 'harness'), pasta = path.join(dir, 'sessoes'), area = path.join(raiz, 'area');
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  fs.mkdirSync(area, { mode: 0o700 });
  function grava(s, bytes) {
    const arq = path.join(pasta, s + '.jsonl');
    fs.writeFileSync(arq, bytes, { mode: 0o600 });
    return arq;
  }
  return { raiz, dir, area, grava };
};

test('R4B A01 · 80/80 com origem texto e histórica; regra existente, sessão terminal e GETs sem append', async t => {
  for (const o of ['tela', origem]) {
    const { dir, raiz, area, grava } = novo(t), files = [];
    const alvo = id(80), outros = id(1);
    for (let i = 1; i <= 80; i++) {
      files.push(grava(id(i), jsonl(final(id(i), i === 80 ? o : 'tela'))));
    }
    const regras = path.join(dir, 'regras.jsonl'), dados = path.join(raiz, 'dados');
    fs.mkdirSync(dados);
    const reg = criarRegras({ arquivo: regras, agora: () => Date.now() - 3_600_000 });
    const prop = reg.propor({ ferramenta: 'gravar_arquivo', alvo: { tipo: 'arquivo', caminho: path.join(area, 'fixture.txt') } });
    const r0 = reg.criar(prop, { sessao: outros });
    fs.appendFileSync(regras, JSON.stringify({ tipo: 'uso', id: r0.id, em: Date.now() - 3_500_000 }) + '\n');
    reg.revogar(r0.id, 'fixture');
    files.push(regras);
    const lock = path.join(dir, '.koema-agenda-v1'), dbfile = path.join(lock, 'coordenacao.db');
    fs.mkdirSync(lock, { mode: 0o700 });
    fs.writeFileSync(dbfile, '', { mode: 0o600 });
    if (typeof o === 'string') {
      const db = new DatabaseSync(dbfile); db.exec('PRAGMA user_version=1'); db.close();
      const mapa = path.join(dados, 'harness_migradas.json');
      fs.writeFileSync(mapa, JSON.stringify({ 'disco:fixture-importado': outros }), { mode: 0o600 });
      files.push(mapa);
    }
    files.push(dbfile);
    const antes = files.map(f => fs.readFileSync(f));
    const p = await sobe({ ensaio: true, amb: { KOEMA_UI_DADOS: dados, KOEMA_HARNESS_DIR: dir, KOEMA_HARNESS_RAIZ: area, KOEMA_UI_SEM_DECISAO: '1' } });
    try {
      const r = await p.pede('GET', '/api/k/h/regras'), s = await p.pede('GET', '/api/k/h/sessoes');
      assert.equal(r.status, 200);
      assert.equal(r.dado.sessoes_indisponiveis ?? 0, 0);
      assert.equal(s.status, 200); assert.equal(s.dado.sessoes.length, 80);
      assert.ok(s.dado.sessoes.some(x => x.sessao === alvo));
      const sessao = await p.pede('GET', '/api/k/h/sessao?id=' + alvo);
      assert.equal(sessao.status, 200);
      assert.equal(sessao.dado.ultimo_seq, 5);
      assert.equal(sessao.dado.projecoes.status, 'idle');
      assert.deepEqual(files.map(f => fs.readFileSync(f)), antes);
    } finally { await p.fecha(); fs.rmSync(p.base, { recursive: true, force: true }); }
  }
});

test('R4B A02 · só formato histórico exato em linha completa; demais continuam fechados', t => {
  const { grava } = novo(t);
  for (const [i, mod] of [
    x => ({ ...x, type: 'task.schedule' }), x => ({ ...x, origin: { ...origem, extra: true } }),
    x => ({ ...x, origin: { ...origem, tipo: 'outro' } }), x => ({ ...x, origin: { ...origem, id: 'inválido' } }),
    x => ({ ...x, payload: { id: null, sobra: 1 } }), x => ({ ...x, turn: 1 }),
    x => ({ ...x, seq: 90 }), x => ({ ...x, session_id: id(900) }),
  ].entries()) {
    const s = id(100 + i), rows = final(s); rows[3] = mod(rows[3]);
    const antes = jsonl(rows), arq = grava(s, antes), log = abrirLog(arq, { sessao: s });
    assert.equal(log.retratoFrio(), null);
    assert.throws(() => log.acrescenta('ui.escolha_assinatura', { id: null }), { status: 409 });
    assert.equal(fs.readFileSync(arq, 'utf8'), antes);
  }
  const s = id(900);
  for (const tail of [JSON.stringify(escolha(s, 2, origem)), JSON.stringify(escolha(s, 2, origem)).slice(0, -1)]) {
    const antes = jsonl([final(s)[0]]) + tail, arq = grava(s, antes);
    const log = abrirLog(arq, { sessao: s });
    assert.throws(() => log.acrescenta('ui.escolha_assinatura', { id: null }), { status: 409 });
    assert.equal(fs.readFileSync(arq, 'utf8'), antes);
  }
});

test('R4B A03 · append conserva prefixo histórico e rejeita reproduzir envelope legado como evento novo', t => {
  const { grava } = novo(t);
  for (const [i, o] of [origem, { id: 'sem-id', tipo: 'automação' }, { id: 'Z'.repeat(64), tipo: 'navegador' }].entries()) {
    const s = id(300 + i), rows = final(s, o);
    if (i === 2) rows[3].payload = { id: 'fixture', nome: 'Ficha de teste', nuvem: false };
    const antes = Buffer.from(jsonl(rows)), arq = grava(s, antes);
    const log = abrirLog(arq, { sessao: s });
    const original = log.retratoFrio();
    assert.ok(original); assert.equal(original.at(-1).type, 'turn.end'); assert.deepEqual(original[3].origin, o);
    for (const type of ['ui.escolha_assinatura', 'task.schedule']) {
      assert.throws(() => log.acrescenta(type, { id: null }, { origem: o }), /Evento inválido/);
      assert.deepEqual(fs.readFileSync(arq), antes);
    }
    const v = log.acrescenta('ui.escolha_assinatura', { id: null }, { origem: 'cliente' });
    assert.equal(v.seq, 6);
    assert.deepEqual(fs.readFileSync(arq).subarray(0, antes.length), antes);
    assert.deepEqual(abrirLog(arq, { sessao: s }).retratoFrio(), [...rows, v]);
  }
});

test('R4B A04 · roteador real escolhe, relê após reinício, desmarca; rótulo legado não autoriza', async t => {
  const { dir, raiz, grava } = novo(t);
  const bin = path.join(raiz, 'falsos'), marker = path.join(raiz, 'inferiu'), s = id(42);
  fs.mkdirSync(bin);
  // Somente sonda de catálogo. Qualquer execução diferente deixa uma marca de falha.
  // Windows: o app só roda .exe, então o falso vira .exe (_programa_falso.mjs)
  if (process.platform !== 'win32') fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\nif [ "$1 $2" = "auth status" ]; then echo \'{"loggedIn":true}\'; else touch "' + marker + '"; exit 55; fi\n', { mode: 0o700 }); // POSIX: sh parte rápido (o #!node pesa sob carga e a sonda passava do prazo)
  else (await fabricaFalso(`const a = process.argv.slice(2).join(' ');
if (a === 'auth status') process.stdout.write('{"loggedIn":true}\\n');
else { require('fs').writeFileSync(${JSON.stringify(marker)}, ''); process.exitCode = 55; }`, { mode: 0o700 }))(path.join(bin, 'claude'));
  const prefixo = Buffer.from(jsonl(final(s))), arq = grava(s, prefixo);
  const options = { ensaio: true, amb: { KOEMA_HARNESS_DIR: dir, KOEMA_UI_SEM_DECISAO: '1', KOEMA_ASSINATURAS_BIN: bin } };
  const abre = async f => { const p = await sobe(options); try { return await f(p); } finally { await p.fecha(); fs.rmSync(p.base, { recursive: true, force: true }); } };
  const headers = { 'x-koema-origem': origem.id, 'user-agent': 'Electron/1' };
  const rota = '/api/k/a/escolher', ler = '/api/k/a/escolha?conversa=' + s;
  let idEscolhido;
  await abre(async p => {
    const cat = await p.pede('GET', '/api/k/a/catalogo?conversa=' + s);
    idEscolhido = cat.dado.assinaturas.find(x => !x.bloqueada)?.id;
    assert.ok(idEscolhido, 'catálogo sintético ficou vazio');
    const corpo = { sessao: s, assinatura: idEscolhido };
    assert.equal((await p.pede('POST', rota, corpo, { ...headers, 'x-koema-token': '' })).status, 403);
    assert.deepEqual(fs.readFileSync(arq), prefixo);
    const r = await p.pede('POST', rota, corpo, headers);
    assert.equal(r.status, 200);
    assert.equal(r.dado.escolha.id, idEscolhido);
    assert.equal((await p.pede('GET', ler)).dado.escolha.id, idEscolhido);
    const comEscolha = fs.readFileSync(arq);
    assert.equal((await p.pede('POST', rota, { ...corpo, assinatura: 'fora-da-fixture' }, headers)).status, 404);
    assert.deepEqual(fs.readFileSync(arq), comEscolha);
  });
  await abre(async p => {
    const r = await p.pede('GET', ler); assert.equal(r.status, 200); assert.equal(r.dado.escolha.id, idEscolhido);
    assert.equal((await p.pede('POST', rota, { sessao: s, assinatura: null }, headers)).status, 200);
    assert.deepEqual((await p.pede('GET', ler)).dado, { escolha: null });
  });
  await abre(async p => assert.deepEqual((await p.pede('GET', ler)).dado, { escolha: null }));
  const bytes = fs.readFileSync(arq);
  assert.deepEqual(bytes.subarray(0, prefixo.length), prefixo);
  const novos = bytes.subarray(prefixo.length).toString().trim().split('\n').map(JSON.parse);
  assert.deepEqual(novos.map(x => [x.seq, x.type, x.origin]), [[6, 'ui.escolha_assinatura', 'cliente'], [7, 'ui.escolha_assinatura', 'cliente']]);
  assert.deepEqual(novos[1].payload, { id: null });
  assert.deepEqual(Object.keys(novos[0].payload).sort(), ['id', 'nome', 'nuvem']);
  assert.equal(fs.existsSync(marker), false);
});
