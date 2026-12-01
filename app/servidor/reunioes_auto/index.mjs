// Onda 33r (item 2) · liga o detector automático à ponte: sinais (microfone em uso + janela de chamada conhecida),
// config (modo/consentimento/proibidos), e a gravação de verdade (Linux, por enquanto — ver RELATORIO.md sobre
// Windows). SEM agenda nesta rodada (item 2c): não li `koema_tela.py` (só `koema_reuniao.py` e `reuniao_cleanroom/`,
// os dois caminhos autorizados) e não sei se a porta 8792 da ferramenta expõe agenda por HTTP — não inventei uma
// rota; o título vem do app de chamada detectado, ou genérico.
import { recusa, tenta } from '../onda2/comum.mjs';
import { criarDetector } from './detector.mjs';
import { criarSinalMic } from './sinais.mjs';
import { janelaConhecida } from './apps_chamada.mjs';
import { lerConfigAuto, gravarConfigAuto, horaProibidaAgora, appProibido, MODOS } from './config.mjs';
import { iniciarGravacaoLinux, fontePadraoMic } from './gravador_linux.mjs';
import fs from 'node:fs';
import path from 'node:path';

// WAV válido, 0 amostras (cabeçalho de 44 bytes) — usado SÓ em `ensaio` (ver `aoComecar`): a gravação de verdade
// (pw-record) nunca roda em ensaio, pra não chegar perto de dispositivo nenhum do dono; o motor de voz simulado do
// ensaio (vozSimulada, servidor/ensaio_modulos.mjs) não liga para o conteúdo do áudio, só o tamanho em bytes.
const WAV_VAZIO = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt '), Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 0x80, 0x3e, 0, 0, 0, 0x7d, 0, 0, 2, 0, 16, 0]), Buffer.from('data'), Buffer.alloc(4)]);

// Onda 33r: a lista de janelas abertas não vem de dentro deste processo (a ponte roda como processo utilitário do
// Electron, sem acesso a desktopCapturer — isso só existe no processo principal/renderer). O caminho mais simples,
// sem tocar em electron/main.ts: a TELA já alcança `desktopCapturer.getSources()` por IPC já existente
// ('get-screens', electron/preload.ts) e manda os nomes para cá por POST. Dado que passa (mais de `relogioMs`
// desatualizado conta como "não sei", nunca como "sinal ligado") — se a tela parar de mandar, o sinal cai sozinho.
const RELOGIO_JANELAS_MS = 15_000;

/** `ensaio`: liga a rota de simulação (sem ela, sinais só vêm de verdade). `fonteMicForcada`/`monitorSistemaForcado`:
 *  só para a PROVA REAL (teste/reunioes_auto_pipewire_teste.mjs) — aponta a gravação para dispositivos de mentira
 *  do próprio teste em vez do padrão do dono; em produção ficam null e o padrão de verdade é usado. */
export function criarReuniaoAutomatica({ reunioes, arquivoConfig, plataforma = process.platform,
  confirmaS = 8, semMicS = 60, ensaio = false, agora = Date.now, fonteMicForcada = null, monitorSistemaForcado = null }) {
  const sim = { mic: false, app: null }; // só lido quando `ensaio`
  const sinalMicReal = criarSinalMic({ plataforma });
  async function sinalMic() { if (ensaio) return sim.mic; const r = await sinalMicReal(); return r.emUso === true; }
  let janelas = { nomes: [], em: 0 };
  let appDetectado = null;
  async function sinalApp() {
    if (ensaio) { appDetectado = sim.app ? { id: sim.app, nome: sim.app } : null; return Boolean(appDetectado); }
    if (agora() - janelas.em > RELOGIO_JANELAS_MS) { appDetectado = null; return false; }
    const cfg = lerConfigAuto(arquivoConfig);
    appDetectado = janelaConhecida(janelas.nomes, { ignorar: cfg.programas_proibidos });
    return Boolean(appDetectado);
  }
  let atual = null; // { id, pasta, gravacao } enquanto grava de verdade

  // R1 (D781): a agenda também grava por aqui, com o título da reunião marcada; `origem` diz quem começou (a faixa mostra o título).
  async function aoComecar({ titulo: tituloAgenda = null, origem = 'detector' } = {}) {
    const cfg = lerConfigAuto(arquivoConfig);
    const titulo = tituloAgenda || (appDetectado?.nome ? `Reunião automática (${appDetectado.nome})` : 'Reunião automática');
    const r = reunioes.iniciarPastaTrilhas({ titulo, confidencial: false });
    if (plataforma === 'linux') {
      try {
        if (ensaio) {
          // Teste de tela: exercita o estado de ponta a ponta (detector → armazenamento → transcrição simulada →
          // fusão) sem chegar perto do PipeWire de verdade — a prova REAL de gravação é separada (RELATORIO.md).
          fs.writeFileSync(path.join(r.pastaAbsoluta, 'audio.wav'), WAV_VAZIO);
          fs.writeFileSync(path.join(r.pastaAbsoluta, 'audio_sistema.wav'), WAV_VAZIO);
          atual = { id: r.id, pasta: r.pasta, gravacao: { parar: async () => ({}) }, apagarAudioDepois: cfg.apagar_audio_depois, desde: agora(), origem, titulo };
        } else {
          const fonteMic = fonteMicForcada || await fontePadraoMic();
          const gravacao = iniciarGravacaoLinux({ pasta: r.pastaAbsoluta, fonteMic, monitorSistema: monitorSistemaForcado });
          atual = { id: r.id, pasta: r.pasta, gravacao, apagarAudioDepois: cfg.apagar_audio_depois, desde: agora(), origem, titulo };
        }
      } catch (e) {
        reunioes.descartarPastaTrilhas(r.id); // não deu para gravar de verdade: não deixa uma reunião vazia na lista
        atual = null; throw e;
      }
    } else {
      // Windows/macOS: gravação automática pelo processo da ponte não está implementada nesta rodada (precisaria do
      // processo principal do Electron para o loopback — ver RELATORIO.md, item 1). Não finge: descarta a pasta.
      reunioes.descartarPastaTrilhas(r.id); atual = null;
      throw Object.assign(new Error(`gravação automática ainda não existe para "${plataforma}" (só Linux nesta rodada)`), { status: 501 });
    }
    return r.pasta;
  }
  async function aoParar() {
    if (!atual) return;
    const { id, gravacao, apagarAudioDepois } = atual; atual = null;
    await gravacao.parar();
    await reunioes.transcreverTrilhas(id, { apagarAudioDepois });
  }
  const detector = criarDetector({
    sinalMic, sinalApp, confirmaS, semMicS,
    modo: () => lerConfigAuto(arquivoConfig).modo,
    proibidoAgora: () => { const cfg = lerConfigAuto(arquivoConfig); return atual?.origem === 'agenda' || horaProibidaAgora(cfg) || appProibido(cfg, appDetectado?.id); }, // R1: gravando pela agenda, o detector não abre outra
    aoComecar: () => aoComecar().catch((e) => { tenta(() => console.error('[reunioes_auto]', e.message)); return null; }),
    aoParar: () => aoParar().catch((e) => tenta(() => console.error('[reunioes_auto] ao parar:', e.message))),
  });
  let intervalo = null;
  return {
    detector, MODOS,
    iniciar(poll = 5000) { if (!intervalo) intervalo = setInterval(() => { detector.tique().catch(() => {}); }, poll).unref(); },
    parar() { clearInterval(intervalo); intervalo = null; },
    estado() { const daAgenda = atual?.origem === 'agenda'; return { estado: daAgenda ? 'gravando' : detector.estado(), gravando: Boolean(atual), pasta: atual?.pasta ?? null, desde: atual?.desde ?? null, origem: atual?.origem ?? null, titulo: atual?.titulo ?? null, app_detectado: appDetectado?.id ?? null, config: lerConfigAuto(arquivoConfig) }; },
    configurar(corpo) { return { feito: 'configuração do modo automático de reuniões', config: gravarConfigAuto(arquivoConfig, corpo || {}) }; },
    naoGravarEsta: async () => { if (atual?.origem === 'agenda') { await aoParar(); return { feito: 'gravação desta reunião encerrada' }; } detector.naoGravarEsta(); return { feito: 'esta chamada não será gravada' }; },
    confirmarInicio: async () => { await detector.confirmarInicio(); return { feito: 'gravação automática confirmada' }; },
    recusarInicio() { detector.recusarInicio(); return { feito: 'gravação automática recusada' }; },
    pararAgora: async () => { if (atual?.origem === 'agenda') await aoParar(); else await detector.pararAgora(); return { feito: 'gravação automática encerrada' }; },
    // R1 (D781): o agendador da agenda (servidor/reunioes_cal/agenda.mjs) usa este gravador; uma gravação por vez, de qualquer origem.
    gravadorDaAgenda: {
      ocupado: () => Boolean(atual) || detector.estado() === 'gravando',
      comecar: async ({ titulo }) => { if (atual || detector.estado() === 'gravando') recusa(409, 'já há uma gravação em curso'); return aoComecar({ titulo, origem: 'agenda' }); },
      parar: async () => { if (atual?.origem === 'agenda') await aoParar(); },
    },
    // A tela manda os nomes das janelas abertas (ela já tem o IPC 'get-screens'; nada novo no Electron). Lista
    // grande demais ou item não-string é ignorado, não é erro: quem manda errado só perde o sinal (b), nunca quebra.
    atualizarJanelas(nomes) { janelas = { nomes: Array.isArray(nomes) ? nomes.filter((n) => typeof n === 'string').slice(0, 200) : [], em: agora() }; return { feito: 'janelas abertas atualizadas' }; },
    // Só existe (e só a rota liga) em instância de ensaio: simula os dois sinais sem tocar no sistema de verdade.
    simular: ensaio ? ({ mic, app } = {}) => { if (typeof mic === 'boolean') sim.mic = mic; if (app === null || typeof app === 'string') sim.app = app; return { feito: 'sinal simulado', sim }; } : null,
  };
}

export function registrarReuniaoAutomatica(roteador, auto) {
  roteador.leitura('/api/k/reunioes/auto/estado', () => auto.estado());
  roteador.escrita('/api/k/reunioes/auto/configurar', (c) => auto.configurar(c));
  roteador.escrita('/api/k/reunioes/auto/nao-gravar-esta', () => auto.naoGravarEsta());
  roteador.escrita('/api/k/reunioes/auto/confirmar', () => auto.confirmarInicio());
  roteador.escrita('/api/k/reunioes/auto/recusar', () => auto.recusarInicio());
  roteador.escrita('/api/k/reunioes/auto/parar', () => auto.pararAgora());
  roteador.escrita('/api/k/reunioes/auto/janelas', (c) => auto.atualizarJanelas(c?.nomes));
  if (auto.simular) roteador.escrita('/api/k/reunioes/auto/simular', (c) => auto.simular(c));
  else roteador.escrita('/api/k/reunioes/auto/simular', () => recusa(404, 'só existe em instância de ensaio'));
}
