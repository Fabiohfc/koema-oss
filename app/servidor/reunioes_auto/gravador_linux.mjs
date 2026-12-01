// Onda 33r (item 1, Linux) · grava as duas trilhas (microfone + sistema) por `pw-record`, igual na ideia a
// ~/.koema/tools/koema_reuniao.py#TrilhaPW (lido nesta rodada, não copiado — escrito do zero aqui, de Node em vez
// de Python). O monitor do PipeWire entrega quadros mesmo em silêncio (comentário da própria ferramenta de
// referência), então as duas trilhas nascem alinhadas pelo mesmo instante sem precisar preencher zeros — a lição
// do preenchimento por zeros é do loopback WASAPI do Windows, que PERDE quadro quando nada toca; não se aplica aqui.
// Inteiramente no processo da ponte (sem Electron, sem getUserMedia): `pw-record` é um programa comum do PipeWire,
// nenhum driver novo, nenhuma dependência nova.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { roda as rodaPadrao } from '../onda2/comum.mjs';

const PULA_MIC = ['steam', 'virtual', 'cable', 'voicemeeter']; // mesma lista (MIC_SKIP) da ferramenta de referência

/** `linhas` = saída de `pactl list sources short` (uma linha por fonte: id\tnome\t...). Evita o padrão quando o
 *  nome bate com PULA_MIC (mic virtual mudo); senão usa o padrão (null = pw-record decide sozinho). */
export function escolheFonteMic(linhasPactlSourcesShort, nomePadrao) {
  const bate = (n) => PULA_MIC.some((s) => String(n || '').toLowerCase().includes(s));
  if (!nomePadrao || !bate(nomePadrao)) return nomePadrao || null;
  const linhas = String(linhasPactlSourcesShort || '').trim().split('\n').filter(Boolean);
  for (const l of linhas) {
    const nome = l.split('\t')[1];
    if (nome && !bate(nome) && !nome.endsWith('.monitor')) return nome;
  }
  return nomePadrao; // nada melhor achado: segue com o padrão (mudo), mas não trava
}
export async function fontePadraoMic({ roda = rodaPadrao } = {}) {
  const def = await roda('pactl', ['get-default-source']);
  const lista = await roda('pactl', ['list', 'sources', 'short']);
  return escolheFonteMic(lista.ok ? lista.saida : '', def.ok ? def.saida.trim() : null);
}

function pwRecord(args, arquivo) {
  const p = spawn('pw-record', args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let erro = '';
  p.stderr.on('data', (d) => { erro += d; });
  const saiu = new Promise((ok) => p.once('exit', ok));
  return { p, arquivo, erro: () => erro, saiu };
}
// ACHADO REAL (prova ao vivo, PipeWire desta máquina): `pw-record --target <sink>.monitor` (nome estilo Pulse, com
// o sufixo `.monitor`) devolve RUÍDO alto, não a trilha de verdade — reproduz até com o sink vazio, sem nada
// tocando (confirmado isolando fora da gravação de produção: nunca é o microfone real do dono, é lixo de buffer
// deste `pw-record`/versão de PipeWire com esse nome). A forma nativa que REALMENTE funciona (confirmado: silêncio
// limpo até algo tocar, depois a fala certa) é `--target <nome cru, sem ".monitor">` + a propriedade
// `stream.capture.sink = true`. Esta função nunca passa `.monitor` pro `pw-record`: se o alvo vier com esse sufixo
// (só acontece no teste real, que simula o sink do sistema/microfone com um sink nulo), traduz sozinha pra forma
// nativa — em produção (`fonteMic` de verdade vem de `fontePadraoMic()`, nunca termina em ".monitor") o
// comportamento não muda em nada.
function alvoPwRecord(alvo) {
  if (!alvo) return [];
  if (alvo.endsWith('.monitor')) return ['--target', alvo.slice(0, -'.monitor'.length), '-P', '{ stream.capture.sink = true }'];
  return ['--target', alvo];
}
/** `fonteMic`: nome ou serial do dispositivo (null = o que `pw-record` decidir; melhor passar o de
 *  `fontePadraoMic()`, que já pula mic virtual mudo). `monitorSistema`: só para TESTE — aponta para um monitor
 *  específico (ex.: um sink nulo só do teste) em vez do sink PADRÃO do dono; em produção fica null, e `pw-record`
 *  grava o monitor do que já é o sink padrão (`stream.capture.sink = true`, nunca escolhido por este código — é o
 *  que o PipeWire já considera "padrão" no computador). `pasta`: já existe (nasceu em
 *  `armazenamento.criarPastaVazia()`) — os nomes `audio.wav`/`audio_sistema.wav` são os que `criarArmazenamentoLocal`
 *  já espera (mesma convenção da reunião importada/gravada de trilha única). Devolve `{arqMic, arqSistema, parar()}`. */
export function iniciarGravacaoLinux({ pasta, fonteMic = null, monitorSistema = null }) {
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const arqMic = path.join(pasta, 'audio.wav'), arqSistema = path.join(pasta, 'audio_sistema.wav');
  const base = ['--rate', '16000', '--channels', '1', '--format', 's16'];
  const mic = pwRecord([...base, ...alvoPwRecord(fonteMic), arqMic], arqMic);
  const sistema = pwRecord([...base, ...(monitorSistema ? alvoPwRecord(monitorSistema) : ['-P', '{ stream.capture.sink = true }']), arqSistema], arqSistema);
  let parado = false;
  return {
    arqMic, arqSistema,
    vivo: () => mic.p.exitCode == null && sistema.p.exitCode == null,
    async parar() {
      if (parado) return { arqMic, arqSistema };
      parado = true;
      for (const t of [mic, sistema]) if (t.p.exitCode == null) t.p.kill('SIGINT'); // SIGINT fecha o cabeçalho do WAV (igual à referência)
      await Promise.all([mic.saiu, sistema.saiu]);
      return { arqMic, arqSistema, erroMic: mic.erro(), erroSistema: sistema.erro() };
    },
  };
}
