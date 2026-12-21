// Onda 30r (D619) · Reuniões: adicionar por arquivo, gravação (mesmo caminho do arquivo), busca na transcrição e
// persistência depois de "reabrir o app" (uma segunda instância de `criarReunioes` sobre a mesma pasta de dados).
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarReunioes, registrarReunioes, criarArmazenamentoLocal, criarImportador, validarArquivoAudio as validarArquivo, PREFIXO, MAX_BYTES_AUDIO as MAX_BYTES } from '../servidor/reunioes.mjs';

const T = () => fs.mkdtempSync(path.join(os.tmpdir(), 'reunioes-onda30r-'));
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 1)]); // EBML válido, "fala" simulada
const webm64 = () => WEBM.toString('base64');
const aguarda = (ms = 0) => new Promise((r) => setTimeout(r, ms));
// motor de voz de mentira (não é o `vozSimulada` do app — esse devolve texto fixo; aqui o texto é escolhido pelo teste,
// para a busca na transcrição ter o que achar). Resolve/rejeita no próximo "tick": imita o fio assíncrono real.
const vozFake = (texto = 'decidimos revisar o orçamento de novembro', atraso = 0) => ({
  chamadas: 0,
  async transcrever(corpo) { this.chamadas++; this.ultimoCorpo = corpo; if (atraso) await aguarda(atraso); return { texto, duracao_s: 12 }; },
});
const vozQuebrada = (motivo = 'motor de voz indisponível no ensaio') => ({ async transcrever() { throw Object.assign(new Error(motivo), { status: 503 }); } });

test('validarArquivo: assinatura dos bytes manda, não o nome/mime; tipo fora da lista e arquivo grande recusam', () => {
  const ok = validarArquivo({ nome: 'reuniao.webm', base64: webm64(), mime: 'audio/webm;codecs=opus' });
  assert.equal(ok.ext, 'webm'); assert.equal(ok.mimeBase, 'audio/webm');
  assert.throws(() => validarArquivo({ nome: 'x.pdf', base64: webm64(), mime: 'application/pdf' }), (e) => e.status === 415, 'mime fora da lista');
  const semSig = Buffer.alloc(100, 0).toString('base64');
  assert.throws(() => validarArquivo({ nome: 'x.webm', base64: semSig, mime: 'audio/webm' }), (e) => e.status === 415, 'bytes não batem com a assinatura');
  const grande = Buffer.concat([WEBM, Buffer.alloc(MAX_BYTES, 2)]).toString('base64');
  assert.throws(() => validarArquivo({ nome: 'x.webm', base64: grande, mime: 'audio/webm' }), (e) => e.status === 413, 'acima do teto de bytes');
  assert.throws(() => validarArquivo({ nome: 'x.webm', base64: '', mime: 'audio/webm' }), (e) => e.status === 400, 'sem arquivo');
});

test('armazenamento local: criar, listar, detalhe, marcar pronto e persistir numa SEGUNDA instância (app reaberto)', () => {
  const dados = path.join(T(), 'reunioes_app');
  const A1 = criarArmazenamentoLocal({ dados });
  const id = A1.criar({ buf: WEBM, ext: 'webm', mime: 'audio/webm', titulo: 'Reunião de teste', origem: 'arquivo', confidencial: false });
  assert.equal(A1.listar().length, 1);
  assert.equal(A1.listar()[0].transcrevendo, true);
  A1.marcarPronto(id, { texto: 'decidimos revisar o orçamento de novembro', duracao_s: 30 });
  const d1 = A1.detalhe(id);
  assert.equal(d1.falas.length, 1); assert.equal(d1.falas[0].txt, 'decidimos revisar o orçamento de novembro');
  assert.equal(d1.transcrevendo, false); assert.equal(d1.pendentes.length, 0, 'sem diarização nesta fonte: não finge vozes para identificar');
  // "reiniciar a ponte": outra instância, mesma pasta de dados.
  const A2 = criarArmazenamentoLocal({ dados });
  assert.deepEqual(A2.listar().map((r) => r.pasta), [PREFIXO + id]);
  assert.equal(A2.detalhe(id).falas[0].txt, d1.falas[0].txt);
  assert.ok(A2.caminhoAudio(id)?.caminho && fs.existsSync(A2.caminhoAudio(id).caminho));
});

test('busca acha pela transcrição e pelo título; renomear persiste; cancelado some da lista e do detalhe', () => {
  const dados = path.join(T(), 'reunioes_app');
  const A = criarArmazenamentoLocal({ dados });
  const a = A.criar({ buf: WEBM, ext: 'webm', mime: 'audio/webm', titulo: 'Alinhamento comercial', origem: 'arquivo' });
  A.marcarPronto(a, { texto: 'falamos sobre o contrato do cliente XPTO', duracao_s: 5 });
  const b = A.criar({ buf: WEBM, ext: 'webm', mime: 'audio/webm', titulo: 'Outra pauta', origem: 'gravacao' });
  A.marcarPronto(b, { texto: 'nada a ver com o termo buscado', duracao_s: 5 });
  assert.deepEqual(A.buscar('XPTO'), [PREFIXO + a]);
  assert.deepEqual(A.buscar('alinhamento'), [PREFIXO + a], 'acento/caixa não importam');
  assert.ok(A.renomear(a, 'Novo título'));
  assert.equal(A.detalhe(a).meta.titulo, 'Novo título');
  A.marcarCancelado(b);
  assert.deepEqual(A.listar().map((r) => r.pasta), [PREFIXO + a]);
  assert.equal(A.detalhe(b), null);
});

test('importador: recebe, transcreve em segundo plano e some do erro quando o motor falha', async () => {
  const dados = path.join(T(), 'reunioes_app');
  const A = criarArmazenamentoLocal({ dados });
  const voz = vozFake('ata da reunião de produto', 5);
  const imp = criarImportador({ armazenamento: A, voz });
  const r = imp.receber({ nome: 'reuniao.webm', base64: webm64(), mime: 'audio/webm', origem: 'arquivo', titulo: 'Produto' });
  assert.match(r.pasta, new RegExp(`^${PREFIXO}`));
  const id = r.pasta.slice(PREFIXO.length);
  assert.equal(A.detalhe(id).transcrevendo, true, 'a resposta volta antes de a transcrição terminar: progresso visível');
  await aguarda(20);
  const pronto = A.detalhe(id);
  assert.equal(pronto.transcrevendo, false); assert.equal(pronto.falas[0].txt, 'ata da reunião de produto');

  const imp2 = criarImportador({ armazenamento: A, voz: vozQuebrada('faster-whisper ausente') });
  const r2 = imp2.receber({ nome: 'reuniao2.webm', base64: webm64(), mime: 'audio/webm', origem: 'gravacao' });
  await aguarda(10);
  const falhou = A.detalhe(r2.pasta.slice(PREFIXO.length));
  assert.equal(falhou.erro, 'faster-whisper ausente');
});

test('importador: cancelar some da lista na hora; quando a chamada em voo termina, a pasta é apagada do disco', async () => {
  const dados = path.join(T(), 'reunioes_app');
  const A = criarArmazenamentoLocal({ dados });
  const voz = vozFake('texto que não deveria sobreviver', 15);
  const imp = criarImportador({ armazenamento: A, voz });
  const r = imp.receber({ nome: 'c.webm', base64: webm64(), mime: 'audio/webm', origem: 'arquivo' });
  const id = r.pasta.slice(PREFIXO.length);
  imp.cancelar(id);
  assert.deepEqual(A.listar(), [], 'some da lista imediatamente, sem esperar o motor responder');
  assert.equal(A.detalhe(id), null);
  const pastaDisco = path.join(dados, id);
  assert.ok(fs.existsSync(pastaDisco), 'ainda não apagado: a chamada ao motor segue em voo');
  await aguarda(25);
  assert.ok(!fs.existsSync(pastaDisco), 'depois que o motor respondeu, o disco foi limpo');
});

test('criarReunioes: lista junta externa + local; detalhe roteia pelo prefixo; serviço externo fora do ar não derruba a local', async () => {
  const dados = path.join(T(), 'reunioes_app');
  const marcas = path.join(T(), 'm.json');
  const voz = vozFake('texto local', 0);
  const transporteFalha = async () => { throw new Error('sem rede'); };
  const s = criarReunioes({ transporte: transporteFalha, marcas, dados, voz });
  const r = s.importarArquivo({ nome: 'x.webm', base64: webm64(), mime: 'audio/webm', origem: 'arquivo', titulo: 'Da lista' });
  await aguarda(10);
  const lista = await s.lista();
  assert.deepEqual(lista.map((x) => x.pasta), [r.pasta], 'externa falhou (sem rede); a local aparece do mesmo jeito');
  const d = await s.detalhe(r.pasta);
  assert.equal(d.meta.titulo, 'Da lista');
  await assert.rejects(() => s.detalhe('pasta-externa-qualquer'), (e) => e.status === 502, 'pasta externa sem o formato dela segue indo para a fonte externa (que aqui está fora do ar)');
});

test('criarReunioes: buscar junta as duas fontes mesmo com a externa fora do ar; renomear e cancelar só valem para pastas locais', async () => {
  const dados = path.join(T(), 'reunioes_app');
  const marcas = path.join(T(), 'm.json');
  const voz = vozFake('ata sobre o projeto novo', 0);
  const transporteFalha = async () => { throw new Error('sem rede'); };
  const s = criarReunioes({ transporte: transporteFalha, marcas, dados, voz });
  const r = s.importarArquivo({ nome: 'x.webm', base64: webm64(), mime: 'audio/webm', origem: 'arquivo' });
  await aguarda(10);
  const busca = await s.buscar('projeto');
  assert.deepEqual(busca.pastas, [r.pasta]);
  assert.throws(() => s.renomear({ p: '2026-11-16', titulo: 'x' }), (e) => e.status === 400, 'reunião externa não pode ser renomeada nesta versão');
  const ren = s.renomear({ p: r.pasta, titulo: 'Título novo' });
  assert.equal(ren.titulo, 'Título novo');
  assert.throws(() => s.cancelarImportacao({ p: '2026-11-16' }), (e) => e.status === 400);
  assert.throws(() => s.nomear({ p: r.pasta, chave: 'Pessoa 1', nome: 'Ana' }), (e) => e.status === 400, 'reunião local não tem vozes para identificar');
});

test('rotas registradas: importar NÃO entra no roteador de 400 KB; as outras entram', () => {
  const rotas = { leitura: [], escrita: [] };
  registrarReunioes({ leitura: (p) => rotas.leitura.push(p), escrita: (p) => rotas.escrita.push(p) }, criarReunioes({}));
  for (const p of ['/api/k/reunioes/renomear', '/api/k/reunioes/cancelar', '/api/k/reunioes/marcar', '/api/k/reunioes/nomear']) assert.ok(rotas.escrita.includes(p), p);
  assert.ok(!rotas.escrita.includes('/api/k/reunioes/importar'), 'importar tem corpo grande demais para este roteador; é registrada à parte em koema-ui.mjs');
});

test('sem `dados`/`voz`: adicionar e gravar recusam explicando (não fingem que funciona)', () => {
  const s = criarReunioes({});
  assert.throws(() => s.importarArquivo({ nome: 'x.webm', base64: webm64(), mime: 'audio/webm' }), (e) => e.status === 503);
});
