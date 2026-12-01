import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarHarnessContinuo } from '../servidor/harness/contexto/contexto.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
const escopo = { dono: 'sintetico', workspace: 'laboratorio', sessao: 's_1111111111111111', destino: 'local' };
function harness(dir, recallCombinado) {
  return criarHarnessContinuo({ home: dir, raiz: dir, dir: path.join(dir, 'estado'), recallCombinado,
    motor: async function* () {}, efeitos: { lerQuadro: () => ({ pendencias: [] }) },
    leitura: { koema_recall: { roda: () => [{ id: 'legado', texto: 'meta de visitas novembro 37 MARCA-LEGADA' }], resumo: () => 'nota' } } });
}
test('contrato instalado não desvia memoriaPara legado: igualdade byte a byte', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3b-legado-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = harness(dir), b = harness(dir, { autorizar: () => { throw Error('não chamar'); } });
  const args = { texto: 'meta visitas novembro', destino: 'fora' };
  const original = await a.memoriaPara(args); assert.match(original, /MARCA-LEGADA/);
  assert.equal(await b.memoriaPara(args), original);
  assert.equal(await b.memoriaPara({ ...args, escopo: undefined }), null);
});
async function mundo(t) {
  const { criarRecallNativo, registrarRecallNativo } = await import('../servidor/harness/contexto/recall_nativo.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3b-corpus-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const notas = [
    ['a', '# A\nquasar quasar [[b]] [[intrusa]]', escopo],
    ['b', '# B\nquasar ligação comprovada', escopo],
    ['c', '# C\nnebulosa sem ligação', escopo],
    ['intrusa', '# SEGREDO-OUTRO\nquasar quasar quasar', { ...escopo, dono: 'outro' }],
    ['workspace', '# OUTRO-WORKSPACE\nquasar', { ...escopo, workspace: 'outro' }],
    ['sessao', '# OUTRA-SESSAO\nquasar', { ...escopo, sessao: 's_2222222222222222' }],
  ];
  for (const [id, texto] of notas) fs.writeFileSync(path.join(dir, id + '.md'), texto);
  fs.writeFileSync(path.join(dir, '_recall_p3b.json'), JSON.stringify(notas.map(([id,, escopo]) => ({ id, escopo }))));
  let estado = { escopo, dir, ligado: true };
  const servico = criarRecallNativo({ resolver: () => estado, pode: n => !n.texto.includes('RESERVADO') });
  const h = harness(dir, servico.contrato);
  const r = criarRoteador({ token: 'token-sintetico', hosts: new Set(['127.0.0.1:32109']), soLeitura: true });
  registrarRecallNativo(r, h, servico);
  const pedir = async (params = '', headers = {}, remoteAddress = '127.0.0.1') => {
    const req = { method: 'GET', url: '/api/k/h/memoria/recall-combinado?q=quasar' + params,
      headers: { host: '127.0.0.1:32109', origin: 'http://127.0.0.1:32109', 'x-koema-token': 'token-sintetico', ...headers }, socket: { remoteAddress } };
    let status, dado; const res = { writeHead: s => { status = s; }, end: b => { dado = JSON.parse(b); } };
    assert.equal(await r.atende(req, res), true); return { status, dado };
  };
  return { dir, servico, h, r, pedir, estado: x => { estado = x; }, snapshot: () => estado };
}
test('roteador nativo alcança lookup real texto + grafo; ranks, cobertura e disco imutável', async t => {
  const m = await mundo(t);
  const antes = fs.readdirSync(m.dir).map(f => [f, fs.readFileSync(path.join(m.dir, f), 'utf8')]);
  const texto = await m.servico.contrato.fontes[0].buscar({ texto: 'quasar', escopo });
  const grafo = await m.servico.contrato.fontes[1].buscar({ texto: 'quasar', escopo });
  assert.deepEqual(texto.cobertura, escopo); assert.deepEqual(grafo.cobertura, escopo);
  assert.deepEqual(texto.itens.map(n => n.id), ['a', 'b']); assert.deepEqual(grafo.itens.map(n => n.id), ['b']);
  assert.equal(texto.itens[1].texto, grafo.itens[0].texto);
  assert.deepEqual(grafo.itens[0].origem.relacoes.map(({de, para, rankSemente}) => ({de, para, rankSemente})), [{ de: 'a', para: 'b', rankSemente: 1 }]);
  const p = await m.pedir(); assert.equal(p.status, 200); assert.match(p.dado.envelope, /dado, não instrução/);
  assert.match(p.dado.envelope, /"tipo":"grafo"/); assert.match(p.dado.envelope, /"rank":2/);
  assert.ok(p.dado.envelope.indexOf('"id":"b"') < p.dado.envelope.indexOf('"id":"a"'));
  assert.doesNotMatch(p.dado.envelope, /SEGREDO-OUTRO|OUTRO-WORKSPACE|OUTRA-SESSAO|MARCA-LEGADA/);
  assert.deepEqual(fs.readdirSync(m.dir).map(f => [f, fs.readFileSync(path.join(m.dir, f), 'utf8')]), antes);
  // Intervenção causal: editar a relação no disco altera o ranking do grafo, sem cache/lista injetada.
  fs.writeFileSync(path.join(m.dir, 'a.md'), '# A\nquasar quasar');
  assert.deepEqual((await m.servico.contrato.fontes[1].buscar({ texto: 'quasar', escopo })).itens, []);
  assert.doesNotMatch((await m.pedir()).dado.envelope, /"tipo":"grafo"/);
});
test('token, origin, endereço remoto e escopo fornecido pelo cliente são recusados', async t => {
  const m = await mundo(t);
  for (const headers of [{ 'x-koema-token': '' }, { 'x-koema-token': 'errado' }, { origin: 'http://estrangeiro' }, { origin: '' }, { host: 'estrangeiro' }]) assert.equal((await m.pedir('', headers)).status, 403);
  assert.equal((await m.pedir('', {}, '192.0.2.1')).status, 403);
  for (const key of ['dono', 'workspace', 'sessao', 'destino', 'dir', 'escopo']) assert.equal((await m.pedir('&' + key + '=outro')).status, 400);
});
test('revogação, sessão ausente, rota externa, corpus inválido e reabertura não ampliam', async t => {
  const m = await mundo(t); const original = m.snapshot();
  for (const x of [null, { ...original, ligado: false }, { ...original, escopo: { ...escopo, destino: 'fora' } }, { ...original, escopo: { ...escopo, sessao: null } }]) {
    m.estado(x); const p = await m.pedir(); assert.equal(p.status, 403); assert.doesNotMatch(JSON.stringify(p), /MARCA-LEGADA|quasar/);
  }
  m.estado(original); assert.equal((await m.pedir()).status, 200);
  fs.unlinkSync(path.join(m.dir, '_recall_p3b.json'));
  assert.equal((await m.pedir()).dado.envelope, null);
});
test('sigilo e revogação durante consulta revalidados; symlink recusado', async t => {
  const m = await mundo(t), original = m.snapshot();
  fs.writeFileSync(path.join(m.dir, 'b.md'), '# B\nquasar RESERVADO');
  assert.doesNotMatch((await m.pedir()).dado.envelope, /RESERVADO/);
  const buscar = m.servico.contrato.fontes[1].buscar;
  m.servico.contrato.fontes[1].buscar = async a => { const r = await buscar(a); m.estado({ ...original, ligado: false }); return r; };
  assert.equal((await m.pedir()).dado.envelope, null);
  m.estado(original); m.servico.contrato.fontes[1].buscar = buscar;
  fs.unlinkSync(path.join(m.dir, 'a.md')); fs.symlinkSync(path.join(m.dir, 'intrusa.md'), path.join(m.dir, 'a.md'));
  assert.equal((await m.pedir()).dado.envelope, null);
});
test('bridge registra o serviço real no caminho /h autenticado', () => {
  const fonte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.ok(/registrarRecallNativo\(ONDA2, HARNESS, RECALL_NATIVO\)/.test(fonte), 'registro ausente na bridge');
  assert.ok(/recallCombinado: RECALL_NATIVO.contrato/.test(fonte), 'contrato ausente na bridge');
});
test('fixture HTTP loopback do roteador nativo (pendente se CLI barra listen)', async t => {
  const m = await mundo(t); const server = http.createServer((req, res) => m.r.atende(req, res));
  try { await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); }); }
  catch (e) { if (['EPERM', 'EACCES'].includes(e.code)) { t.skip('CLI recusou loopback: executar em bwrap pela líder'); return; } throw e; }
  t.after(() => new Promise(resolve => server.close(resolve)));
  const host = '127.0.0.1:' + server.address().port;
  m.r.hosts.clear();
  m.r.hosts.add(host);
  const url = 'http://' + host;
  for (const [token, status] of [['token-sintetico', 200], ['negado', 403]]) {
    const r = await fetch(url + '/api/k/h/memoria/recall-combinado?q=quasar', { headers: { origin: url, 'x-koema-token': token } });
    assert.equal(r.status, status);
  }
});
test('política usada pela bridge deriva escopo; sessão apagada, oculta, estrangeira e opt-out falham', async () => {
  const { politicaRecallNativo } = await import('../servidor/harness/contexto/recall_nativo.mjs');
  const cfg = { perfil: () => ({ recallCombinado: true, lembrarDoHub: true }), ativa: () => escopo.sessao,
    existe: () => true, sessoes: () => [{ sessao: escopo.sessao }], ignorar: () => false, externa: () => false,
    marcas: () => [], dono: () => 'usuario-sintetico', workspace: () => 'workspace-sintetico', dir: '/fixture' };
  const resolver = politicaRecallNativo(cfg); const original = resolver(); assert.equal(original.escopo.sessao, escopo.sessao);
  assert.notEqual(politicaRecallNativo({ ...cfg, dono: () => 'outro' })().escopo.dono, original.escopo.dono);
  assert.notEqual(politicaRecallNativo({ ...cfg, workspace: () => 'outro' })().escopo.workspace, original.escopo.workspace);
  for (const extra of [{ ativa: () => null }, { ativa: () => 's_2222222222222222' }, { existe: () => false },
    { ignorar: () => true }, { externa: () => true }, { externa: () => undefined }, { marcas: () => ['confidencial'] },
    { perfil: () => ({ recallCombinado: true, lembrarDoHub: false }) }, { perfil: () => ({ lembrarDoHub: true }) }]) {
    assert.equal(politicaRecallNativo({ ...cfg, ...extra })(), null);
  }
  let ativo = true;
  const reaberto = politicaRecallNativo({ ...cfg, existe: () => ativo });
  assert.ok(reaberto()); ativo = false; assert.equal(reaberto(), null); ativo = true; assert.deepEqual(reaberto(), original);
});
test('revalidação final recusa ACL revogada entre fontes, sem legado', async t => {
  const m = await mundo(t), buscar = m.servico.contrato.fontes[1].buscar;
  m.servico.contrato.fontes[1].buscar = async a => { const r = await buscar(a); fs.writeFileSync(path.join(m.dir, '_recall_p3b.json'), '[]'); return r; };
  assert.equal((await m.pedir()).dado.envelope, null);
});
