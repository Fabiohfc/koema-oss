import assert from 'node:assert/strict';
import os from 'node:os';
import { fork } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

const S = 's_0000000000000001', DEP = 's_0000000000000002';
const T = 1_700_000_000_000, P = '/api/k/h', CONF = '/api/k/o2/confirmar';
const limiteDoEnsaio = { timeout: 15_000 };
const agenda = { inicio: '2028-02-29', fim: '2028-03-02', depende_de: [], rev: 0 };
const vazia = { inicio: null, fim: null, depende_de: [], rev: 0 };
const evento = (session_id, seq, type, payload, origin = 'servidor') => ({
  session_id, seq, ts: T + seq, type, turn: null, origin, parent_id: null, payload,
});
const linha = e => Buffer.from(JSON.stringify(e) + '\n');
const sequencias = eventos => eventos.map(e => [e.seq, e.type]);
const iniciais = [[1, 'session.meta'], [2, 'message.user'], [3, 'task.marked']];
const agendado = [4, 'task.schedule'], encerrado = [5, 'task.closed'];
const arquivoDe = (dir, id = S) => path.join(dir, 'sessoes', id + '.jsonl');

// Cada processo filho monta os mesmos handlers da ponte sobre a fixture.
// Só o transporte é em memória. O IPC ordena pedidos e respostas entre os PIDs.
async function servir() {
  const { criarHarness } = await import('../servidor/harness/harness.mjs');
  const { criarRoteador, registrarConfirmacao, novaChaveApp } = await import('../servidor/onda2/comum.mjs');
  const { registrar } = await import('../servidor/harness/rotas.mjs');
  const { registrarTarefas } = await import('../servidor/tarefas/tarefa.mjs');
  const dir = process.cwd(), agora = () => T + 20;
  const vedado = () => { throw new Error('efeito externo chamado pela fixture'); };
  const h = criarHarness({ dir, home: dir, raiz: path.join(dir, 'trabalho'), agora,
    motor: vedado, efeitos: { kernel: vedado, lerQuadro: vedado },
    sincronizadas: { pastas: [], falhas: [] }, controle: { pastas: [] } });
  const host = 'localhost', token = 'sessao-sintetica', chaveApp = novaChaveApp();
  const r = criarRoteador({ token, hosts: new Set([host]), agora });
  const { atendeFluxo } = registrar(r, h);
  registrarTarefas(r, h, { agora, arquivoAgenda: path.join(dir, '.koema-agenda-v1', 'coordenacao.db') });
  registrarConfirmacao(r, CONF, { chaveApp });
  const avisos = [];

  async function rota(url, corpo) {
    const req = Readable.from(corpo === undefined ? [] : [Buffer.from(JSON.stringify(corpo))]);
    Object.assign(req, { url, method: corpo === undefined ? 'GET' : 'POST', headers: {
      host, origin: 'http://' + host, 'content-type': 'application/json', 'x-koema-token': token,
      ...(url === CONF + '/liberar' && { 'x-koema-app': chaveApp }),
    } });
    const res = { writeHead(status) { this.status = status; }, end(raw) { this.json = JSON.parse(raw); } };
    assert.equal(await r.atende(req, res), true, url);
    return { status: res.status, json: res.json };
  }

  function cursor(desde) {
    const req = { url: P + '/fluxo?id=' + S + '&desde=' + desde, method: 'GET', headers: { host } };
    const res = new EventEmitter(), partes = [];
    res.writeHead = status => assert.equal(status, 200);
    res.write = s => { partes.push(s); return true; };
    try { assert.equal(atendeFluxo(req, res), true); } finally { res.emit('close'); }
    const eventos = [];
    for (const quadro of partes.join('').split('\n\n').filter(Boolean)) {
      const dados = quadro.split('\n').find(l => l.startsWith('data: '));
      assert.ok(quadro.startsWith('event: evento\n') && dados, 'quadro SSE de replay');
      eventos.push(JSON.parse(dados.slice(6)));
    }
    return eventos;
  }

  // A falha atinge somente o append do JSONL desta sessão. Uma segunda tentativa
  // passa ao disco e aparece tanto na contagem quanto na comparação dos bytes.
  async function marcarComFalha(variante) {
    const alvo = arquivoDe(dir), identidade = fs.statSync(alvo), append = fs.appendFileSync;
    let tentativas = 0, pretendido;
    fs.appendFileSync = function (arquivo, dados, opcoes) {
      const st = typeof arquivo === 'number' ? fs.fstatSync(arquivo) : null;
      const mesmo = st ? st.dev === identidade.dev && st.ino === identidade.ino : arquivo === alvo;
      if (!mesmo || ++tentativas > 1) return append(arquivo, dados, opcoes);
      pretendido = Buffer.from(dados);
      const fim = { fragmento: Math.floor(pretendido.length / 2), semLF: pretendido.length - 1,
        comLF: pretendido.length, zero: 0 }[variante];
      if (fim) append(arquivo, pretendido.subarray(0, fim), opcoes);
      throw Object.assign(new Error('retorno de append indeterminado na fixture R5'), { code: 'EIO' });
    };
    try {
      const resposta = await rota(P + '/tarefa/marcar', { sessao: S, criterio: 'critério R5' });
      return { resposta, tentativas, pretendido: pretendido?.toString(), avisos: [...avisos] };
    } finally { fs.appendFileSync = append; }
  }

  const comandos = {
    rota, cursor, marcarComFalha,
    prefixo: () => h.eventosDaAgenda(S),
    // Este ouvinte recolhe o aviso no PID de origem e suprime sua entrega a clientes.
    suprimir: () => { h.assinar(S, m => { if (m.evento) avisos.push([m.evento.seq, m.evento.type]); }); },
    avisos: () => avisos,
  };
  process.on('message', async ({ nome, args }) => {
    try { process.send({ valor: await comandos[nome](...args) }); }
    catch (e) { process.send({ falha: e.stack }); }
  });
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agenda-replay-r5-')), filhos = [];
  t.after(async () => {
    await Promise.all(filhos.map(async p => {
      if (p.exitCode !== null || p.signalCode !== null) return;
      const saiu = once(p, 'exit');
      p.kill();
      await saiu;
    }));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(dir, 'trabalho'));
  fs.mkdirSync(path.join(dir, 'sessoes'));
  function semear(id) {
    const registros = [evento(id, 1, 'session.meta', { mode: 'leitura' }),
      evento(id, 2, 'message.user', { text: 'Tarefa sintética ' + id }),
      evento(id, 3, 'task.marked', {}, 'tela')];
    fs.writeFileSync(arquivoDe(dir, id), Buffer.concat(registros.map(linha)), { flag: 'wx', mode: 0o600 });
  }
  semear(S);
  function ponte() {
    const p = fork(new URL(import.meta.url), ['--ponte-r5'], { cwd: dir,
      env: { HOME: dir, PATH: '/usr/bin:/bin', KOEMA_TESTE_SEM_REAL: '1', KOEMA_TESTE_SEM_REDE: '1' },
      execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    filhos.push(p);
    let pendente;
    p.on('message', ({ valor, falha }) => {
      if (falha) pendente.reject(new Error(falha)); else pendente.resolve(valor);
      pendente = null;
    });
    p.on('error', e => pendente?.reject(e));
    p.on('exit', (codigo, sinal) => pendente?.reject(new Error('ponte saiu: ' + (sinal ?? codigo))));
    return { pid: p.pid, chamar(nome, ...args) {
      assert.ok(p.connected && !pendente, 'uma chamada por vez à ponte viva');
      return new Promise((resolve, reject) => {
        pendente = { resolve, reject };
        p.send({ nome, args }, e => { if (e) reject(e); });
      });
    } };
  }
  return { ponte, semear, arquivo: arquivoDe(dir), bytes: () => fs.readFileSync(arquivoDe(dir)) };
}

async function resposta(p, url, corpo, status) {
  const r = corpo === undefined ? await p.chamar('rota', url) : await p.chamar('rota', url, corpo);
  assert.equal(r.status, status, url + ' devolveu ' + r.status);
  return r.json;
}

async function cartao(p) {
  const corpo = { sessao: S, ...agenda };
  const { pedido } = await resposta(p, P + '/tarefa/agendar', corpo, 428);
  assert.ok(pedido);
  await resposta(p, CONF + '/abrir', { pedido }, 200);
  const { token } = await resposta(p, CONF + '/liberar', { pedido }, 200);
  assert.ok(token);
  return { ...corpo, confirmacao: token };
}

async function projecao(p) {
  const { tarefas } = await resposta(p, P + '/tarefas', undefined, 200);
  const tarefa = tarefas.find(t => t.sessao === S);
  assert.ok(tarefa);
  return { estado: tarefa.estado, atualizada: tarefa.atualizada,
    agenda: { ...tarefa.agenda, depende_de: tarefa.agenda.depende_de.map(d => d.sessao) } };
}

function casosB2() {
  for (const origin of ['servidor', 'tela']) {
    test('B2 · replay quente e frio com origin=' + origin, limiteDoEnsaio, async t => {
      const f = fixture(t), quente = f.ponte();
      f.semear(DEP);
      assert.deepEqual(sequencias(await quente.chamar('cursor', 0)), iniciais);
      const base = { estado: 'esperando', atualizada: T + 3, agenda: vazia };
      assert.deepEqual(await projecao(quente), base);
      fs.appendFileSync(f.arquivo, linha(evento(S, 4, 'message.user', { text: 'Atividade ordinária R5' })));
      const ativa = { ...base, atualizada: T + 4 };
      assert.deepEqual(await projecao(quente), ativa, 'a atividade de referência avançou');

      const registro = evento(S, 5, 'task.schedule', { ...agenda, depende_de: [DEP] }, origin);
      const anterior = f.bytes();
      fs.appendFileSync(f.arquivo, linha(registro));
      const fria = f.ponte();
      const vistas = { quente: await projecao(quente), fria: await projecao(fria) };
      const prefixo = await fria.chamar('cursor', 0);
      assert.deepEqual(sequencias(prefixo), [...iniciais, [4, 'message.user'], [5, 'task.schedule']]);
      assert.deepEqual(prefixo[4], registro);
      assert.deepEqual(await quente.chamar('prefixo'), prefixo);
      assert.deepEqual(f.bytes(), Buffer.concat([anterior, linha(registro)]));
      const esperada = origin === 'tela' ? { ...ativa, agenda: { ...registro.payload, rev: 5 } } : ativa;
      assert.deepEqual(vistas, { quente: esperada, fria: esperada });
    });
  }
}

function casosD1() {
  for (const desde of [3, 4]) {
    for (const ordemR4 of [true, false]) {
      const modo = ordemR4 ? 'A aquecida em 3 (R4-A)' : 'controle com A aberta após 4';
      test('D1 · primeiro cursor de B desde ' + desde + ' · ' + modo, limiteDoEnsaio, async t => {
        const f = fixture(t), a = f.ponte(), b = f.ponte();
        assert.notEqual(a.pid, b.pid);
        if (ordemR4) {
          assert.deepEqual(sequencias(await a.chamar('cursor', 0)), iniciais);
          await a.chamar('suprimir');
        }
        await b.chamar('suprimir');
        const s = await resposta(b, P + '/tarefa/agendar', await cartao(b), 200);
        assert.equal(s.rev, 4);
        if (!ordemR4) await a.chamar('suprimir');
        const c = await resposta(a, P + '/tarefa/encerrar', { sessao: S }, 200);
        const primeira = sequencias(await b.chamar('cursor', desde));
        assert.deepEqual(await b.chamar('avisos'), [agendado]);
        const disco = f.bytes().toString();
        assert.ok(disco.endsWith('\n'));
        const fisico = sequencias(disco.slice(0, -1).split('\n').map(JSON.parse));
        const fria = f.ponte(), cursorFrio = sequencias(await fria.chamar('cursor', desde));
        const reaberta = sequencias(await fria.chamar('cursor', 0));
        const completo = [...iniciais, agendado, encerrado];
        assert.deepEqual({ primeira, cursorFrio, fisico, reaberta, avisoA: await a.chamar('avisos'),
          estado: c.tarefa.estado, rev: c.tarefa.agenda.rev }, {
          primeira: completo.slice(desde), cursorFrio: completo.slice(desde), fisico: completo, reaberta: completo,
          avisoA: [encerrado], estado: 'concluida', rev: 4,
        });
      });
    }
  }
}

function erroExplicito(r) {
  return r.status >= 400 && r.status < 600 && typeof r.json.erro === 'string' && r.json.erro.length > 0;
}

function casosD2() {
  for (const variante of ['semLF', 'fragmento', 'comLF', 'zero']) {
    test('D2/E2 · retorno indeterminado do escritor · ' + variante, limiteDoEnsaio, async t => {
      const f = fixture(t), escritor = f.ponte(), anterior = f.bytes();
      await escritor.chamar('suprimir');
      // A segunda mutação tem cartão próprio e revisão 0. Marcar o critério não muda a Agenda.
      const pedidoSeguinte = await cartao(escritor);
      const falha = await escritor.chamar('marcarComFalha', variante);
      assert.ok(falha.pretendido?.endsWith('\n'), 'a injeção interceptou a linha real do escritor');
      const tentativa = Buffer.from(falha.pretendido), marca = JSON.parse(falha.pretendido);
      assert.deepEqual([marca.seq, marca.type, marca.origin, marca.payload.criterio],
        [4, 'task.marked', 'tela', 'critério R5']);
      const cauda = { fragmento: tentativa.subarray(0, Math.floor(tentativa.length / 2)),
        semLF: tentativa.subarray(0, -1), comLF: tentativa, zero: Buffer.alloc(0) }[variante];
      if (variante === 'fragmento') assert.throws(() => JSON.parse(cauda), SyntaxError);
      if (variante === 'semLF') assert.deepEqual(JSON.parse(cauda), marca);
      const aposFalha = f.bytes(), bytesInjetados = Buffer.concat([anterior, cauda]);
      const quente = sequencias(await escritor.chamar('cursor', 0));
      // Leitura física de Agenda pela segunda ponte, sem abrir o handle de escrita.
      const frio = f.ponte(), replay = sequencias(await frio.chamar('prefixo'));
      const antesDoPedido = f.bytes();
      const seguinte = await escritor.chamar('rota', P + '/tarefa/agendar', pedidoSeguinte);
      const aposPedido = f.bytes(), avisos = await escritor.chamar('avisos');
      const escritorDepois = sequencias(await escritor.chamar('cursor', 0));
      const reaberta = sequencias(await frio.chamar('cursor', 0));
      const depoisDaAbertura = f.bytes();

      const confirmado = variante === 'comLF', bloqueada = variante === 'semLF';
      const prefixo = confirmado ? [...iniciais, [4, 'task.marked']] : iniciais;
      const proximo = [prefixo.length + 1, 'task.schedule'];
      const esperado = bloqueada ? prefixo : [...prefixo, proximo];
      // Auditar a continuação em bytes sem usar o decodificador de produção como oráculo.
      const novos = aposPedido.subarray(bytesInjetados.length);
      const linhasNovas = novos.toString().split('\n');
      let eventoNovo;
      try { eventoNovo = JSON.parse(linhasNovas.at(-2)); } catch { /* mostrado no oráculo abaixo */ }
      const fechouFragmento = variante === 'fragmento';
      if (fechouFragmento) assert.throws(() => JSON.parse(cauda.toString() + linhasNovas[0]), SyntaxError,
        'o fechamento preserva o fragmento como linha inválida');
      const appendCorreto = bloqueada ? aposPedido.equals(bytesInjetados)
        : aposPedido.subarray(0, bytesInjetados.length).equals(bytesInjetados) && eventoNovo?.seq === proximo[0]
          && eventoNovo.session_id === S && eventoNovo.type === proximo[1] && eventoNovo.origin === 'tela'
          && isDeepStrictEqual(eventoNovo.payload, agenda)
          && linhasNovas.length === (fechouFragmento ? 3 : 2) && linhasNovas.at(-1) === '';
      const recusado = erroExplicito(seguinte) && seguinte.status !== 428;
      t.diagnostic(`HTTP ${falha.resposta.status} → ${seguinte.status}. Bytes no JSONL: ${anterior.length} → ${aposFalha.length} → ${aposPedido.length}.`);
      assert.deepEqual({
        primeira: { erro: erroExplicito(falha.resposta), tentativas: falha.tentativas, avisos: falha.avisos,
          bytes: aposFalha.equals(bytesInjetados) }, quente, replay,
        leiturasPreservaramBytes: antesDoPedido.equals(aposFalha),
        segundo: { status: bloqueada && recusado ? 'recusado' : seguinte.status, rev: seguinte.json.rev, avisos, appendCorreto },
        escritorDepois, reaberta, reaberturaPreservouBytes: depoisDaAbertura.equals(aposPedido),
      }, {
        primeira: { erro: true, tentativas: 1, avisos: [], bytes: true }, quente: prefixo, replay: prefixo,
        leiturasPreservaramBytes: true,
        segundo: { status: bloqueada ? 'recusado' : 200, rev: bloqueada ? undefined : proximo[0],
          avisos: bloqueada ? [] : [proximo], appendCorreto: true },
        escritorDepois: esperado, reaberta: esperado, reaberturaPreservouBytes: true,
      });
    });
  }
}

if (process.send && process.argv[2] === '--ponte-r5') {
  await servir();
} else {
  casosB2();
  casosD1();
  casosD2();

  test('F4 · campo de topo após payload impede fechar a cauda com LF', limiteDoEnsaio, async t => {
    const f = fixture(t), escritor = f.ponte(), antes = f.bytes();
    const pedido = await cartao(escritor);
    await escritor.chamar('suprimir');
    const prefixo = await escritor.chamar('cursor', 0);
    assert.deepEqual(sequencias(prefixo), iniciais);

    // Falta só o último }. O escritor termina o envelope em payload.
    const foraDoFormato = { ...evento(S, 4, 'task.marked', {}, 'tela'), extra: true };
    const cauda = Buffer.from(JSON.stringify(foraDoFormato).slice(0, -1));
    fs.appendFileSync(f.arquivo, cauda);
    const esperado = Buffer.concat([antes, cauda]);
    assert.deepEqual(await escritor.chamar('cursor', 0), prefixo);
    assert.deepEqual(f.bytes(), esperado);

    const r = await escritor.chamar('rota', P + '/tarefa/agendar', pedido);
    const aposPedido = f.bytes();
    const quente = await escritor.chamar('cursor', 0), frio = await f.ponte().chamar('cursor', 0);
    t.diagnostic(`HTTP ${r.status} | bytes acrescentados: ${aposPedido.length - esperado.length} | LF após a cauda: ${aposPedido[esperado.length] === 10}.`);
    assert.deepEqual({
      status: r.status, bytesIntactos: aposPedido.equals(esperado), leiturasPreservaramBytes: f.bytes().equals(aposPedido),
      quente, frio, avisos: await escritor.chamar('avisos'),
    }, { status: 409, bytesIntactos: true, leiturasPreservaramBytes: true, quente: prefixo, frio: prefixo, avisos: [] });
  });
}
