// Onda 18 C10 · Proveniência, tombstone e correção: teste com hub falso (NUNCA toca ~/.claude/koema-memory).
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { clica } from './_confirmacao.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMemoriaProveniencia, registrarMemoriaProveniencia } from '../servidor/memoria_proveniencia.mjs';

function mundo() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-prov-'));
  const hub = path.join(base, 'hub');
  const dir = path.join(base, 'dados');
  fs.mkdirSync(hub);
  fs.writeFileSync(path.join(hub, 'nota_a.md'), '---\nname: nota_a\ndate: 2026-11-10\ntags: [feedback]\ndescription: "Nota de teste A"\nfonte: conversa_x\n---\nCorpo da nota A.\n');
  fs.writeFileSync(path.join(hub, 'nota_b.md'), '---\nname: nota_b\ndate: 2026-11-12\ntags: [project]\n---\nCorpo da nota B.\n');
  fs.mkdirSync(path.join(hub, 'skills'));
  fs.writeFileSync(path.join(hub, 'skills', 'skill_x.md'), '---\nname: skill_x\ntags: [skill]\n---\nSkill X.\n');
  const t = { v: 1_731_780_000_000 };
  const gitLog = ['abc123|2026-11-10T10:00:00Z|fabio|cria nota_a', 'def456|2026-11-09T08:00:00Z|fabio|init'];
  const rodaGit = (args) => {
    if (args.some((a) => String(a).endsWith('nota_a.md'))) return gitLog.join('\n');
    return '';
  };
  const preparaProposta = ({ args }) => ({ titulo: args.titulo, conteudo: args.conteudo, resumo: `Proposta: ${args.titulo}` });
  const M = criarMemoriaProveniencia({ hub, dir, preparaProposta, agora: () => t.v++, rodaGit });
  return { base, hub, dir, M, t };
}

const pega = (fn) => { try { fn(); } catch (e) { return e; } return assert.fail('devia ter recusado'); };

test('proveniência: frontmatter + git log quando disponível', () => {
  const m = mundo(), p = m.M.proveniencia('nota_a');
  assert.equal(p.id, 'nota_a');
  assert.equal(p.data, '2026-11-10');
  assert.equal(p.origem, 'conversa_x');
  assert.equal(p.tags, '[feedback]');
  assert.equal(p.descricao, 'Nota de teste A');
  assert.ok(Array.isArray(p.git) && p.git.length === 2);
  assert.equal(p.git[0].hash, 'abc123');
  const pb = m.M.proveniencia('nota_b');
  assert.equal(pb.git, null);
  const ps = m.M.proveniencia('skill_x');
  assert.equal(ps.id, 'skill_x');
  const e = pega(() => m.M.proveniencia('nao_existe'));
  assert.equal(e.status, 404);
});

test('esquecer: prévia, tombstone criado, restaurar remove', () => {
  const m = mundo();
  const prev = m.M.previaEsquecer('nota_a');
  assert.equal(prev.id, 'nota_a');
  assert.match(prev.aviso, /NÃO é apagado/);
  assert.equal(fs.existsSync(m.M.tombDir), false, 'prévia não grava');
  const e = pega(() => m.M.esquecer({ id: 'nota_a' }));
  assert.equal(e.status, 428);
  const r = m.M.esquecer({ id: 'nota_a', confirmacao: clica(e.extra) });
  assert.match(r.feito, /esquecida/);
  const tombstones = m.M.listaTombstones();
  assert.equal(tombstones.length, 1);
  assert.equal(tombstones[0].nota, 'nota_a');
  assert.equal(pega(() => m.M.esquecer({ id: 'nota_a' })).status, 409);
  const rest = m.M.restaurar({ tombstone: r.tombstone });
  assert.equal(rest.nota, 'nota_a');
  assert.equal(m.M.listaTombstones().length, 0);
  assert.equal(pega(() => m.M.restaurar({ tombstone: 'x' })).status, 400);
});

test('corrigir: proposta gravada na pasta do app, nunca no hub', () => {
  const m = mundo();
  const antesHub = fs.readdirSync(m.hub).sort();
  const r = m.M.proporCorrecao({ id: 'nota_a', texto: 'Novo corpo da nota A.' });
  assert.match(r.feito, /correção proposta/);
  assert.ok(r.proposta.startsWith('c-'));
  const corr = m.M.listaCorrecoes();
  assert.equal(corr.length, 1);
  assert.equal(corr[0].nota, 'nota_a');
  assert.match(corr[0].conteudo, /Novo corpo da nota A/);
  assert.deepEqual(fs.readdirSync(m.hub).sort(), antesHub);
  const atual = fs.readFileSync(path.join(m.hub, 'nota_a.md'), 'utf8');
  assert.equal(pega(() => m.M.proporCorrecao({ id: 'nota_a', texto: atual })).status, 409);
  assert.equal(pega(() => m.M.proporCorrecao({ id: '../x', texto: 'y' })).status, 400);
});

test('rotas: leitura e escrita nos caminhos certos', () => {
  const rotas = { leitura: [], escrita: [] };
  registrarMemoriaProveniencia({ leitura: (r) => rotas.leitura.push(r), escrita: (r) => rotas.escrita.push(r) }, mundo().M);
  assert.deepEqual(rotas.leitura, [
    '/api/k/o3/memoria-proveniencia/proveniencia',
    '/api/k/o3/memoria-proveniencia/esquecer-previa',
    '/api/k/o3/memoria-proveniencia/tombstones',
    '/api/k/o3/memoria-proveniencia/correcoes',
  ]);
  assert.deepEqual(rotas.escrita, [
    '/api/k/o3/memoria-proveniencia/esquecer',
    '/api/k/o3/memoria-proveniencia/restaurar',
    '/api/k/o3/memoria-proveniencia/corrigir',
  ]);
});