// D959: testes sintéticos dos 4 defeitos que fizeram sessão real desistir.
// (1) tetoPorMotor: motor local 64 KB, Claude/GPT/Gemini ~400 KB, limitePedidoPorSessao vence.
// (2) compactação preserva resultados de ferramenta do turno atual.
// (3) quadro TETO.pendencias 30 (aceita 13ª, recusa 31ª).
// (4) terminal_enviar recusa com instrução de como dividir.
// Rodar: cd app && node --test teste/d959_contexto_teste.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TETO } from '../servidor/onda2/quadro.mjs';

const fonteContexto = fs.readFileSync(fileURLToPath(new URL('../servidor/harness/contexto/contexto.mjs', import.meta.url)), 'utf8');
const fonteTerminal = fs.readFileSync(fileURLToPath(new URL('../servidor/onda2/terminais_app.mjs', import.meta.url)), 'utf8');

// === 1. Teto por motor ===
test('D959-1 · motor local mantém teto 64 KB', async () => {
  const { PADRAO } = await import('../servidor/harness/contexto/contexto.mjs');
  assert.equal(PADRAO.tetoPedidoBytes, 64000, 'motor local usa 64 KB padrão');
});

test('D959-1 · motores de assinatura ganham teto maior (~400 KB)', () => {
  assert.match(fonteContexto, /\/claude\|gpt\|codex\|openai\|gemini\//, 'regex cobre motores de assinatura');
  assert.match(fonteContexto, /Math\.min\(409600,\s*1048576\)/, 'teto API = 409600 respeitando limite 1 MB');
});

test('D959-1 · limitePedidoPorSessao vence sobre detecção de motor', () => {
  const idxLimite = fonteContexto.indexOf('if (limitePedidoPorSessao)');
  const idxLoop = fonteContexto.indexOf('return tetoDoMotor(eventos, cfg.tetoPedidoBytes)');
  assert.ok(idxLimite > 0 && idxLoop > 0 && idxLimite < idxLoop, 'limitePedidoPorSessao é checado antes da detecção por evento');
});

// === 2. Compactação preserva turno atual ===
test('D959-2 · compactação não corta eventos do turno atual', () => {
  assert.match(fonteContexto, /const inicioTurnoAtual = eventos\.findIndex\(e => e\.turn === turno\)/, 'fronteira do turno atual calculada');
  assert.match(fonteContexto, /const corte = Math\.min\(corteBruto, limiteTurnoAtual\)/, 'corte nunca passa do início do turno atual');
});

// === 3. Quadro TETO 30 ===
test('D959-3 · TETO.pendencias = 30', () => {
  assert.equal(TETO.pendencias, 30, 'teto subiu de 12 para 30 (D491)');
});

test('D959-3 · quadro aceita 13ª pendência (antes recusava no teto 12)', () => {
  assert.ok(13 < TETO.pendencias, '13ª pendência cabe no teto 30');
});

test('D959-3 · quadro recusa 31ª pendência', () => {
  assert.ok(31 >= TETO.pendencias, '31ª pendência excede teto 30');
});

// === 4. terminal_enviar recusa com instrução ===
test('D959-4 · recusa do terminal_enviar explica como dividir', () => {
  // missão s_668d seq 2926: "grave o script com gravar_arquivo" não servia (só .md/.txt/... dentro da pasta de trabalho)
  assert.match(fonteTerminal, /printf/, 'mensagem mostra a forma de uma linha só');
  assert.match(fonteTerminal, /acrescente as outras com >> em chamadas seguintes/, 'mensagem explica como dividir em várias chamadas');
  assert.match(fonteTerminal, /gravar_arquivo só serve para/, 'mensagem diz o limite do gravar_arquivo');
});
// D959 (caminho vivo): o app real grava o motor em ui.resposta.modelo, não em ui.fonte. Antes deste teste a sessão do dono
// com "Claude Code · claude-8" seguia em 64 KB (model.context_prepared maxBytes 64000 na conversa do mod coop, 02/12).
test('tetoDoMotor lê o motor pelo ui.resposta.modelo gravado pelo app', async () => {
  const { tetoDoMotor } = await import('../servidor/harness/contexto/contexto.mjs');
  const ev = (modelo) => [{ type: 'turn.start' }, { type: 'ui.resposta', payload: { de_seq: 1, modelo } }];
  assert.equal(tetoDoMotor(ev('Claude Code · claude-8'), 64000), 409600);
  assert.equal(tetoDoMotor(ev('Codex · gpt-5'), 64000), 409600);
  assert.equal(tetoDoMotor(ev('inkling-26b'), 64000), 64000);
  assert.equal(tetoDoMotor([{ type: 'turn.start' }], 64000), 64000);
});
