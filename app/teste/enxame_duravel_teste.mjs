import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { setTimeout as esperar } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('./fixtures/enxame_ponte_duravel.mjs', import.meta.url));
const pedido = (pairs, extra = {}) => ({
  publico: true, modo: 'map-reduce', solicitacao: randomUUID(),
  clones: pairs.map(([id, briefing]) => ({ id, fatia: 'Fatia ' + id, briefing })), ...extra,
});
const raiz = '/api/k/a/enxame/';
const aguarda = async (cond, msg, milis = 4500) => {
  const fim = Date.now() + milis;
  do {
    const x = await cond();
    if (x) return x;
    await esperar(15);
  } while (Date.now() < fim);
  assert.fail(msg);
};
function ambiente(t, dados = mkdtempSync(join(tmpdir(), 'enxame-duravel-'))) {
  const casa = join(dados, 'casa'), banco = join(dados, 'enxame/fila.sqlite');
  mkdirSync(casa, { recursive: true, mode: 0o700 });
  const filhos = [];
  const kit = {
    banco,
    escreve: (nome, texto) => writeFileSync(join(dados, nome), texto, { mode: 0o600 }),
    eventos: () => existsSync(join(dados, 'rastro.jsonl'))
      ? readFileSync(join(dados, 'rastro.jsonl'), 'utf8').trim().split('\n').map(JSON.parse) : [],
    async abre(opcoes = {}) {
      const p = spawn(process.execPath, [fixture], { stdio: ['ignore', 'pipe', 'pipe'], env: {
        HOME: casa, PATH: dirname(process.execPath), LANG: 'C.UTF-8', LAB_DADOS: dados, ...opcoes,
      } });
      const saiu = once(p, 'exit');
      let stderr = '';
      p.stderr.on('data', v => { stderr += v; });
      const linhas = createInterface({ input: p.stdout });
      filhos.push({ p, saiu });
      const inicial = await Promise.race([
        once(linhas, 'line').then(([l]) => JSON.parse(l)),
        saiu.then(([code, signal]) => { throw Error('ponte saiu: ' + code + '/' + signal + ' ' + stderr); }),
      ]);
      linhas.close();
      assert.equal(inicial.pid, p.pid);
      const origin = 'http://' + inicial.host;
      return {
        async req(acao, corpo, outros = {}) {
          const rr = await fetch(origin + raiz + acao, {
            method: corpo === undefined ? 'GET' : 'POST',
            headers: { origin, 'x-koema-token': 'token-enxame-bancada', 'content-type': 'application/json', ...outros },
            body: corpo === undefined ? undefined : JSON.stringify(corpo),
          });
          return { status: rr.status, corpo: await rr.json() };
        },
        async estado() { const e = await this.req('estado'); assert.equal(e.status, 200); return e.corpo; },
        async parar(como = 'SIGKILL') {
          if (p.exitCode === null && p.signalCode === null) p.kill(como);
          await saiu;
        },
        stderr: () => stderr,
      };
    },
  };
  t.after(async () => {
    for (const { p, saiu } of filhos) {
      if (p.exitCode === null && p.signalCode === null) p.kill('SIGTERM');
      await saiu;
    }
    // O filho destacado da fixture também termina por relógio próprio no SIGKILL do pai.
    for (const ev of kit.eventos().filter(e => e.e === 'filho-iniciou')) {
      await aguarda(() => kit.eventos().some(x => x.pid === ev.pid && x.e !== 'filho-iniciou'), 'filho sintético termina');
    }
    if (existsSync(dirname(banco))) chmodSync(dirname(banco), 0o700);
    rmSync(dados, { recursive: true, force: true });
  });
  return kit;
}
const posta = async (p, body) => {
  const r = await p.req('iniciar', body);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo.lote;
};
const leLote = async (p, id) => (await p.estado()).lotes.find(l => l.lote === id);
const iniciados = t => t.eventos().filter(x => x.e === 'iniciou');
const estados = l => l?.clones.map(c => c.estado);
const leDisco = b => readFileSync(b);

test('Q01: 200 antes de SIGKILL preserva FIFO e payload público pendentes', async t => {
  const e = ambiente(t); e.escreve('ocupa', '*');
  const a = await e.abre(), l = await posta(a, pedido([['a', 'SINTETICO-ALFA'], ['b', 'SINTETICO-BETA']]));
  assert.deepEqual(estados(await leLote(a, l)), ['fila', 'fila']);
  assert.equal(iniciados(e).length, 0);
  await a.parar();
  assert.ok(leDisco(e.banco).includes('SINTETICO-ALFA'));
  const b = await e.abre();
  assert.deepEqual(estados(await leLote(b, l)), ['fila', 'fila']);
  e.escreve('ocupa', '');
  await aguarda(async () => (await leLote(b, l))?.estado === 'fim', 'pendentes retomadas');
  assert.deepEqual(iniciados(e).map(x => [x.id, x.briefing]), [['a', 'SINTETICO-ALFA'], ['b', 'SINTETICO-BETA']]);
});

test('Q02: SIGKILL no ativo não reenvia, reserva conta e permite outra; confirmação idempotente', async t => {
  const e = ambiente(t), a = await e.abre(), l = await posta(a, pedido([['incerto', 'lento-INCERTO'], ['livre', 'PENDENTE']]));
  await aguarda(() => e.eventos().some(x => x.e === 'filho-iniciou'), 'filho real em execução');
  assert.ok(!leDisco(e.banco).includes('lento-INCERTO'));
  await a.parar();
  const b = await e.abre({ LAB_CONTAS: '2', LAB_CAPACIDADE: '2' });
  await aguarda(() => iniciados(e).some(x => x.id === 'livre'), 'conta independente continua');
  assert.deepEqual(iniciados(e).filter(x => x.id === 'livre').map(x => x.conta), ['lab-2']);
  assert.equal((await leLote(b, l)).clones[0].estado, 'interrompido');
  assert.equal((await b.estado()).retidos, 1);
  assert.equal((await b.estado()).contas[0].saude, 'reconciliar');
  e.escreve('ocupa', 'lab-2');
  const l2 = await posta(b, pedido([['espera', 'OUTRO']]));
  assert.deepEqual(estados(await leLote(b, l2)), ['fila']);
  await aguarda(() => e.eventos().some(x => x.e === 'filho-concluiu' && x.id === 'incerto'), 'descendente sintético terminou');
  const conf = { lote: l, id: 'incerto', confirmadoSemAtivo: true };
  assert.equal((await b.req('reconciliar', { ...conf, confirmadoSemAtivo: false })).status, 400);
  assert.equal((await b.req('reconciliar', conf)).status, 200);
  assert.equal((await b.req('reconciliar', conf)).status, 200);
  await aguarda(async () => (await leLote(b, l2))?.estado === 'fim', 'slot liberado');
  assert.equal((await leLote(b, l)).clones[0].reconciliado, true);
  assert.equal((await b.estado()).retidos, 0);
  assert.equal(iniciados(e).filter(x => x.id === 'incerto').length, 1);
  const pre = ambiente(t); pre.escreve('ocupa', '*');
  const p = await pre.abre({ LAB_QUEDA_PRE_SPAWN: '1' });
  const lp = await posta(p, pedido([['entre', 'INTENCAO_SEM_FILHO']]));
  pre.escreve('ocupa', '');
  await aguarda(() => pre.eventos().some(x => x.e === 'intencao-sem-spawn'), 'intenção anterior ao spawn alcançada');
  await p.parar();
  const retomada = await pre.abre();
  assert.deepEqual(estados(await leLote(retomada, lp)), ['interrompido']);
  assert.equal((await retomada.estado()).retidos, 1);
  assert.deepEqual(iniciados(pre), []);
});

test('Q03: SIGTERM aborta filho, preserva pendente/terminal e cancelamento explícito', async t => {
  const e = ambiente(t), a = await e.abre(), l = await posta(a, pedido([['fim', 'OK'], ['ativo', 'lento-SIGTERM'], ['depois', 'SEGUE']]));
  await aguarda(() => e.eventos().some(x => x.e === 'filho-iniciou'), 'lento entrou');
  const outro = await posta(a, pedido([['cancela', 'NAO_SAIR']]));
  assert.equal((await a.req('cancelar', { lote: outro })).status, 200);
  await a.parar('SIGTERM');
  // Windows: SIGTERM é TerminateProcess (sem manipulador), o dono não chega a abortar o filho; o resto (retomada) vale igual
  if (process.platform !== 'win32') assert.ok(e.eventos().some(x => x.e === 'filho-abortado'));
  const b = await e.abre({ LAB_CONTAS: '2', LAB_CAPACIDADE: '2' });
  await aguarda(async () => estados(await leLote(b, l))?.[2] === 'fim', 'pendente segue');
  assert.deepEqual(estados(await leLote(b, l)), ['fim', 'interrompido', 'fim']);
  assert.deepEqual(estados(await leLote(b, outro)), ['cancelado']);
  assert.deepEqual(iniciados(e).map(x => x.id), ['fim', 'ativo', 'depois']);
});

test('Q04: segundo dono falha fechado até o primeiro processo sair', async t => {
  const e = ambiente(t); e.escreve('ocupa', '*');
  const a = await e.abre(), l = await posta(a, pedido([['um', 'SINTETICO']]));
  const b = await e.abre();
  const r = await b.req('estado');
  assert.equal(r.status, 503); assert.equal(r.corpo.codigo, 'fila_duravel_indisponivel');
  assert.equal((await b.req('iniciar', pedido([['extra', 'NAO_SAIR']]))).status, 503);
  assert.equal(iniciados(e).length, 0);
  await a.parar(); await b.parar();
  const c = await e.abre();
  assert.deepEqual(estados(await leLote(c, l)), ['fila']);
  e.escreve('ocupa', '');
  await aguarda(async () => (await leLote(c, l))?.estado === 'fim', 'novo dono retomou');
  assert.deepEqual(iniciados(e).map(x => x.id), ['um']);
});

test('Q05: repetir recibo após resposta perdida, reinício e remoção do lote não duplica', async t => {
  const e = ambiente(t), opts = { LAB_MAX_LOTES: '1', LAB_MAX_RECIBOS: '2' };
  const a = await e.abre(opts), body = pedido([['primeiro', 'PENDENTE']]);
  const l = await posta(a, body);
  await aguarda(async () => (await leLote(a, l))?.estado === 'fim', 'primeiro durável');
  await a.parar();
  const b = await e.abre(opts);
  assert.equal(await posta(b, body), l);
  const contra = await b.req('iniciar', { ...body, modo: 'best-of-n' });
  assert.equal(contra.status, 409); assert.equal(contra.corpo.codigo, 'solicitacao_reutilizada');
  const l2 = await posta(b, pedido([['segundo', 'OUTRO']]));
  await aguarda(async () => (await leLote(b, l2))?.estado === 'fim', 'segundo durável');
  assert.equal(await leLote(b, l), undefined);
  assert.equal(await posta(b, body), l);
  assert.equal((await b.req('iniciar', { ...body, modo: 'best-of-n' })).status, 409);
  assert.equal((await b.req('iniciar', pedido([['terceiro', 'NOVO']]))).status, 429);
  assert.deepEqual(iniciados(e).map(x => x.id), ['primeiro', 'segundo']);
});

test('Q06: confidencial/segredo nem no banco, marca revalidada no reinício', async t => {
  const e = ambiente(t); e.escreve('ocupa', '*');
  const a = await e.abre();
  for (const x of ['business plan NAO_GRAVAR_BP', 'Authorization: Bearer SUPER-SINTETICO-NAO-GRAVAR', 'api_key=SEGREDO_SINTETICO_12345678901234567890']) {
    assert.equal((await a.req('iniciar', pedido([['ruim', x]]))).status, 403);
    assert.equal(existsSync(e.banco), false, 'recusa não cria banco nem persiste entrada');
    assert.ok(!a.stderr().includes(x));
  }
  const l = await posta(a, pedido([['nova', 'PUBLICO-ANTES-DA-MARCA']], { conversa: 'marcara' }));
  await a.parar(); e.escreve('marcada', 'marcara'); e.escreve('ocupa', '');
  const b = await e.abre();
  await aguarda(async () => estados(await leLote(b, l))?.[0] === 'falhou', 'marca subiu antes do executor');
  assert.deepEqual(iniciados(e), []);
});

test('Q07: quota persiste sem saldo, relatório validado fica em RAM, 409 pré-executor pode esperar', async t => {
  const e = ambiente(t); e.escreve('agora', '1000000');
  const a = await e.abre({ LAB_CONTAS: '2' });
  const l = await posta(a, pedido([['limite', 'quota'], ['retorno', 'corrida']]));
  await aguarda(async () => (await leLote(a, l))?.clones[1].estado === 'fim', 'relatório na sessão');
  const detalhe = (await a.req('estado?lote=' + l)).corpo;
  assert.equal(detalhe.lotes[0].clones[1].relatorio.summary, 'SAIDA_DO_PROVEDOR_NAO_GRAVADA');
  assert.ok(!leDisco(e.banco).includes('SAIDA_DO_PROVEDOR_NAO_GRAVADA'));
  assert.ok(!leDisco(e.banco).includes('ERRO_BRUTO_NAO_GRAVADO'));
  assert.equal(iniciados(e).filter(x => x.id === 'retorno').length, 1);
  assert.equal(e.eventos().filter(x => x.e === 'ocupada').length, 1);
  await a.parar();
  const b = await e.abre({ LAB_CONTAS: '2' });
  assert.equal((await b.estado()).contas[0].saude, 'limite');
  assert.equal((await b.estado()).contas[0].aguarde_ate, 1000000 + 15 * 60_000);
  assert.equal((await b.estado()).contas[0].cota_restante, null);
  const c = (await leLote(b, l)).clones[1];
  assert.equal(c.relatorio, null); assert.equal(c.teve_relatorio, true);
  const n = await posta(b, pedido([['agora', 'SINTETICO']]));
  await aguarda(async () => (await leLote(b, n))?.estado === 'fim', 'conta não pausada');
  assert.equal(iniciados(e).find(x => x.id === 'agora').conta, 'lab-2');
});

test('Q08: commit de intenção falho impede executor e mutações, corrompido/futuro/symlink recusados', async t => {
  // Windows: pasta só-leitura por modo (chmod 0500) não existe lá; o commit falho fica conferido no POSIX, as recusas abaixo valem nos dois
  if (process.platform !== 'win32') {
    const e = ambiente(t); e.escreve('ocupa', '*');
    const a = await e.abre();
    await posta(a, pedido([['nao', 'COMMIT_FALHA']]));
    chmodSync(dirname(e.banco), 0o500);
    e.escreve('ocupa', '');
    try {
      const r = await aguarda(async () => { const x = await a.req('estado'); return x.status === 503 ? x : null; }, 'bloqueado após erro de commit');
      assert.equal(r.corpo.codigo, 'fila_duravel_indisponivel');
      assert.equal((await a.req('iniciar', pedido([['tambem-nao', 'OUTRO']]))).status, 503);
      assert.deepEqual(iniciados(e), []);
    } finally { chmodSync(dirname(e.banco), 0o700); }
  }
  for (const modo of ['corrupcao', 'versao', 'symlink']) {
    const e = ambiente(t); mkdirSync(dirname(e.banco), { mode: 0o700 });
    if (modo === 'corrupcao') writeFileSync(e.banco, 'BANCO INVALIDO SENTINELA', { mode: 0o600 });
    if (modo === 'versao') {
      writeFileSync(e.banco, '', { mode: 0o600 });
      const db = new DatabaseSync(e.banco); db.exec('PRAGMA user_version=700'); db.close();
    }
    if (modo === 'symlink') {
      e.escreve('alvo', 'NAO TOCAR');
      symlinkSync('../alvo', e.banco);
    }
    const antes = leDisco(e.banco);
    const a = await e.abre();
    assert.equal((await a.req('estado')).status, 503);
    assert.deepEqual(leDisco(e.banco), antes);
  }
});

test('Q09: mesmas travas HTTP e só leitura não abre disco', async t => {
  const e = ambiente(t), ro = await e.abre({ LAB_SO_LEITURA: '1' });
  assert.equal((await ro.req('estado')).status, 404);
  assert.equal(existsSync(e.banco), false); await ro.parar();
  const a = await e.abre();
  assert.equal((await a.req('estado', undefined, { 'x-koema-token': 'errado' })).status, 403);
  assert.equal((await a.req('iniciar', pedido([['errado', 'NAO_SAIR']]), { origin: 'https://example.invalid' })).status, 403);
  assert.equal((await a.req('iniciar', pedido([['errado', 'NAO_SAIR']], { solicitacao: 'ausente' }))).status, 400);
  assert.equal((await a.estado()).na_fila, 0);
  assert.equal(existsSync(e.banco), false, 'partida/consulta vazia sem criar banco');
  assert.deepEqual(iniciados(e), []);
});
