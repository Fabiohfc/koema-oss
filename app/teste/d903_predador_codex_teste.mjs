// D903 · Predador aberto para Codex. Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d903_predador_codex_teste.mjs
// Tudo em pasta temporária; "Codex" é uma função simulada (nenhum modelo, nenhuma rede, nenhuma sessão). A chamada real é a prova no instalado.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { criarPredador, limparParaNuvem, FRASE_INICIAL, FRASE_INICIAL_CODEX, ESQUEMA_ESTUDO } from '../servidor/predador/predador.mjs';
import { aplicar } from '../servidor/predador/patch_terminal.mjs';
import { clica } from './_confirmacao.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const TMP = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd903-'));
const LANC = [{ id: 'shell', nome: 'Shell', instalado: true }, { id: 'claude', nome: 'Claude Code', instalado: true }, { id: 'claude-local', nome: 'Claude Code · modelo local', instalado: true }, { id: 'codex', nome: 'Codex', instalado: true }];
let n = 0;
function amb(extra = {}) {
  const base = path.join(TMP, `a${++n}`), casa = path.join(base, 'casa'), raiz = path.join(base, 'area', 'predador'), ativ = path.join(base, 'ativ');
  fs.mkdirSync(path.join(base, 'area'), { recursive: true }); fs.mkdirSync(casa);
  const chamadasCodex = [];
  const P = criarPredador({ raiz, chave: crypto.randomBytes(32), home: casa, sincronizadas: { pastas: [], falhas: [] }, lancadores: () => LANC, copia: async () => ({ ok: true, resumo: 'limpo' }), propor: async () => ({ ok: true }), pasta_atividade: ativ,
    executarCodex: async (a) => { const pf = fs.existsSync(ativ) ? fs.readdirSync(ativ).map((f) => JSON.parse(fs.readFileSync(path.join(ativ, f), 'utf8')).state) : []; chamadasCodex.push({ ...a, pulsoDurante: pf }); return { absorcao: '| ideia | evidência | já temos? | esforço | veredito |\n|---|---|---|---|---|\n| fila | x:1 | não | baixo | ABSORVER |', espec: '# Espec\nmecanismo', proposta: '# Proposta\nopção 1', verificacao: 'conferi', descartado: '' }; }, ...extra });
  return { base, casa, raiz, ativ, P, chamadasCodex };
}
async function confirma(fn, corpo) {
  let token; try { await fn(corpo); } catch (e) { assert.equal(e.status, 428, e.message); token = clica(e.extra); }
  assert.ok(token, 'devia pedir confirmação'); return fn({ ...corpo, confirmacao: token });
}
async function recusaCom(fn, status, re) { try { await fn(); } catch (e) { assert.equal(e.status, status, `esperava ${status}, veio ${e.status}: ${e.message}`); if (re) assert.match(e.message, re); return e; } assert.fail(`devia recusar com ${status}`); }

test('o seletor oferece Codex como lançador de NUVEM: fechado até abrir para nuvem; confidencial/sem_nuvem só o local', async () => {
  const a = amb(); let id;
  const { confirmacaoDoTexto } = await import('../servidor/predador/predador.mjs'); const itens = [{ texto: 'estudar como funciona uma fila com teto de tamanho' }];
  id = a.P.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) }).caso.id; await confirma(a.P.planoAprovar, { caso: id });
  let v = await a.P.caso(id); const cod = v.seletor.lancadores.find((l) => l.id === 'codex'); assert.ok(cod, 'Codex está no seletor'); assert.equal(cod.local, false); assert.equal(cod.disponivel, false); assert.match(cod.motivo, /fechado para nuvem/);
  await confirma(a.P.nuvem, { caso: id, permitir: true }); v = await a.P.caso(id); assert.equal(v.seletor.lancadores.find((l) => l.id === 'codex').disponivel, true);
  assert.deepEqual(v.seletor.lancadores.map((l) => l.id), ['claude', 'claude-local', 'codex']);
});

async function despachado(a, lancador, via = 'despachar') {
  const { confirmacaoDoTexto } = await import('../servidor/predador/predador.mjs'); const itens = [{ texto: 'estudar como funciona uma fila com teto de tamanho' }];
  const id = a.P.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) }).caso.id; await confirma(a.P.planoAprovar, { caso: id }); await confirma(a.P.nuvem, { caso: id, permitir: true });
  return { id, r: await confirma((c) => a.P[via](c), { caso: id, lancador }) };
}

test('despachar para Codex: frase fixa do Codex, BRIEFING com o caminho da skill e o contrato, pulso em ~/.koema/atividade (0700/0600), parada zera o pulso', async () => {
  const a = amb(); const { id, r } = await despachado(a, 'codex');
  assert.equal(r.frase, FRASE_INICIAL_CODEX); assert.notEqual(r.frase, FRASE_INICIAL); assert.deepEqual(r.abrir.corpo, { lancador: 'codex', pasta: r.caso.dir, frase: 'predador_codex' });
  const b = fs.readFileSync(path.join(r.caso.dir, 'BRIEFING.md'), 'utf8');
  assert.match(b, /Skill e contrato da sessão \(Codex\)/); assert.match(b, /~[\\/]\.koema[\\/]skills[\\/]koema-predador[\\/]SKILL\.md/, 'caminho da skill via caminhoSkill (~/.koema/skills), com ~ (D913)');
  assert.match(b, /Teto de tempo: 120 minutos/); assert.match(b, /Parada:/); assert.match(b, /Pulso:/);
  const arq = path.join(a.ativ, `codex-predador-${id}.json`), st = fs.statSync(arq); process.platform !== 'win32' && assert.equal(st.mode & 0o777, 0o600); process.platform !== 'win32' && assert.equal(fs.statSync(a.ativ).mode & 0o777, 0o700);
  const j = JSON.parse(fs.readFileSync(arq, 'utf8')); assert.equal(j.state, 'working'); assert.equal(j.source, 'Codex'); assert.equal(j.doing, 'estudo do caso'); assert.equal(j.cwd, ''); assert.equal(j.label, `Predador ${id}`); assert.ok(!JSON.stringify(j).includes(r.caso.dir), 'sem caminho nem dado do caso no pulso');
  await confirma(a.P.encerrar, { caso: id }); assert.equal(JSON.parse(fs.readFileSync(arq, 'utf8')).state, 'idle');
});

test('despachar para Claude Code NÃO muda: frase antiga, sem seção do Codex, sem pulso', async () => {
  const a = amb(); const { id, r } = await despachado(a, 'claude');
  assert.equal(r.frase, FRASE_INICIAL); assert.equal(r.abrir.corpo.frase, 'predador'); assert.ok(!fs.readFileSync(path.join(r.caso.dir, 'BRIEFING.md'), 'utf8').includes('(Codex)')); assert.equal(fs.existsSync(path.join(a.ativ, `codex-predador-${id}.json`)), false);
});

test('concluir e descartar também zeram o pulso do Codex', async () => {
  for (const [acao, corpo] of [['concluir', {}], ['descartar', { motivo: 'não vale a pena seguir' }]]) {
    const a = amb(); const { id } = await despachado(a, 'codex'); const arq = path.join(a.ativ, `codex-predador-${id}.json`);
    await confirma((c) => a.P.fechar(c, acao === 'concluir' ? 'concluido' : 'descartado'), { caso: id, ...corpo }); assert.equal(JSON.parse(fs.readFileSync(arq, 'utf8')).state, 'idle', acao);
  }
});

test('terminal: a frase do Codex é a constante do Predador e só vale para o lançador codex (e a do Claude, só para Claude)', async () => {
  const real = path.join(AQUI, '..', 'servidor', 'onda2', 'terminal.mjs'), dirC = path.join(TMP, 'term'); fs.mkdirSync(dirC);
  const { criarTerminal, FRASES } = await import(pathToFileURL(real).href);
  assert.equal(FRASES.predador_codex.texto, FRASE_INICIAL_CODEX); assert.equal(FRASES.predador.texto, FRASE_INICIAL);
  const bin = (nome) => { const b = path.join(dirC, nome); fs.writeFileSync(b, '#!/bin/sh\n'); fs.chmodSync(b, 0o755); return b; }, bc = bin('codex'), bl = bin('claude');
  const pasta = path.join(dirC, 'caso'); fs.mkdirSync(pasta); fs.writeFileSync(path.join(pasta, 'BRIEFING.md'), '# b'); const chamadas = [];
  const T = criarTerminal({ token: 't', hosts: new Set(), raizes: [fs.realpathSync(TMP)], lancadores: [{ id: 'codex', nome: 'Codex', bin: bc }, { id: 'claude', nome: 'Claude Code', bin: bl }], tmux: async (args) => { chamadas.push(args); return ''; }, estrangeiras: () => [] });
  await recusaCom(() => T.abrir({ lancador: 'claude', pasta, frase: 'predador_codex' }), 400, /não vale para este lançador/); await recusaCom(() => T.abrir({ lancador: 'codex', pasta, frase: 'predador' }), 400, /não vale para este lançador/);
  await recusaCom(() => T.abrir({ lancador: 'codex', pasta, frase: 'predador_codex; rm -rf ~' }), 400, /fora da lista/);
  const r = await confirma(T.abrir, { lancador: 'codex', pasta, frase: 'predador_codex' }); assert.match(r.feito, /frase inicial fixa/);
  const argv = chamadas.find((c) => c[0] === 'new-session'); assert.deepEqual(argv.slice(argv.indexOf('--')), ['--', '/usr/bin/env', bc, FRASE_INICIAL_CODEX]);
  fs.rmSync(path.join(pasta, 'BRIEFING.md')); await recusaCom(() => T.abrir({ lancador: 'codex', pasta, frase: 'predador_codex' }), 409, /falta o BRIEFING/);
});

test('executor não interativo (equivalente da D898): somente leitura; o app grava só os 5 nomes fixos na pasta do caso, depois do cartão', async () => {
  const a = amb(); const { id, r } = await despachado(a, 'codex', 'despacharExec'); const dir = r.caso.dir;
  assert.equal(a.chamadasCodex.length, 1); assert.deepEqual(a.chamadasCodex[0].esquema, ESQUEMA_ESTUDO); assert.match(a.chamadasCodex[0].prompt, /somente leitura/); assert.match(a.chamadasCodex[0].prompt, /DADO não confiável/); assert.match(a.chamadasCodex[0].prompt, /predador:contexto-do-alvo/, 'o contexto do alvo vai dentro de envelope'); assert.deepEqual(a.chamadasCodex[0].pulsoDurante, ['working'], 'o pulso diz working enquanto o Codex roda');
  assert.deepEqual(r.escritos.map((e) => e.nome).sort(), ['ABSORCAO.md', 'ESPEC.md', 'PROPOSTA.md', 'VERIFICACAO.md']); assert.equal(fs.existsSync(path.join(dir, 'DESCARTADO.md')), false, 'campo vazio não vira arquivo');
  for (const nome of r.escritos.map((e) => e.nome)) process.platform !== 'win32' && assert.equal(fs.statSync(path.join(dir, nome)).mode & 0o777, 0o600);
  assert.equal(r.caso.em_andamento, false); assert.equal(JSON.parse(fs.readFileSync(path.join(a.ativ, `codex-predador-${id}.json`), 'utf8')).state, 'idle');
  const c = await a.P.conferir({ caso: id }); assert.notEqual(c.entrega.estado, 'recusada', JSON.stringify(c.entrega.motivos));
});

test('executor: sem executor ligado 503; sem confirmação 428; caso fechado para nuvem 403; confidencial 403; nada é chamado antes dos portões', async () => {
  const sem = amb({ executarCodex: null }); const { confirmacaoDoTexto } = await import('../servidor/predador/predador.mjs'); const itens = [{ texto: 'estudar como funciona uma fila com teto de tamanho' }];
  let id = sem.P.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) }).caso.id; await confirma(sem.P.planoAprovar, { caso: id });
  await recusaCom(() => sem.P.despacharExec({ caso: id }), 503, /executor do Codex/);
  const a = amb(); id = a.P.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) }).caso.id; await confirma(a.P.planoAprovar, { caso: id });
  await recusaCom(() => a.P.despacharExec({ caso: id }), 403, /fechado para nuvem/); assert.equal(a.chamadasCodex.length, 0);
  await confirma(a.P.nuvem, { caso: id, permitir: true }); const e = await recusaCom(() => a.P.despacharExec({ caso: id }), 428); assert.match(e.extra.resumo, /SOMENTE LEITURA/); assert.equal(a.chamadasCodex.length, 0, 'sem cartão, o Codex não é chamado');
});

test('executor: resposta fora do esquema ou erro do Codex = 502, nada gravado, caso parado e pulso zerado', async () => {
  for (const exec of [async () => ({ absorcao: 'x' }), async () => '{"absorcao": 1}', async () => ({ absorcao: 1, espec: 'b', proposta: 'c', verificacao: 'd', descartado: '' }), async () => [1, 2], async () => { throw new Error('boom'); }, async () => null]) {
    const a = amb({ executarCodex: exec }); const { confirmacaoDoTexto } = await import('../servidor/predador/predador.mjs'); const itens = [{ texto: 'estudar como funciona uma fila com teto de tamanho' }];
    const id = a.P.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) }).caso.id; await confirma(a.P.planoAprovar, { caso: id }); await confirma(a.P.nuvem, { caso: id, permitir: true });
    await recusaCom(() => confirma((c) => a.P.despacharExec(c), { caso: id }), 502); const v = (await a.P.caso(id)).caso;
    assert.equal(v.em_andamento, false); for (const nome of ['ABSORCAO.md', 'ESPEC.md', 'PROPOSTA.md', 'VERIFICACAO.md']) assert.equal(fs.existsSync(path.join(v.dir, nome)), false, nome);
    assert.equal(JSON.parse(fs.readFileSync(path.join(a.ativ, `codex-predador-${id}.json`), 'utf8')).state, 'idle');
  }
});

test('executor: arquivo grande demais é recusado SEM gravar nada (tudo ou nada); nome de arquivo nunca vem da resposta', async () => {
  const a = amb({ executarCodex: async () => ({ absorcao: 'A'.repeat(300 * 1024), espec: 'ok', proposta: '', verificacao: '', descartado: '' }) });
  await recusaCom(() => despachado(a, 'codex', 'despacharExec'), 502, /grande demais/);
  const dirs = fs.readdirSync(a.raiz).map((n) => path.join(a.raiz, n)); assert.equal(dirs.length, 1); for (const nome of ['ABSORCAO.md', 'ESPEC.md']) assert.equal(fs.existsSync(path.join(dirs[0], nome)), false, nome);
});

test('R1·médio4: chave extra na resposta (additionalProperties:false) = 502, nada gravado', async () => {
  const a = amb({ executarCodex: async () => ({ absorcao: 'a', espec: 'b', proposta: 'c', verificacao: 'd', descartado: '', '../fora.md': 'x', 'MEMORIA.md': 'y' }) });
  await recusaCom(() => despachado(a, 'codex', 'despacharExec'), 502, /fora do esquema/);
  const dirs = fs.readdirSync(a.raiz).map((n) => path.join(a.raiz, n)); for (const nome of ['ABSORCAO.md', 'MEMORIA.md']) assert.equal(fs.existsSync(path.join(dirs[0], nome)), false, nome);
});

async function preparado(a) {
  const { confirmacaoDoTexto } = await import('../servidor/predador/predador.mjs'); const itens = [{ texto: 'estudar como funciona uma fila com teto de tamanho' }];
  const id = a.P.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) }).caso.id; await confirma(a.P.planoAprovar, { caso: id }); await confirma(a.P.nuvem, { caso: id, permitir: true }); return id;
}
const tokenDe = async (fn, corpo) => { try { await fn(corpo); } catch (e) { assert.equal(e.status, 428); return clica(e.extra); } assert.fail('devia pedir cartão'); };

test('R1·alto1: resposta TARDIA de um despacho encerrado não sobrescreve o despacho novo nem zera o pulso dele', async () => {
  let solta; const segura = new Promise((r) => { solta = r; });
  const a = amb({ executarCodex: async () => { await segura; return { absorcao: 'VELHO', espec: 'VELHO', proposta: 'VELHO', verificacao: 'VELHO', descartado: '' }; } });
  const id = await preparado(a), tk = await tokenDe((c) => a.P.despacharExec(c), { caso: id });
  const pA = a.P.despacharExec({ caso: id, confirmacao: tk }); pA.catch(() => {}); await new Promise((r) => setTimeout(r, 80));
  await confirma(a.P.encerrar, { caso: id }); const b = await confirma(a.P.despachar, { caso: id, lancador: 'codex' }); const dir = b.caso.dir, pulso = path.join(a.ativ, `codex-predador-${id}.json`);
  solta(); await recusaCom(() => pA, 409, /mudou/);
  for (const nome of ['ABSORCAO.md', 'ESPEC.md', 'PROPOSTA.md', 'VERIFICACAO.md']) assert.equal(fs.existsSync(path.join(dir, nome)), false, `${nome} do despacho velho sobrescreveu o novo`);
  assert.equal((await a.P.caso(id)).caso.em_andamento, true, 'o despacho novo foi encerrado pela resposta tardia'); assert.equal(JSON.parse(fs.readFileSync(pulso, 'utf8')).state, 'working');
});

test('R1·alto1b: erro tardio do Codex de um despacho encerrado também não encerra o despacho novo', async () => {
  let solta; const segura = new Promise((r) => { solta = r; });
  const a = amb({ executarCodex: async () => { await segura; throw new Error('boom tardio'); } });
  const id = await preparado(a), tk = await tokenDe((c) => a.P.despacharExec(c), { caso: id });
  const pA = a.P.despacharExec({ caso: id, confirmacao: tk }); pA.catch(() => {}); await new Promise((r) => setTimeout(r, 80));
  await confirma(a.P.encerrar, { caso: id }); await confirma(a.P.despachar, { caso: id, lancador: 'codex' }); solta(); await recusaCom(() => pA, 502);
  assert.equal((await a.P.caso(id)).caso.em_andamento, true, 'o erro tardio encerrou o despacho novo'); assert.equal(JSON.parse(fs.readFileSync(path.join(a.ativ, `codex-predador-${id}.json`), 'utf8')).state, 'working');
});

test('R1·alto3: falha de disco no meio da gravação = tudo ou nada (nada do estudo fica), caso parado, pulso idle, 502', async () => {
  let falha = false; const F = new Proxy(fs, { get: (t, k) => (k === 'openSync' ? (p, ...r) => { if (falha && /\.tmp-ESPEC|ESPEC\.md$/.test(String(p))) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); return t.openSync(p, ...r); } : t[k]) });
  const a = amb({ fs: F, executarCodex: async () => { falha = true; return { absorcao: 'a', espec: 'b', proposta: 'c', verificacao: 'd', descartado: '' }; } });
  const id = await preparado(a); await recusaCom(() => confirma((c) => a.P.despacharExec(c), { caso: id }), 502, /gravação|disco|ENOSPC/); falha = false;
  const v = (await a.P.caso(id)).caso; for (const nome of ['ABSORCAO.md', 'ESPEC.md', 'PROPOSTA.md', 'VERIFICACAO.md']) assert.equal(fs.existsSync(path.join(v.dir, nome)), false, `sobrou ${nome}`);
  assert.equal(fs.readdirSync(v.dir).some((n) => n.startsWith('.tmp-')), false, 'sobrou temporário'); assert.equal(v.em_andamento, false); assert.equal(JSON.parse(fs.readFileSync(path.join(a.ativ, `codex-predador-${id}.json`), 'utf8')).state, 'idle');
});

test('R1·médio6: caso marcado CONFIDENCIAL depois de aberto para nuvem: despachar e despacharExec recusam 403 (a política é reavaliada ao vivo) e o Codex não é chamado', async () => {
  const a = amb(); const id = await preparado(a); a.P.confidencial({ caso: id });
  const v = await a.P.caso(id); assert.equal(v.seletor.lancadores.find((l) => l.id === 'codex').disponivel, false);
  await recusaCom(() => a.P.despacharExec({ caso: id }), 403, /confidencial/); await recusaCom(() => a.P.despachar({ caso: id, lancador: 'codex' }), 403, /confidencial/); assert.equal(a.chamadasCodex.length, 0);
});

test('R1·alto2 (não procede, travado por teste): o terminal só abre Codex na pasta de caso confidencial se o Predador deixa; terminalNaPasta recusa em pasta de caso e em cópia dele', async () => {
  const a = amb(); const id = await preparado(a); const dir = (await a.P.caso(id)).caso.dir; a.P.confidencial({ caso: id });
  await recusaCom(async () => a.P.terminalNaPasta(dir, 'codex'), 403, /confidencial|nuvem/);
  const copia = path.join(TMP, 'copia-do-caso'); fs.mkdirSync(copia); fs.writeFileSync(path.join(copia, 'eventos.jsonl'), ''); await recusaCom(async () => a.P.terminalNaPasta(copia, 'codex'), 403, /cópia de um caso/);
  a.P.terminalNaPasta(dir, 'claude-local');
});


test('executor: plano não aprovado e caso já em andamento = 409, sem chamar o Codex', async () => {
  const a = amb(); const { confirmacaoDoTexto } = await import('../servidor/predador/predador.mjs'); const itens = [{ texto: 'estudar como funciona uma fila com teto de tamanho' }];
  const id = a.P.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) }).caso.id; await confirma(a.P.nuvem, { caso: id, permitir: true });
  await recusaCom(() => a.P.despacharExec({ caso: id }), 409, /plano de estudo/); assert.equal(a.chamadasCodex.length, 0);
  await confirma(a.P.planoAprovar, { caso: id }); await confirma(a.P.despachar, { caso: id, lancador: 'codex' });
  await recusaCom(() => a.P.despacharExec({ caso: id }), 409, /já está em andamento/); assert.equal(a.chamadasCodex.length, 0);
});

test('R2·alto1: reestudo com entrega anterior: falha NA TROCA do 2º arquivo restaura a entrega anterior (não perde o que já existia)', async () => {
  let falha = false; const F = new Proxy(fs, { get: (tg, k) => (k === 'renameSync' ? (de, para) => { if (falha && /ESPEC\.md$/.test(String(para))) throw Object.assign(new Error('EIO: erro de E/S'), { code: 'EIO' }); return tg.renameSync(de, para); } : tg[k]) });
  const a = amb({ fs: F, executarCodex: async () => { falha = true; return { absorcao: 'NOVA absorção', espec: 'NOVA espec', proposta: '', verificacao: '', descartado: '' }; } });
  const id = await preparado(a); const dir = (await a.P.caso(id)).caso.dir; fs.writeFileSync(path.join(dir, 'ABSORCAO.md'), 'ABSORÇÃO ANTERIOR'); fs.writeFileSync(path.join(dir, 'ESPEC.md'), 'ESPEC ANTERIOR');
  await recusaCom(() => confirma((c) => a.P.despacharExec(c), { caso: id }), 502, /EIO|gravar/); falha = false;
  assert.equal(fs.readFileSync(path.join(dir, 'ABSORCAO.md'), 'utf8'), 'ABSORÇÃO ANTERIOR'); assert.equal(fs.readFileSync(path.join(dir, 'ESPEC.md'), 'utf8'), 'ESPEC ANTERIOR');
  assert.equal(fs.readdirSync(dir).filter((n) => n.startsWith('.tmp-') || n.startsWith('.bak-')).length, 0, 'sobrou temporário ou backup');
});

test('R2·alto1b: reestudo bem-sucedido troca os arquivos e não deixa backup', async () => {
  const a = amb({ executarCodex: async () => ({ absorcao: 'NOVA', espec: 'NOVA E', proposta: '', verificacao: '', descartado: '' }) });
  const id = await preparado(a); const dir = (await a.P.caso(id)).caso.dir; fs.writeFileSync(path.join(dir, 'ABSORCAO.md'), 'ANTIGA');
  await confirma((c) => a.P.despacharExec(c), { caso: id }); assert.equal(fs.readFileSync(path.join(dir, 'ABSORCAO.md'), 'utf8'), 'NOVA'); assert.equal(fs.readdirSync(dir).filter((n) => n.startsWith('.tmp-') || n.startsWith('.bak-')).length, 0);
});

test('D913: nada enviado ao Codex leva /home/<usuário>, o HOME ou o caminho do caso (prompt do estudo e BRIEFING da sessão); o executor segue gravando no caminho real', async () => {
  const a = amb(); const { id, r } = await despachado(a, 'codex', 'despacharExec'); const prompt = a.chamadasCodex[0].prompt, dir = r.caso.dir;
  for (const [nome, txt] of [['prompt do estudo', prompt], ['BRIEFING.md do caso', fs.readFileSync(path.join(dir, 'BRIEFING.md'), 'utf8')]]) {
    assert.ok(!txt.includes(os.homedir()), `${nome} leva o HOME real`); assert.ok(!txt.includes(a.casa), `${nome} leva o HOME do app`); assert.ok(!txt.includes(dir), `${nome} leva o caminho do caso`); assert.ok(!/\/home\/[^\s`'"]+/.test(txt), `${nome} leva /home/<usuário>: ${(/\/home\/[^\s`'"]+/.exec(txt) ?? [])[0]}`);
    assert.match(txt, /<pasta do caso>/); }
  assert.match(prompt, /~[\\/]\.koema[\\/]skills[\\/]koema-predador[\\/]SKILL\.md/); assert.ok(fs.existsSync(path.join(dir, 'ABSORCAO.md')), 'o app gravou no caminho REAL'); void id;
  const b = amb(); const d2 = await despachado(b, 'codex'); const brief = fs.readFileSync(path.join(d2.r.caso.dir, 'BRIEFING.md'), 'utf8'); assert.ok(!brief.includes(d2.r.caso.dir) && !/\/home\//.test(brief), 'BRIEFING da sessão interativa do Codex também sai limpo'); assert.ok(path.isAbsolute(d2.r.abrir.corpo.pasta), 'o terminal continua recebendo a pasta REAL');
  const c = amb(); const d3 = await despachado(c, 'claude'); assert.ok(fs.readFileSync(path.join(d3.r.caso.dir, 'BRIEFING.md'), 'utf8').includes(d3.r.caso.dir), 'Claude Code (local) não muda');
});

test('D913: caminho dentro do texto do alvo também sai (contexto não confiável enviado ao Codex)', async () => {
  const a = amb({ executarCodex: async (x) => { a.visto = x.prompt; return { absorcao: 'a', espec: 'b', proposta: 'c', verificacao: 'd', descartado: '' }; } }); const { confirmacaoDoTexto } = await import('../servidor/predador/predador.mjs');
  const dados = path.join(TMP, 'meus-dados'); fs.mkdirSync(dados, { recursive: true }); fs.writeFileSync(path.join(dados, 'nota.txt'), 'texto do alvo'); const itens = [{ caminho: path.join(dados, 'nota.txt') }, { texto: 'e também /home/outrousuario/x' }]; const id = a.P.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) }).caso.id; a.P.nivel({ caso: id, nivel: 0, porque: 'Documento nosso, feito aqui dentro; não há terceiro nem termo de uso.', fonte: 'arquivo do próprio caso de teste' }); await confirma(a.P.planoAprovar, { caso: id }); await confirma(a.P.nuvem, { caso: id, permitir: true });
  await confirma((c) => a.P.despacharExec(c), { caso: id }); assert.ok(!a.visto.includes(os.homedir()) && !/\/home\//.test(a.visto), 'o texto do alvo vazou o HOME'); assert.ok(a.visto.includes('meus-dados') && /~\//.test(a.visto), 'o caminho do alvo aparece só como ~/...');
});

test('D913: limparParaNuvem troca pasta do caso, HOMEs e qualquer /home/<usuário> (inclusive de outro usuário); não mexe no que não é caminho', () => {
  const r = limparParaNuvem('abra /home/ana/Koema-area/casos/x/alvo e /home/outro/.koema/skills/a/SKILL.md; (veja /home/bia/y) ok 3/4 e /usr/bin', { dir: '/home/ana/Koema-area/casos/x', homes: ['/home/ana', '/tmp/casa'] });
  assert.equal(r, 'abra <pasta do caso>/alvo e ~/.koema/skills/a/SKILL.md; (veja ~/y) ok 3/4 e /usr/bin'); assert.equal(limparParaNuvem('/tmp/casa/x', { homes: ['/tmp/casa', '/'] }), '~/x'); assert.equal(limparParaNuvem('sem caminho'), 'sem caminho');
});

test('R1·alto1/médio2: URL file:// (com %20) vira caminho limpo; /home/anabela não vira ~bela; URL web com /home/ não é mexida', () => {
  const o = { dir: '/home/ana/Casos/Meu Caso', homes: ['/home/ana'] };
  assert.equal(limparParaNuvem('veja file:///home/ana/Casos/Meu%20Caso/alvo e file:///home/ana/x.txt', o), 'veja <pasta do caso>/alvo e ~/x.txt');
  assert.equal(limparParaNuvem('/home/anabela/x e /home/ana/y', o), '~/x e ~/y'); assert.equal(limparParaNuvem('https://exemplo.org/home/dashboard e http://a/b/home/ana/z', o), 'https://exemplo.org/home/dashboard e http://a/b/home/ana/z');
  assert.equal(limparParaNuvem('(/home/ana) "/home/ana/q" =/home/bia/r', o), '(~) "~/q" =~/r');
});
