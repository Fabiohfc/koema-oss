// Onda 32r, item 1(a) · PROVA REAL pedida pelo coordenador: o motor de voz de VERDADE do computador do dono
// (~/.koema/telegram-voz/.venv + voz.py, os mesmos caminhos padrão de servidor/voz/voz.mjs:27-28), chamado pela ROTA
// DE REUNIÕES (importador + armazenamento de servidor/reunioes.mjs), não só pela função crua de voz.mjs.
// Único arquivo tocado fora do permitido: NENHUM. Só EXECUTA o Python/módulo reais (leitura + execução, como autorizado);
// não edita, não instala, não baixa nada (HF_HUB_OFFLINE=1 continua ligado, herdado de voz.mjs). Áudio: sintetizado
// pelo PRÓPRIO ambiente de voz real (texto → fala, pela função `falar()` já existente) — nunca uma gravação do dono.
// Rodar: KOEMA_VOZ_TESTE_REAL=1 node --test teste/reunioes_motor_real_teste.mjs   (timeout 300s; sem rede: offline)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { criarVoz, LIMITES } from '../servidor/voz/voz.mjs';
import { criarArmazenamentoLocal, criarImportador, PREFIXO } from '../servidor/reunioes.mjs';

const SKIP = process.env.KOEMA_VOZ_TESTE_REAL !== '1' && 'só com KOEMA_VOZ_TESTE_REAL=1 (motor de voz REAL do computador, offline)';
const aguarda = (ms) => new Promise((r) => setTimeout(r, ms));

// Executor instrumentado: o mesmo contrato de `executarPadrao` (servidor/voz/voz.mjs), só que amostra VmRSS do filho
// (/proc/<pid>/status) a cada 50 ms enquanto ele roda, para medir o pico de memória do processo Python real.
function executarComMemoria(pico) {
  return (cmd, args, { entrada = '', env, timeout = LIMITES.tempoMs } = {}) => new Promise((ok) => {
    const filho = execFile(cmd, args, { env, timeout, killSignal: 'SIGKILL', maxBuffer: 8 << 20 },
      (e, out, err) => { clearInterval(t); ok({ ok: !e, codigo: e ? e.code ?? null : 0, tempo: Boolean(e?.killed), saida: out || '', erro: err || '' }); });
    filho.stdin?.on('error', () => {}); filho.stdin?.end(entrada);
    const t = setInterval(() => {
      try {
        const kb = Number(/VmRSS:\s*(\d+)\s*kB/.exec(fs.readFileSync(`/proc/${filho.pid}/status`, 'utf8'))?.[1]);
        if (Number.isFinite(kb)) pico.kb = Math.max(pico.kb, kb);
      } catch { /* o processo já terminou entre a leitura e o intervalo seguinte: sem problema, fica o último pico visto */ }
    }, 50);
  });
}

test('REUNIÕES · motor de voz REAL, pela rota de importar (não a função crua de voz.mjs)', { skip: SKIP, timeout: 300_000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reunioes-motor-real-'));
  const dadosVoz = path.join(tmp, 'voz_tmp'), dadosReuniao = path.join(tmp, 'reunioes_app');

  // 1) sintetiza a fala de referência com o PRÓPRIO motor real (texto → áudio): nunca uma gravação do dono.
  const picoFalar = { kb: 0 };
  const vozFalar = criarVoz({ permitido: () => true, tmp: dadosVoz, executar: executarComMemoria(picoFalar) });
  const REFERENCIA = 'Pessoal, ficou combinado revisar o orçamento de novembro até sexta-feira e confirmar o fornecedor na próxima reunião.';
  const tSintese0 = Date.now();
  const sintese = await vozFalar.falar({ texto: REFERENCIA });
  const tSintese = (Date.now() - tSintese0) / 1000;
  assert.equal(Buffer.from(sintese.audio_base64, 'base64').subarray(0, 4).toString(), 'OggS');

  // 2) a ROTA DE REUNIÕES: armazenamento local + importador reais (servidor/reunioes.mjs), motor de voz REAL por baixo
  // — a mesma instância que a ponte usaria (REUNIOES_VOZ em servidor/koema-ui.mjs), com teto maior que o do ditado.
  const picoTranscrever = { kb: 0 };
  const vozReunioes = criarVoz({ permitido: () => true, tmp: dadosVoz, executar: executarComMemoria(picoTranscrever),
    limites: { audioBytes: 25 * 1024 * 1024, segundos: 3 * 60 * 60 } });
  const armazenamento = criarArmazenamentoLocal({ dados: dadosReuniao });
  const importador = criarImportador({ armazenamento, voz: vozReunioes });

  const tImportar0 = Date.now();
  const r = importador.receber({ nome: 'reuniao_sintetica.ogg', base64: sintese.audio_base64, mime: 'audio/ogg', origem: 'arquivo' });
  assert.match(r.pasta, new RegExp(`^${PREFIXO}`));
  const id = r.pasta.slice(PREFIXO.length);

  let pronto = null;
  for (let i = 0; i < 300 && !pronto; i++) { // até 60 s (300 × 200 ms)
    const d = armazenamento.detalhe(id);
    if (d && !d.transcrevendo) pronto = d; else await aguarda(200);
  }
  const tTranscrever = (Date.now() - tImportar0) / 1000;
  assert.ok(pronto, 'a reunião não terminou de transcrever a tempo (60 s)');
  assert.equal(pronto.erro, null, pronto.erro || '');
  assert.equal(pronto.falas.length, 1);
  const texto = pronto.falas[0].txt;

  // taxa de erro (palavras com 5+ letras, sem acento/caixa) contra o texto de referência — mesma régua do teste REAL de voz.mjs
  const pal = (s) => new Set(s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z]{5,}/g) || []);
  const quer = pal(REFERENCIA), veio = pal(texto), acerto = [...quer].filter((p) => veio.has(p)).length / quer.size;
  const erro = 1 - acerto;

  console.log(`# MOTOR REAL (rota de Reuniões) — referência: "${REFERENCIA}"`);
  console.log(`# MOTOR REAL — transcrito: "${texto}"`);
  console.log(`# MOTOR REAL — síntese: ${tSintese.toFixed(1)}s (pico RSS do processo Python: ${(picoFalar.kb / 1024).toFixed(0)} MiB)`);
  console.log(`# MOTOR REAL — importar+transcrever pela rota de Reuniões: ${tTranscrever.toFixed(1)}s (pico RSS do processo Python: ${(picoTranscrever.kb / 1024).toFixed(0)} MiB)`);
  console.log(`# MOTOR REAL — taxa de erro (palavras de 5+ letras): ${(erro * 100).toFixed(0)}% (acerto ${(acerto * 100).toFixed(0)}%)`);
  assert.ok(erro <= 0.3, `transcrição longe demais da referência: "${texto}"`);
  assert.deepEqual(fs.readdirSync(dadosVoz).filter((f) => f !== 'tmp'), [], 'nada sobrou fora da pasta de reunião e do tmp de voz');
});
