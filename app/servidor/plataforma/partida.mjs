// Onda 19e · a partida da ponte em qualquer computador. Este módulo é o PRIMEIRO import de `koema-ui.mjs`: decide o modo da instância e,
// no modo portátil, aponta para a pasta de dados do app tudo o que tem variável de ambiente, antes de os outros módulos lerem o ambiente.
//
// Três modos:
//   · ensaio   — KOEMA_UI_DADOS definido (testes e prévias): nada muda em relação a antes;
//   · dono     — existe o kernel (`~/.koema/koema.py`) ou opt-in legado CASA_REAL: os caminhos de sempre e a guarda de partida (árvore instalada, serviço do
//                sistema ou KOEMA_UI_CASA_REAL=1);
//   · portátil — computador sem casa da Koema (colega que instalou o app): dados em XDG / %APPDATA%, nada nasce em `~/.koema`.
// A intenção da guarda antiga continua: uma cópia de trabalho não roda contra dados de verdade. No modo portátil a regra é: a pasta de
// dados registra qual árvore é a dona dela (`instalacao.json`); outra árvore só entra se for o app instalado que a subiu.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pastasDoApp } from './pastas.mjs';
import { achar } from './binarios.mjs';
import { veioDoApp } from './do_app.mjs';
import { caminhosKoema } from '../caminhos_koema.mjs';

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const lerJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };

/** Decide o modo e os caminhos. Pura: recebe o ambiente, a casa e `existe`. */
export function decidir({ env = process.env, casa = os.homedir(), plataforma = process.platform, existe = fs.existsSync } = {}) {
  const p = plataforma === 'win32' ? path.win32 : path.posix;
  const pastas = pastasDoApp({ plataforma, env, casa }), casaKoema = p.join(casa, '.koema');
  // Uma pasta .koema vazia não é uma instalação do dono. CASA_REAL mantém o opt-in explícito dos ensaios anteriores.
  const modo = env.KOEMA_UI_DADOS ? 'ensaio' : existe(p.join(casaKoema, 'koema.py')) || env.KOEMA_UI_CASA_REAL === '1' ? 'dono' : 'portatil';
  const portatil = modo === 'portatil';
  return { modo, portatil, pastas, casa,
    dados: env.KOEMA_UI_DADOS || (portatil ? pastas.dados : p.join(casaKoema, 'canvas-v2')),
    casaKoema: portatil ? pastas.dados : casaKoema, // onde moram módulos, forja, melhorias e pareamento
    kernel: portatil ? null : p.join(casaKoema, 'koema.py'),
    hub: portatil ? p.join(pastas.dados, 'memoria') : caminhosKoema({ casa, env, existe, p }).hub,
    decisoes: portatil ? [p.join(pastas.dados, 'decisoes.json')] : null }; // null = os dois lugares de sempre do dono
}

/** O que o modo portátil define no ambiente (só o que ainda não veio definido). → { variável: valor } */
export function ambientePortatil(d) {
  const em = (...p) => path.join(d.dados, ...p);
  return { KOEMA_UI_HUB: d.hub, KOEMA_UI_DECISOES: em('decisoes.json'), KOEMA_UI_EVENTOS: em('logs', 'eventos.jsonl'), KOEMA_HARNESS_DIR: em('harness'),
    KOEMA_MODELOS_DIR: em('modelos'), KOEMA_FLUXOS_DIR: em('fluxos'), KOEMA_UI_INDICE: em('indice_habilidades.tsv'), KOEMA_PREDADOR_CHAVE: em('predador', 'chave'),
    KOEMA_IMAGEM_RAIZ: em('imagem'), KOEMA_GATEWAY_PORT: '9' }; // porta 9: não há serviço central neste computador, e a tela diz "fora do ar" em vez de bater em outra coisa
}

/** A guarda de partida. → null (pode subir) ou o motivo. `aqui` = pasta `servidor/` desta árvore. */
export function conferirPartida(d, { aqui, env = process.env, doApp = veioDoApp() } = {}) {
  if (d.modo === 'ensaio') return null;
  const arvore = real(aqui);
  const recusaCopia = 'a ponte não sobe: esta árvore não é a instalada e não há pasta de dados de ensaio (KOEMA_UI_DADOS). Ela gravaria na casa de verdade. Para ensaio, defina KOEMA_UI_DADOS (e a casa trocada); para usar a casa real de propósito, KOEMA_UI_CASA_REAL=1.';
  if (d.modo === 'dono') {
    if (doApp || env.KOEMA_UI_CASA_REAL === '1' || env.INVOCATION_ID) return null;
    const instalada = real(path.join(d.casa, '.koema/apps-proprios'));
    return arvore === instalada || arvore.startsWith(instalada + path.sep) ? null
      : recusaCopia;
  }
  // Primeira execução portátil é uma escolha explícita do lançador. Uma casa vazia
  // não autoriza uma cópia de trabalho a criar dados nela durante um ensaio.
  if (!doApp && env.KOEMA_UI_PORTATIL !== '1') return recusaCopia + ' Para primeira execução portátil fora do app, KOEMA_UI_PORTATIL=1.';
  const marca = lerJson(path.join(d.dados, 'instalacao.json'));
  if (doApp || !marca || typeof marca.arvore !== 'string' || marca.arvore === arvore) return null;
  return `a ponte não sobe: a pasta de dados deste computador (${d.dados}) pertence a outra instalação do app (${marca.arvore}). Para ensaio, defina KOEMA_UI_DADOS.`;
}

/** Marca a pasta de dados como desta árvore e grava os padrões seguros de quem começa (só o que ainda não existe). Só no modo portátil. */
export function prepararPortatil(d, { aqui, doApp = veioDoApp() } = {}) {
  fs.mkdirSync(d.dados, { recursive: true, mode: 0o700 });
  fs.mkdirSync(d.hub, { recursive: true, mode: 0o700 }); // a memória começa vazia, dentro dos dados do app
  const arq = path.join(d.dados, 'instalacao.json'), marca = lerJson(arq), arvore = real(aqui);
  if (!marca || (doApp && marca.arvore !== arvore)) fs.writeFileSync(arq, JSON.stringify({ arvore, desde: marca?.desde || new Date().toISOString(), pelo_app: doApp }), { mode: 0o600 });
  // "confiar nas pastas" nasce DESLIGADO e sem raiz nenhuma (o padrão do dono é ligado, com as pastas dele)
  const prefs = path.join(d.dados, 'prefs_servidor.json');
  if (!fs.existsSync(prefs)) fs.writeFileSync(prefs, JSON.stringify({ confiarPastasAutomaticamente: false, raizesProjeto: [] }), { mode: 0o600 });
}

// ── o que vale para ESTE processo ───────────────────────────────────────────────────────────────────────────────────────────────────
export const PARTIDA = decidir();
if (PARTIDA.portatil) for (const [k, v] of Object.entries(ambientePortatil(PARTIDA))) if (process.env[k] == null) process.env[k] = v;
/** Programa pelo nome da lista (`binarios.mjs`): no computador do dono devolve o nome de sempre quando a procura não acha (comportamento igual ao de antes). */
export const programa = (id, deSempre = id) => achar(id, { casa: PARTIDA.casa }).caminho || deSempre;
