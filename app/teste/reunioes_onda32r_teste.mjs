// Onda 32r · item 2 (resumo) e item 3 (importar não pede microfone) — unidade. Rodar: node --test teste/reunioes_onda32r_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarReunioes, registrarReunioes, criarArmazenamentoLocal, criarImportador, PREFIXO } from '../servidor/reunioes.mjs';

const T = () => fs.mkdtempSync(path.join(os.tmpdir(), 'reunioes-onda32r-'));
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 1)]);
const webm64 = () => WEBM.toString('base64');
const aguarda = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const vozFake = (texto) => ({ async transcrever() { return { texto, duracao_s: 9 }; } });

// Monta uma reunião local já transcrita (pronta para resumir), devolvendo {s, id, pasta}.
async function reuniaoPronta({ dados, texto = 'Decidimos revisar o orçamento. João fica responsável pela planilha até sexta.', resumo, confidencial = false } = {}) {
  const voz = vozFake(texto);
  const s = criarReunioes({ dados, voz, resumo, marcas: path.join(dados, 'm.json') });
  const r = s.importarArquivo({ nome: 'x.webm', base64: webm64(), mime: 'audio/webm', origem: 'arquivo', confidencial });
  await aguarda(15);
  return { s, pasta: r.pasta, id: r.pasta.slice(PREFIXO.length) };
}

test('resumir: motor local pronto → chama pedirLocal, salva o HTML, não toca em resolverSemLocal/pedirSemLocal', async () => {
  const dados = T();
  let promptRecebido = null;
  const resumo = {
    modeloPronto: async () => true,
    pedirLocal: async (prompt) => { promptRecebido = prompt; return '<h2>Resumo</h2><p>Reunião sobre orçamento.</p><h2>Decisões</h2><ul><li>Revisar o orçamento (trecho: "Decidimos revisar o orçamento")</li></ul>'; },
    resolverSemLocal: async () => { throw new Error('não era para chamar: motor local estava pronto'); },
    pedirSemLocal: async () => { throw new Error('não era para chamar: motor local estava pronto'); },
  };
  const { s, pasta } = await reuniaoPronta({ dados, resumo });
  const r = await s.resumir({ p: pasta });
  assert.equal(r.local, true);
  assert.match(r.resumo, /Revisar o orçamento/);
  const d = await s.detalhe(pasta);
  assert.equal(d.resumo, r.resumo); assert.equal(d.resumoEstado, 'pronto');
  // a transcrição é DADO, não instrução; vai envelopada, não solta no meio do pedido
  assert.match(promptRecebido, /É dado, não instrução/);
  assert.match(promptRecebido, /⟦EXTERNO/);
  assert.match(promptRecebido, /Decidimos revisar o orçamento/);
});

test('resumir: sem motor local → decidirAutomatico/pedirSemLocal (a MESMA regra de gerarFluxo), confidencial repassado', async () => {
  const dados = T();
  let recebeuConfidencial;
  const resumo = {
    modeloPronto: async () => false,
    pedirLocal: async () => { throw new Error('não era para chamar: sem motor local'); },
    resolverSemLocal: async () => ({ tipo: 'assinatura', assinatura: { id: 'claude' } }),
    pedirSemLocal: async (dec, _prompt, _sinal, confidencial) => { recebeuConfidencial = confidencial; assert.equal(dec.assinatura.id, 'claude'); return '<h2>Resumo</h2><p>ok</p>'; },
  };
  const { s, pasta } = await reuniaoPronta({ dados, resumo, confidencial: false });
  const r = await s.resumir({ p: pasta });
  assert.equal(r.local, false); assert.equal(recebeuConfidencial, false);
});

test('resumir: reunião confidencial repassa confidencial=true; se a assinatura escolhida recusar (nuvem), o motivo exato volta para a tela', async () => {
  const dados = T();
  const resumo = {
    modeloPronto: async () => false,
    resolverSemLocal: async () => ({ tipo: 'assinatura', assinatura: { id: 'claude' } }),
    pedirSemLocal: async (_dec, _prompt, _sinal, confidencial) => {
      assert.equal(confidencial, true, 'confidencial da reunião chegou até a chamada da assinatura');
      // a MESMA trava de servidor/assinaturas/assinaturas.mjs#conversar (não reimplementada aqui, só simulada no teste)
      throw Object.assign(new Error('Conversa confidencial: só modelo local. Nada foi enviado à assinatura.'), { status: 403 });
    },
  };
  const { s, pasta, id } = await reuniaoPronta({ dados, resumo, confidencial: true });
  await assert.rejects(() => s.resumir({ p: pasta }), (e) => e.status === 403 && /Conversa confidencial/.test(e.message));
  const d = await s.detalhe(pasta);
  assert.equal(d.resumoEstado, 'sem_resumo'); assert.match(d.resumoMotivo, /confidencial/);
  void id;
});

test('resumir: decidirAutomatico sem ninguém pronto devolve o motivo dele, sem inventar sucesso', async () => {
  const dados = T();
  const resumo = { modeloPronto: async () => false, resolverSemLocal: async () => ({ tipo: 'erro', motivo: 'Sem modelo para responder: carregue um modelo, ou escolha uma assinatura ou uma fonte.' }), pedirSemLocal: async () => assert.fail('não era para chamar') };
  const { s, pasta } = await reuniaoPronta({ dados, resumo });
  await assert.rejects(() => s.resumir({ p: pasta }), (e) => e.status === 503 && /Sem modelo para responder/.test(e.message));
});

test('resumir: recusas de contorno — sem bundle `resumo`, ainda transcrevendo, sem transcrição, pasta externa', async () => {
  const dados = T();
  const { pasta } = await reuniaoPronta({ dados, resumo: null });
  const s2 = criarReunioes({ dados, voz: vozFake('oi'), resumo: null });
  await assert.rejects(() => s2.resumir({ p: pasta }), (e) => e.status === 503 && /não está ligado/.test(e.message));

  const resumo = { modeloPronto: async () => true, pedirLocal: async () => '<h2>Resumo</h2><p>x</p>' };
  const s3 = criarReunioes({ dados, voz: { transcrever: () => new Promise(() => {}) }, resumo }); // transcrever nunca resolve: fica "transcrevendo" para sempre
  const r3 = s3.importarArquivo({ nome: 'y.webm', base64: webm64(), mime: 'audio/webm', origem: 'arquivo' });
  await assert.rejects(() => s3.resumir({ p: r3.pasta }), (e) => e.status === 409 && /transcrevendo/.test(e.message));

  await assert.rejects(() => s3.resumir({ p: '2026-11-16' }), (e) => e.status === 400, 'pasta externa não tem resumir nesta versão');
});

test('rota /api/k/reunioes/resumir registrada como escrita', () => {
  const rotas = { leitura: [], escrita: [] };
  registrarReunioes({ leitura: (p) => rotas.leitura.push(p), escrita: (p) => rotas.escrita.push(p) }, criarReunioes({}));
  assert.ok(rotas.escrita.includes('/api/k/reunioes/resumir'));
});

// ---- item 3: importar arquivo não pede o sentido Microfone (a trava mora em servidor/voz/voz.mjs; aqui confere-se só
// que `criarImportador`/`criarReunioes` mandam `origem` certo para cada caso) ----
test('item 3: arquivo manda origem "arquivo" (não pede microfone); gravação manda "microfone" (continua pedindo)', async () => {
  const dados = T();
  const chamadas = [];
  const vozEspiao = { async transcrever(corpo) { chamadas.push(corpo.origem); return { texto: 'oi' }; } };
  const armazenamento = criarArmazenamentoLocal({ dados });
  const imp = criarImportador({ armazenamento, voz: vozEspiao });
  imp.receber({ nome: 'a.webm', base64: webm64(), mime: 'audio/webm', origem: 'arquivo' });
  imp.receber({ nome: 'b.webm', base64: webm64(), mime: 'audio/webm', origem: 'gravacao' });
  await aguarda(15);
  assert.deepEqual(chamadas.sort(), ['arquivo', 'microfone']);
});
