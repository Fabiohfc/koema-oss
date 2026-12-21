// D676 (19/11) · "Adicionar reunião" sem motor de voz: importar transcrição de texto/legenda (.txt/.srt/.vtt), sem
// nenhuma dependência do telegram-voz. Rodar: node --test teste/reunioes_texto_d676_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarReunioes, criarImportador, criarArmazenamentoLocal, validarArquivoTexto, PREFIXO } from '../servidor/reunioes.mjs';

const T = () => fs.mkdtempSync(path.join(os.tmpdir(), 'reunioes-texto-d676-'));
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
// `voz: undefined` em TODOS os testes abaixo: se algum caminho precisasse do motor, ia explodir (TypeError) em vez
// de só não ser chamado — a prova de "zero dependência" é não precisar nem fingir um motor de voz.

test('validarArquivoTexto: .txt passa cru, .srt e .vtt perdem número/timecode e sobra só a fala', () => {
  const txt = validarArquivoTexto({ nome: 'ata.txt', base64: b64('Combinamos revisar o orçamento até sexta.') });
  assert.equal(txt.texto, 'Combinamos revisar o orçamento até sexta.'); assert.equal(txt.ext, 'txt');

  const srt = validarArquivoTexto({ nome: 'reuniao.srt', base64: b64(
    '1\n00:00:01,000 --> 00:00:03,500\nOlá pessoal, bom dia.\n\n2\n00:00:04,000 --> 00:00:07,000\nVamos revisar\no orçamento.\n') });
  assert.equal(srt.texto, 'Olá pessoal, bom dia.\nVamos revisar o orçamento.'); assert.equal(srt.ext, 'srt');

  const vtt = validarArquivoTexto({ nome: 'legenda.vtt', base64: b64(
    'WEBVTT\n\nNOTE gerado automaticamente\n\n00:00:01.000 --> 00:00:03.000\nOlá pessoal.\n\n00:00:03.500 --> 00:00:05.000\nBom dia a todos.\n') });
  assert.equal(vtt.texto, 'Olá pessoal.\nBom dia a todos.'); assert.equal(vtt.ext, 'vtt');
});

test('validarArquivoTexto: recusa extensão fora da lista, base64 inválido, vazio e acima do teto', () => {
  assert.throws(() => validarArquivoTexto({ nome: 'audio.mp3', base64: b64('x') }), /tipo de transcrição não aceito/);
  assert.throws(() => validarArquivoTexto({ nome: 'a.txt', base64: 'não é base64!' }), /conteúdo não é base64/);
  assert.throws(() => validarArquivoTexto({ nome: 'a.txt', base64: b64('   ') }), /vazio/);
  assert.throws(() => validarArquivoTexto({ nome: 'a.srt', base64: b64('1\n00:00:01,000 --> 00:00:02,000\n\n') }), /vazio|sem fala/);
  const grande = b64('x'.repeat(2 * 1024 * 1024 + 10));
  assert.throws(() => validarArquivoTexto({ nome: 'a.txt', base64: grande }), /acima de/);
});

test('receberTexto: cria reunião PRONTA na hora (nunca "transcrevendo"), sem áudio, sem tocar em `voz`', () => {
  const dados = T();
  const A = criarArmazenamentoLocal({ dados });
  const IMP = criarImportador({ armazenamento: A, voz: undefined });
  const r = IMP.receberTexto({ nome: 'ata.txt', base64: b64('Decidimos revisar o orçamento. Ana fica responsável.') });
  const id = r.pasta.slice(PREFIXO.length);

  const item = A.listar().find((i) => i.pasta === r.pasta);
  assert.equal(item.transcrevendo, false, 'pronta na hora: nunca passa por "transcrevendo"');
  assert.equal(item.audio, false, 'transcrição de texto não tem áudio');

  const d = A.detalhe(id);
  assert.equal(d.falas.length, 1); assert.match(d.falas[0].txt, /Decidimos revisar o orçamento/);
  assert.equal(d.audio, false); assert.equal(d.erro, null);
});

test('receberTexto: recusa sem armazenamento (503) e sem arquivo válido (400/415) — nunca 503 por falta de `voz`', () => {
  const IMP = criarImportador({ armazenamento: null, voz: undefined });
  assert.throws(() => IMP.receberTexto({ nome: 'a.txt', base64: b64('x') }), (e) => e.status === 503);
  const dados = T(), A = criarArmazenamentoLocal({ dados }), IMP2 = criarImportador({ armazenamento: A, voz: undefined });
  assert.throws(() => IMP2.receberTexto({ nome: 'a.mp3', base64: b64('x') }), (e) => e.status === 415);
  assert.throws(() => IMP2.receberTexto({ base64: b64('x') }), (e) => e.status === 400); // falta o nome
});

test('criarReunioes().importarTexto: rota de ponta a ponta, aparece em lista() e detalhe(), sem instância de voz nenhuma', async () => {
  const dados = T();
  const s = criarReunioes({ dados, voz: undefined, marcas: path.join(dados, 'm.json') }); // nem `voz` foi passado
  const r = s.importarTexto({ nome: 'ata.srt', base64: b64('1\n00:00:00,000 --> 00:00:02,000\nTexto da reunião importada.\n') });
  assert.match(r.feito, /importação de transcrição/);

  const lista = await s.lista().catch((e) => { throw new Error(`lista() não deveria falhar sem fonte externa no ar aqui: ${e.message}`); });
  const item = lista.find((i) => i.pasta === r.pasta);
  assert.ok(item, 'a reunião de texto aparece na lista'); assert.equal(item.audio, false);

  const d = s.detalhe(r.pasta);
  assert.match(d.falas[0].txt, /Texto da reunião importada/);
  // confidencial: default false; cancelar não se aplica (já está "pronto", nunca "transcrevendo")
  assert.throws(() => s.cancelarImportacao({ p: r.pasta }), (e) => e.status === 409);
});

test('importarTexto: sem armazenamento (`dados` ausente) recusa 503 — mesma régua de importarArquivo', () => {
  const s = criarReunioes({ voz: undefined }); // sem `dados`: nem ARM nem IMPORTADOR existem
  assert.throws(() => s.importarTexto({ nome: 'a.txt', base64: b64('x') }), (e) => e.status === 503);
});
