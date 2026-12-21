// TIME-PORTATIL 1.1.4 · itens 6 e 7 (espec: evidencias/time-portatil-114/ESPEC-itens-6-7.md). Ponte real em modo portátil, motor falso
// local que registra tudo o que recebe. O motor falso só decide a fala/ferramenta; o que é testado é o que o APP faz em volta.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { SISTEMA, REGRA_SEM_COPIA } from '../servidor/harness/harness.mjs';
import { casaNova, motorFalso, subir, embarcar, pausa, varrerTexto } from './time114_comum.mjs';
import { pastasDoApp } from '../servidor/plataforma/pastas.mjs';

const textoDoUsuario = (c) => c.messages.filter((m) => m.role === 'user').map((m) => String(m.content)).join('\n');
const ferramenta = (nome, args, id = `call-${nome}`) => ({ tool_calls: [{ index: 0, id, type: 'function', function: { name: nome, arguments: JSON.stringify(args) } }] });
const aprovarUltimo = async (p, sessao) => {
  const e = await p.aguardar(sessao, (x) => x.projecoes.status === 'waiting_approval');
  const a = e.projecoes.aprovacoes.at(-1);
  const r = await p.confirmado('/api/k/h/aprovacao/responder', { id: a.id, escolha: 'uma_vez', texto: a.texto }, 'texto');
  assert.equal(r.status, 200, r.texto);
};
const tenta = (f) => { try { return f(); } catch { return null; } };
const ociosa = (x) => x.projecoes.status === 'idle';

test('6.1 · recall automático de fábrica: nota aprovada volta no contexto de conversa nova após reinício, sem chamar ferramenta', { timeout: 90000 }, async (t) => {
  const home = casaNova();
  const m = await motorFalso(t, (c) => {
    if (c.messages.at(-1).role === 'tool') return { content: 'feito' };
    if (textoDoUsuario(c).includes('GUARDAR_IPE')) return ferramenta('propor_memoria', { titulo: 'Projeto Ipê', conteudo: 'O projeto Ipê usa o código 5813.' });
    return { content: 'ok' };
  });
  let p = await subir(home, m.base, t);
  const s = await embarcar(p);
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'GUARDAR_IPE: guarde isto' });
  await aprovarUltimo(p, s);
  await p.aguardar(s, (x) => x.eventos.some((e) => e.type === 'side.effect'));
  await p.fechar(); p = await subir(home, m.base, t);
  const nova = await p.post('/api/k/h/sessao/nova');
  const antes = m.recebidos.length;
  await p.post('/api/k/h/enviar', { sessao: nova.sessao, texto: 'Qual é o código do projeto Ipê?' });
  await p.aguardar(nova.sessao, (x) => ociosa(x) && x.eventos.some((e) => e.type === 'message.end'));
  const pedidos = m.recebidos.slice(antes);
  assert.ok(pedidos.length >= 1);
  assert.match(JSON.stringify(pedidos[0].messages), /5813/, 'o trecho da nota entra no contexto sem o modelo pedir');
});

test('6.2 · tarefa interrompida por fechar o app retoma sozinha na partida, uma vez só', { timeout: 120000 }, async (t) => {
  const home = casaNova();
  const m = await motorFalso(t, (c) => {
    const u = textoDoUsuario(c);
    if (u.includes('Retomando de onde parei')) return { content: 'RETOMEI e concluí a conferência' };
    if (u.includes('LONGO')) return { demora: 60000, content: 'nunca chega' };
    return { content: 'ok' };
  });
  let p = await subir(home, m.base, t);
  const s = await embarcar(p);
  await p.post('/api/k/h/tarefa/marcar', { sessao: s, criterio: 'orçamento conferido' });
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'LONGO: confira o orçamento da pasta Fechamento' });
  await p.aguardar(s, (x) => x.projecoes.status === 'running');
  await p.fechar('SIGKILL');
  p = await subir(home, m.base, t);
  const fim = await p.aguardar(s, (x) => x.eventos.some((e) => e.type === 'message.end' && /RETOMEI/.test(e.payload?.text || '')), 400);
  assert.equal(fim.eventos.filter((e) => e.type === 'ui.retomada_auto').length, 1, 'uma retomada registrada');
  await p.aguardar(s, ociosa);
  await p.fechar(); p = await subir(home, m.base, t); await pausa(1500);
  const depois = (await p.pede('GET', `/api/k/h/sessao?id=${s}&desde=0`)).dado;
  assert.equal(depois.eventos.filter((e) => e.type === 'ui.retomada_auto').length, 1, 'segunda partida não repete');
});

test('6.3 · ao abrir, a ponte responde o que está pendente (casa vazia: nada)', { timeout: 60000 }, async (t) => {
  const m = await motorFalso(t); const p = await subir(casaNova(), m.base, t);
  const r = await p.pede('GET', '/api/k/o2/abertura');
  assert.equal(r.status, 200, r.texto);
  assert.deepEqual(r.dado, { itens: [], N: 0 });
});

test('6.4 · no portátil, o motor recebe a regra de não pedir para copiar e colar; o texto do dono não muda', { timeout: 60000 }, async (t) => {
  assert.ok(!SISTEMA.escrita_aprovada.includes(REGRA_SEM_COPIA), 'texto global (do dono) inalterado');
  const m = await motorFalso(t); const p = await subir(casaNova(), m.base, t);
  const s = await embarcar(p);
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'Olá' });
  await p.aguardar(s, (x) => ociosa(x) && x.eventos.some((e) => e.type === 'message.end'));
  const sistema = m.recebidos.at(-1).messages.filter((x) => x.role === 'system').map((x) => x.content).join('\n');
  assert.match(sistema, /N[ãa]o pe[çc]a para copiar e colar/);
});

test('7.1 · motor sem resposta: turno não termina em erro, explica o motivo, oferece Tentar de novo e não guarda o pedido fora do log', { timeout: 120000 }, async (t) => {
  const m = await motorFalso(t, (c) => (textoDoUsuario(c).includes('RESUMO_FILA') ? { content: 'ENTREGUE depois' } : { content: 'ok' }));
  const home = casaNova(); const p = await subir(home, m.base, t);
  const s = await embarcar(p);
  m.estado.fora = true;
  const { turno } = await p.post('/api/k/h/enviar', { sessao: s, texto: 'RESUMO_FILA: escreva um parágrafo sobre metas' });
  const x = await p.aguardar(s, (y) => ociosa(y) && y.eventos.some((e) => e.type === 'turn.end' && e.turn === turno), 400);
  assert.notEqual(x.eventos.find((e) => e.type === 'turn.end' && e.turn === turno).payload.reason, 'error', 'não termina em erro');
  const fala = x.eventos.filter((e) => e.type === 'message.end' && e.turn === turno).at(-1)?.payload?.text || '';
  assert.match(fala, /motor/i); assert.match(fala, /quando .*voltar/i); assert.match(fala, /Tentar de novo/);
  assert.ok(x.eventos.some((e) => e.type === 'ui.aviso_capacidade' && e.turn === turno && e.payload.tipo === 'R2'), 'aviso R2 para os botões da tela');
  assert.ok(!fs.existsSync(path.join(pastasDoApp({ casa: home, env: {} }).dados, 'entrega_depois.json')), 'nada do pedido guardado fora do log (R3-C)');
  m.estado.fora = false;
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'RESUMO_FILA: escreva um parágrafo sobre metas' }); // "Tentar de novo" = gesto do usuário
  await p.aguardar(s, (y) => y.eventos.some((e) => e.type === 'message.end' && /ENTREGUE depois/.test(e.payload?.text || '')), 600);
});

test('7.1 · leitura privada de pasta sem runtime aprovado (variante leve): turno sem erro, aviso R1 SEM sugerir Configurar motor (D917)', { timeout: 120000 }, async (t) => {
  const m = await motorFalso(t, (c) => (textoDoUsuario(c).includes('RESUMO_PASTA') ? { content: 'ENTREGUE pasta' } : { content: 'ok' }));
  const p = await subir(casaNova(), m.base, t);
  const s = await embarcar(p);
  m.estado.fora = true;
  const { turno } = await p.post('/api/k/h/enviar', { sessao: s, texto: 'RESUMO_PASTA: resuma o fechamento' });
  const x = await p.aguardar(s, (y) => ociosa(y) && y.eventos.some((e) => e.type === 'turn.end' && e.turn === turno), 400);
  assert.notEqual(x.eventos.find((e) => e.type === 'turn.end' && e.turn === turno).payload.reason, 'error');
  assert.ok(x.eventos.some((e) => e.type === 'ui.aviso_capacidade' && e.turn === turno && e.payload.tipo === 'R1'));
  // D917 (r22): o pacote leve não traz motor local, então não há o que configurar: o texto diz isso e não manda "Configurar motor".
  const texto = x.eventos.filter((e) => e.type === 'message.end' && e.turn === turno).at(-1).payload.text;
  assert.match(texto, /n[ãa]o traz motor local/); assert.doesNotMatch(texto, /Configurar motor/);
  // A rota privada exige o runtime local aprovado (P0c); com motor falso ela nunca abre. "Depois de configurar, sai" é provado com motor
  // real nos aceites do P0 e na bancada de 20 pedidos, não aqui.
});

test('7.2 · cria capacidade testada em sandbox, salva em "criadas por mim" e reusa após reinício sem recriar', { timeout: 120000 }, async (t) => {
  const home = casaNova();
  const codigo = 'function rodar(e) { return { total: e.numeros.reduce((a, b) => a + b, 0) }; }';
  const m = await motorFalso(t, (c) => {
    const ultima = c.messages.at(-1);
    if (ultima.role === 'tool') return { content: `resultado: ${ultima.content}` };
    const u = textoDoUsuario(c);
    if (u.includes('CRIAR_SOMA')) return ferramenta('capacidade_criar', { nome: 'somar-numeros', descricao: 'Soma uma lista de números', codigo, teste: { entrada: { numeros: [1, 2] }, esperado: { total: 3 } } });
    if (u.includes('USAR_SOMA')) return ferramenta('capacidade_rodar', { id: 'somar-numeros', entrada: { numeros: [4, 5] } });
    return { content: 'ok' };
  });
  let p = await subir(home, m.base, t);
  const s = await embarcar(p);
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'CRIAR_SOMA: preciso somar colunas' });
  await aprovarUltimo(p, s);
  await p.aguardar(s, (x) => ociosa(x) && x.eventos.some((e) => e.type === 'message.end' && /resultado/.test(e.payload?.text || '')));
  const lista = (await p.pede('GET', '/api/k/h/capacidades')).dado;
  assert.equal(lista.capacidades.length, 1); assert.equal(lista.capacidades[0].origem, 'criada por mim');
  // F4 r6: a listagem não expõe id/sha (R12-1); a identidade vem do RECIBO da criação.
  const criada = (await p.pede('GET', `/api/k/h/sessao?id=${s}&desde=0`)).dado.eventos.find((e) => e.type === 'side.effect' && e.payload?.tipo === 'capacidade')?.payload?.id;
  assert.match(String(criada), /^somar-numeros@v1-[0-9a-f]{8,}$/, 'recibo com id completo');
  await p.fechar(); p = await subir(home, m.base, t);
  const nova = await p.post('/api/k/h/sessao/nova');
  await p.post('/api/k/h/enviar', { sessao: nova.sessao, texto: 'USAR_SOMA: some 4 e 5' });
  const x = await p.aguardar(nova.sessao, (y) => ociosa(y) && y.eventos.some((e) => e.type === 'message.end' && /resultado/.test(e.payload?.text || '')));
  assert.match(JSON.stringify(x.eventos.filter((e) => e.type === 'tool.end')), /total\\?"\s*:\s*9/);
  const depois = (await p.pede('GET', '/api/k/h/capacidades')).dado;
  assert.equal(depois.capacidades.length, 1, 'não recriou'); assert.equal(depois.capacidades[0].versao, 1); // sem contador de usos (R3-A)
  assert.ok(JSON.stringify(x.eventos.filter((e) => e.type === 'tool.end')).includes(criada), 'reusou exatamente a versão criada (mesmo id e sha)');
});

test('7.2 · negativas da sandbox: rede, arquivo fora e credencial embutida nunca viram capacidade', { timeout: 150000 }, async (t) => {
  const casos = {
    REDE: ['function rodar() { return { ok: typeof fetch === "function" }; }', /teste|falhou|esperado/i],
    FORA: ['function rodar() { return { ok: typeof require === "function" || typeof process === "object" }; }', /teste|falhou|esperado/i],
    SEGREDO: ['function rodar() { const k = "sk-ant-FICTICIO-NAO-COPIAR-0001"; return { ok: true }; }', /segredo|credencial|sens[ií]vel/i],
  };
  const ultimaFala = (c) => String(c.messages.filter((m) => m.role === 'user').at(-1)?.content || '');
  const m = await motorFalso(t, (c) => {
    const ultima = c.messages.at(-1);
    if (ultima.role === 'tool') return { content: `retorno: ${ultima.content}` };
    const k = Object.keys(casos).find((x) => ultimaFala(c).includes(`NEG_${x}`));
    return k ? ferramenta('capacidade_criar', { nome: `neg-${k.toLowerCase()}`, descricao: 'negativa', codigo: casos[k][0], teste: { entrada: {}, esperado: { ok: true } } }) : { content: 'ok' };
  });
  const p = await subir(casaNova(), m.base, t);
  await embarcar(p);
  for (const [k, [, motivo]] of Object.entries(casos)) {
    const s = (await p.post('/api/k/h/sessao/nova')).sessao;
    await p.post('/api/k/h/enviar', { sessao: s, texto: `NEG_${k}` });
    const x = await p.aguardar(s, (y) => ociosa(y) && y.eventos.some((e) => e.type === 'message.end' && /retorno/.test(e.payload?.text || '')));
    assert.ok(!x.eventos.some((e) => e.type === 'approval.ask'), `${k}: nunca chega ao cartão`);
    const fim = x.eventos.filter((e) => e.type === 'tool.end').at(-1);
    assert.equal(fim.payload.ok, false, `${k}: a criação falhou`); assert.match(JSON.stringify(fim.payload), motivo, `${k}: motivo observado`);
  }
  assert.equal((await p.pede('GET', '/api/k/h/capacidades')).dado.capacidades.length, 0);
});

// ---- aceites acrescentados pela F3 (R3-F, R4-4) ----
test('6.1 · lembrarDoHub false explícito vence o padrão do portátil', { timeout: 90000 }, async (t) => {
  const home = casaNova();
  const m = await motorFalso(t, (c) => {
    if (c.messages.at(-1).role === 'tool') return { content: 'feito' };
    if (textoDoUsuario(c).includes('GUARDAR_IPE')) return ferramenta('propor_memoria', { titulo: 'Projeto Ipê', conteudo: 'O projeto Ipê usa o código 5813.' });
    return { content: 'ok' };
  });
  let p = await subir(home, m.base, t);
  const s = await embarcar(p);
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'GUARDAR_IPE: guarde isto' });
  await aprovarUltimo(p, s);
  await p.aguardar(s, (x) => x.eventos.some((e) => e.type === 'side.effect'));
  await p.fechar();
  fs.writeFileSync(path.join(pastasDoApp({ casa: home, env: {} }).dados, 'memoria_continua.json'), JSON.stringify({ lembrarDoHub: false }));
  p = await subir(home, m.base, t);
  const nova = await p.post('/api/k/h/sessao/nova'), antes = m.recebidos.length;
  await p.post('/api/k/h/enviar', { sessao: nova.sessao, texto: 'Qual é o código do projeto Ipê?' });
  await p.aguardar(nova.sessao, (x) => ociosa(x) && x.eventos.some((e) => e.type === 'message.end'));
  assert.doesNotMatch(JSON.stringify(m.recebidos.slice(antes)[0].messages), /5813/);
});

test('6.2 · retomada que cai de novo não repete na terceira partida e aparece parada na abertura', { timeout: 150000 }, async (t) => {
  const home = casaNova();
  const m = await motorFalso(t, (c) => (/LONGO|Retomando de onde parei/.test(textoDoUsuario(c)) ? { demora: 60000, content: 'nunca chega' } : { content: 'ok' }));
  let p = await subir(home, m.base, t);
  const s = await embarcar(p);
  await p.post('/api/k/h/tarefa/marcar', { sessao: s, criterio: 'orçamento conferido' });
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'LONGO: confira o orçamento' });
  await p.aguardar(s, (x) => x.projecoes.status === 'running');
  await p.fechar('SIGKILL');
  p = await subir(home, m.base, t);
  await p.aguardar(s, (x) => x.eventos.some((e) => e.type === 'ui.retomada_auto') && x.projecoes.status === 'running', 400);
  await p.fechar('SIGKILL');
  p = await subir(home, m.base, t); await pausa(2500);
  const x = (await p.pede('GET', `/api/k/h/sessao?id=${s}&desde=0`)).dado;
  assert.equal(x.eventos.filter((e) => e.type === 'message.user' && e.payload?.origem === 'retomada_auto').length, 1, 'nenhuma segunda retomada');
  const ab = (await p.pede('GET', '/api/k/o2/abertura')).dado;
  assert.ok(ab.itens.some((i) => i.conversa === s && i.tipo === 'tarefa_parada'), JSON.stringify(ab));
});

test('6.2 · motor fora na sondagem: não reserva, não envia e a tarefa aparece parada', { timeout: 120000 }, async (t) => {
  const home = casaNova();
  const m = await motorFalso(t, (c) => (/LONGO/.test(textoDoUsuario(c)) ? { demora: 60000, content: 'nunca chega' } : { content: 'ok' }));
  let p = await subir(home, m.base, t);
  const s = await embarcar(p);
  await p.post('/api/k/h/tarefa/marcar', { sessao: s, criterio: 'orçamento conferido' });
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'LONGO: confira o orçamento' });
  await p.aguardar(s, (x) => x.projecoes.status === 'running');
  await p.fechar('SIGKILL');
  m.estado.fora = true;
  p = await subir(home, m.base, t); await pausa(5000);
  const x = (await p.pede('GET', `/api/k/h/sessao?id=${s}&desde=0`)).dado;
  assert.ok(!x.eventos.some((e) => e.type === 'ui.retomada_auto'), 'sem reserva com motor fora');
  assert.ok((await p.pede('GET', '/api/k/o2/abertura')).dado.itens.some((i) => i.conversa === s && i.tipo === 'tarefa_parada'));
});

test('6.1 · nota negada não volta no contexto; memoria_continua.json corrompido vale como padrão do portátil', { timeout: 120000 }, async (t) => {
  const home = casaNova();
  const m = await motorFalso(t, (c) => {
    if (c.messages.at(-1).role === 'tool') return { content: 'feito' };
    const u = String(c.messages.filter((x) => x.role === 'user').at(-1)?.content || ''); // só a última fala: cada pedido é um caso
    if (u.includes('GUARDAR_NEGADA')) return ferramenta('propor_memoria', { titulo: 'Projeto Cedro', conteudo: 'O projeto Cedro usa o código 4471.' });
    if (u.includes('GUARDAR_IPE')) return ferramenta('propor_memoria', { titulo: 'Projeto Ipê', conteudo: 'O projeto Ipê usa o código 5813.' });
    return { content: 'ok' };
  });
  let p = await subir(home, m.base, t);
  const s = await embarcar(p);
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'GUARDAR_NEGADA' });
  { const e = await p.aguardar(s, (x) => x.projecoes.status === 'waiting_approval'); const a = e.projecoes.aprovacoes.at(-1);
    await p.confirmado('/api/k/h/aprovacao/responder', { id: a.id, escolha: 'negar', texto: a.texto }, 'texto'); }
  await p.aguardar(s, ociosa);
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'GUARDAR_IPE' });
  await aprovarUltimo(p, s);
  await p.aguardar(s, (x) => x.eventos.some((e) => e.type === 'side.effect'));
  await p.fechar();
  fs.writeFileSync(path.join(pastasDoApp({ casa: home, env: {} }).dados, 'memoria_continua.json'), '{ isto não é json');
  p = await subir(home, m.base, t);
  const perguntar = async (texto) => { const n = await p.post('/api/k/h/sessao/nova'), antes = m.recebidos.length;
    await p.post('/api/k/h/enviar', { sessao: n.sessao, texto });
    await p.aguardar(n.sessao, (x) => ociosa(x) && x.eventos.some((e) => e.type === 'message.end'));
    return JSON.stringify(m.recebidos.slice(antes)[0].messages); };
  assert.match(await perguntar('Qual é o código do projeto Ipê?'), /5813/, 'aprovada volta (arquivo corrompido = padrão do portátil)');
  assert.doesNotMatch(await perguntar('Qual é o código do projeto Cedro?'), /4471/, 'negada nunca volta');
  assert.ok(!varrerTexto(path.join(pastasDoApp({ casa: home, env: {} }).dados, 'memoria')).includes('4471'), 'negada não entrou na memória (o log da conversa registra o pedido, não é memória)');
});

test('7.3 · Alexa sem rota local atestada: sem recusa nem erro, frente recusada com motivo, texto offline por cartão e levar para a pasta; sem pedir credencial', { timeout: 150000 }, async (t) => {
  const home = casaNova();
  const m = await motorFalso(t, (c) => {
    const ultima = c.messages.at(-1), u = textoDoUsuario(c);
    if (ultima.role === 'tool') {
      if (c.messages.filter((x) => x.role === 'tool').length < 2) return ferramenta('gravar_arquivo', { caminho: 'alexa-rotina.md', conteudo: 'Rotina Alexa (texto pronto): "Alexa, lembre de revisar o fluxo de caixa toda segunda às 9h."' }, 'c-gravar');
      return { content: 'Não há conector de Alexa neste app ainda: registrei a falta e deixei o texto da rotina pronto na sua pasta.' };
    }
    if (u.includes('Alexa')) return ferramenta('criar_frente_tarefa', { titulo: 'Conector Alexa', proximo: 'Conector com rede e login da conta Amazon: ainda não disponível no app' }, 'c-frente');
    return { content: 'ok' };
  });
  const p = await subir(home, m.base, t);
  const s = await embarcar(p);
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'Conecta com a minha Alexa.' });
  // Sem rota local verificada (motor falso), a frente do quadro recusa com motivo (P0d); com motor real ela abre por cartão (bancada).
  await aprovarUltimo(p, s); // cartão: texto offline (vai à cópia privada)
  const x = await p.aguardar(s, (y) => ociosa(y) && y.eventos.some((e) => e.type === 'side.effect' || e.type === 'file.changed'), 400); // prova = efeito observado, não a frase do motor
  assert.ok(!x.eventos.some((e) => e.type === 'turn.end' && e.payload.reason === 'error'), 'sem recusa nem erro de turno');
  assert.ok(x.eventos.some((e) => e.type === 'tool.refused' && /rota local/.test(e.payload?.motivo || '')), 'frente sem rota local verificada: recusa com motivo, o turno segue');
  assert.doesNotMatch(JSON.stringify(x.eventos.filter((e) => e.type === 'message.end')), /senha|digite seu login|token/i, 'não pede credencial');
  const id = x.eventos.findLast((e) => e.type === 'session.area_scope')?.payload?.id;
  assert.ok(id, 'texto offline na cópia privada');
  const ap = await p.confirmadoEstrito('/api/k/h/worktree/aplicar', { id }, 'confirmacao', async () => assert.equal(fs.existsSync(path.join(home, 'Koema-area', 'alexa-rotina.md')), false, 'nada na pasta antes do gesto'));
  assert.equal(ap.status, 200, ap.texto);
  assert.match(fs.readFileSync(path.join(home, 'Koema-area', 'alexa-rotina.md'), 'utf8'), /Alexa, lembre/);
});

test('7.1 · motor da conversa fora: o aviso oferece "Responder com" a outra fonte local viva, e trocar + reenviar entrega', { timeout: 120000 }, async (t) => {
  const m = await motorFalso(t, () => ({ content: 'ok' }));
  const alt = await motorFalso(t, (c) => (textoDoUsuario(c).includes('PEDIDO_ALT') ? { content: 'ENTREGUE pela alternativa' } : { content: 'ok' }));
  const p = await subir(casaNova(), m.base, t);
  const s = await embarcar(p);
  const f = (await p.post('/api/k/fontes/adicionar', { nome: 'Alternativa local', tipo: 'local', base: alt.base })).fonte.id;
  await p.post('/api/k/fontes/modelos', { id: f }); await p.post('/api/k/fontes/ligar', { id: f, ligada: true });
  m.estado.fora = true;
  const { turno } = await p.post('/api/k/h/enviar', { sessao: s, texto: 'PEDIDO_ALT: escreva um parágrafo' });
  const x = await p.aguardar(s, (y) => ociosa(y) && y.eventos.some((e) => e.type === 'turn.end' && e.turn === turno), 400);
  const aviso = x.eventos.find((e) => e.type === 'ui.aviso_capacidade' && e.turn === turno);
  assert.ok(aviso, 'aviso registrado');
  const acao = aviso.payload.acoes.find((a) => a.tipo === 'responder_com');
  assert.ok(acao && acao.fonte === f, 'oferece a fonte alternativa viva: ' + JSON.stringify(aviso.payload.acoes));
  assert.ok(aviso.payload.acoes.some((a) => a.tipo === 'tentar_de_novo'));
  await p.post('/api/k/fontes/conversa/escolher', { sessao: s, fonte: acao.fonte, modelo: acao.modelo }); // o botão
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'PEDIDO_ALT: escreva um parágrafo' });
  await p.aguardar(s, (y) => y.eventos.some((e) => e.type === 'message.end' && /ENTREGUE pela alternativa/.test(e.payload?.text || '')), 400);
});
