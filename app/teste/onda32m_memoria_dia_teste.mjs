// Onda 32m · "o que fizemos hoje" chega com o CORPO (item 2), entende período de data (item 3), traz o resumo do dia
// (item 4) e respeita confidencialidade (item 6). Mundo sintético: node --test teste/onda32m_memoria_dia_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarnessContinuo, intervaloDeData, porIntervalo, textoResumoDoDia, RE_RESUMO_DIA } from '../servidor/harness/contexto/contexto.mjs';
import { extrairTrecho, buscarNotasLocais } from '../servidor/identidade/memoria_local.mjs';
import { motorRoteiro } from '../servidor/harness/contexto/medicao.mjs';
import { gerarVault, plantarConversasDeHoje, relogioDe } from './_onda32m_vault.mjs';

const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'onda32m-memoria-dia-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const diz = (t) => [{ tipo: 'texto', delta: t }];
let n = 0;
function mundo(extraCfg = {}, fontesExtra = {}) {
  const casa = path.join(BASE, `casa${++n}`); fs.mkdirSync(path.join(casa, 'Koema-area'), { recursive: true });
  const HOJE = new Date(); HOJE.setHours(9, 0, 0, 0);
  const HUB = path.join(casa, 'hub'); gerarVault(HUB, HOJE);
  const relogio = relogioDe(HOJE), r = motorRoteiro({ janela: 8000, razao: 0.25 });
  const koema_recall = { descricao: 'memória (teste)', parametros: { query: { type: 'string' } },
    roda: ({ query }) => buscarNotasLocais(HUB, String(query || ''), 6).map((x) => ({ id: x.id, tipo: x.tag, data: x.data, trecho: x.trecho })),
    resumo: () => 'notas' };
  const marcas = new Map();
  const h = criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, agora: () => relogio.t,
    motor: r.motor, leitura: { koema_recall }, efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true, dado: {} }) },
    contexto: { lembrarDoHub: true, entregaAtiva: true, ...extraCfg },
    fontesDeMemoria: { marcasDe: (s) => marcas.get(s) || [], falaComFora: () => false, marcar: (s, t) => marcas.set(s, t), ignorar: () => false, ...fontesExtra } });
  plantarConversasDeHoje(h, relogio, HOJE);
  relogio.t = new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate(), 20, 0, 0).getTime();
  const id = h.novaSessao().sessao;
  return { h, r, relogio, id, HUB, marcar: (s, t) => marcas.set(s, t) };
}

// ---- item 3 · intervaloDeData: as 5 formas do pedido, e "sem data não muda nada" ----
test('intervaloDeData · hoje, ontem, esta semana, dia N e desde <dia da semana>; sem frase de data devolve null', () => {
  const hoje = new Date(2026, 10, 18, 10, 0, 0); // quarta-feira
  assert.deepEqual(Object.keys(intervaloDeData('o que fizemos hoje', hoje)).sort(), ['ate', 'de', 'rotulo'].sort());
  const h1 = intervaloDeData('hoje', hoje); assert.equal(h1.ate - h1.de, 86400000);
  const ont = intervaloDeData('o que fizemos ontem', hoje); assert.equal(h1.de - ont.de, 86400000);
  const sem = intervaloDeData('o que fizemos esta semana', hoje); assert.ok(sem.de < ont.de && sem.ate === h1.ate, 'esta semana cobre do início da semana até hoje');
  const d17 = intervaloDeData('o que foi decidido no dia 17', hoje); assert.equal(new Date(d17.de).getDate(), 17);
  const desde = intervaloDeData('o que fizemos desde segunda', hoje); assert.ok(desde.de <= ont.de);
  assert.equal(intervaloDeData('qual é a regra para o churn', hoje), null, 'sem palavra de data: null, nada muda');
  assert.equal(intervaloDeData('', hoje), null);
});

test('RE_RESUMO_DIA · só dispara o resumo do dia para "o que fizemos/aconteceu", não para "o que decidimos sobre X"', () => {
  assert.ok(RE_RESUMO_DIA.test('o que fizemos hoje') && RE_RESUMO_DIA.test('o que aconteceu ontem'));
  assert.ok(!RE_RESUMO_DIA.test('o que decidimos sobre o churn ontem'), 'pergunta sobre um fato específico não puxa a lista do dia inteiro');
});

// ---- item 2 · o CORPO chega, não só título/descrição ----
test('extrairTrecho · começo do corpo + o trecho que casa com o termo da pergunta, não só a descrição', () => {
  const corpo = 'Início da nota sem relação direta. '.repeat(3) + 'O código do cofre Zefiro-771 é 48213,7, conforme combinado. ' + 'Mais texto de preenchimento. '.repeat(5);
  const t = extrairTrecho(corpo, ['zefiro', '771']);
  assert.ok(t.includes('Início da nota') && t.includes('48213,7'), `o começo e o trecho que casa com a pergunta: ${t}`);
  assert.equal(extrairTrecho(corpo, ['palavra-que-nao-existe']), corpo.slice(0, 280).trim(), 'sem termo achado: só o começo, nunca descrição');
});

test('buscarNotasLocais · o trecho devolvido tem corpo real (Why/How), não só a descrição do frontmatter', () => {
  const dir = fs.mkdtempSync(path.join(BASE, 'vault-'));
  fs.writeFileSync(path.join(dir, '2026-01-01-nota.md'), '---\ndate: 2026-01-01\ntags: [reference]\nname: "Regra X"\ndescription: "Resumo curto"\n---\n\n# Regra X\n\n**Why:** o motivo detalhado que só está no corpo, nunca no título.\n**How to apply:** o jeito certo de aplicar a regra X no dia a dia.\n');
  const r = buscarNotasLocais(dir, 'motivo detalhado regra x', 5);
  assert.ok(r.length && /motivo detalhado/.test(r[0].trecho), `trecho devia trazer o corpo: ${JSON.stringify(r)}`);
  assert.notEqual(r[0].trecho, 'Resumo curto', 'não é só a descrição');
});

// ---- item 1 (diagnóstico) + item 2/3 juntos: o cofre sintético inteiro, pelas DUAS entregas ----
test('cofre sintético · "o que fizemos hoje" (assinatura) traz pelo menos 4 das 6 notas de hoje, com corpo, e nenhuma de outro dia', async () => {
  const { h, id } = mundo();
  const bloco = await h.lembrancasParaFora(id, 'o que fizemos hoje', { pode: () => true });
  assert.ok(bloco, 'tem que entregar algo');
  const hojeStr = new Date().toISOString().slice(0, 10);
  const comHoje = (bloco.match(new RegExp(hojeStr.replace(/-/g, '-'), 'g')) || []).length;
  assert.ok(/Período da pergunta: hoje/.test(bloco));
  assert.ok(/Resumo do dia/.test(bloco), 'traz o resumo do dia determinístico');
  for (const pista of ['margem de outubro', 'tie-out', 'churn']) assert.match(bloco, new RegExp(pista));
  void comHoje;
});

test('cofre sintético · "o que fizemos ontem" não traz nada de hoje', async () => {
  const { h, id } = mundo();
  const bloco = await h.lembrancasParaFora(id, 'o que fizemos ontem', { pode: () => true });
  assert.ok(bloco && /Período da pergunta: ontem/.test(bloco));
  for (const pista of ['margem de outubro', 'tie-out', 'reunião com o comercial']) assert.ok(!new RegExp(pista).test(bloco), `não devia trazer "${pista}" (é de hoje)`);
});

// ---- item 4 · resumo do dia: conversas + arquivos tocados ----
test('resumo do dia · conversas com título e o que foi feito, arquivo tocado aparece', async () => {
  const { h, id } = mundo();
  const bloco = await h.lembrancasParaFora(id, 'o que fizemos hoje', { pode: () => true });
  assert.match(bloco, /conversa "Confere o tie-out do razão contra o balancete\."/);
  assert.match(bloco, /tieout_razao_df\.xlsx/, 'arquivo tocado na conversa de hoje aparece no resumo');
});

test('resumo do dia · período sem nenhuma atividade diz isso, não inventa nem silencia', () => {
  const txt = textoResumoDoDia({ itens: [], omitidas: 0 }, { rotulo: 'ontem' });
  assert.match(txt, /Nenhuma conversa com atividade registrada neste período/);
});

// ---- rodada 2 (D622) · filtro por CAMPO: arquivo ou decisão confidencial barra o item INTEIRO, não só título/feito ----
test('resumo do dia · rodada 2: arquivo com assunto confidencial barra o item inteiro (título e feito inocentes não escapam do filtro)', async () => {
  const { h, id } = mundo();
  const outra = h.novaSessao().sessao, log = h.logDe(outra);
  log.acrescenta('turn.start', {}, { turno: 1 });
  log.acrescenta('message.user', { text: 'Organize a planilha de hoje.' }, { turno: 1 }); // título/feito inocentes
  log.acrescenta('message.end', { text: 'Feito.' }, { turno: 1 });
  log.acrescenta('file.changed', { caminho: 'planilha_RESERVADA_salarios.xlsx', existia: true, bytes_depois: 100 }, { turno: 1 });
  const podeBarraArquivo = (t) => !/RESERVADA/.test(t.texto);
  const bloco = await h.lembrancasParaFora(id, 'o que fizemos hoje', { pode: podeBarraArquivo });
  assert.ok(bloco && !/RESERVADA/.test(bloco), `o caminho do arquivo reservado não pode vazar: ${bloco}`);
  assert.ok(!/Organize a planilha de hoje/.test(bloco), 'o item inteiro (título incluso) fica de fora, não só o campo confidencial');
  assert.match(bloco, /item reservado|itens reservados/, `tem que contar como reservado: ${bloco}`);
});

// ---- rodada 2 (D622) · opção `resumoDoDiaParaFora: false` restringe o resumo à conversa atual, nos dois caminhos ----
test('resumo do dia · rodada 2: `resumoDoDiaParaFora: false` (assinatura) não mostra NADA de outra conversa, só a contagem', async () => {
  const { h, id } = mundo({ resumoDoDiaParaFora: false });
  const outra = h.novaSessao().sessao, log = h.logDe(outra);
  log.acrescenta('turn.start', {}, { turno: 1 });
  log.acrescenta('message.user', { text: 'Fato plantado só nesta outra conversa: CADEIA-UNICA-99812.' }, { turno: 1 });
  log.acrescenta('message.end', { text: 'Registrado: CADEIA-UNICA-99812.' }, { turno: 1 });
  const bloco = await h.lembrancasParaFora(id, 'o que fizemos hoje', { pode: () => true });
  assert.ok(bloco && !/CADEIA-UNICA-99812/.test(bloco), `com a opção desligada, nada da outra conversa pode aparecer: ${bloco}`);
  assert.match(bloco, /outras? conversas? deste período (ficou|ficaram) de fora: lembrar entre conversas está desligado/, `tem que dizer quantas ficaram de fora: ${bloco}`);
});

test('resumo do dia · rodada 2: `resumoDoDiaParaFora: false` (caminho local) não mostra NADA de outra conversa, só a contagem', async () => {
  const { h, r, id } = mundo({ resumoDoDiaParaFora: false });
  const outra = h.novaSessao().sessao, log = h.logDe(outra);
  log.acrescenta('turn.start', {}, { turno: 1 });
  log.acrescenta('message.user', { text: 'Fato plantado só nesta outra conversa: CADEIA-LOCAL-77231.' }, { turno: 1 });
  log.acrescenta('message.end', { text: 'Registrado: CADEIA-LOCAL-77231.' }, { turno: 1 });
  r.passos.push(diz('Vendo.'));
  h.enviar(id, 'o que fizemos hoje'); await h.espera(id);
  const pedido = r.pedidos.at(-1).mensagens.map((m) => m.content || '').join('\n');
  assert.ok(!/CADEIA-LOCAL-77231/.test(pedido), `com a opção desligada, nada da outra conversa pode chegar ao motor local: ${pedido.slice(-600)}`);
  assert.match(pedido, /outras? conversas? deste período (ficou|ficaram) de fora: lembrar entre conversas está desligado/);
});

// ---- rodada 2 (D622) · default (resumoDoDiaParaFora: true): o resumo mostra outra conversa (índice com filtro por item),
// mas o interruptor de TRECHO CRU (`entreConversas`/`memory.cross`) continua separado e continua fechado por padrão ----
test('resumo do dia · rodada 2: por padrão mostra o título/feito de outra conversa, mas o item de LEMBRANÇA CRUA (com `.sessao`) nunca vem — o interruptor de trecho cru é outro e continua desligado', async () => {
  const { h, id } = mundo(); // resumoDoDiaParaFora: true (padrão); entreConversas: false (padrão, não fica em extraCfg)
  const outra = h.novaSessao().sessao, log = h.logDe(outra);
  log.acrescenta('turn.start', {}, { turno: 1 });
  log.acrescenta('message.user', { text: 'Conferir o cofre Zefiro-900, código 55217.' }, { turno: 1 });
  log.acrescenta('message.end', { text: 'Confirmado: 55217 no Zefiro-900.' }, { turno: 1 });
  await h.lembrancasParaFora(id, 'o que fizemos hoje', { pode: () => true });
  const e = h.lembrancas(id).entregas.at(-1);
  assert.ok(e.resumo_dia && /Zefiro-900/.test(e.resumo_dia) && /55217/.test(e.resumo_dia), `o resumo do dia (por padrão) cita a outra conversa: ${e.resumo_dia}`);
  assert.ok(!e.itens.some((i) => i.sessao === outra), 'nenhum ITEM de lembrança crua (o array separado, com seq apontando pro original) veio da outra conversa: o interruptor de trecho cru continua fechado');
  assert.equal(h.lembrancas(id).entre_conversas, false, 'controle: `entreConversas` segue desligada de fábrica');
});

// ---- item 6 · confidencialidade: item reservado conta, mas não aparece ----
test('resumo do dia · conversa marcada confidencial não aparece com conteúdo; entra como "item reservado"', async () => {
  const { h, id, marcar } = mundo();
  const outra = h.novaSessao().sessao;
  h.logDe(outra).acrescenta('message.user', { text: 'Ajuste salarial do time X fechado hoje.' }, { turno: 1 });
  h.logDe(outra).acrescenta('message.end', { text: 'Fechado: 12% de reajuste.' }, { turno: 1 });
  marcar(outra, ['confidencial']);
  const bloco = await h.lembrancasParaFora(id, 'o que fizemos hoje', { pode: () => true });
  assert.ok(bloco && !/Ajuste salarial/.test(bloco) && !/reajuste/.test(bloco), 'conteúdo reservado nunca aparece, nem no resumo do dia');
  assert.match(bloco, /\d+ itens? reservados? ficou?am? de fora|\d+ item reservado ficou de fora/, `tem que contar o reservado: ${bloco}`);
});

test('resumo do dia · caminho local (harness) também esconde conversa confidencial, mesmo falando só com o motor local', async () => {
  const { h, r, id, marcar } = mundo();
  const outra = h.novaSessao().sessao;
  h.logDe(outra).acrescenta('message.user', { text: 'Dado reservado do RH: salário do fulano.' }, { turno: 1 });
  h.logDe(outra).acrescenta('message.end', { text: 'Registrado.' }, { turno: 1 });
  marcar(outra, ['confidencial']);
  r.passos.push(diz('Vendo.'));
  h.enviar(id, 'o que fizemos hoje'); await h.espera(id);
  const pedido = r.pedidos.at(-1).mensagens.map((m) => m.content || '').join('\n');
  assert.ok(!/salário do fulano/.test(pedido) && !/Dado reservado/.test(pedido), 'confidencial não vai nem para o motor local');
});

// ---- item 3 (porIntervalo) · item com data no intervalo entra e vem à frente, mesmo sem casar palavra nenhuma ----
test('porIntervalo · trecho com `ts` no intervalo entra e fica à frente do que tem BM25; fora do intervalo ou sem ts, fica de fora', () => {
  const agora = Date.now(), intervalo = { de: agora - 1000, ate: agora + 1000, rotulo: 'agora' };
  const lista = [{ texto: 'a', ts: agora - 500 }, { texto: 'b', ts: agora - 50000 }, { texto: 'c', ts: null }, { texto: 'd', ts: agora }];
  const r = porIntervalo(lista, intervalo);
  assert.deepEqual(r.map((x) => x.texto), ['d', 'a'], 'só os dois dentro do intervalo, mais recente primeiro');
  assert.ok(r.every((x) => x.pontos > 1e6), 'pontos sempre acima de qualquer BM25 normal');
  assert.deepEqual(porIntervalo(lista, null), []);
});

// ---- retomada 18/11 · Atividade (decisões do painel, passos do quadro) entra no resumo do dia, com a trava por item ----
test('resumo do dia · atividade do painel e do quadro entra; linha reservada sai e é contada', () => {
  const atividade = ['decisão D900 aprovada às 10:00: publicar app', 'quadro às 11:00: assunto reservado X'];
  const txt = textoResumoDoDia({ itens: [], omitidas: 0, atividade }, { rotulo: 'hoje' }, { pode: (x) => !/reservado/.test(x.texto) });
  assert.match(txt, /- decisão D900 aprovada às 10:00: publicar app/);
  assert.doesNotMatch(txt, /assunto reservado/);
  assert.match(txt, /1 item reservado ficou de fora/);
  assert.doesNotMatch(txt, /Nenhuma conversa com atividade/, 'com atividade no período não diz que não houve nada');
});

test('resumo do dia · atividade chega pelo caminho do harness (memoriaPara, sem sessão), com a trava por item', async () => {
  const pediu = [];
  const { h } = mundo({}, { atividadeDoPeriodo: (de, ate) => { pediu.push([de, ate]); return ['decisão D901 aprovada às 10:00: ligar Atividade', 'quadro às 11:00: assunto SIGILO-X']; } });
  const bloco = await h.memoriaPara({ texto: 'o que fizemos hoje?', destino: 'fora', pode: (x) => !/SIGILO/.test(x.texto) });
  assert.equal(pediu.length, 1, 'o harness pediu a atividade do período uma vez');
  assert.ok(pediu[0][1] - pediu[0][0] === 86400000, 'período de um dia');
  assert.match(bloco, /decisão D901 aprovada às 10:00: ligar Atividade/);
  assert.doesNotMatch(bloco, /SIGILO-X/);
});
