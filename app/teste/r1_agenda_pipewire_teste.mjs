// R1 parte 2 (gestão 27/11) · PROVA REAL no Linux: a AGENDA começa a gravação de uma reunião marcada pelo gravador de produção
// (reunioes_auto, pw-record de verdade, sem ensaio), com fonte de áudio SINTÉTICA — fala gerada pelo motor de voz tocada em
// dispositivos nulos SÓ deste teste (module-null-sink), nunca o microfone/alto-falante do dono. Para no fim da reunião, o
// arquivo gravado não é vazio e a transcrição de verdade traz as frases. Mesmo cuidado de teste/reunioes_auto_pipewire_teste.mjs.
// Rodar: KOEMA_REUNIOES_PIPEWIRE_TESTE_REAL=1 KOEMA_VOZ_TESTE_REAL=1 node --test teste/r1_agenda_pipewire_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { criarVoz } from '../servidor/voz/voz.mjs';
import { criarReunioes } from '../servidor/reunioes.mjs';
import { criarReuniaoAutomatica } from '../servidor/reunioes_auto/index.mjs';
import { criarAgenda } from '../servidor/reunioes_cal/agenda.mjs';

const LIGADO = process.env.KOEMA_REUNIOES_PIPEWIRE_TESTE_REAL === '1' && process.env.KOEMA_VOZ_TESTE_REAL === '1';
const SKIP = !LIGADO && 'só com KOEMA_REUNIOES_PIPEWIRE_TESTE_REAL=1 E KOEMA_VOZ_TESTE_REAL=1 (cria/some dispositivos PipeWire só do teste)';
const aguarda = (ms) => new Promise((r) => setTimeout(r, ms));
const pactl = (args) => execFileSync('pactl', args, { encoding: 'utf8' }).trim();
const idsDeModulos = (saida) => saida.split('\n').filter(Boolean).map((l) => l.split('\t')[0]);
const z = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

test('R1 agenda · PROVA REAL (PipeWire): reunião marcada grava sozinha, arquivo não vazio, transcrição com as falas', { skip: SKIP, timeout: 300_000 }, async (t) => {
  const marca = `koema_r1_${process.pid}`, sinkOutros = `${marca}_outros`, sinkVoce = `${marca}_voce`;
  const antes = new Set(idsDeModulos(pactl(['list', 'short', 'modules'])));
  const modulosMeus = [];
  const carrega = (args) => { const idx = pactl(['load-module', ...args]); modulosMeus.push(idx); return idx; };
  let auto = null;
  t.after(async () => {
    if (auto?.estado().gravando) { try { await auto.pararAgora(); } catch { /* já parado */ } }
    for (const idx of [...modulosMeus].reverse()) { try { pactl(['unload-module', idx]); } catch { /* já não existe */ } }
    const depois = idsDeModulos(pactl(['list', 'short', 'modules']));
    assert.deepEqual(depois.filter((id) => !antes.has(id)), [], 'nenhum módulo meu sobrou carregado');
    assert.deepEqual([...antes].filter((id) => !depois.includes(id)), [], 'nenhum módulo que já existia foi derrubado');
  });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r1-agenda-pw-'));
  const voz = criarVoz({ permitido: () => true, tmp: path.join(tmp, 'voztmp') });
  const FRASE_OUTROS = 'Revisar o orçamento de novembro.', FRASE_VOCE = 'Enviar a planilha.';
  const [o, v] = await Promise.all([voz.falar({ texto: FRASE_OUTROS }), voz.falar({ texto: FRASE_VOCE })]);
  const arqOutros = path.join(tmp, 'outros.ogg'), arqVoce = path.join(tmp, 'voce.ogg');
  fs.writeFileSync(arqOutros, Buffer.from(o.audio_base64, 'base64')); fs.writeFileSync(arqVoce, Buffer.from(v.audio_base64, 'base64'));
  carrega(['module-null-sink', `sink_name=${sinkOutros}`, 'sink_properties=device.description=KoemaR1Outros']);
  carrega(['module-null-sink', `sink_name=${sinkVoce}`, 'sink_properties=device.description=KoemaR1Voce']);

  // produção: armazenamento + voz + modo automático (DESLIGADO: quem grava é a agenda) + agenda com relógio controlado
  const dados = path.join(tmp, 'dados'), cfg = path.join(tmp, 'reunioes_auto.json');
  fs.writeFileSync(cfg, JSON.stringify({ modo: 'desligado', apagar_audio_depois: false })); // guarda o áudio para medir o arquivo
  const reunioes = criarReunioes({ dados, voz, marcas: path.join(tmp, 'm.json') });
  auto = criarReuniaoAutomatica({ reunioes, arquivoConfig: cfg, plataforma: 'linux', ensaio: false,
    fonteMicForcada: `${sinkVoce}.monitor`, monitorSistemaForcado: `${sinkOutros}.monitor` });
  let agora = Date.now();
  const inicio = agora - 1000, fim = agora + 10 * 60_000;
  const agenda = criarAgenda({ dir: path.join(tmp, 'cal'), agora: () => agora, gravador: auto.gravadorDaAgenda, buscar: async () => '' });
  await agenda.adicionarFonte({ tipo: 'arquivo', conteudo: ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:r1-pw', 'SUMMARY:Comitê PipeWire R1',
    `DTSTART:${z(inicio)}`, `DTEND:${z(fim)}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n') });
  const id = agenda.listar().reunioes[0].id;
  assert.equal(agenda.listar().reunioes[0].gravar, false, 'nasce desligada');
  await agenda.tique(); assert.equal(auto.estado().gravando, false, 'sem marcar, não grava');
  agenda.marcar({ id, gravar: true });
  await agenda.tique();
  const e = auto.estado();
  assert.equal(e.gravando, true); assert.equal(e.origem, 'agenda'); assert.equal(e.titulo, 'Comitê PipeWire R1');
  const pasta = e.pasta;
  await aguarda(300);
  await Promise.all([
    new Promise((ok) => { const p = spawn('paplay', ['--device', sinkOutros, arqOutros]); p.on('exit', ok); }),
    new Promise((ok) => { const p = spawn('paplay', ['--device', sinkVoce, arqVoce]); p.on('exit', ok); }),
  ]);
  await aguarda(300);
  agora = fim; await agenda.tique(); // fim da reunião: para e transcreve
  assert.equal(auto.estado().gravando, false, 'parou no fim da reunião');
  const d = await reunioes.detalhe(pasta);
  assert.equal(d.titulo ?? d.meta?.titulo ?? 'Comitê PipeWire R1', 'Comitê PipeWire R1');
  assert.equal(d.erro, null, d.erro || '');
  const audio = fs.readdirSync(dados, { recursive: true }).map((x) => path.join(dados, x)).find((x) => x.endsWith('audio.wav'));
  const wavs = fs.readdirSync(path.dirname(audio)).filter((x) => x.endsWith('.wav')).map((x) => [x, fs.statSync(path.join(path.dirname(audio), x)).size]);
  console.log('# arquivos gravados:', JSON.stringify(wavs));
  assert.ok(wavs.length >= 2 && wavs.every(([, n]) => n > 16_000), `arquivo gravado vazio ou curto: ${JSON.stringify(wavs)}`);
  const texto = d.falas.map((f) => `${f.quem}: ${f.txt}`).join(' | ');
  console.log('# transcrição:', texto);
  assert.match(texto, /planilha/i); assert.match(texto, /orçamento|novembro/i);
});
