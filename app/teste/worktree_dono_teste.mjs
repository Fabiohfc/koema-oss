// 1.1.28 · missão Shadow of War, turno 18: no perfil do dono os dados ficam em ~/.koema/canvas-v2 e a cópia de trabalho nascia
// dentro deles; toda gravar_arquivo voltava "caminho proibido: caminho de controle (~/.koema)". A cópia agora mora fora.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { pastaDasCopias } from '../servidor/harness/worktree.mjs';
import { clica } from './_confirmacao.mjs';

const BASE = fs.mkdtempSync(path.join(process.platform === 'win32' ? fs.realpathSync.native(os.tmpdir()) : '/tmp', 'wtdono-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const responde = (h, id) => { try { return h.responderAprovacao(id, { escolha: 'uma_vez' }); } catch (e) { if (e?.status !== 428) throw e; return h.responderAprovacao(id, { escolha: 'uma_vez', texto: clica(e.extra) }); } };

test('pasta das cópias: dados em ~/.koema vão para fora; dados comuns ficam onde estão', () => {
  assert.equal(pastaDasCopias(path.join(BASE, 'casa', '.koema', 'canvas-v2'), path.join(BASE, 'casa')), path.join(BASE, 'casa', 'Koema-copias'));
  assert.equal(pastaDasCopias(path.join(BASE, 'dados'), path.join(BASE, 'casa')), path.join(BASE, 'dados', 'worktrees'));
});

test('dono com dados em ~/.koema: a primeira gravação abre a cópia e grava, sem caminho proibido', async () => {
  const casa = path.join(BASE, 'casa2'), raiz = path.join(casa, 'Koema-area'), dados = path.join(casa, '.koema', 'canvas-v2');
  for (const d of [raiz, dados, path.join(casa, '.claude')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(casa, '.koema/trust.json'), '{"confiado":["kernel"]}\n');
  fs.writeFileSync(path.join(casa, '.claude/settings.json'), '{"hooks":{}}\n');
  let n = 0;
  const motor = async function* () { if (n++ === 0) yield { tipo: 'chamada', nome: 'gravar_arquivo', args: JSON.stringify({ caminho: 'passo.md', conteudo: 'passo a passo\n' }) }; else yield { tipo: 'texto', delta: 'ok' }; };
  const h = criarHarness({ dir: path.join(dados, 'harness'), raiz, home: casa, motor, leitura: {}, efeitos: { lerQuadro: () => ({ pendencias: [], frentes: [] }) },
    worktree: { pasta: pastaDasCopias(dados, casa) }, sincronizadas: { pastas: [], falhas: [] } });
  const { sessao } = h.novaSessao(); h.definirModo(sessao, 'escrita_aprovada');
  h.enviar(sessao, 'grava o passo a passo'); await h.espera(sessao);
  const aprov = h.desde(sessao).projecoes.aprovacoes.find((a) => a.estado === 'pendente');
  assert.ok(aprov, 'pedido de aprovação aberto (antes: recusado na preparação)');
  responde(h, aprov.id); await h.espera(sessao);
  const fim = h.desde(sessao).eventos.find((e) => e.type === 'tool.end');
  assert.equal(fim.payload.ok, true, fim.payload.resumo);
  assert.ok(fim.payload.resumo.includes(path.join(casa, 'Koema-copias')), fim.payload.resumo);
});
