// Voz (V1), lado do servidor. Rodar: node --test teste/voz_teste.mjs
// EXECUTOR SIMULADO: nenhum modelo é carregado, nenhum microfone é aberto, nenhum áudio real é gravado. Tudo em pasta temporária.
// O único teste com modelo de verdade é o último, e só roda com KOEMA_VOZ_TESTE_REAL=1 (áudio sintetizado pelo próprio teste).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { criarVoz, LIMITES, SO_LOCAL } from '../servidor/voz/voz.mjs';
import { registrar, P } from '../servidor/voz/rotas.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'voz-teste-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const recusada = async (fn, status, re) => { await assert.rejects(async () => fn(), (e) => { assert.equal(e.status, status, e.message); if (re) assert.match(e.message, re); return true; }); };
const AUDIO = Buffer.from('audio-falso-do-teste').toString('base64');

// Monta uma voz com "python" e "módulo" que existem (arquivos vazios) e um executor que o teste controla.
let n = 0;
function monta({ responde, ligado = true, limites } = {}) {
  const base = path.join(TMP, `caso-${++n}`), tmp = path.join(base, 'tmp');
  fs.mkdirSync(tmp, { recursive: true });
  for (const f of ['python', 'voz.py']) fs.writeFileSync(path.join(base, f), '');
  const chamadas = [];
  const executar = async (cmd, args, o) => {
    const c = { cmd, args, o, op: args[2], arquivo: args[3], existia: args[3] ? fs.existsSync(args[3]) : null, conteudo: args[2] === 'transcrever' && fs.existsSync(args[3]) ? fs.readFileSync(args[3]) : null };
    chamadas.push(c);
    const r = await (responde ? responde(c) : { ok: true, codigo: 0, saida: JSON.stringify({ ok: true, texto: 'oi' }), erro: '' });
    return { ok: true, codigo: 0, saida: '', erro: '', ...r };
  };
  const estado = { ligado };
  const voz = criarVoz({ executar, permitido: () => estado.ligado, python: path.join(base, 'python'), modulo: path.join(base, 'voz.py'), tmp, ambiente: { PATH: '/usr/bin', HOME: base, KOEMA_UI_TOKEN: 'segredo-da-ponte' }, limites });
  return { voz, chamadas, tmp, estado, sobrou: () => fs.readdirSync(tmp) };
}
const ok = (o) => ({ saida: JSON.stringify({ ok: true, ...o }) });

test('estado: peça ausente vira "não disponível" com o motivo, sem erro', async () => {
  const voz = criarVoz({ python: path.join(TMP, 'nao-existe/python'), modulo: path.join(TMP, 'nao-existe/voz.py'), executar: () => assert.fail('não era para executar') });
  const e = await voz.estado();
  assert.equal(e.transcrever.disponivel, false); assert.equal(e.falar.disponivel, false);
  assert.match(e.transcrever.motivo, /^não disponível: .*Python.*não existe.*KOEMA_VOZ_PYTHON/);
  assert.equal(e.local, true); assert.equal(e.microfone.ligado, false);
  await recusada(() => voz.falar({ texto: 'oi' }), 503, /não disponível/);
});

test('estado: repassa o que o serviço disse, por peça, e guarda por um tempo', async () => {
  const m = monta({ responde: () => ok({ transcrever: { ok: true }, falar: { ok: false, motivo: 'falta: ffmpeg (programa)' }, avisos: ['aviso'] }) });
  const e = await m.voz.estado();
  assert.deepEqual(e.transcrever, { disponivel: true, motivo: null });
  assert.deepEqual(e.falar, { disponivel: false, motivo: 'não disponível: falta: ffmpeg (programa)' });
  assert.deepEqual(e.avisos, ['aviso']); assert.equal(e.microfone.ligado, true);
  await m.voz.estado();
  assert.equal(m.chamadas.length, 1, 'a segunda leitura não chama o serviço de novo');
  assert.deepEqual(m.chamadas[0].args.slice(0, 1), ['-B']);
});

test('estado: serviço que quebra vira motivo, não exceção', async () => {
  const m = monta({ responde: () => ({ ok: false, codigo: 1, saida: '', erro: 'Traceback\nKeyError: X' }) });
  const e = await m.voz.estado();
  assert.equal(e.falar.disponivel, false); assert.match(e.falar.motivo, /não disponível: o serviço de voz falhou \(código 1\).*KeyError/);
});

test('transcrever: consentimento desligado = 403, nada executa, nada é gravado', async () => {
  const m = monta({ ligado: false });
  await recusada(() => m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/webm' }), 403, /Microfone desligado/);
  assert.equal(m.chamadas.length, 0); assert.deepEqual(m.sobrou(), []);
  m.estado.ligado = true; // ligou o sentido: passa
  assert.equal((await m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/webm' })).texto, 'oi');
});

test('transcrever: origem "arquivo" (reuniões) não exige o microfone — a escolha do arquivo já é o consentimento', async () => {
  const m = monta({ ligado: false }); // sentido Microfone desligado de propósito
  assert.equal((await m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/webm', origem: 'arquivo' })).texto, 'oi');
  assert.equal(m.chamadas.length, 1);
  // sem `origem` (ditado) ou com 'microfone' explícito: continua exigindo o sentido, como sempre
  await recusada(() => m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/webm' }), 403, /Microfone desligado/);
  await recusada(() => m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/webm', origem: 'microfone' }), 403, /Microfone desligado/);
});

test('transcrever: o áudio vai num temporário de nome fixo, por lista de argumentos, e o temporário some no fim', async () => {
  const m = monta({ responde: () => ok({ texto: 'bom dia', duracao_s: 2.1, segundos: 0.4 }) });
  const r = await m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/webm;codecs=opus' });
  assert.equal(r.texto, 'bom dia'); assert.equal(r.duracao_s, 2.1); assert.equal(r.local, true);
  assert.doesNotMatch(r.feito, /bom dia/, 'o log de escritas não leva o que foi dito');
  const c = m.chamadas[0];
  assert.equal(c.op, 'transcrever'); assert.equal(path.basename(c.arquivo), 'entrada.webm'); assert.equal(c.args[4], String(LIMITES.segundos));
  assert.equal(c.existia, true); assert.equal(c.conteudo.toString(), 'audio-falso-do-teste');
  assert.ok(c.arquivo.startsWith(m.tmp + path.sep)); assert.equal(c.o.env.TMPDIR, path.dirname(c.arquivo));
  assert.equal(c.o.env.HF_HUB_OFFLINE, '1'); assert.equal(c.o.env.KOEMA_UI_TOKEN, undefined, 'o ambiente da ponte não passa para o filho');
  assert.deepEqual(m.sobrou(), [], 'temporário apagado');
});

test('limites: tamanho, formato, base64 e texto', async () => {
  const m = monta({ limites: { audioBytes: 64, textoChars: 20 } });
  await recusada(() => m.voz.transcrever({ audio_base64: Buffer.alloc(200, 1).toString('base64'), mime: 'audio/webm' }), 413, /grande demais/);
  await recusada(() => m.voz.transcrever({ audio_base64: AUDIO, mime: 'video/mp4' }), 415, /formato/);
  await recusada(() => m.voz.transcrever({ audio_base64: AUDIO }), 415);
  await recusada(() => m.voz.transcrever({ audio_base64: 'não é base64 $(rm -rf)', mime: 'audio/ogg' }), 400);
  await recusada(() => m.voz.transcrever({ mime: 'audio/ogg' }), 400);
  await recusada(() => m.voz.falar({ texto: 'x'.repeat(21) }), 413, /teto 20/);
  await recusada(() => m.voz.falar({ texto: '   ' }), 400);
  await recusada(() => m.voz.falar({}), 400);
  assert.equal(m.chamadas.length, 0); assert.deepEqual(m.sobrou(), []);
});

test('duração acima do teto (medida pelo serviço) = 413, e o temporário some', async () => {
  const m = monta({ responde: () => ({ ok: false, codigo: 1, saida: JSON.stringify({ ok: false, codigo: 'longo', erro: 'áudio de 95 s; o teto é 60 s' }) }) });
  await recusada(() => m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/ogg' }), 413, /95 s/);
  assert.deepEqual(m.sobrou(), []);
});

test('erro do serviço vira mensagem útil, sem segredo, e o temporário some', async () => {
  const quebra = monta({ responde: () => ({ ok: false, codigo: 1, saida: 'lixo', erro: 'Traceback (most recent call last):\n  File "x"\nRuntimeError: modelo corrompido token=abcdef123456' }) });
  await recusada(() => quebra.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/ogg' }), 502, /falhou \(código 1\).*RuntimeError: modelo corrompido/);
  await assert.rejects(() => quebra.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/ogg' }), (e) => !/abcdef123456/.test(e.message));
  assert.deepEqual(quebra.sobrou(), []);
  const tempo = monta({ responde: () => ({ ok: false, codigo: null, tempo: true }) });
  await recusada(() => tempo.voz.falar({ texto: 'oi' }), 504, /passou de 120 s/);
  const some = monta({ responde: () => ({ ok: false, codigo: 'ENOENT' }) });
  await recusada(() => some.voz.falar({ texto: 'oi' }), 503, /não consegui executar/);
  const recusa = monta({ responde: () => ({ ok: false, codigo: 1, saida: JSON.stringify({ ok: false, codigo: 'erro', erro: 'ValueError: voz desconhecida' }) }) });
  await recusada(() => recusa.voz.falar({ texto: 'oi' }), 502, /voz desconhecida/);
  const mudo = monta({ responde: () => ok({}) }); // disse ok e não escreveu o arquivo
  await recusada(() => mudo.voz.falar({ texto: 'oi' }), 502, /não devolveu áudio/);
  for (const m of [tempo, some, recusa, mudo]) assert.deepEqual(m.sobrou(), []);
});

test('falar: texto pela entrada padrão (nunca em argumento), áudio de volta em base64, temporário apagado', async () => {
  const perigoso = 'Olá; $(touch /tmp/x) `id` --help';
  const m = monta({ responde: (c) => { fs.writeFileSync(c.arquivo, 'OggS-falso'); return ok({ segundos: 0.6 }); } });
  const r = await m.voz.falar({ texto: `  ${perigoso}  ` });
  assert.equal(Buffer.from(r.audio_base64, 'base64').toString(), 'OggS-falso'); assert.equal(r.mime, 'audio/ogg'); assert.equal(r.bytes, 10);
  const c = m.chamadas[0];
  assert.equal(c.o.entrada, perigoso); assert.ok(!c.args.some((a) => a.includes('touch')));
  assert.equal(path.basename(c.arquivo), 'fala.ogg'); assert.doesNotMatch(r.feito, /Olá/);
  assert.deepEqual(m.sobrou(), []);
});

test('trava: áudio nunca sai da máquina (qualquer destino que não seja local = 403)', async () => {
  const m = monta();
  await recusada(() => m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/ogg', onde: 'nuvem' }), 403, new RegExp(SO_LOCAL));
  await recusada(() => m.voz.falar({ texto: 'oi', onde: 'codex' }), 403);
  assert.equal(m.chamadas.length, 0);
  assert.equal((await m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/ogg', onde: 'local' })).texto, 'oi');
});

test('fila: um por vez; acima do teto de espera, 429', async () => {
  let juntos = 0, pico = 0; const soltar = [];
  const m = monta({ limites: { fila: 2 }, responde: async () => { pico = Math.max(pico, ++juntos); await new Promise((r) => soltar.push(r)); juntos--; return ok({ texto: 'x' }); } });
  const a = m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/ogg' }), b = m.voz.transcrever({ audio_base64: AUDIO, mime: 'audio/ogg' });
  await recusada(() => m.voz.falar({ texto: 'terceiro' }), 429, /ocupada/);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(m.chamadas.length, 1, 'o segundo espera o primeiro');
  soltar.shift()(); await a; await new Promise((r) => setTimeout(r, 20));
  assert.equal(m.chamadas.length, 2); soltar.shift()(); await b;
  assert.equal(pico, 1); assert.deepEqual(m.sobrou(), []);
});

test('rotas na ponte: leitura aberta ao Host; escrita pede Origin e token; 403 do consentimento chega à tela', async () => {
  const m = monta({ ligado: false, responde: (c) => (c.op === 'estado' ? ok({ transcrever: { ok: true }, falar: { ok: true } }) : ok({ texto: 'ditado secreto' })) });
  const notas = [];
  const srv = http.createServer(async (req, res) => { if (!await rot.atende(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const host = `127.0.0.1:${srv.address().port}`;
  const rot = criarRoteador({ token: 'tk-de-teste', hosts: new Set([host]), registro: (l) => notas.push(l) });
  registrar(rot, m.voz);
  try {
    assert.deepEqual(rot.rotas(), { leitura: [`${P}/estado`], escrita: [`${P}/transcrever`, `${P}/falar`] });
    const pede = (rota, corpo, cab = {}) => fetch(`http://${host}${P}/${rota}`, corpo ? { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://${host}`, 'x-koema-token': 'tk-de-teste', ...cab }, body: JSON.stringify(corpo) } : { headers: { 'x-koema-token': 'tk-de-teste', ...cab } });
    const e = await pede('estado'); assert.equal(e.status, 200); assert.equal((await e.json()).transcrever.disponivel, true);
    const corpo = { audio_base64: AUDIO, mime: 'audio/webm' };
    assert.equal((await pede('transcrever', corpo, { 'x-koema-token': 'errado' })).status, 403);
    assert.equal((await pede('transcrever', corpo, { origin: 'http://site.exemplo' })).status, 403);
    assert.equal(m.chamadas.filter((c) => c.op === 'transcrever').length, 0);
    const semSentido = await pede('transcrever', corpo); assert.equal(semSentido.status, 403); assert.match((await semSentido.json()).erro, /Microfone desligado/);
    m.estado.ligado = true;
    const r = await pede('transcrever', corpo); assert.equal(r.status, 200); assert.equal((await r.json()).texto, 'ditado secreto');
    assert.ok(!JSON.stringify(notas).includes('ditado secreto'), 'o registro de escritas não guarda o texto ditado');
    // o teto de áudio cabe no teto de corpo do roteador (400 KB): um áudio no limite chega ao módulo
    const noLimite = await pede('transcrever', { audio_base64: Buffer.alloc(LIMITES.audioBytes, 7).toString('base64'), mime: 'audio/webm' });
    assert.equal(noLimite.status, 200);
  } finally { srv.close(); }
});

// O serviço Python de verdade, com um MÓDULO FALSO (sem modelo): confere o protocolo, a saída limpa e a credencial apagada.
// caminho do Python pelo próprio Python (no Windows o `which` do Git devolve /c/...)
const PY = spawnSync('python3', ['--version']).status === 0 ? 'python3' : null;
test('voz_servico.py com módulo falso: protocolo de uma linha JSON, saída suja das bibliotecas não atrapalha', { skip: !PY && 'python3 não está no PATH' }, async () => {
  const dir = fs.mkdtempSync(path.join(TMP, 'py-')), falso = path.join(dir, 'voz_falso.py');
  fs.writeFileSync(falso, [
    'import sys', 'from pathlib import Path', 'BASE = Path(__file__).resolve().parent', 'TOKEN = "credencial-de-mentira"', '_E = {"X": TOKEN}',
    'def limpar_para_fala(t): return t.replace("*", "").strip()',
    'def transcrever(a):', '    print("barulho de biblioteca na saida padrao")', '    return f"li {Path(a).stat().st_size} bytes; token=[{TOKEN}]"',
    'def sintetizar_ogg(t, s):', '    Path(s).write_bytes(("OggS:" + t).encode())', '    return s', ''].join('\n'));
  const servico = path.join(AQUI, '..', 'servidor', 'voz', 'voz_servico.py');
  const voz = criarVoz({ python: execFileSync(PY, ['-c', 'import sys; print(sys.executable)']).toString().trim(), modulo: falso, servico, permitido: () => true, tmp: path.join(dir, 'tmp') });
  const t = await voz.transcrever({ audio_base64: AUDIO, mime: 'audio/wav' });
  assert.equal(t.texto, 'li 20 bytes; token=[]', 'a credencial do módulo foi apagada da memória depois da importação');
  const f = await voz.falar({ texto: 'olá *mundo*' });
  assert.equal(Buffer.from(f.audio_base64, 'base64').toString(), 'OggS:olá *mundo*');
  await recusada(() => voz.falar({ texto: '***' }), 422, /não sobrou texto/);
  const e = await voz.estado();
  assert.equal(e.transcrever.disponivel, false); assert.match(e.transcrever.motivo, /falta: faster_whisper/); // o python do sistema não tem as bibliotecas
  assert.deepEqual(fs.readdirSync(path.join(dir, 'tmp')), []);
  assert.ok(!fs.existsSync(path.join(dir, '__pycache__')), 'não grava __pycache__ ao lado do módulo reaproveitado');
  fs.writeFileSync(falso, 'raise KeyError("CHAVE_QUE_FALTA")\n');
  const voz2 = criarVoz({ python: execFileSync(PY, ['-c', 'import sys; print(sys.executable)']).toString().trim(), modulo: falso, servico, permitido: () => true, tmp: path.join(dir, 'tmp') });
  assert.match((await voz2.estado()).falar.motivo, /não disponível: o módulo de voz não importou.*KeyError.*CHAVE_QUE_FALTA/);
  // Onda servidor: módulo que exige credencial de outro serviço para importar = 503 com o motivo e a saída (módulo separado), não falha genérica
  await recusada(() => voz2.falar({ texto: 'olá' }), 503, /voz não disponível: o módulo de voz não importou.*KeyError.*módulo de voz separado \(KOEMA_VOZ_MODULO ou voz\.json\)/);
  await recusada(() => voz2.transcrever({ audio_base64: AUDIO, mime: 'audio/wav' }), 503, /voz não disponível/);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'tmp')), [], 'o temporário do pedido recusado também foi apagado');
});

// TESTE REAL (opcional): modelos de verdade, em CPU. O áudio é sintetizado aqui mesmo; nenhum microfone, nada gravado fora do temporário.
test('REAL: sintetiza uma frase e transcreve de volta', { skip: process.env.KOEMA_VOZ_TESTE_REAL !== '1' && 'só com KOEMA_VOZ_TESTE_REAL=1', timeout: 300_000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(TMP, 'real-'));
  const voz = criarVoz({ permitido: () => true, tmp });
  const e = await voz.estado();
  assert.equal(e.falar.disponivel, true, e.falar.motivo); assert.equal(e.transcrever.disponivel, true, e.transcrever.motivo);
  const frase = 'Hoje vamos conferir o relatório financeiro antes da reunião de quinta-feira.';
  let t = Date.now(); const f = await voz.falar({ texto: frase }); const tFalar = (Date.now() - t) / 1000;
  const audio = Buffer.from(f.audio_base64, 'base64');
  assert.equal(audio.subarray(0, 4).toString(), 'OggS'); assert.ok(audio.length < LIMITES.audioBytes);
  t = Date.now(); const r = await voz.transcrever({ audio_base64: f.audio_base64, mime: 'audio/ogg' }); const tOuvir = (Date.now() - t) / 1000;
  const pal = (s) => new Set(s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z]{5,}/g));
  const quer = pal(frase), veio = pal(r.texto), acerto = [...quer].filter((p) => veio.has(p)).length / quer.size;
  console.log(`# REAL falar=${tFalar.toFixed(1)}s (${audio.length} bytes) transcrever=${tOuvir.toFixed(1)}s (áudio de ${r.duracao_s}s) acerto_palavras>=5=${Math.round(acerto * 100)}% avisos=${JSON.stringify(e.avisos)}`);
  console.log(`# REAL ouvido: ${r.texto}`);
  assert.ok(acerto >= 0.7, `transcrição longe da frase: ${r.texto}`);
  assert.deepEqual(fs.readdirSync(tmp), [], 'temporário apagado');
});
