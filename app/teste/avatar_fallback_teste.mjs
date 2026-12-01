// Onda 18b · AvatarVivo nunca mostra caixa vazia nem imagem quebrada: a imagem do personagem é a base do primeiro quadro (sem lazy),
// o canvas só aparece depois do 1º quadro desenhado, e no Electron (WebGL que não apresenta) fica a imagem com movimento em CSS.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-fallback-'));
after(() => fs.rmSync(pasta, { recursive: true, force: true }));
const saida = await build({ stdin: { contents: `
    import React from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import AvatarVivo, { SEM_WEBGL } from './src/v2/agentes/AvatarVivo';
    import Presenca from './src/v2/koema/Presenca';
    export { SEM_WEBGL };
    export const av = (p) => renderToStaticMarkup(React.createElement(AvatarVivo, { id: 'koema', nome: 'Koema', ...p }));
    export const lateral = () => renderToStaticMarkup(React.createElement(Presenca, { estado: 'silencio', compacta: true }));
`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, jsx: 'automatic', platform: 'node', format: 'esm', write: false, loader: { '.css': 'empty', '.png': 'file', '.webp': 'file' }, outdir: pasta, assetNames: '[name]', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
for (const f of saida.outputFiles) fs.writeFileSync(f.path, f.contents);
const js = saida.outputFiles.find((f) => f.path.endsWith('.js')).path;
globalThis.window = { location: { hash: '#/' }, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }), devicePixelRatio: 1, localStorage: { getItem: () => null }, setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, dispatchEvent() {} };
globalThis.document = { querySelector: () => null, addEventListener() {}, removeEventListener() {}, hidden: false, documentElement: {} };
const carrega = async (ua, nome) => { Object.defineProperty(globalThis, 'navigator', { value: { userAgent: ua }, configurable: true }); const c = path.join(pasta, nome); fs.copyFileSync(js, c); return import(pathToFileURL(c)); };
const chrome = await carrega('Mozilla/5.0 Chrome/157.0', 'chrome.mjs');
const electron = await carrega('Mozilla/5.0 Chrome/138 Electron/37.2.0', 'electron.mjs');

test('Chrome: primeiro quadro já tem a imagem do personagem (sem lazy) e o canvas escondido até o 1º quadro', () => {
  assert.equal(chrome.SEM_WEBGL, false);
  const h = chrome.av({});
  assert.match(h, /<img[^>]+src="[^"]*av_koema_512[^"]*\.png"/);
  assert.doesNotMatch(h, /loading="lazy"/);
  assert.match(h, /<canvas[^>]+av-canvas/);
  assert.doesNotMatch(h, /av-pronto/);
});

test('Electron: só a imagem com movimento CSS, nenhum canvas WebGL', () => {
  assert.equal(electron.SEM_WEBGL, true);
  const h = electron.av({});
  assert.match(h, /av-fallback/);
  assert.match(h, /<img[^>]+av-fb-img/);
  assert.doesNotMatch(h, /<canvas/);
});

test('lateral: ícone de 28 px fixos em linha (contêiner, quadro e avatar), em Chrome e Electron', () => {
  for (const m of [chrome, electron]) {
    const h = m.lateral();
    assert.match(h, /kv-avatar[^"]*"[^>]*style="width:28px;height:28px;flex:0 0 28px"/);
    assert.match(h, /kv-avatar-quadro[^"]*"[^>]*style="width:28px;height:28px"/);
    assert.match(h, /class="av-vivo[^"]*"[^>]*style="width:28px;height:28px;min-width:28px;flex:0 0 28px"/);
    assert.match(h, /kv-status[^>]*>em silêncio|atividade não confirmada/);
  }
});
