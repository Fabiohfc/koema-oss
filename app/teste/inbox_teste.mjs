// Teste do inbox do WhatsApp (D485, função 1) com dados de mentira: conversas, nomes e números fictícios, daemon falso,
// envio SIMULADO (função injetada). Não toca no daemon vivo nem em rede. Rodar: node teste/inbox_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as I from '../servidor/inbox.mjs';

const AGORA = Date.parse('2026-11-12T15:00:00Z'), seg = (ms) => Math.floor(ms / 1000), H = 3_600_000;
const ANA = '5500000000001@c.us', BETO = '5500000000002@c.us', CAIO = '5500000000003@lid', GRUPO = '120000000000000001@g.us', VELHA = '5500000000004@c.us';
const CHATS = [
  { id: ANA, nome: 'Ana Fictícia', tipo: 'conversa', ts: seg(AGORA - 1 * H) },
  { id: BETO, nome: 'Beto Inventado', tipo: 'conversa', ts: seg(AGORA - 2 * H) },
  { id: CAIO, nome: 'Caio de Mentira', tipo: 'conversa', ts: seg(AGORA - 3 * H) },
  { id: GRUPO, nome: 'Grupo Fictício', tipo: 'grupo', ts: seg(AGORA - 1 * H) },
  { id: VELHA, nome: 'Dora Antiga', tipo: 'conversa', ts: seg(AGORA - 30 * 24 * H) },
  { id: '5500000000005@c.us', nome: 'Eva Contato', tipo: 'contato', ts: 0 },
];
const ULTIMA = {
  [ANA]: { id: `false_${ANA}_AAA1`, quando: '2026-11-12T14:00:00.000Z', de: 'Ana Fictícia', tipo: 'chat', texto: 'Você consegue me mandar o arquivo hoje?' },
  [BETO]: { id: `true_${BETO}_BBB1`, quando: '2026-11-12T13:00:00.000Z', de: 'Fábio', tipo: 'chat', texto: 'Combinado.' },
  [CAIO]: { id: `false_${CAIO}_CCC1`, quando: '2026-11-12T12:00:00.000Z', de: 'Caio de Mentira', tipo: 'chat', texto: 'Recebido, obrigado' },
  [GRUPO]: { id: `false_${GRUPO}_GGG1`, quando: '2026-11-12T14:00:00.000Z', de: 'Alguém', tipo: 'chat', texto: 'Quem vai?' },
};
// Daemon falso: mesmas rotas e formato do servidor.js (buscar devolve até 20 por termo; ler devolve as últimas mensagens).
function daemonFalso(chamadas = []) {
  return async (rota, corpo) => {
    chamadas.push(rota);
    if (rota === 'buscar') return { itens: CHATS.filter((c) => c.nome.toLowerCase().includes(corpo.q) || c.id.includes(corpo.q)).slice(0, 20) };
    if (rota === 'ler') return { chat: corpo.chat, mensagens: ULTIMA[corpo.chat] ? [ULTIMA[corpo.chat]] : [] };
    if (rota === 'recentes') throw Object.assign(new Error('rota desconhecida'), { status: 404 }); // daemon anterior à D487
    throw new Error(`rota inesperada no teste: ${rota}`);
  };
}
// Daemon com a rota `recentes` (D487): uma chamada devolve conversas e grupos da janela já com a última mensagem.
function daemonComRecentes(chamadas = [], semUltima = []) {
  return async (rota, corpo) => {
    chamadas.push(rota);
    if (rota === 'recentes') {
      const corte = seg(AGORA) - corpo.dias * 86_400;
      return { dias: corpo.dias, parcial: false, itens: CHATS.filter((c) => c.tipo !== 'contato' && c.ts >= corte).map((c) => {
        const u = ULTIMA[c.id];
        return { id: c.id, nome: c.nome, grupo: c.tipo === 'grupo', ts: c.ts, nao_lidas: 0,
          ultima: semUltima.includes(c.id) ? null : { id: u.id, quando: u.quando, minha: u.id.startsWith('true_'), tipo: u.tipo, texto: u.texto.slice(0, corpo.texto) } };
      }) };
    }
    if (rota === 'ler') return { chat: corpo.chat, mensagens: [ULTIMA[corpo.chat]] };
    throw new Error(`rota inesperada no teste: ${rota}`);
  };
}
const LIVRE = { padrao: 'perguntar', contatos: {} };
const lista = (estado, politica = LIVRE) => I.listar({ daemon: daemonFalso(), estado, politica, agora: AGORA });
// Envio simulado: guarda o que "sairia" e responde como o daemon responderia.
const simulado = (saidas) => async (c) => { saidas.push(c); return { enviado: true, chat: c.chat, nome: 'Ana Fictícia', texto_final: c.texto }; };
async function pedidoPreparado(estado, texto = 'mando até as 18h') {
  const item = (await lista(estado)).itens.find((i) => i.chat === ANA);
  const { pedido } = await I.pedirResposta(estado, item, { politica: LIVRE, agora: AGORA });
  return { pedido, previa: I.preparar(estado, { pedido: pedido.id, texto }, AGORA) };
}

test('lista: só conversa 1:1 recente cuja última mensagem não é do Fábio', async () => {
  const chamadas = [];
  const r = await I.listar({ daemon: daemonFalso(chamadas), politica: LIVRE, agora: AGORA });
  assert.deepEqual(r.itens.map((i) => i.chat), [ANA, CAIO]); // Beto: última é do Fábio; grupo, contato sem conversa e conversa de 30 dias: fora
  assert.deepEqual(r.contagem, { conversas: 3, conferidas: 3, sem_resposta: 2, estacionadas: 0, falhas: 0 });
  assert.equal(r.itens[0].pede_resposta, true);
  assert.equal(r.itens[1].pede_resposta, false);
  assert.equal(r.parcial, false);
  assert.ok(chamadas.every((c) => c === 'recentes' || c === 'buscar' || c === 'ler'), 'a lista só usa rotas de leitura');
});

test('lista pela rota recentes (D487): mesma lista em uma chamada, sem buscas; ler só para conversa que veio sem a última mensagem', async () => {
  const antiga = await I.listar({ daemon: daemonFalso(), politica: LIVRE, agora: AGORA });
  const chamadas = [];
  const nova = await I.listar({ daemon: daemonComRecentes(chamadas), politica: LIVRE, agora: AGORA });
  assert.deepEqual(nova, antiga); // mesmos itens, mesmas contagens, mesmo `parcial`
  assert.deepEqual(chamadas, ['recentes']);
  const comFalta = [];
  const r = await I.listar({ daemon: daemonComRecentes(comFalta, [CAIO]), politica: LIVRE, agora: AGORA });
  assert.deepEqual(r.itens.map((i) => i.chat), [ANA, CAIO]);
  assert.deepEqual(comFalta, ['recentes', 'ler']);
  await assert.rejects(I.listar({ daemon: async () => { throw Object.assign(new Error('WhatsApp não está pronto'), { status: 503 }); }, politica: LIVRE, agora: AGORA }), /não está pronto/);
});

test('estacionar: marca aquela mensagem; mensagem nova do mesmo contato volta para a lista; retomar desfaz', async () => {
  const estado = I.estadoVazio();
  assert.equal(I.estacionar(estado, { chat: ANA, msg: ULTIMA[ANA].id }, AGORA).ok, true);
  assert.equal((await lista(estado)).itens.find((i) => i.chat === ANA).estacionado, true);
  assert.equal((await lista(estado)).contagem.estacionadas, 1);
  estado.estacionados[ANA].msg = `false_${ANA}_ANTIGA`; // a marca era de outra mensagem: a atual é nova
  assert.equal((await lista(estado)).itens.find((i) => i.chat === ANA).estacionado, false);
  I.estacionar(estado, { chat: ANA, msg: ULTIMA[ANA].id }, AGORA);
  I.retomar(estado, { chat: ANA });
  assert.equal((await lista(estado)).itens.find((i) => i.chat === ANA).estacionado, false);
  assert.equal(I.estacionar(estado, { chat: 'qualquer coisa', msg: 'x' }).ok, false);
  const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-teste-')), 'estado.json');
  I.estacionar(estado, { chat: CAIO, msg: ULTIMA[CAIO].id }, AGORA);
  I.salvar(arq, estado, AGORA);
  assert.equal(I.carregar(arq).estacionados[CAIO].msg, ULTIMA[CAIO].id); // sobrevive a reinício
  process.platform !== 'win32' && assert.equal(fs.statSync(arq).mode & 0o777, 0o600);
});

test('pedido de resposta: pergunta, sem rascunho por padrão, rascunho só se injetado, e a prévia leva o prefixo', async () => {
  const estado = I.estadoVazio();
  const item = (await lista(estado)).itens[0];
  const r = await I.pedirResposta(estado, item, { politica: LIVRE, agora: AGORA });
  assert.equal(r.ok, true);
  assert.equal(r.pedido.pergunta, 'Quer que eu responda Ana Fictícia?');
  assert.equal(r.pedido.rascunho, ''); // modelo desligado por padrão
  const r2 = await I.pedirResposta(estado, item, { politica: LIVRE, agora: AGORA, rascunhar: async () => 'Oi, mando hoje.' });
  assert.equal(r2.pedido.rascunho, 'Oi, mando hoje.');
  const r3 = await I.pedirResposta(estado, item, { politica: LIVRE, agora: AGORA, rascunhar: async () => { throw new Error('motor ocupado'); } });
  assert.equal(r3.ok, true); // rascunho que falha não derruba o pedido
  assert.equal(r3.pedido.rascunho, '');
  const p = I.preparar(estado, { pedido: r.pedido.id, texto: 'koema aqui: Koema aqui: mando até as 18h' }, AGORA);
  assert.equal(p.texto_final, 'Koema aqui: mando até as 18h'); // prefixo uma vez só
  assert.equal(I.preparar(estado, { pedido: r.pedido.id, texto: '   ' }, AGORA).erro, 'texto vazio');
});

test('envio recusado sem confirmação', async () => {
  const estado = I.estadoVazio(), saidas = [];
  const { pedido, previa } = await pedidoPreparado(estado);
  for (const confirmar of [undefined, false, 'true', 1]) {
    const r = await I.enviar(estado, { pedido: pedido.id, chat: ANA, texto: previa.texto_final, confirmar }, { enviarDaemon: simulado(saidas), politica: LIVRE, agora: AGORA });
    assert.equal(r.ok, false);
    assert.match(r.erro, /sem confirmação/);
  }
  const semPreparo = (await I.pedirResposta(estado, (await lista(estado)).itens[0], { politica: LIVRE, agora: AGORA })).pedido;
  const r = await I.enviar(estado, { pedido: semPreparo.id, chat: ANA, texto: 'Koema aqui: oi', confirmar: true }, { enviarDaemon: simulado(saidas), politica: LIVRE, agora: AGORA });
  assert.match(r.erro, /nenhum texto foi preparado/);
  assert.equal(saidas.length, 0);
});

test('envio recusado com texto ou destinatário diferente do confirmado, e com pedido vencido', async () => {
  const estado = I.estadoVazio(), saidas = [], dep = { enviarDaemon: simulado(saidas), politica: LIVRE, agora: AGORA };
  const { pedido, previa } = await pedidoPreparado(estado);
  const base = { pedido: pedido.id, chat: ANA, texto: previa.texto_final, confirmar: true };
  assert.match((await I.enviar(estado, { ...base, texto: `${previa.texto_final}.` }, dep)).erro, /texto diferente do confirmado/);
  assert.match((await I.enviar(estado, { ...base, texto: 'mando até as 18h' }, dep)).erro, /texto diferente do confirmado/); // sem o prefixo não é o texto mostrado
  assert.match((await I.enviar(estado, { ...base, chat: CAIO }, dep)).erro, /destinatário diferente do confirmado/);
  assert.equal((await I.enviar(estado, { ...base, pedido: 'p_naoexiste' }, dep)).status, 404);
  assert.equal((await I.enviar(estado, base, { ...dep, agora: AGORA + 16 * 60_000 })).status, 410);
  assert.equal(saidas.length, 0);
  assert.equal(estado.pedidos[pedido.id].situacao, 'aberto'); // recusa não gasta o pedido
});

test('envio recusado para destinatário fora da política', async () => {
  const estado = I.estadoVazio(), saidas = [];
  const { pedido, previa } = await pedidoPreparado(estado);
  const base = { pedido: pedido.id, chat: ANA, texto: previa.texto_final, confirmar: true };
  // A política mudou entre o pedido e o envio: vale a do envio.
  const r = await I.enviar(estado, base, { enviarDaemon: simulado(saidas), politica: { padrao: 'perguntar', contatos: { [ANA]: 'nunca' } }, agora: AGORA });
  assert.equal(r.status, 403);
  assert.match(r.erro, /fora da política/);
  // Nem o pedido nasce para quem está fora: contato marcado "nunca", grupo, e arquivo de política torto (fecha tudo).
  const item = (await lista(estado)).itens[0];
  assert.equal((await I.pedirResposta(estado, item, { politica: { padrao: 'nunca', contatos: {} }, agora: AGORA })).status, 403);
  assert.equal((await I.pedirResposta(estado, { chat: GRUPO, msg: 'x', nome: 'Grupo Fictício' }, { politica: { padrao: 'perguntar', contatos: { [GRUPO]: 'perguntar' } }, agora: AGORA })).status, 403);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-teste-'));
  fs.writeFileSync(path.join(dir, 'torto.json'), '{ não é json');
  assert.equal(I.politicaDe(I.lerPolitica(path.join(dir, 'torto.json')), ANA), 'nunca');
  assert.equal(I.politicaDe(I.lerPolitica(path.join(dir, 'ausente.json')), ANA), 'perguntar');
  assert.equal(I.politicaDe({ padrao: 'auto', contatos: { [ANA]: 'auto' } }, ANA), 'nunca'); // não existe valor que envie sozinho
  assert.equal(saidas.length, 0);
});

test('caminho feliz com envio SIMULADO: sai o texto confirmado, com prefixo, uma vez só, e fica registrado', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-teste-')), saidas = [], gravacoes = [];
  const estado = I.estadoVazio();
  I.estacionar(estado, { chat: ANA, msg: ULTIMA[ANA].id }, AGORA);
  const { pedido, previa } = await pedidoPreparado(estado, 'mando ainda hoje');
  const dep = { enviarDaemon: simulado(saidas), politica: LIVRE, agora: AGORA, gravar: () => gravacoes.push(estado.pedidos[pedido.id].situacao), registrar: I.registrarEm(path.join(dir, 'envios.jsonl')) };
  const base = { pedido: pedido.id, chat: ANA, texto: previa.texto_final, confirmar: true };
  const r = await I.enviar(estado, base, dep);
  assert.equal(r.enviado, true);
  assert.deepEqual(saidas, [{ chat: ANA, texto: 'Koema aqui: mando ainda hoje', confirmar: true }]);
  assert.deepEqual(gravacoes, ['enviando', 'enviado']); // uso único gravado antes de sair
  assert.equal(estado.estacionados[ANA], undefined); // respondido sai do estacionamento
  const linhas = fs.readFileSync(path.join(dir, 'envios.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(linhas.length, 1);
  assert.deepEqual({ ...linhas[0], sha256: linhas[0].sha256.length }, { em: '2026-11-12T15:00:00.000Z', tipo: 'resposta', pedido: pedido.id, chat: ANA, sha256: 64, ok: true, texto: 'Koema aqui: mando ainda hoje' });
  const de_novo = await I.enviar(estado, base, dep); // o mesmo pedido não envia duas vezes
  assert.equal(de_novo.status, 409);
  assert.equal(saidas.length, 1);
  // Texto com número: registra o hash, não o texto. Daemon que falha: pedido encerrado, registrado como não enviado.
  const outro = await pedidoPreparado(estado, 'chego às 18h');
  const falha = await I.enviar(estado, { pedido: outro.pedido.id, chat: ANA, texto: outro.previa.texto_final, confirmar: true }, { ...dep, enviarDaemon: async () => { throw new Error('limite de 8 envios por hora atingido'); } });
  assert.equal(falha.status, 502);
  const ultima = JSON.parse(fs.readFileSync(path.join(dir, 'envios.jsonl'), 'utf8').trim().split('\n').at(-1));
  assert.equal(ultima.ok, false);
  assert.equal(ultima.texto, undefined);
  assert.equal(estado.pedidos[outro.pedido.id].situacao, 'falhou');
});

test('montagem para a ponte: sem enviarDaemon o envio fica desligado; o cliente do daemon nasce sem a rota enviar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-teste-'));
  const cx = I.criarInbox({ dir, politicaArquivo: path.join(dir, 'ausente.json'), daemon: daemonFalso(), agora: () => AGORA });
  const l = await cx.listar();
  assert.equal(l.contagem.sem_resposta, 2);
  assert.equal((await cx.pedir({ chat: BETO })).status, 404); // Beto não tem mensagem sem resposta: não é destinatário possível
  const { pedido } = await cx.pedir({ chat: ANA });
  const previa = await cx.preparar({ pedido: pedido.id, texto: 'ok' });
  assert.equal((await cx.enviar({ pedido: pedido.id, chat: ANA, texto: previa.texto_final, confirmar: true })).status, 503);
  await assert.rejects(I.clienteDaemon({ tokenArquivo: path.join(dir, 'sem-token') })('enviar', {}), /não liberada/);
  assert.equal((await cx.estacionar({ chat: ANA, msg: l.itens[0].msg })).ok, true);
  assert.equal((await cx.listar()).contagem.estacionadas, 1);
});

// ── Aviso no WhatsApp do próprio Fábio (D486). Número próprio fictício; envio SIMULADO. ─────────────────────────────
const EU = '5500000000099@c.us';
const daemonComEu = (chamadas = [], eu = EU) => { const d = daemonFalso(chamadas); return async (rota, corpo) => (rota === 'status' ? (chamadas.push(rota), { estado: 'pronto', ...(eu ? { eu } : {}) }) : d(rota, corpo)); };
const itemDe = (chat, n = 1) => ({ chat, nome: CHATS.find((c) => c.id === chat)?.nome, msg: `false_${chat}_M${n}`, texto: 'SEGREDO-DA-MENSAGEM 12345', quando: '2026-11-12T14:59:00.000Z' });
const ligado = () => { const e = I.estadoVazio(); I.interruptor(e, { ligado: true }, AGORA - H); return e; };
const depAviso = (saidas, extra = {}) => ({ daemon: daemonComEu(), enviarDaemon: simulado(saidas), politica: LIVRE, agora: AGORA, ...extra });

test('aviso: desligado por padrão não envia e nem toca no daemon; ligado envia um, só nome e pergunta, para o número próprio', async () => {
  const saidas = [], chamadas = [], linhas = [];
  const r = await I.avisar(I.estadoVazio(), itemDe(ANA), { daemon: daemonComEu(chamadas), enviarDaemon: simulado(saidas), politica: LIVRE, agora: AGORA });
  assert.deepEqual([r.enviado, r.motivo, saidas.length, chamadas.length], [false, 'desligado', 0, 0]);
  assert.equal(I.interruptor(I.estadoVazio(), { ligado: 'sim' }).ok, false);
  const estado = ligado();
  // Campos a mais no item (um "para" forjado) não mudam o destino: a função não tem parâmetro de destinatário.
  const ok = await I.avisar(estado, { ...itemDe(ANA), para: CAIO, destinatario: CAIO }, depAviso(saidas, { registrar: (l) => linhas.push(l) }));
  assert.equal(ok.enviado, true);
  assert.deepEqual(saidas, [{ chat: EU, texto: 'Koema aqui: Ana Fictícia escreveu. Quer que eu responda?', confirmar: true }]);
  assert.ok(!/SEGREDO|12345/.test(JSON.stringify(saidas)), 'nada da mensagem recebida no aviso');
  assert.equal(linhas.length, 1);
  assert.deepEqual(Object.keys(linhas[0]).sort(), ['contato', 'em', 'ok', 'tipo']); // registro sem conteúdo e sem número em claro
  assert.deepEqual([linhas[0].tipo, linhas[0].ok, linhas[0].contato.length], ['aviso', true, 64]);
  assert.ok(!JSON.stringify(linhas).includes(ANA));
  assert.equal(I.avisar.length, 2); // (estado, item, dependências): não há onde passar destinatário
});

test('aviso: número próprio não informado pelo daemon = não sai, e o motivo vai para o registro', async () => {
  for (const eu of [null, 'qualquer', GRUPO, '5500000000099@lid']) {
    const saidas = [], linhas = [], estado = ligado();
    const r = await I.avisar(estado, itemDe(ANA), depAviso(saidas, { daemon: daemonComEu([], eu), registrar: (l) => linhas.push(l) }));
    assert.deepEqual([r.enviado, r.motivo, saidas.length], [false, 'número próprio não determinado', 0]);
    assert.deepEqual([linhas[0].tipo, linhas[0].ok], ['aviso', false]);
    assert.equal(estado.avisos.enviados.length, 0); // não gasta o limite
  }
});

test('aviso: 30 min por contato, mesma mensagem nunca duas vezes, teto de 6 por dia local', async () => {
  const saidas = [], estado = ligado();
  assert.equal((await I.avisar(estado, itemDe(ANA, 1), depAviso(saidas))).enviado, true);
  assert.match((await I.avisar(estado, itemDe(ANA, 2), depAviso(saidas, { agora: AGORA + 29 * 60_000 }))).motivo, /menos de 30 min/);
  assert.match((await I.avisar(estado, itemDe(ANA, 1), depAviso(saidas, { agora: AGORA + 5 * H }))).motivo, /mensagem já avisada/);
  assert.equal((await I.avisar(estado, itemDe(ANA, 2), depAviso(saidas, { agora: AGORA + 31 * 60_000 }))).enviado, true);
  for (let n = 3; n <= 6; n++) assert.equal((await I.avisar(estado, itemDe(`55000000001${n}0@c.us`), depAviso(saidas, { agora: AGORA + 32 * 60_000 }))).enviado, true, `aviso ${n}`);
  assert.equal(saidas.length, 6);
  assert.match((await I.avisar(estado, itemDe(CAIO), depAviso(saidas, { agora: AGORA + 33 * 60_000 }))).motivo, /teto de 6/); // o 7º do dia
  assert.equal(saidas.length, 6);
  assert.equal((await I.avisar(estado, itemDe(CAIO), depAviso(saidas, { agora: AGORA + 24 * H }))).enviado, true); // dia seguinte
  assert.ok(saidas.every((s) => s.chat === EU));
  // Envio que falha também conta no limite (entrega incerta) e fica registrado como não enviado.
  const e2 = ligado(), linhas = [];
  const f = await I.avisar(e2, itemDe(ANA), depAviso([], { enviarDaemon: async () => { throw new Error('fora do ar'); }, registrar: (l) => linhas.push(l) }));
  assert.deepEqual([f.enviado, e2.avisos.enviados.length, linhas[0].ok], [false, 1, false]);
});

test('aviso: contato "nunca", grupo e a própria conversa não avisam', async () => {
  const saidas = [], estado = ligado();
  assert.match((await I.avisar(estado, itemDe(ANA), depAviso(saidas, { politica: { padrao: 'perguntar', contatos: { [ANA]: 'nunca' } } }))).motivo, /fora da política/);
  assert.match((await I.avisar(estado, itemDe(GRUPO), depAviso(saidas, { politica: { padrao: 'perguntar', contatos: { [GRUPO]: 'perguntar' } } }))).motivo, /fora da política/);
  assert.match((await I.avisar(estado, itemDe(EU), depAviso(saidas))).motivo, /consigo mesmo/);
  assert.equal(saidas.length, 0);
});

test('aviso pela ponte: interruptor e limites persistem entre instâncias; verificarEAvisar só age ligado', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-teste-')), saidas = [], chamadas = [];
  let t = AGORA - 2 * H; // liga antes de a mensagem fictícia da Ana chegar (14:00Z)
  const nova = () => I.criarInbox({ dir, politicaArquivo: path.join(dir, 'ausente.json'), daemon: daemonComEu(chamadas), enviarDaemon: simulado(saidas), agora: () => t, cacheMs: 0 });
  const a = nova();
  assert.equal((await a.avisos()).ligado, false);
  assert.deepEqual(await a.verificarEAvisar(), { ok: true, status: 200, desligado: true, enviados: 0 });
  assert.deepEqual([saidas.length, chamadas.length], [0, 0]); // desligado: nem leitura no daemon
  assert.equal((await a.interruptor({ ligado: true })).ligado, true);
  t = AGORA;
  const r1 = await a.verificarEAvisar(); // Ana pede resposta; Caio só agradeceu (não parece pedir): 1 aviso
  assert.deepEqual([r1.candidatos, r1.enviados, saidas.length], [1, 1, 1]);
  assert.equal(saidas[0].chat, EU);
  assert.ok(!saidas[0].texto.includes('arquivo'), 'sem trecho da mensagem');
  const b = nova(); // outra instância (reinício da ponte): o estado vem do arquivo
  t = AGORA + 10 * 60_000;
  assert.deepEqual([(await b.avisos()).ligado, (await b.avisos()).hoje], [true, 1]);
  assert.equal((await b.verificarEAvisar()).enviados, 0); // mesma mensagem: não repete
  assert.equal(saidas.length, 1);
  await b.interruptor({ ligado: false });
  assert.equal((await nova().verificarEAvisar()).desligado, true);
  const registro = fs.readFileSync(path.join(dir, 'envios.jsonl'), 'utf8');
  assert.ok(!registro.includes(ANA) && !registro.includes('Ana') && !registro.includes('arquivo')); // contato só por hash, sem conteúdo
  // Mensagem que chegou antes de ligar não vira aviso; daemon sem o campo `eu` não lista nem envia.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-teste-')), s2 = [], c2 = [];
  const semEu = I.criarInbox({ dir: dir2, politicaArquivo: path.join(dir2, 'x.json'), daemon: daemonComEu(c2, null), enviarDaemon: simulado(s2), agora: () => AGORA, cacheMs: 0 });
  await semEu.interruptor({ ligado: true }); // ligado às 15:00Z, depois da mensagem das 14:00Z
  assert.match((await semEu.verificarEAvisar()).motivo, /número próprio/);
  assert.deepEqual([s2.length, c2.filter((x) => x !== 'status').length], [0, 0]);
  const tarde = I.criarInbox({ dir: dir2, politicaArquivo: path.join(dir2, 'x.json'), daemon: daemonComEu(), enviarDaemon: simulado(s2), agora: () => AGORA, cacheMs: 0 });
  assert.deepEqual([(await tarde.verificarEAvisar()).candidatos, s2.length], [0, 0]);
});

// ── C11 · onda 18: permissões por contato/canal (3 níveis) e fila de pedidos de acesso ─────────────────────────────
test('C11: tres niveis por contato e por canal, com retrocompatibilidade perguntar/nunca', () => {
  const p = I.lerPolitica(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-c11-')), 'ausente.json'));
  assert.equal(p.padrao, 'falar'); // padrão seguro sem arquivo
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-c11-'));
  const arq = path.join(dir, 'politica.json');
  fs.writeFileSync(arq, JSON.stringify({ padrao: 'perguntar', contatos: { [ANA]: 'nunca', '5500000000099@c.us': 'acao' }, canais: { telegram: 'acao', email: 'ignorar' } }));
  const lido = I.lerPolitica(arq);
  assert.equal(lido.padrao, 'falar'); // perguntar normaliza para falar
  assert.equal(I.nivelDe(lido, { chat: ANA, canal: 'whatsapp' }), 'ignorar'); // nunca → ignorar
  assert.equal(I.nivelDe(lido, { chat: '5500000000099@c.us', canal: 'whatsapp' }), 'acao');
  assert.equal(I.nivelDe(lido, { chat: 'desconhecido@c.us', canal: 'whatsapp' }), 'falar'); // cai no padrão
  assert.equal(I.nivelDe(lido, { chat: '12345', canal: 'telegram' }), 'acao'); // nível do canal telegram
  assert.equal(I.nivelDe(lido, { chat: 'x@y.z', canal: 'email' }), 'ignorar');
  assert.equal(I.politicaDe(lido, ANA), 'nunca'); // retrocompat
  assert.equal(I.politicaDe(lido, '5500000000099@c.us'), 'nunca'); // acao não é "falar", logo retrocompat devolve nunca
});

test('C11: definir nivel e canal valida entrada e persiste', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-c11-'));
  const arq = path.join(dir, 'politica.json');
  const p = I.lerPolitica(arq);
  assert.equal(I.definirNivel(p, { chat: BETO, canal: 'whatsapp', nivel: 'acao' }).ok, true);
  assert.equal(p.contatos[`whatsapp:${BETO}`], 'acao');
  assert.equal(I.definirNivel(p, { chat: BETO, nivel: 'xpto' }).ok, false);
  assert.equal(I.definirCanal(p, { canal: 'telegram', nivel: 'ignorar' }).ok, true);
  assert.equal(p.canais.telegram, 'ignorar');
  assert.equal(I.definirCanal(p, { canal: 'sms', nivel: 'falar' }).ok, false);
  I.salvarPolitica(arq, p);
  const relido = I.lerPolitica(arq);
  assert.equal(relido.contatos[`whatsapp:${BETO}`], 'acao');
  assert.equal(relido.canais.telegram, 'ignorar');
});

test('C11: fila de pedidos de acesso — pedir, listar, aprovar promove para falar, recusar promove para ignorar', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-c11-'));
  const arq = path.join(dir, 'politica.json');
  const p = I.lerPolitica(arq);
  const r = I.pedirAcesso(p, { chat: CAIO, nome: 'Caio Novo', canal: 'whatsapp', motivo: 'quer falar' });
  assert.equal(r.ok, true);
  assert.equal(r.pedido.situacao, 'pendente');
  assert.equal(r.pedido.chave, `whatsapp:${CAIO}`);
  assert.equal(I.listarAcessos(p).length, 1);
  // repetir o mesmo pedido pendente devolve o existente sem duplicar
  const r2 = I.pedirAcesso(p, { chat: CAIO, canal: 'whatsapp' });
  assert.equal(r2.repetido, true);
  assert.equal(I.listarAcessos(p).length, 1);
  // aprovar
  const dec = I.decidirAcesso(p, { id: r.pedido.id, decisao: 'aprovado' });
  assert.equal(dec.ok, true);
  assert.equal(dec.pedido.situacao, 'aprovado');
  assert.equal(p.contatos[`whatsapp:${CAIO}`], 'falar');
  // decisão já tomada não se repete
  assert.equal(I.decidirAcesso(p, { id: r.pedido.id, decisao: 'recusado' }).status, 409);
  // recusar outro
  const r3 = I.pedirAcesso(p, { chat: BETO, canal: 'whatsapp' });
  assert.equal(I.decidirAcesso(p, { id: r3.pedido.id, decisao: 'recusado' }).ok, true);
  assert.equal(p.contatos[`whatsapp:${BETO}`], 'ignorar');
  // listar filtra por situação
  assert.equal(I.listarAcessos(p, { situacao: 'pendente' }).length, 0);
  assert.equal(I.listarAcessos(p, { situacao: 'aprovado' }).length, 1);
  // inválidos
  assert.equal(I.pedirAcesso(p, { chat: '', canal: 'whatsapp' }).ok, false);
  assert.equal(I.decidirAcesso(p, { id: 'naoexiste', decisao: 'aprovado' }).status, 404);
  assert.equal(I.decidirAcesso(p, { id: r.pedido.id, decisao: 'talvez' }).ok, false);
  I.salvarPolitica(arq, p);
  const relido = I.lerPolitica(arq);
  assert.equal(relido.acessos.length, 2);
});

// Onda modelos e entradas (item 2): daemon fora do ar não devolve erro bruto nem caminho absoluto.
test('onda modelos (2): daemon fora do ar = frase de recuperação com código curto; detalhe técnico sem caminho absoluto', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-indisp-'));
  const caiu = async () => { throw Object.assign(new Error("ENOENT: no such file or directory, open '/home/alguem/.config/servico/token'"), { code: 'ENOENT' }); };
  const cx = I.criarInbox({ dir, politicaArquivo: path.join(dir, 'ausente.json'), daemon: caiu, agora: () => AGORA });
  for (const r of [await cx.listar(), await cx.pedir({ chat: 'x' })]) {
    assert.equal(r.status, 503); assert.equal(r.codigo, 'WA-ENOENT');
    assert.match(r.erro, /^O WhatsApp não respondeu \(WA-ENOENT\)\. Confira/);
    assert.ok(!/\/home|alguem|ENOENT:/.test(r.erro), 'a frase não leva o erro do sistema nem caminho');
    assert.ok(r.detalhe.includes('[caminho]') && !/\/home|alguem/.test(r.detalhe), r.detalhe);
  }
});
