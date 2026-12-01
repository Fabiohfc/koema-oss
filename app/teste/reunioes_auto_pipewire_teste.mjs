// Onda 33r · PROVA REAL no Linux (PipeWire), SEM tocar no microfone/alto-falante do dono: dois dispositivos nulos
// SÓ MEUS (module-null-sink), um simulando "o que toca no computador" (outros) e outro servindo de "microfone"
// (você) — nenhum dos dois é o padrão de entrada/saída do dono, e nada é desfeito por nome (só pelo índice que o
// `pactl load-module` devolve). O sinal "microfone em uso" aqui NÃO usa `sinalMicLinux` de verdade (o desktop real
// desta máquina tem outros programas com o microfone aberto agora — ex.: Discord — e eu não tenho como nem devo
// mexer nisso); uso um sinal PRÓPRIO do teste, que só enxerga o processo de mentira que ELE MESMO criou (filtra
// pelo nome do dispositivo nulo, único por PID). O resto — detector, gravador_linux (pw-record de verdade),
// reunioes.mjs (armazenamento + transcrição + fusão) — é o código de produção, sem mock nenhum.
// Rodar: KOEMA_REUNIOES_PIPEWIRE_TESTE_REAL=1 KOEMA_VOZ_TESTE_REAL=1 node --test teste/reunioes_auto_pipewire_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { criarVoz } from '../servidor/voz/voz.mjs';
import { criarReunioes, PREFIXO } from '../servidor/reunioes.mjs';
import { criarDetector } from '../servidor/reunioes_auto/detector.mjs';
import { iniciarGravacaoLinux } from '../servidor/reunioes_auto/gravador_linux.mjs';

const LIGADO = process.env.KOEMA_REUNIOES_PIPEWIRE_TESTE_REAL === '1' && process.env.KOEMA_VOZ_TESTE_REAL === '1';
const SKIP = !LIGADO && 'só com KOEMA_REUNIOES_PIPEWIRE_TESTE_REAL=1 E KOEMA_VOZ_TESTE_REAL=1 (cria/some dispositivos PipeWire só do teste; nunca toca no padrão de entrada/saída do dono)';
const aguarda = (ms) => new Promise((r) => setTimeout(r, ms));
const pactl = (args) => execFileSync('pactl', args, { encoding: 'utf8' }).trim();
const idsDeModulos = (saida) => saida.split('\n').filter(Boolean).map((l) => l.split('\t')[0]);

test('modo automático · PROVA REAL (PipeWire): detecta, grava as duas trilhas, para sozinho, "Você"/"Outros" certos', { skip: SKIP, timeout: 300_000 }, async (t) => {
  const marca = `koema_teste_${process.pid}`, sinkOutros = `${marca}_outros`, sinkVoce = `${marca}_voce`, sinkSinal = `${marca}_sinal`;
  const antes = new Set(idsDeModulos(pactl(['list', 'short', 'modules'])));
  const modulosMeus = [];
  const carrega = (args) => { const idx = pactl(['load-module', ...args]); modulosMeus.push(idx); return idx; };
  let fakeApp = null;
  t.after(async () => {
    if (fakeApp && fakeApp.exitCode == null) { fakeApp.kill('SIGKILL'); await aguarda(200); }
    // defesa extra: se o teste falhar ANTES do detector chamar `aoParar` sozinho (como aconteceu ao achar o bug do
    // filtro acima), o pw-record de produção ficaria rodando pra sempre — este `parar()` é idempotente, então
    // chamar de novo depois de um `aoParar` bem-sucedido não faz mal nenhum.
    if (atual?.gravacao) { try { await atual.gravacao.parar(); } catch { /* já parado: tudo bem */ } }
    for (const idx of [...modulosMeus].reverse()) { try { pactl(['unload-module', idx]); } catch { /* já não existe: tudo bem */ } }
    const depois = idsDeModulos(pactl(['list', 'short', 'modules']));
    assert.deepEqual(depois.filter((id) => !antes.has(id)), [], 'nenhum módulo meu sobrou carregado');
    assert.deepEqual([...antes].filter((id) => !depois.includes(id)), [], 'nenhum módulo que já existia antes foi derrubado');
  });

  // 1) fala sintética de VERDADE (motor de voz real, como na rodada 2) — nunca uma gravação do dono.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reunioes-pw-'));
  const voz = criarVoz({ permitido: () => true, tmp: path.join(tmp, 'voztmp') });
  // ACHADO REAL (ao rodar pela primeira vez): `voz.transcrever` recusa áudio com mais de `LIMITES.audioBytes`
  // (256 KiB, servidor/voz/voz.mjs) — esse teto foi pensado pra nota de voz comprimida (~60s em ogg/opus), mas a
  // trilha aqui é WAV cru a 16kHz mono (32.000 bytes/s): estoura em ~8s de gravação, não ~60s. Por isso as frases
  // são curtas e os tempos de espera abaixo (confirmaS/semMicS/cauda) foram encolhidos — o suficiente pra provar o
  // mecanismo (detector → pw-record → fusão → "Você"/"Outros"), não pra provar uma reunião de minutos: uma reunião
  // de verdade, nesta implementação, ainda vai esbarrar nesse teto (ver RELATORIO.md, limitação a resolver).
  const FRASE_OUTROS = 'Revisar o orçamento de novembro.';
  const FRASE_VOCE = 'Enviar a planilha.';
  const [outrosWav, voceWav] = await Promise.all([voz.falar({ texto: FRASE_OUTROS }), voz.falar({ texto: FRASE_VOCE })]);
  const arqOutros = path.join(tmp, 'outros.ogg'), arqVoce = path.join(tmp, 'voce.ogg');
  fs.writeFileSync(arqOutros, Buffer.from(outrosWav.audio_base64, 'base64'));
  fs.writeFileSync(arqVoce, Buffer.from(voceWav.audio_base64, 'base64'));

  // ACHADO REAL mais importante desta rodada (levou várias voltas pra isolar — registrado aqui e no RELATORIO.md):
  // `pw-record --target <sink>.monitor` (sufixo estilo Pulse) devolve RUÍDO de buffer não inicializado neste
  // PipeWire — nunca a trilha de verdade, reproduz até com o sink vazio, sem nada tocando, e é independente de
  // volume. NUNCA é o microfone real do dono (confirmado isolando com sink nulo próprio, sem nada tocando). A forma
  // nativa que funciona de verdade é `--target <nome cru, sem ".monitor">` + `stream.capture.sink = true`; corrigido
  // em `gravador_linux.mjs#alvoPwRecord` (traduz sozinho quando o alvo termina em ".monitor", só muda o teste — a
  // ponte real nunca passa um nome terminado em ".monitor"). TRÊS sinks nulos (não dois): `sinkSinal` é só pro
  // "programa de chamada" de mentira (pw-cat), separado dos dois que a gravação de verdade usa — isolamento
  // defensivo, não é o que causava o bug acima.
  carrega(['module-null-sink', `sink_name=${sinkOutros}`, 'sink_properties=device.description=KoemaTesteOutros']);
  carrega(['module-null-sink', `sink_name=${sinkVoce}`, 'sink_properties=device.description=KoemaTesteVoce']);
  carrega(['module-null-sink', `sink_name=${sinkSinal}`, 'sink_properties=device.description=KoemaTesteSinal']);

  // 2) sinal "microfone em uso": um processo (pw-cat) capturando do monitor de um TERCEIRO sink, só pra esse fim —
  // nunca o mesmo sink que `sinkVoce` grava de verdade (ver o porquê acima). Só este teste enxerga esse sinal
  // (filtra pelo nome único do dispositivo; o Discord ou qualquer outro programa de verdade do dono é ignorado).
  async function sinalMicDoTeste() {
    try {
      const d = JSON.parse(execFileSync('pactl', ['-f', 'json', 'list', 'source-outputs'], { encoding: 'utf8' }));
      return d.some((o) => o.properties?.['application.name'] === 'pw-cat' && o.properties?.['target.object'] === `${sinkSinal}.monitor`);
    } catch { return false; }
  }
  fakeApp = spawn('pw-cat', ['--record', '--target', `${sinkSinal}.monitor`, path.join(tmp, 'descartado.raw')], { stdio: 'ignore' });
  await aguarda(500);
  assert.equal(await sinalMicDoTeste(), true, 'preparo: o sinal de mentira está ligado antes de começar');

  // 3) backend de produção: armazenamento + voz + detector, apontando a gravação para os dispositivos de mentira.
  const dados = path.join(tmp, 'dados');
  const reunioes = criarReunioes({ dados, voz, marcas: path.join(tmp, 'm.json') });
  let atual = null;
  const detector = criarDetector({
    sinalMic: sinalMicDoTeste, confirmaS: 0.5, semMicS: 1, modo: () => 'sempre',
    aoComecar: () => {
      const r = reunioes.iniciarPastaTrilhas({ titulo: 'Reunião PipeWire (prova real)', confidencial: false });
      const gravacao = iniciarGravacaoLinux({ pasta: r.pastaAbsoluta, fonteMic: `${sinkVoce}.monitor`, monitorSistema: `${sinkOutros}.monitor` });
      atual = { id: r.id, pasta: r.pasta, gravacao };
      return r.pasta;
    },
    aoParar: async () => { if (!atual) return; const { id, gravacao } = atual; await gravacao.parar(); await reunioes.transcreverTrilhas(id, { apagarAudioDepois: false }); },
  });

  // 4) tiques até o detector começar a gravar de verdade (sinal real, ligado agora mesmo)
  let tentativas = 0;
  while (detector.estado() !== 'gravando' && tentativas++ < 20) { await detector.tique(); await aguarda(200); }
  assert.equal(detector.estado(), 'gravando', 'o detector não começou a gravar sozinho');
  const pasta = atual.pasta;
  assert.equal((await reunioes.detalhe(pasta)).gravando, true, 'a reunião aparece como "gravando" na tela enquanto isso');
  // folga pequena pro handshake do PipeWire (connecting → paused → streaming, medido à parte: ~0,3s bastam quando os
  // sinks são recém-criados — o achado do ruído idêntico, comentado acima na criação dos sinks, é sobre IDADE do
  // sink ocioso, não sobre esta folga; 0,3s aqui mantém o orçamento de bytes do `voz.transcrever` confortável).
  await aguarda(300);

  // 5) toca os dois áudios nos dispositivos de mentira ENQUANTO grava (pw-record real capturando ao vivo)
  await Promise.all([
    new Promise((ok) => { const p = spawn('paplay', ['--device', sinkOutros, arqOutros]); p.on('exit', ok); }),
    new Promise((ok) => { const p = spawn('paplay', ['--device', sinkVoce, arqVoce]); p.on('exit', ok); }),
  ]);
  await aguarda(300); // cauda: o pw-record precisa de um instante para gravar o fim do áudio

  // 6) "mic livre": mata o processo de mentira e espera o detector parar SOZINHO (semMicS=1, bem menor que os 60s reais)
  fakeApp.kill('SIGTERM'); fakeApp = null;
  let parouSozinho = false;
  for (let i = 0; i < 40 && !parouSozinho; i++) { await detector.tique(); if (detector.estado() === 'ocioso') parouSozinho = true; else await aguarda(300); }
  assert.ok(parouSozinho, `o detector não parou sozinho (estado final: ${detector.estado()})`);

  // 7) a reunião: as duas falas, cada uma com o texto certo sob o rótulo certo (fusão de verdade, sem mock)
  const d = await reunioes.detalhe(pasta);
  assert.equal(d.transcrevendo, false); assert.equal(d.erro, null, d.erro || '');
  assert.equal(d.falas.length, 2, JSON.stringify(d.falas));
  const voce = d.falas.find((f) => f.quem === 'Você'), outros = d.falas.find((f) => f.quem === 'Outros');
  assert.ok(voce && outros, JSON.stringify(d.falas));
  assert.match(voce.txt, /planilha/i); assert.match(outros.txt, /orçamento|novembro/i);
  assert.doesNotMatch(voce.txt, /orçamento|novembro/i); assert.doesNotMatch(outros.txt, /planilha/i);
  console.log('# PROVA REAL (PipeWire) — Você:', voce.txt);
  console.log('# PROVA REAL (PipeWire) — Outros:', outros.txt);
});
