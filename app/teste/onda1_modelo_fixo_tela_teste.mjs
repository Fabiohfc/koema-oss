// Render da Conversa e do rodapé reais com a projeção que uma janela reaberta recebe.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { projetar } from '../servidor/harness/log.mjs';

const dir = await mkdtemp(path.join(tmpdir(), 'onda1-render-'));
after(() => rm(dir, { recursive: true, force: true }));
const sessao = 's_0000000000000001', modelo = 'fixture-a';
const { outputFiles } = await build({ stdin: { resolveDir: fileURLToPath(new URL('../', import.meta.url)), loader: 'tsx',
  contents: `
    import React from 'react';
    // SSR usa o mesmo snapshot em memória que a janela de fixture leria.
    const useStore = React.useSyncExternalStore;
    React.useSyncExternalStore = (onChange, snapshot, server = snapshot) => useStore(onChange, snapshot, server);
    import { renderToStaticMarkup } from 'react-dom/server';
    import Conversa from './src/v2/Conversa';
    import Sidebar from './src/components/layout/Sidebar';
    import { VivoCtx } from './src/v2/api';
    import { loja } from './src/v2/conversas';
    export function render(sessao, h, ativo, lateral) {
      Object.assign(loja, { id: sessao, h });
      return renderToStaticMarkup(<VivoCtx.Provider value={{motor:{ativos:[ativo], modelos:[], filas:[]}, carregou:true}}>
        {lateral ? <Sidebar ativo="conversa" rota="#/conversa" /> : <Conversa/>}
      </VivoCtx.Provider>);
    }` }, bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
  loader: { '.css': 'empty', '.png': 'dataurl', '.webp': 'dataurl', '.svg': 'dataurl' } });
const arquivo = path.join(dir, 'tela.cjs');
await writeFile(arquivo, outputFiles[0].contents);
globalThis.fetch = async () => { throw new Error('somente fixture de render'); };
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }), location: { hash: '#/conversa' },
  localStorage: { getItem: () => null }, addEventListener() {} };
globalThis.document = { documentElement: { classList: { toggle() {} }, dataset: {}, style: { setProperty() {} } }, querySelector: () => null };
const { render } = (await import(pathToFileURL(arquivo))).default;
function tela(estado, lateral = false, concluido = false) {
  const desde = Date.now() - 7000;
  const eventos = [['turn.start', {}], ['message.user', { text: 'Pedido sintético' }],
    ['model.carga', { modelo, estado, desde }]];
  if (concluido) eventos.push(['turn.end', { reason: 'completed',
    recibo_local: { versao: 1, espera_ms: 7000, pedido_ms: 7100, total_ms: 8200, desfecho: 'pronto' } }]);
  const projecao = projetar(eventos.map(([type, payload], i) => ({ session_id: sessao, turn: 1, seq: i + 1, ts: desde, type, payload })));
  return render(sessao, projecao, { id: modelo, estado, ocupado: false }, lateral);
}
test('janela reaberta mostra a carga original, o alias e Parar', () => {
  const html = tela('starting');
  assert.ok(html.includes('aria-label="Parar a resposta"'));
  assert.ok(/role="status"[^>]*>[^<]*Carregando fixture-a/i.test(html), 'estado acessível da espera');
  assert.ok(/\b7 s\b/.test(html), 'tempo contado desde a observação original');
});
test('rodapé só afirma pronto no estado ready do alias', () => {
  assert.ok(tela('ready', true).includes('fixture-a · pronto'));
  assert.ok(!tela('starting', true).includes('fixture-a · pronto'), 'alias em starting apareceu pronto');
});
test('recibo reaberto exibe espera, primeiro pedido e duração total', () => {
  const html = tela('ready', false, true);
  for (const marco of ['Espera de carga', 'Primeiro pedido', 'Tempo total']) assert.ok(html.includes(marco), marco);
});
