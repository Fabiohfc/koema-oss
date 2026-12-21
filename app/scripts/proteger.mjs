#!/usr/bin/env node
// D608 · proteção da ponte (servidor/**) para a versão do app que vai para o time. Três camadas; esta ferramenta faz as
// camadas 1 e 2 (a 3 — conferência de integridade no processo principal — é o patch em
// tmp_testes/onda26d_exp/camada3.patch + scripts/protecao/gerar_manifesto_hash.mjs, chamado à parte no build:time).
//
// Uso:
//   node scripts/proteger.mjs [pasta_de_saida] [--sem-camada2]
// Sem argumento, a saída é build/servidor_protegido/ (o que o script "build:time" do package.json usa). Para testar
// num lugar isolado: node scripts/proteger.mjs /caminho/para/saida/servidor
//
// O que faz, em ordem:
//   1) confere que o mapa de siblings (scripts/protecao/mapa_sibling.mjs) ainda bate com servidor/**
//   2) empacota servidor/koema-ui.mjs com esbuild (bundle+minify+sem comentário+sem mapa), reescrevendo os
//      import.meta.url que apontam para vizinho (camada 1); `plataforma/do_app.mjs` fica de fora do bundle de
//      propósito — é um singleton de módulo compartilhado com entrada_app.mjs (ver plugin_externo_do_app.mjs)
//   3) empacota as duas entradas avulsas que o Electron chama por fora (plataforma/entrada_app.mjs, mcp/stdio.mjs)
//      e minifica o preload modulos/ponte_preload.cjs
//   4) tenta embaralhar os bundles maiores (camada 2) com o javascript-obfuscator de tmp_testes/onda26d_exp/ferramentas;
//      sem ele (ou sem rede), fica só no esbuild e avisa. `plataforma/do_app.mjs` fica de fora da camada 2 de
//      propósito: é importado por NOME (export nomeado) por dois bundles empacotados em separado, e um
//      embaralhador que não enxerga os dois lados do import poderia trocar esse contrato sem avisar
//   5) copia ao lado, sem empacotar, os dados que a ponte lê como texto em tempo de execução (identidade/pacote,
//      modelos/catalogo.semente.json, design/regras, mods/da_casa, plataforma/versao.json, voz/voz_servico.py)
//
// Nada em servidor/**, electron/** nem src/** é alterado por este script: tudo sai só em pasta_de_saida.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { conferirCobertura } from './protecao/mapa_sibling.mjs';
import { pluginSibling } from './protecao/plugin_sibling.mjs';
import { pluginExternalizarDoApp } from './protecao/plugin_externo_do_app.mjs';
import { tentarOfuscar, opcoesPadrao } from './protecao/ofuscar.mjs';
import { opcoesRuntime, copiarRuntimeAprovado } from './protecao/runtime_portatil.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVIDOR = path.join(RAIZ, 'servidor');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const SAIDA = args[0] ? path.resolve(args[0]) : path.join(RAIZ, 'build', 'servidor_protegido');
const runtimePortatil = opcoesRuntime(process.argv.slice(2));
const SEM_CAMADA2 = process.argv.includes('--sem-camada2') || process.env.KOEMA_PROTEGER_CAMADA2 === '0';

const t0 = performance.now();
console.log(`[proteger] raiz=${RAIZ}`);
console.log(`[proteger] saída=${SAIDA}`);

// 1) o mapa de siblings ainda descreve servidor/**?
conferirCobertura(SERVIDOR);
console.log('[proteger] mapa de siblings confere com servidor/**');

fs.rmSync(SAIDA, { recursive: true, force: true });
fs.mkdirSync(SAIDA, { recursive: true });
const shaRuntimePortatil = runtimePortatil
  ? await copiarRuntimeAprovado({ ...runtimePortatil, origem: path.join(RAIZ,'build','runtime-portatil',runtimePortatil.plataforma),
      destino: path.join(SAIDA,'runtime-aprovado') })
  : null;


const BASE_BUILD = {
  bundle: true, platform: 'node', format: 'esm', target: 'node22',
  minify: true, legalComments: 'none', sourcemap: false, write: false, logLevel: 'warning',
  define: { KOEMA_MANIFESTO_RUNTIME_PORTATIL_SHA: JSON.stringify(shaRuntimePortatil) },
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  external: ['@lydell/node-pty', '@babel/parser'], // dependências vão ao lado do servidor protegido
};

async function empacotar(entrada, relSaida, { sibling = false, doAppExterno = null } = {}) {
  const plugins = [];
  if (sibling) plugins.push(pluginSibling(SERVIDOR));
  if (doAppExterno) plugins.push(pluginExternalizarDoApp(doAppExterno));
  const resultado = await esbuild.build({ ...BASE_BUILD, entryPoints: [entrada], plugins });
  if (resultado.outputFiles.length !== 1) throw new Error(`${entrada}: esperava 1 arquivo de saída, veio ${resultado.outputFiles.length}`);
  const texto = resultado.outputFiles[0].text;
  const destino = path.join(SAIDA, relSaida);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  return { texto, destino };
}

async function camada2(texto, rotulo) {
  if (SEM_CAMADA2) return { texto, usada: false, motivo: 'desligada por --sem-camada2' };
  const r = await tentarOfuscar(texto, opcoesPadrao());
  if (!r.ok) { console.warn(`[proteger] camada 2 (${rotulo}): ${r.motivo} — ficou só com a camada 1 (esbuild)`); return { texto, usada: false, motivo: r.motivo }; }
  console.log(`[proteger] camada 2 (${rotulo}): ofuscado em ${r.ms.toFixed(0)} ms (${texto.length} → ${r.texto.length} bytes)`);
  return { texto: r.texto, usada: true, ms: r.ms };
}

const estat = {};
{
  const { texto, destino } = await empacotar(path.join(RAIZ, 'scripts', 'koema-opendesign-agent.mjs'), 'koema-opendesign-agent.mjs');
  fs.writeFileSync(destino, texto);
}
// adaptador ACP que o OpenBot (nightly-labs) roda com o bun do pacote: arquivo avulso, só camada 1 (electron/openbot-runtime.ts)
{
  const { texto, destino } = await empacotar(path.join(SERVIDOR, 'koema-openbot-acp.mjs'), 'koema-openbot-acp.mjs');
  fs.writeFileSync(destino, texto);
}

// 2) a ponte inteira, num arquivo só, no MESMO lugar de sempre (servidor/koema-ui.mjs) — os import.meta.url de
//    módulo inlinado que apontavam para vizinho foram reescritos pelo plugin antes do bundle. do_app.mjs fica
//    de fora (singleton compartilhado com entrada_app.mjs — ver cabeçalho).
{
  const { texto: camada1, destino } = await empacotar(path.join(SERVIDOR, 'koema-ui.mjs'), 'koema-ui.mjs', { sibling: true, doAppExterno: './plataforma/do_app.mjs' });
  const c2 = await camada2(camada1, 'koema-ui.mjs');
  fs.writeFileSync(destino, c2.texto);
  estat.koemaUi = { origemBytes: fs.statSync(path.join(SERVIDOR, 'koema-ui.mjs')).size, camada1Bytes: camada1.length, finalBytes: c2.texto.length, camada2: c2.usada };
}

// 3) as duas entradas que o Electron chama por fora da ponte, no mesmo lugar relativo de sempre
{
  const { texto: camada1, destino } = await empacotar(path.join(SERVIDOR, 'plataforma', 'entrada_app.mjs'), path.join('plataforma', 'entrada_app.mjs'), { doAppExterno: './do_app.mjs' });
  const c2 = await camada2(camada1, 'plataforma/entrada_app.mjs');
  fs.writeFileSync(destino, c2.texto);
}
{
  const { texto: camada1, destino } = await empacotar(path.join(SERVIDOR, 'mcp', 'stdio.mjs'), path.join('mcp', 'stdio.mjs'));
  const c2 = await camada2(camada1, 'mcp/stdio.mjs');
  fs.writeFileSync(destino, c2.texto);
}

// do_app.mjs: arquivo próprio, só camada 1 (minify), de propósito sem camada 2 — ver cabeçalho do arquivo.
{
  const { texto, destino } = await empacotar(path.join(SERVIDOR, 'plataforma', 'do_app.mjs'), path.join('plataforma', 'do_app.mjs'));
  fs.writeFileSync(destino, texto);
}

// preload (.cjs) carregado pelo Electron por CAMINHO (webPreferences.preload), não por import: fica como arquivo
// de verdade no disco, só minificado (require('electron') precisa continuar como está — não é bundle, é 1 arquivo).
{
  const origem = fs.readFileSync(path.join(SERVIDOR, 'modulos', 'ponte_preload.cjs'), 'utf8');
  const { code } = await esbuild.transform(origem, { loader: 'js', minify: true, legalComments: 'none', platform: 'node', format: 'cjs' });
  const destino = path.join(SAIDA, 'modulos', 'ponte_preload.cjs');
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, code);
}

// 5) dados lidos como texto em tempo de execução: ficam ao lado, sem empacotar nem embaralhar (são dado, não código).
const DADOS_AO_LADO = [
  'identidade/pacote',
  'design/regras',
  'estudio/od', // Estúdio: arquivos do OpenDesign lidos como texto (LICENSE + NOTICE juntos)
  path.join('estudio', 'marca', 'templates'), // kit de marca do OD (brand-kit.html) lido por kit-render.mjs
  path.join('modelos', 'catalogo.semente.json'),
  'mods/da_casa',
  path.join('plataforma', 'versao.json'),
  path.join('voz', 'voz_servico.py'),
  path.join('assinaturas', 'koema-gemini'), // o dispatcher o chama por exec, fora do bundle
  path.join('capacidades', 'executor_filho.cjs'), // TIME-PORTATIL 1.1.4 (7.2): roda como processo ou thread, por caminho, fora do bundle
];
for (const rel of DADOS_AO_LADO) {
  const origem = path.join(SERVIDOR, rel), destino = path.join(SAIDA, rel);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.cpSync(origem, destino, { recursive: true });
}
// TIME-PORTATIL 1.1.4 (7.2): o pacote do time não leva node_modules; o QuickJS-WASM (MIT) vai ao lado do executor, inteiro e sem mexer.
{ const qjs = path.join(SERVIDOR, '..', 'node_modules', '@tootallnate', 'quickjs-emscripten');
  fs.cpSync(qjs, path.join(SAIDA, 'capacidades', 'quickjs'), { recursive: true }); }
// Onda 3 · o parser usado pelo StandaloneBundler fica dentro da árvore lida pelo servidor protegido.
{ const parser = path.join(RAIZ, 'node_modules', '@babel', 'parser');
  fs.cpSync(parser, path.join(SAIDA, 'node_modules', '@babel', 'parser'), { recursive: true }); }
// Terminal sem tmux (plataforma/terminal_app.mjs): node-pty + binário de cada plataforma do pacote (o build não distingue alvo).
// Ficam em servidor/node_modules/@lydell/, onde o require do bundle (servidor/koema-ui.mjs) procura. Faltando, o app cai no modo linha.
for (const p of ['node-pty', 'node-pty-win32-x64', 'node-pty-linux-x64']) {
  const origem = path.join(RAIZ, 'node_modules', '@lydell', p);
  if (fs.existsSync(origem)) fs.cpSync(origem, path.join(SAIDA, 'node_modules', '@lydell', p), { recursive: true, dereference: true });
  else console.warn(`[proteger] @lydell/${p} ausente: o terminal sem tmux fica em modo linha`);
}

const ms = performance.now() - t0;
console.log(`[proteger] pronto em ${ms.toFixed(0)} ms`);
console.log(`[proteger] servidor/koema-ui.mjs: ${estat.koemaUi.origemBytes} → ${estat.koemaUi.finalBytes} bytes (camada 2 ${estat.koemaUi.camada2 ? 'aplicada' : 'NÃO aplicada'})`);
fs.writeFileSync(path.join(SAIDA, '..', 'proteger_stats.json'), JSON.stringify({ ...estat, ms, saida: SAIDA, semCamada2: SEM_CAMADA2 }, null, 2));
