// Onda 33r · modo automático de Reuniões, unidade. Rodar: node --test teste/reunioes_auto_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fundir, fracaoContida, ehEco } from '../servidor/reunioes_auto/eco.mjs';
import { criarDetector } from '../servidor/reunioes_auto/detector.mjs';
import { janelaConhecida, PROGRAMAS_CHAMADA } from '../servidor/reunioes_auto/apps_chamada.mjs';
import { parseiaRegQuery, sinalMicLinux, sinalMicWindows, criarSinalMic } from '../servidor/reunioes_auto/sinais.mjs';
import { lerConfigAuto, gravarConfigAuto, horaProibidaAgora, appProibido, MODOS } from '../servidor/reunioes_auto/config.mjs';
import { escolheFonteMic } from '../servidor/reunioes_auto/gravador_linux.mjs';
import { criarReuniaoAutomatica, registrarReuniaoAutomatica } from '../servidor/reunioes_auto/index.mjs';
import { criarReunioes } from '../servidor/reunioes.mjs';

const T = () => fs.mkdtempSync(path.join(os.tmpdir(), 'reunioes-auto-'));
const aguarda = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- item 1: fusão + eco (mesmos 3 casos do selfcheck de ~/.koema/tools/koema_reuniao.py, lido não copiado) ----------
test('fundir: eco do microfone (mesmo início) é descartado; o resto fica e junta falas seguidas', () => {
  const sistema = [{ ini: 0, fim: 3, txt: 'bom dia a todos vamos comecar' }, { ini: 10, fim: 12, txt: 'qual o numero de setembro' }];
  const mic = [{ ini: 0.2, fim: 3.1, txt: 'bom dia a todos vamos comecar' }, // eco do sistema
    { ini: 5, fim: 8, txt: 'eu fecho o numero ate sexta' }, { ini: 8.5, fim: 9.5, txt: 'combinado' }];
  const f = fundir(mic, sistema);
  assert.deepEqual(f.map((s) => s.quem), ['Outros', 'Você', 'Outros']);
  assert.equal(f[1].txt, 'eu fecho o numero ate sexta combinado');
});
test('fundir: eco é só o COMEÇO de uma fala longa dos outros (caso real do teste ao vivo de 13/10)', () => {
  const longa = [{ ini: 3, fim: 20, txt: 'o denny foi como eu sai da reuniao de feliz as mensagens que passei no momento para tpg e isso bem contente o unico que aconteceu foi o seguinte' }];
  const f = fundir([{ ini: 3, fim: 6, txt: 'o denny foi como eu sai da reuniao dele' }], longa);
  assert.deepEqual(f.map((s) => s.quem), ['Outros']);
});
test('fundir: microfone falando POR CIMA de uma fala longa não relacionada sobrevive (não é eco)', () => {
  const longa = [{ ini: 3, fim: 20, txt: 'o denny foi como eu sai da reuniao de feliz as mensagens que passei no momento para tpg e isso bem contente o unico que aconteceu foi o seguinte' }];
  const f = fundir([{ ini: 5, fim: 6, txt: 'concordo pode seguir' }], longa);
  assert.deepEqual(f.map((s) => s.quem), ['Outros', 'Você']);
});
test('fracaoContida/ehEco: fração é de palavras, não de caracteres; sem sobreposição no tempo não é eco', () => {
  assert.equal(fracaoContida('', 'qualquer coisa'), 0);
  assert.ok(fracaoContida('bom dia', 'bom dia a todos') >= 0.99);
  assert.ok(fracaoContida('bomdia', 'bom dia a todos') < 0.6, 'por caractere passaria; por palavra, não');
  assert.equal(ehEco({ ini: 100, fim: 102, txt: 'bom dia' }, [{ ini: 0, fim: 3, txt: 'bom dia' }]), false, 'mesmo texto, sem sobrepor no tempo: não é eco');
});
test('fundir: trilha vazia ou sem fala não quebra; falas sem texto são ignoradas', () => {
  assert.deepEqual(fundir([], []), []);
  assert.deepEqual(fundir([{ ini: 0, fim: 1, txt: '' }], [{ ini: 0, fim: 1, txt: '   ' }]), []);
});

// ---------- item 2a: sinal de microfone em uso ----------
test('sinais: parseiaRegQuery acha quem está usando o microfone AGORA (LastUsedTimeStop=0x0) e ignora NonPackaged', () => {
  const saida = [
    'HKEY_CURRENT_USER\\...\\microphone',
    '',
    'HKEY_CURRENT_USER\\...\\microphone\\NonPackaged',
    '',
    'HKEY_CURRENT_USER\\...\\microphone\\Microsoft.Teams_8wekyb3d8bbwe',
    '    LastUsedTimeStart    REG_QWORD    0x1dc00000000',
    '    LastUsedTimeStop    REG_QWORD    0x0',
    '',
    'HKEY_CURRENT_USER\\...\\microphone\\NonPackaged\\C:#Program Files#Zoom#bin#Zoom.exe',
    '    LastUsedTimeStop    REG_QWORD    0x0',
    '',
    'HKEY_CURRENT_USER\\...\\microphone\\Discord.exe',
    '    LastUsedTimeStop    REG_QWORD    0x1dc00000050', // já parou (não é 0)
  ].join('\n');
  assert.deepEqual(parseiaRegQuery(saida).sort(), ['Microsoft.Teams_8wekyb3d8bbwe', 'Zoom.exe'].sort());
});
test('sinais: sinalMicLinux lê pactl, ignora o próprio processo e devolve "indisponível" sem pactl', async () => {
  const roda1 = async () => ({ ok: true, saida: 'application.name = "Zoom"\napplication.name = "koema-canvas"\n' });
  assert.deepEqual((await sinalMicLinux({ roda: roda1 })), { disponivel: true, emUso: true, por: ['Zoom'] });
  const roda2 = async () => ({ ok: true, saida: 'application.name = "koema-canvas"\n' });
  assert.equal((await sinalMicLinux({ roda: roda2 })).emUso, false);
  const roda3 = async () => ({ ok: false, erro: 'pactl: comando não encontrado' });
  assert.deepEqual((await sinalMicLinux({ roda: roda3 })).disponivel, false);
});
test('sinais: sinalMicWindows usa o parser acima; criarSinalMic despacha pela plataforma e avisa quando não suportada', async () => {
  const roda = async () => ({ ok: true, saida: 'HKEY_CURRENT_USER\\...\\microphone\\Zoom.exe\n    LastUsedTimeStop    REG_QWORD    0x0\n' });
  assert.equal((await sinalMicWindows({ roda })).emUso, true);
  const semLinux = criarSinalMic({ plataforma: 'linux', roda: async () => ({ ok: true, saida: '' }) });
  assert.equal((await semLinux()).disponivel, true);
  const semWin = criarSinalMic({ plataforma: 'win32', roda: async () => ({ ok: true, saida: '' }) });
  assert.equal((await semWin()).disponivel, true);
  const macos = criarSinalMic({ plataforma: 'darwin' });
  assert.match((await macos()).motivo, /sem sinal de microfone em uso/);
});

// ---------- item 2b: janela/app de chamada conhecido ----------
test('apps_chamada: acha Teams/Zoom/etc por nome de janela; ignora os da lista de nunca-gravar; null sem nenhum', () => {
  assert.equal(janelaConhecida(['Reunião - Microsoft Teams', 'Terminal']).id, 'teams');
  assert.equal(janelaConhecida(['Zoom Meeting']).id, 'zoom');
  assert.equal(janelaConhecida(['Zoom Meeting'], { ignorar: ['zoom'] }), null);
  assert.equal(janelaConhecida(['Terminal', 'Firefox']), null);
  assert.equal(janelaConhecida([]), null);
  assert.ok(PROGRAMAS_CHAMADA.length >= 5);
});

// ---------- item 1: escolher a fonte do microfone pula virtual/mudo (mesma lista MIC_SKIP da referência) ----------
test('gravador_linux: escolheFonteMic pula mic virtual/mudo (steam/virtual/cable/voicemeeter) e acha outro real', () => {
  const linhas = '1\tSteam Streaming Microphone\tmodule-null-sink.c\ts16le 1ch 48000Hz\tSUSPENDED\n2\talsa_input.usb-Blue_Microphones\tmodule-alsa-card.c\ts16le 2ch 48000Hz\tSUSPENDED\n3\tmonitor.output\tx\tx\tx\n';
  assert.equal(escolheFonteMic(linhas, 'Steam Streaming Microphone'), 'alsa_input.usb-Blue_Microphones');
  assert.equal(escolheFonteMic(linhas, 'alsa_input.usb-Blue_Microphones'), 'alsa_input.usb-Blue_Microphones', 'padrão já bom: não mexe');
  assert.equal(escolheFonteMic('', 'CABLE Input'), 'CABLE Input', 'nada melhor achado: segue com o padrão');
  assert.equal(escolheFonteMic('qualquer coisa', null), null);
});

// ---------- item 3: configuração/consentimento ----------
test('config: nasce desligado; valida modo/programa/horário; não grava nada torto', () => {
  const arq = path.join(T(), 'a', 'auto.json');
  assert.deepEqual(lerConfigAuto(arq), { modo: 'desligado', programas_proibidos: [], horarios_proibidos: [], apagar_audio_depois: true });
  assert.throws(() => gravarConfigAuto(arq, { modo: 'xis' }), /modo inválido/);
  assert.throws(() => gravarConfigAuto(arq, { modo: 'sempre', programas_proibidos: ['nao-existe'] }), /programa proibido/);
  assert.throws(() => gravarConfigAuto(arq, { modo: 'sempre', horarios_proibidos: [{ inicio: '25:00', fim: '10:00' }] }), /horário inválido/);
  const ok = gravarConfigAuto(arq, { modo: 'perguntar', programas_proibidos: ['slack'], horarios_proibidos: [{ inicio: '22:00', fim: '07:00' }], apagar_audio_depois: false });
  assert.deepEqual(ok, { modo: 'perguntar', programas_proibidos: ['slack'], horarios_proibidos: [{ inicio: '22:00', fim: '07:00' }], apagar_audio_depois: false });
  assert.deepEqual(lerConfigAuto(arq), ok, 'persiste e uma segunda leitura (app reaberto) lê igual');
  assert.ok(MODOS.includes('sempre'));
});
test('config: horário proibido atravessa a meia-noite; programa proibido só quando é o detectado', () => {
  const cfg = { horarios_proibidos: [{ inicio: '22:00', fim: '07:00' }], programas_proibidos: ['slack'] };
  assert.equal(horaProibidaAgora(cfg, new Date(2026, 0, 1, 23, 0)), true);
  assert.equal(horaProibidaAgora(cfg, new Date(2026, 0, 1, 3, 0)), true);
  assert.equal(horaProibidaAgora(cfg, new Date(2026, 0, 1, 12, 0)), false);
  assert.equal(appProibido(cfg, 'slack'), true);
  assert.equal(appProibido(cfg, 'teams'), false);
  assert.equal(appProibido(cfg, null), false);
});

// ---------- item 2: o detector (estado puro, relógio e sinais injetados — sem esperar nada de verdade) ----------
function relogioFalso(t0 = 0) { let t = t0; return { agora: () => t, avanca: (ms) => { t += ms; } }; }
test('detector: desligado nunca grava; "sempre" grava depois de confirmaS e para 60s depois do microfone livre', async () => {
  const r = relogioFalso();
  let gravando = 0, parando = 0;
  const sinal = { mic: false };
  const d = criarDetector({ sinalMic: () => sinal.mic, agora: r.agora, confirmaS: 8, semMicS: 60, modo: () => 'desligado', aoComecar: () => { gravando++; return 'x'; }, aoParar: () => { parando++; } });
  sinal.mic = true;
  for (let i = 0; i < 20; i++) { r.avanca(1000); await d.tique(); }
  assert.equal(gravando, 0, 'desligado: nunca liga sozinho');
});
// `desdeSinal` nasce no PRIMEIRO tique com sinal (igual a agora() daquele tique): por isso sempre precisa de pelo
// menos dois tiques para cruzar o limiar (o primeiro só marca o início da contagem, com diferença 0).
test('detector: modo "sempre" — confirma por confirmaS segundos seguidos, grava, e para 60s depois do mic livre', async () => {
  const r = relogioFalso();
  let comecos = 0, paradas = 0;
  const sinal = { mic: false };
  const modo = { v: 'sempre' };
  const d = criarDetector({ sinalMic: () => sinal.mic, agora: r.agora, confirmaS: 8, semMicS: 60, modo: () => modo.v, aoComecar: () => { comecos++; }, aoParar: () => { paradas++; } });
  sinal.mic = true;
  for (let i = 0; i < 8; i++) { r.avanca(1000); assert.equal(await d.tique(), 'confirmando'); } // 1..8s: ainda não fechou os 8s inteiros
  r.avanca(1000); // 9s desde o início da contagem (1s + 8s)
  assert.equal(await d.tique(), 'gravando'); assert.equal(comecos, 1);
  for (let i = 0; i < 5; i++) { r.avanca(10000); assert.equal(await d.tique(), 'gravando'); } // mic continua em uso: não para
  sinal.mic = false;
  for (let i = 0; i < 59; i++) { r.avanca(1000); assert.equal(await d.tique(), 'gravando', `${i}s sem mic ainda não chegou a 60s`); }
  r.avanca(2000); // passou de 60s livre
  assert.equal(await d.tique(), 'ocioso'); assert.equal(paradas, 1);
});
test('detector: mic volta antes de completar 60s livre — não para', async () => {
  const r = relogioFalso(); let paradas = 0;
  const sinal = { mic: true };
  const d = criarDetector({ sinalMic: () => sinal.mic, agora: r.agora, confirmaS: 1, semMicS: 60, modo: () => 'sempre', aoComecar: () => {}, aoParar: () => { paradas++; } });
  r.avanca(1000); await d.tique(); // 1ª contagem (diferença 0)
  r.avanca(1100); await d.tique(); // cruzou 1s: começou a gravar
  assert.equal(d.estado(), 'gravando');
  sinal.mic = false; r.avanca(30000); await d.tique(); // 30s livre
  sinal.mic = true; r.avanca(1000); await d.tique(); // mic voltou: zera o relógio de "livre"
  sinal.mic = false;
  for (let i = 0; i < 59; i++) { r.avanca(1000); await d.tique(); }
  assert.equal(d.estado(), 'gravando', 'os 30s de antes não contam mais');
  r.avanca(2000); await d.tique();
  assert.equal(d.estado(), 'ocioso'); assert.equal(paradas, 1);
});
test('detector: modo "perguntar" não grava sozinho — espera confirmarInicio/recusarInicio', async () => {
  const r = relogioFalso(); let comecos = 0;
  const sinal = { mic: true };
  const d = criarDetector({ sinalMic: () => sinal.mic, agora: r.agora, confirmaS: 1, modo: () => 'perguntar', aoComecar: () => { comecos++; } });
  r.avanca(1000); assert.equal(await d.tique(), 'confirmando');
  r.avanca(1100); assert.equal(await d.tique(), 'perguntando'); assert.equal(comecos, 0);
  await d.tique(); assert.equal(d.estado(), 'perguntando', 'não reavalia sozinho enquanto espera a tela');
  await d.confirmarInicio(); assert.equal(d.estado(), 'gravando'); assert.equal(comecos, 1);
});
test('detector: recusarInicio e "não gravar esta" impedem o início desta chamada (sinal continua ligado)', async () => {
  const r = relogioFalso();
  const sinal = { mic: true };
  const d1 = criarDetector({ sinalMic: () => sinal.mic, agora: r.agora, confirmaS: 1, modo: () => 'perguntar', aoComecar: () => assert.fail('não era para gravar') });
  r.avanca(1000); await d1.tique(); r.avanca(1100); await d1.tique(); // chegou a 'perguntando'
  assert.equal(d1.estado(), 'perguntando'); d1.recusarInicio();
  for (let i = 0; i < 5; i++) { r.avanca(1000); assert.equal(await d1.tique(), 'ocioso'); } // recusou: não insiste nesta chamada
  const d2 = criarDetector({ sinalMic: () => sinal.mic, agora: r.agora, confirmaS: 1, modo: () => 'sempre', aoComecar: () => assert.fail('não era para gravar') });
  r.avanca(500); await d2.tique(); d2.naoGravarEsta();
  for (let i = 0; i < 5; i++) { r.avanca(1000); assert.equal(await d2.tique(), 'ocioso'); }
});
test('detector: horário/programa proibido (proibidoAgora) nunca deixa começar, mesmo com os dois sinais ligados', async () => {
  const r = relogioFalso();
  const d = criarDetector({ sinalMic: () => true, sinalApp: () => true, agora: r.agora, confirmaS: 1, modo: () => 'sempre', proibidoAgora: () => true, aoComecar: () => assert.fail('proibido não pode gravar') });
  for (let i = 0; i < 10; i++) { r.avanca(1000); assert.equal(await d.tique(), 'ocioso'); }
});

// ---------- integração: criarReuniaoAutomatica (ensaio, sinais simulados; plataforma não-Linux para não tocar pw-record) ----------
test('reunioes_auto/index: simular liga os sinais; config persiste; fora do Linux a gravação automática avisa (não finge)', async () => {
  const dados = T(), arquivoConfig = path.join(dados, 'reunioes_auto.json');
  const chamadas = { iniciou: 0, transcreveu: null, descartou: 0 };
  const reuniõesFalsas = {
    iniciarPastaTrilhas({ titulo }) { chamadas.iniciou++; return { id: '1', pasta: 'local:1', pastaAbsoluta: dados }; },
    async transcreverTrilhas(id, op) { chamadas.transcreveu = { id, op }; },
    descartarPastaTrilhas(id) { chamadas.descartou++; },
  };
  const auto = criarReuniaoAutomatica({ reunioes: reuniõesFalsas, arquivoConfig, plataforma: 'outro-sistema', ensaio: true, confirmaS: 1, semMicS: 1, agora: Date.now });
  assert.equal(auto.estado().config.modo, 'desligado');
  auto.configurar({ modo: 'sempre' });
  assert.equal(auto.estado().config.modo, 'sempre');
  auto.simular({ mic: true });
  await auto.detector.tique(); // confirmando
  await new Promise((r) => setTimeout(r, 1100));
  await auto.detector.tique(); // tenta começar: plataforma não suportada -> descarta, não finge reunião
  assert.equal(chamadas.descartou, 1); assert.equal(chamadas.iniciou, 1);
  auto.simular({ mic: false });

  const rotas = { leitura: [], escrita: [] };
  registrarReuniaoAutomatica({ leitura: (p) => rotas.leitura.push(p), escrita: (p) => rotas.escrita.push(p) }, auto);
  for (const p of ['/api/k/reunioes/auto/configurar', '/api/k/reunioes/auto/nao-gravar-esta', '/api/k/reunioes/auto/confirmar', '/api/k/reunioes/auto/recusar', '/api/k/reunioes/auto/parar', '/api/k/reunioes/auto/janelas', '/api/k/reunioes/auto/simular']) assert.ok(rotas.escrita.includes(p), p);
  assert.ok(rotas.leitura.includes('/api/k/reunioes/auto/estado'));
});
test('reunioes_auto/index: Linux + ensaio não chega perto do pw-record de verdade (teste de tela usa este caminho)', async () => {
  const dados = T(), arquivoConfig = path.join(dados, 'reunioes_auto.json');
  // texto diferente por origem: só prova a orquestração (detector → armazenamento → fusão), não a remoção de eco
  // (isso já tem teste próprio em eco.mjs) — texto igual nas duas trilhas seria tratado como eco e colapsaria em 1.
  // sem palavra em comum entre as duas (nem "simulado"): qualquer prefixo repetido empurra a fração contida da
  // remoção de eco para cima por acidente (achado real ao escrever este teste) — aqui queremos as DUAS falas.
  const vozFalsa = { async transcrever({ origem }) { return { texto: origem === 'microfone' ? 'responsável pela planilha' : 'revisar o orçamento de novembro', duracao_s: 2 }; } };
  const reunioes = criarReunioes({ dados, voz: vozFalsa, marcas: path.join(dados, 'm.json') });
  const auto = criarReuniaoAutomatica({ reunioes, arquivoConfig, plataforma: 'linux', ensaio: true, confirmaS: 1, semMicS: 1 });
  auto.configurar({ modo: 'sempre' });
  auto.simular({ mic: true });
  await auto.detector.tique();
  await aguarda(1100);
  await auto.detector.tique(); // começou (grava com WAV de mentira, nenhum pw-record real)
  assert.equal(auto.detector.estado(), 'gravando');
  const pasta = auto.detector.alvoAtual();
  assert.equal((await reunioes.detalhe(pasta)).gravando, true);
  auto.simular({ mic: false });
  await auto.detector.tique(); await aguarda(1100); await auto.detector.tique(); // mic livre por semMicS: para sozinho
  assert.equal(auto.detector.estado(), 'ocioso');
  await aguarda(30); // transcreverTrilhas roda dentro do aoParar já awaitado; só uma folga para o disco assentar
  const d = await reunioes.detalhe(pasta);
  assert.equal(d.transcrevendo, false); assert.equal(d.falas.length, 2, JSON.stringify(d.falas));
  const voce = d.falas.find((f) => f.quem === 'Você'), outros = d.falas.find((f) => f.quem === 'Outros');
  assert.match(voce.txt, /planilha/); assert.match(outros.txt, /orçamento/);
});
test('reunioes_auto/index: sem `ensaio`, a rota de simular recusa (404) — nunca ativa em instância de verdade', () => {
  const auto = criarReuniaoAutomatica({ reunioes: {}, arquivoConfig: path.join(T(), 'x.json'), plataforma: 'linux', ensaio: false });
  assert.equal(auto.simular, null);
  const rotas = { escrita: new Map() };
  registrarReuniaoAutomatica({ leitura: () => {}, escrita: (p, fn) => rotas.escrita.set(p, fn) }, auto);
  assert.throws(() => rotas.escrita.get('/api/k/reunioes/auto/simular')(), (e) => e.status === 404);
});
