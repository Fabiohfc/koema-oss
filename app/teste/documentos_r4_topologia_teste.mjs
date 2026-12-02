import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join, basename, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { setTimeout as esperar } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { clicaHttp } from './_confirmacao.mjs';
const SEM_COFRE = (process.platform === 'win32' && 'o cofre de Documentos confere dono e modo POSIX (uid, 0700/0600); no Windows ele recusa fechado (503) até haver conferência por ACL')
  || (process.platform === 'darwin' && 'o cofre de Documentos confere as montagens por /proc/self/mountinfo, que o macOS não tem; lá ele recusa fechado (503)');

const docs = '/api/k/docs/', h = '/api/k/h/', host = '127.0.0.1:0';
const segmento = '.koema-documentos-v1', permissao = 'controle_total.json';
const modelo = 'modelo-fixture';
const sha = x => createHash('sha256').update(x).digest('hex');
const ler = p => fs.readFileSync(p, 'utf8');
const mkdir = p => fs.mkdirSync(p, { recursive: true, mode: 0o700 });
const json = (p, v) => fs.writeFileSync(p, JSON.stringify(v) + '\n', { flag: 'wx', mode: 0o600 });
const slot = (f, dados) => join(f.cofre, sha(fs.realpathSync(dados)));

function bancada(t) {
  const base = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'docs-r4-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const casa = join(base, 'casa'), projeto = join(casa, 'Projeto');
  const cwd = join(projeto, 'Trabalho'), dados = join(base, 'A'), outro = join(base, 'B');
  for (const p of [join(casa, '.koema'), cwd, join(projeto, 'Arquivo'), dados, outro, join(base, 'run')]) mkdir(p);
  json(join(base, 'politica'), { default_model: modelo, models: { [modelo]: {} } });
  json(join(base, 'catalogo'), { modelos: { [modelo]: { estado: 'residente' } } });
  return { base, casa, projeto, cwd, dados, outro, cofre: join(casa, '.koema', segmento) };
}

async function comPonte(f, dados, usar, { pausarExecutor = false } = {}) {
  const soquete = join(f.base, 'p.sock'), diario = join(f.base, 'sqlite.jsonl');
  const env = {
    HOME: f.casa, TMPDIR: f.base, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8',
    XDG_RUNTIME_DIR: join(f.base, 'run'), KOEMA_UI_DADOS: dados, KOEMA_UI_PORT: '0',
    KOEMA_HARNESS_DIR: join(f.base, 'h-' + basename(dados)), KOEMA_HARNESS_RAIZ: f.cwd,
    KOEMA_MODELOS_DIR: join(f.base, 'modelos-' + basename(dados)), KOEMA_MODELOS_POLITICA: join(f.base, 'politica'),
    KOEMA_MODELOS_SEMENTE: join(f.base, 'catalogo'), KOEMA_UI_HUB: join(f.base, 'hub'),
    KOEMA_UI_DECISOES: join(f.base, 'decisoes'), KOEMA_LLM_URL: 'http://' + host,
    KOEMA_UI_MODELO_SIMULADO: '1', KOEMA_HARNESS_ENSAIO: '{}', KOEMA_TESTE_SEM_REAL: '1',
    KOEMA_TESTE_SEM_REDE: '1', R4_SQLITE: diario,
  };
  const args = ['ponte', soquete];
  if (pausarExecutor) args.push('pausar-executor');
  const filho = fork(fileURLToPath(import.meta.url), args, {
    cwd: f.base, env, execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const fim = once(filho, 'exit');
  function receber() {
    return Promise.race([
      once(filho, 'message', { signal: AbortSignal.timeout(30000) }).then(([m]) => m),
      fim.then(([codigo, sinal]) => { throw Error('ponte encerrou durante a espera: ' + (sinal || codigo)); }),
    ]);
  }
  try {
    const { token } = await receber();
    assert.match(token, /^[a-f0-9]{64}$/);
    async function pede(rota, corpo) {
      const req = request({ socketPath: soquete, path: rota, method: corpo === undefined ? 'GET' : 'POST',
        signal: AbortSignal.timeout(10000), headers: { host, origin: 'http://' + host,
          'x-koema-token': token, 'content-type': 'application/json' } });
      const resposta = once(req, 'response');
      req.end(corpo === undefined ? undefined : JSON.stringify(corpo));
      const [res] = await resposta;
      const partes = [];
      for await (const parte of res) partes.push(parte);
      return { status: res.statusCode, dado: JSON.parse(Buffer.concat(partes).toString()) };
    }
    const api = async (rota, corpo, status = 200) => {
      const r = await pede(rota, corpo);
      assert.equal(r.status, status, rota + ' ' + (r.dado.erro ?? ''));
      return r.dado;
    };
    return await usar({ api, pede, filho, receber, aberturas: () => fs.existsSync(diario) ? ler(diario) : '' });
  } finally {
    if (filho.exitCode === null && filho.signalCode === null) filho.kill('SIGKILL');
    await fim;
    fs.rmSync(soquete, { force: true });
  }
}

// Inclui identidade dos diretórios e hashes dos arquivos, inclusive de outros slots.
function retrato(p) {
  const st = fs.lstatSync(p, { throwIfNoEntry: false, bigint: true });
  if (!st) return null;
  const identidade = [st.dev, st.ino, st.mode, st.uid];
  if (st.isDirectory()) return [...identidade, fs.readdirSync(p).sort().map(n => [n, retrato(join(p, n))])];
  assert.ok(st.isFile());
  return [...identidade, sha(fs.readFileSync(p))];
}

async function autorizar({ api, pede }, f) {
  const { controle } = await api(h + 'estado');
  assert.deepEqual(controle.pastas, [f.projeto]);
  assert.equal(controle.caixa, true, 'este aceite requer bwrap funcional');
  const { sessao } = await api(h + 'sessao/nova', {});
  const modo = { sessao, modo: 'controle_total', prazo: '1h' };
  const pedido = await api(h + 'modo', modo, 428);
  await api(h + 'modo', { ...modo, confirmacao: await clicaHttp(pede, pedido) });
  return sessao;
}

function montagens(texto) {
  return texto.trimEnd().split('\n').map(linha => {
    const [, , dev, raiz, ponto, opcoes] = linha.split(' ');
    const dec = s => s.replace(/\\([0-7]{3})/g, (_, n) => String.fromCharCode(parseInt(n, 8)));
    return { dev, raiz: dec(raiz), ponto: dec(ponto), rw: opcoes.split(',').includes('rw') };
  });
}
const dentro = (p, base) => p === base || p.startsWith(base === '/' ? '/' : base + '/');

function comandoDaCaixa(fase) {
  return ['set -eu', 'test ! -e "$HOME/.koema/.koema-documentos-v1"',
    'cat /proc/self/mountinfo > mounts-' + fase, 'printf trabalho > ' + fase, 'printf arquivo > ../Arquivo/' + fase].join('\n');
}

function enviarComando({ api }, sessao, pasta, comando) {
  return api(h + 'enviar', { sessao, texto: 'COMANDO ' + JSON.stringify({ comando, pasta }) });
}

async function gravarNaCaixa(p, f, sessao, fase) {
  await enviarComando(p, sessao, f.cwd, comandoDaCaixa(fase));
  const fim = Date.now() + 30000;
  for (;;) {
    const { projecoes } = await p.api(h + 'sessao?id=' + sessao);
    assert.notEqual(projecoes.status, 'waiting_approval');
    if (projecoes.status === 'idle' && projecoes.turnos.length) {
      assert.equal(projecoes.chamadas.length, 1);
      const [c] = projecoes.chamadas;
      assert.equal(c.nome, 'rodar_comando');
      assert.equal(c.ok, true, c.recusada || c.resumo);
      const resultado = JSON.parse(c.saida.split('\n')[0]);
      assert.equal(resultado.caixa_de_areia, true);
      assert.equal(resultado.codigo, 0);
      break;
    }
    assert.ok(Date.now() < fim, 'turno excedeu o prazo');
    await esperar(25);
  }
  conferirGravacao(f, fase, p.filho.pid);
}

function conferirGravacao(f, fase, pidPonte) {
  assert.equal(ler(join(f.cwd, fase)), 'trabalho');
  assert.equal(ler(join(f.projeto, 'Arquivo', fase)), 'arquivo');
  const hostMounts = montagens(ler('/proc/' + pidPonte + '/mountinfo')).sort((a, b) => b.ponto.length - a.ponto.length);
  function origem(p) {
    const m = hostMounts.find(m => dentro(p, m.ponto));
    return { dev: m.dev, raiz: join(m.raiz, relative(m.ponto, p)) };
  }
  const internas = montagens(ler(join(f.cwd, 'mounts-' + fase))), grant = origem(f.projeto), privado = origem(f.cofre);
  assert.ok(internas.some(m => m.ponto === f.projeto && m.rw && m.dev === grant.dev && m.raiz === grant.raiz),
    'faltou o bind rw do Projeto original');
  assert.ok(!internas.some(m => m.dev === privado.dev && (dentro(m.raiz, privado.raiz) || dentro(privado.raiz, m.raiz))),
    'mountinfo expõe o cofre, um ancestral ou um descendente');
}

async function criar({ api }, titulo) {
  const { docId, rev } = await api(docs + 'criar', { opId: randomUUID(), titulo }, 201);
  assert.equal(rev, 1);
  const doc = await api(docs + 'ler?id=' + docId);
  assert.deepEqual([doc.docId, doc.rev, doc.titulo], [docId, rev, titulo]);
  return doc;
}

function casoR4(povoado) {
  test('R4 · DADOS inválido após a entrada no executor da ponte, cofre ' + (povoado ? 'com dois perfis' : 'ausente'), { skip: SEM_COFRE }, async t => {
    const f = bancada(t), guardado = join(f.base, 'A-original');
    json(join(f.dados, permissao), { pastas: ['~/Projeto'] });
    json(join(f.dados, 'caixa_de_areia.json'), { ligada: true });
    const grant = retrato(join(f.dados, permissao));
    const a = povoado && await comPonte(f, f.dados, p => criar(p, 'Perfil A sintético'));
    const b = povoado && await comPonte(f, f.outro, p => criar(p, 'Perfil B sintético'));
    if (povoado) assert.deepEqual(fs.readdirSync(f.cofre).sort(), [basename(slot(f, f.dados)), basename(slot(f, f.outro))].sort());
    else assert.equal(retrato(f.cofre), null);
    const anterior = retrato(f.cofre);
    const log = join(f.base, 'sqlite.jsonl');
    const antesDaPartida = fs.existsSync(log) ? ler(log) : '';
    await comPonte(f, f.dados, async p => {
      assert.equal(p.aberturas(), antesDaPartida, 'bootstrap abriu SQLite antes da rota');
      const sessao = await autorizar(p, f);
      const comando = comandoDaCaixa('invalido');
      const [entrada] = await Promise.all([p.receber(), enviarComando(p, sessao, f.cwd, comando)]);
      const { job } = entrada, pid = p.filho.pid;
      assert.match(job, /^[a-f0-9-]{36}$/);
      assert.deepEqual(entrada, { tipo: 'entrada', job, pid, comando, cwd: f.cwd });
      fs.renameSync(f.dados, guardado);
      fs.writeFileSync(f.dados, 'DADOS inválido', { flag: 'wx' });
      const cofreAberto = (linhas) => linhas.trim().split('\n').filter(Boolean).map(JSON.parse).filter(a => basename(String(a)) === 'documentos.db');
      const aberturasDoCofre = cofreAberto(antesDaPartida);
      const intacto = () => {
        // As gravações legítimas do harness usam SQLite na Agenda, inclusive
        // ao concluir o job. A identidade e os acessos do cofre não mudam.
        assert.deepEqual(cofreAberto(p.aberturas()), aberturasDoCofre, 'houve tentativa de abrir SQLite do cofre');
        assert.equal(ler(f.dados), 'DADOS inválido');
        assert.deepEqual(retrato(f.cofre), anterior);
        assert.equal(retrato(join(guardado, 'documentos', segmento)), null);
        assert.deepEqual(retrato(join(guardado, permissao)), grant);
      };
      for (const [rota, corpo] of [['listar'], ['ler?id=' + (a?.docId || randomUUID())], ['criar', { opId: randomUUID() }]]) {
        const antesDaRota = p.aberturas();
        assert.deepEqual(await p.api(docs + rota, corpo, 503), { erro: 'documentos_caminho_invalido' });
        assert.equal(p.aberturas(), antesDaRota, 'rotas de Documentos em 503 não abrem SQLite');
        intacto();
      }
      for (const arquivo of [join(f.cwd, 'mounts-invalido'), join(f.cwd, 'invalido'), join(f.projeto, 'Arquivo', 'invalido')]) {
        assert.equal(retrato(arquivo), null, 'a caixa executou antes da liberação');
      }
      const resultado = p.receber();
      p.filho.send({ tipo: 'liberar', job });
      const fim = await resultado;
      assert.deepEqual(fim, { tipo: 'resultado', job, pid, cwd: f.cwd, codigo: 0, integra: true, estourou: false, cortada: false });
      conferirGravacao(f, 'invalido', pid);
      intacto();
    }, { pausarExecutor: true });
    fs.unlinkSync(f.dados);
    fs.renameSync(guardado, f.dados);
    await comPonte(f, f.dados, async p => {
      assert.deepEqual((await p.api(h + 'estado')).controle.pastas, [f.projeto]);
      const inicio = p.aberturas();
      if (povoado) {
        assert.deepEqual(await p.api(docs + 'ler?id=' + a.docId), a);
        assert.deepEqual(await p.api(docs + 'ler?id=' + b.docId, undefined, 404), { erro: 'nao_encontrado' });
      } else {
        assert.deepEqual((await p.api(docs + 'listar')).itens, []);
        await criar(p, 'Primeiro documento legítimo');
      }
      const abertas = p.aberturas().slice(inicio.length).trim().split('\n').map(s => JSON.parse(s));
      assert.ok(abertas.includes(join(slot(f, f.dados), 'documentos.db')), 'controle positivo da sonda SQLite');
      await gravarNaCaixa(p, f, await autorizar(p, f), 'reinicio');
    });
    assert.deepEqual(retrato(join(f.dados, permissao)), grant);
  });
}

function casoRestauracao() {
  test('R3 · restauração lógica em outro HOME e DADOS, com os grants originais', { skip: SEM_COFRE }, async t => {
    const origem = bancada(t), destino = bancada(t);
    json(join(origem.dados, permissao), { pastas: ['~/Projeto'] });
    const bytesGrant = fs.readFileSync(join(origem.dados, permissao));
    const vizinho = await comPonte(origem, origem.outro, p => criar(p, 'Vizinho sintético'));
    const revisoes = await comPonte(origem, origem.dados, async p => {
      assert.deepEqual((await p.api(h + 'estado')).controle.pastas, [origem.projeto]);
      const v1 = await criar(p, 'Título inicial');
      const blocos = [{ ...v1.blocos[0], texto: 'Texto sintético da segunda revisão' }];
      assert.deepEqual(await p.api(docs + 'salvar', { docId: v1.docId, baseRev: 1,
        opId: randomUUID(), titulo: 'Título editado', blocos }), { docId: v1.docId, rev: 2 });
      const v2 = await p.api(docs + 'ler?id=' + v1.docId);
      assert.deepEqual(v2.blocos, blocos);
      assert.equal(v2.rev, 2);
      return [v1, v2];
    });

    // Backup a frio de um único perfil. O local de origem serve só para a coleta.
    const pacote = join(destino.base, 'backup'), de = slot(origem, origem.dados);
    mkdir(pacote);
    json(join(pacote, 'perfil.json'), { perfil: 'A', slotOrigem: basename(de) });
    fs.cpSync(de, join(pacote, 'privado'), { recursive: true, errorOnExist: true, force: false });
    fs.copyFileSync(join(origem.dados, permissao), join(pacote, permissao), fs.constants.COPYFILE_EXCL);
    fs.renameSync(origem.casa, join(origem.base, 'casa-retirada'));
    fs.renameSync(origem.dados, join(origem.base, 'dados-retirados'));

    const id = JSON.parse(ler(join(pacote, 'perfil.json')));
    assert.equal(id.perfil, 'A');
    const para = slot(destino, destino.dados);
    assert.notEqual(basename(para), id.slotOrigem);
    mkdir(destino.cofre);
    // No Node 22.23.1 o diretório da cópia nasce com a umask do processo.
    const mascara = process.umask(0o022);
    try {
      fs.cpSync(join(pacote, 'privado'), para, { recursive: true, errorOnExist: true, force: false });
    } finally { process.umask(mascara); }
    const copiado = fs.lstatSync(para);
    assert.ok(copiado.isDirectory());
    process.platform !== 'win32' && assert.equal(copiado.mode & 0o777, 0o755);
    fs.chmodSync(para, 0o700);
    const privado = fs.lstatSync(para), banco = fs.lstatSync(join(para, 'documentos.db'));
    assert.equal(fs.realpathSync(para), para);
    assert.deepEqual([privado.dev, privado.ino], [copiado.dev, copiado.ino]);
    process.platform !== 'win32' && assert.equal(privado.mode & 0o777, 0o700);
    assert.equal(privado.uid, process.getuid());
    assert.ok(banco.isFile());
    assert.equal(banco.nlink, 1);
    process.platform !== 'win32' && assert.equal(banco.mode & 0o777, 0o600);
    assert.equal(banco.uid, process.getuid());
    const restaurado = retrato(para);
    const grantDestino = join(destino.dados, permissao);
    fs.copyFileSync(join(pacote, permissao), grantDestino, fs.constants.COPYFILE_EXCL);
    assert.deepEqual(fs.readFileSync(grantDestino), bytesGrant);
    const grantRestaurado = retrato(grantDestino);
    const idDoc = revisoes[0].docId;
    const outro = await comPonte(destino, destino.outro, async p => {
      const doc = await criar(p, 'Outro perfil restaurado em branco');
      assert.deepEqual(await p.api(docs + 'ler?id=' + idDoc, undefined, 404), { erro: 'nao_encontrado' });
      return doc;
    });
    await comPonte(destino, destino.dados, async p => {
      assert.deepEqual((await p.api(h + 'estado')).controle.pastas, [destino.projeto]);
      for (const rev of revisoes) {
        const lido = await p.api(docs + 'ler?id=' + idDoc + '&rev=' + rev.rev);
        assert.deepEqual(lido, rev);
        assert.equal(sha(JSON.stringify(lido.blocos)), sha(JSON.stringify(rev.blocos)));
      }
      assert.deepEqual((await p.api(docs + 'listar')).itens.map(x => x.docId), [idDoc]);
      assert.deepEqual(await p.api(docs + 'ler?id=' + idDoc), revisoes[1]);
      for (const doc of [outro, vizinho]) {
        assert.deepEqual(await p.api(docs + 'ler?id=' + doc.docId, undefined, 404), { erro: 'nao_encontrado' });
      }
    });
    assert.deepEqual(retrato(slot(destino, destino.dados)), restaurado);
    assert.deepEqual(retrato(grantDestino), grantRestaurado);
  });
}

// Só este filho carrega a fachada. A URL com query delega o módulo original
// ao loader do Node e preserva as demais exportações usadas pela ponte R2.
function instalarPausaDoExecutor() {
  const areia = new URL('../servidor/areia/areia.mjs', import.meta.url).href;
  const original = JSON.stringify(areia + '?r4-original');
  registerHooks({
    load(url, contexto, proximo) {
      if (url !== areia) return proximo(url, contexto);
      return { format: 'module', shortCircuit: true, source: `
        export * from ${original};
        import { rodarNaCaixa as executar } from ${original};
        import { once } from 'node:events';
        import { randomUUID } from 'node:crypto';
        import assert from 'node:assert/strict';
        let usada = false;
        export async function rodarNaCaixa(...args) {
          assert.equal(usada, false, 'segunda chamada ao executor no mesmo ensaio');
          usada = true;
          const job = randomUUID(), pid = process.pid;
          try {
            const liberar = once(process, 'message', { signal: AbortSignal.timeout(45000) });
            process.send({ tipo: 'entrada', job, pid, comando: args[0], cwd: args[1].cwd });
            const [mensagem] = await liberar;
            assert.deepEqual(mensagem, { tipo: 'liberar', job });
            const r = await Reflect.apply(executar, this, args);
            const { cwd, codigo, integra, estourou, cortada } = r;
            process.send({ tipo: 'resultado', job, pid, cwd, codigo, integra, estourou, cortada });
            return r;
          } catch (erro) {
            process.send({ tipo: 'falha', job, pid, erro: erro.message });
            throw erro;
          }
        }
      ` };
    },
  });
}

if (process.argv[2] === 'ponte') {
  if (process.argv[4] === 'pausar-executor') instalarPausaDoExecutor();
  const sqlite = process.getBuiltinModule('node:sqlite');
  sqlite.DatabaseSync = new Proxy(sqlite.DatabaseSync, {
    construct(alvo, args, novo) {
      fs.appendFileSync(process.env.R4_SQLITE, JSON.stringify(args[0]) + '\n');
      return Reflect.construct(alvo, args, novo);
    },
  });
  syncBuiltinESMExports();
  // O modo filho do R2 sobe a ponte HTTP com motor sintético pelo socket da fixture.
  await import('./documentos_cofre_r2_teste.mjs');
} else {
  casoR4(true);
  casoR4(false);
  casoRestauracao();
}
