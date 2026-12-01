// Onda servidor 2 · Automações: dados para o editor em grafo. RELÓGIO SIMULADO, leituras de mentira, pasta TEMPORÁRIA; nenhum fluxo real,
// nenhum aviso real, nenhum timer, nenhum modelo. O que se prova: o grafo sai da lista de passos pela regra; o desenho fica fora da
// definição e do sha (arrastar não derruba a versão ativa); o motor grava andamento por passo; a execução passada é desenhada sobre a
// versão que rodou. Rodar: node --test teste/fluxos_grafo_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { criarMotor } from '../servidor/fluxos/motor.mjs';
import { validar } from '../servidor/fluxos/modelo.mjs';
import { derivarGrafo, pintar, criarDesenho, registrar, FIM, P } from '../servidor/fluxos/grafo.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxos-grafo-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const EXEMPLO = JSON.parse(fs.readFileSync(path.join(AQUI, '../servidor/fluxos/exemplo_resumo_manha.json'), 'utf8'));
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };
const adiado = () => { let solta; const promessa = new Promise((r) => { solta = r; }); return { promessa, solta }; };
const arvore = (raiz) => { const h = crypto.createHash('sha256'); for (const n of fs.readdirSync(raiz, { recursive: true }).sort()) { const p = path.join(raiz, n); if (fs.statSync(p).isFile()) h.update(n).update(fs.readFileSync(p)); } return h.digest('hex'); };
const linhas = (arq) => fs.readFileSync(arq, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

function mundo({ decisoes = async () => ({ pendentes: [] }) } = {}) {
  const dir = path.join(fs.mkdtempSync(path.join(BASE, 'casa-')), 'fluxos'), rel = { t: new Date(2026, 10, 13, 7, 0).getTime() };
  const cria = () => criarMotor({ dir, agora: () => (rel.t += 5), leituras: { quadro: async () => ({ pendencias: ['a'] }), decisoes }, pedir: null });
  const motor = cria();
  return { dir, rel, cria, motor, desenho: criarDesenho({ dir, acervo: motor.acervo, agora: () => rel.t }) };
}
const ativa = (m, def) => { const s = m.acervo.salvarRascunho(def); m.acervo.ativar(s.id, s.versao, s.sha); return s; };
const MANUAL = [{ id: 'agora', tipo: 'manual' }];
const ler = (id, fonte = 'quadro') => ({ id, tipo: 'ler_fonte', params: { fonte } });
const cond = (id, verdade, extra) => ({ id, tipo: 'condicao', params: { esquerda: 'a', operador: verdade ? 'igual' : 'diferente', direita: 'a', ...extra } });
const avisar = (id) => ({ id, tipo: 'aviso_app', params: { titulo: 'Aviso', texto: 'feito' } });
const fluxo = (id, passos) => ({ id, nome: `Fluxo ${id}`, gatilhos: MANUAL, passos });
const liga = (g) => g.ligacoes.map((l) => `${l.de} -${l.saida}-> ${l.para}`);

test('grafo derivado da lista: gatilhos ao primeiro passo, passo ao seguinte, condição com duas saídas, último ao Fim', () => {
  const g = derivarGrafo(EXEMPLO);
  assert.deepEqual(g.nos.map((n) => [n.id, n.classe]), [['@gatilho:manha', 'gatilho'], ['@gatilho:agora', 'gatilho'], ['quadro', 'passo'], ['decisoes', 'passo'], ['tem-algo', 'passo'], ['pedir', 'passo'], ['avisar', 'passo'], [FIM, 'fim']]);
  assert.deepEqual(liga(g), ['@gatilho:manha -dispara-> quadro', '@gatilho:agora -dispara-> quadro', 'quadro -segue-> decisoes', 'decisoes -segue-> tem-algo',
    'tem-algo -verdadeiro-> pedir', 'tem-algo -falso-> @fim', 'pedir -segue-> avisar', 'avisar -segue-> @fim']);
  assert.deepEqual(g.nos.find((n) => n.id === 'tem-algo').saidas, ['verdadeiro', 'falso']); assert.equal(g.nos.find((n) => n.id === 'pedir').modelo, true);
  assert.deepEqual(g.avisos, []);
  // "falso" que pula: liga ao passo apontado; condição no fim: "verdadeiro" vai ao Fim
  const pula = derivarGrafo(fluxo('p', [ler('a'), cond('se', false, { se_falso: 'pular', pular_ate: 'fim-1' }), ler('b'), avisar('fim-1'), cond('ultimo', true, { se_falso: 'encerrar' })]));
  assert.deepEqual(liga(pula).slice(1), ['a -segue-> se', 'se -verdadeiro-> b', 'se -falso-> fim-1', 'b -segue-> fim-1', 'fim-1 -segue-> ultimo', 'ultimo -verdadeiro-> @fim', 'ultimo -falso-> @fim']);
});

test('grafo de rascunho incompleto não quebra: sem passos o gatilho vai ao Fim; "pular até" que não existe vira aviso, não ligação', () => {
  assert.deepEqual(liga(derivarGrafo({ id: 'x', gatilhos: MANUAL, passos: [] })), ['@gatilho:agora -dispara-> @fim']);
  for (const torto of [null, {}, { passos: 'x', gatilhos: 7 }]) assert.deepEqual(derivarGrafo(torto).nos, [{ id: FIM, classe: 'fim', tipo: 'fim' }]);
  const g = derivarGrafo(fluxo('y', [cond('se', true, { se_falso: 'pular', pular_ate: 'nao-existe' }), avisar('z')]));
  assert.deepEqual(liga(g), ['@gatilho:agora -dispara-> se', 'se -verdadeiro-> z', 'z -segue-> @fim']); assert.match(g.avisos[0], /não aponta para um passo posterior/);
  // volta para trás não é ligação aceita
  assert.equal(derivarGrafo(fluxo('w', [avisar('a'), cond('se', true, { se_falso: 'pular', pular_ate: 'a' })])).avisos.length, 1);
});

test('desenho: fica em arquivo próprio, fora da definição e do sha; gravar não muda a versão ativa nem impede o fluxo de rodar', async () => {
  const w = mundo(), s = ativa(w.motor, fluxo('manha', [ler('ler'), avisar('avisar')]));
  const definicoes = path.join(w.dir, 'definicoes'), antes = arvore(definicoes), estado = fs.readFileSync(path.join(w.dir, 'estado.json'), 'utf8');
  assert.deepEqual(w.desenho.ler('manha'), { id: 'manha', versao_do_desenho: 0, pos: {}, notas: [], salvo_em: null }, 'fluxo sem desenho: a tela organiza sozinha');
  const r = w.desenho.gravar({ id: 'manha', pos: { '@gatilho:agora': [0, 40.6], ler: [220, 40], avisar: [440, 40], [FIM]: [660, 40] }, notas: [{ id: 'n1', x: 10, y: 200, l: 180, a: 90, texto: 'lembrar: token=abcdef123456' }] });
  assert.match(r.feito, /a definição e a versão ativa não mudam/);
  assert.deepEqual(r.desenho.pos['@gatilho:agora'], [0, 41]); assert.equal(r.desenho.versao_do_desenho, 1); assert.ok(!r.desenho.notas[0].texto.includes('abcdef123456'), 'nota passa pela régua de segredo');
  assert.ok(fs.existsSync(path.join(w.dir, 'desenho', 'manha.json')));
  assert.equal(w.desenho.gravar({ id: 'manha', pos: { ler: [1, 2] } }).desenho.versao_do_desenho, 2); assert.deepEqual(w.desenho.ler('manha').pos, { ler: [1, 2] }, 'gravar substitui o desenho inteiro');
  // arrastar não derruba a versão ativa
  assert.equal(arvore(definicoes), antes, 'nenhum byte das definições mudou'); assert.equal(fs.readFileSync(path.join(w.dir, 'estado.json'), 'utf8'), estado);
  const sit = w.motor.acervo.situacao('manha'), viva = w.motor.acervo.ativa('manha');
  assert.deepEqual([sit.estado, sit.ativa.versao, sit.ativa.sha, Boolean(viva.divergiu)], ['ativo', s.versao, s.sha, false]);
  assert.equal((await w.motor.rodarAgora('manha')).resultado, 'certo', 'o fluxo ativo segue rodando');
  assert.ok(!JSON.stringify(validar(fluxo('z', [ler('ler')])).erros).includes('desenho'));
  assert.ok(!Object.keys(w.motor.detalhe('manha').definicao).some((k) => /pos|desenho|ligac/.test(k)), 'a definição continua sem posição nem ligação');
});

test('desenho: recusa fluxo que não existe, nome de nó inválido, coordenada que não é número e listas grandes demais', async () => {
  const w = mundo(); ativa(w.motor, fluxo('manha', [ler('ler')]));
  assert.equal((await pega(() => w.desenho.gravar({ id: 'nao-existe', pos: {} }))).status, 404); assert.equal((await pega(() => w.desenho.ler('../x'))).status, 400);
  for (const pos of [undefined, [], { '../x': [1, 2] }, { ler: [1] }, { ler: ['1', 2] }, { ler: [1, Infinity] }, { ler: [1e9, 2] }, { 'A B': [1, 2] }, Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`n${i}`, [i, i]]))])
    assert.equal((await pega(() => w.desenho.gravar({ id: 'manha', pos }))).status, 400, JSON.stringify(pos)?.slice(0, 60));
  for (const notas of [{}, [{ id: 'n', x: 1, y: 1, l: 0, a: 10, texto: 'x' }], [{ id: 'n', x: 1, y: 1, l: 10, a: 10, texto: 'x'.repeat(501) }], Array.from({ length: 31 }, (_, i) => ({ id: `n${i}`, x: 1, y: 1, l: 10, a: 10, texto: 'x' }))])
    assert.equal((await pega(() => w.desenho.gravar({ id: 'manha', pos: {}, notas }))).status, 400);
  assert.equal(fs.existsSync(path.join(w.dir, 'desenho')), false, 'recusa não grava nada');
});

test('andamento por passo: enquanto roda, o histórico já diz qual passo terminou e qual está rodando; no fim, uma linha por começo e por término', async () => {
  const porta = adiado(), chegou = adiado();
  const w = mundo({ decisoes: async () => { chegou.solta(); await porta.promessa; return { pendentes: [] }; } });
  ativa(w.motor, fluxo('anda', [ler('quadro'), ler('decisoes', 'decisoes'), avisar('avisar')]));
  const fim = w.motor.rodarAgora('anda');
  await chegou.promessa; // o segundo passo está no meio
  const emCurso = w.motor.historico('anda')[0];
  assert.equal(emCurso.resultado, 'rodando'); assert.equal(emCurso.passos, undefined, 'a linha de fim ainda não existe');
  assert.deepEqual(emCurso.andamento.map((p) => [p.id, p.estado]), [['quadro', 'certo'], ['decisoes', 'rodando']]);
  assert.ok(emCurso.andamento[0].fim >= emCurso.andamento[0].inicio);
  porta.solta(); assert.equal((await fim).resultado, 'certo');
  const feito = w.motor.historico('anda')[0];
  assert.equal(feito.resultado, 'certo'); assert.equal(feito.andamento, undefined, 'com a linha de fim, `passos` é a verdade');
  assert.deepEqual(feito.passos.map((p) => [p.id, p.estado]), [['quadro', 'certo'], ['decisoes', 'certo'], ['avisar', 'certo']]);
  const arq = linhas(path.join(w.dir, 'execucoes', 'anda.jsonl'));
  assert.deepEqual(arq.map((l) => (l.tipo === 'passo' ? `${l.passo.id}:${l.passo.estado}` : l.tipo)), ['inicio', 'quadro:rodando', 'quadro:certo', 'decisoes:rodando', 'decisoes:certo', 'avisar:rodando', 'avisar:certo', 'fim']);
  assert.ok(arq.filter((l) => l.tipo === 'passo').every((l) => l.exec === feito.exec && !('entrada' in l.passo) && !('saida' in l.passo)), 'a linha de andamento leva só estado e horas');
  assert.equal(w.motor.historico('anda').length, 1, 'linhas de andamento não viram execuções a mais');
});

test('execução interrompida (a ponte caiu no meio): o andamento mostra até onde foi', async () => {
  const chegou = adiado(), porta = adiado(), w = mundo({ decisoes: async () => { chegou.solta(); await porta.promessa; return { pendentes: [] }; } });
  ativa(w.motor, fluxo('cai', [ler('quadro'), ler('decisoes', 'decisoes'), avisar('avisar')]));
  const rodando = w.motor.rodarAgora('cai'); await chegou.promessa;
  const depois = w.cria().historico('cai')[0]; // outro processo relê o disco com a execução parada no meio
  assert.equal(depois.resultado, 'interrompida'); assert.deepEqual(depois.andamento.map((p) => [p.id, p.estado]), [['quadro', 'certo'], ['decisoes', 'rodando']]);
  porta.solta(); await rodando; // deixa a execução do teste terminar: nada fica escrevendo depois da limpeza
});

test('execução passada sobre a versão QUE RODOU: nós com estado, ligações percorridas, e a versão antiga mesmo depois de o fluxo mudar', async () => {
  const w = mundo(), hosts = new Set(['127.0.0.1:1']), rot = criarRoteador({ token: 'tk-de-teste', hosts });
  registrar(rot, w.motor, w.desenho);
  const pede = async (metodo, caminho, corpo, cab = {}) => {
    const req = Object.assign((async function* () { if (corpo) yield JSON.stringify(corpo); })(), { method: metodo, url: caminho, headers: { host: '127.0.0.1:1', ...(corpo ? { origin: 'http://127.0.0.1:1', 'content-type': 'application/json', 'x-koema-token': 'tk-de-teste' } : { 'x-koema-token': 'tk-de-teste' }), ...cab }, socket: {} });
    const res = { status: 0, corpo: null, writeHead(s) { this.status = s; }, end(t) { this.corpo = JSON.parse(t); } };
    await rot.atende(req, res); return res;
  };
  const estados = (g) => Object.fromEntries(g.nos.filter((n) => n.classe === 'passo').map((n) => [n.id, n.estado])), andou = (g) => g.ligacoes.filter((l) => l.percorrida).map((l) => `${l.de} -${l.saida}-> ${l.para}`);
  // v1: condição falsa que PULA um passo
  const v1 = ativa(w.motor, fluxo('f', [ler('a'), cond('se', false, { se_falso: 'pular', pular_ate: 'c' }), ler('b'), avisar('c')]));
  const e1 = (await w.motor.rodarAgora('f')).exec;
  // v2: outro desenho de passos, com condição falsa que ENCERRA
  const v2 = ativa(w.motor, fluxo('f', [ler('x'), cond('para', false, { se_falso: 'encerrar' }), avisar('nunca')]));
  const e2 = (await w.motor.rodarAgora('f')).exec;
  const g1 = (await pede('GET', `${P}/execucao/grafo?id=f&exec=${e1}`)).corpo;
  assert.deepEqual([g1.versao, g1.sha, g1.versao_confere, g1.resultado, g1.em_curso], [v1.versao, v1.sha, true, 'certo', false]);
  assert.deepEqual(estados(g1), { a: 'certo', se: 'certo', b: 'pulado', c: 'certo' }, 'os nós são os da versão 1, não os da versão ativa agora');
  assert.deepEqual(andou(g1), ['@gatilho:agora -dispara-> a', 'a -segue-> se', 'se -falso-> c', 'c -segue-> @fim']);
  assert.ok(g1.nos.find((n) => n.id === 'a').ms >= 0); assert.equal(g1.nos.find((n) => n.id === FIM).estado, 'chegou');
  const g2 = (await pede('GET', `${P}/execucao/grafo?id=f&exec=${e2}`)).corpo;
  assert.deepEqual([g2.versao, g2.resultado], [v2.versao, 'encerrada']);
  assert.deepEqual(estados(g2), { x: 'certo', para: 'certo', nunca: 'nao_percorrido' }); assert.deepEqual(andou(g2), ['@gatilho:agora -dispara-> x', 'x -segue-> para', 'para -falso-> @fim']);
  // falha: o nó que falhou fica marcado, o resto não foi percorrido, o Fim não foi alcançado
  ativa(w.motor, fluxo('f', [ler('x'), ler('quebra', 'decisoes'), avisar('nunca')]));
  const m3 = criarMotor({ dir: w.dir, agora: () => (w.rel.t += 5), leituras: { quadro: async () => ({}), decisoes: async () => { throw new Error('fonte fora do ar'); } }, pedir: null });
  const e3 = (await m3.rodarAgora('f')).exec, rot3 = criarRoteador({ token: 'tk-de-teste', hosts }); registrar(rot3, m3, w.desenho);
  const g3 = pintar(derivarGrafo(m3.detalhe('f').definicao), m3.execucao('f', e3));
  assert.deepEqual(estados(g3), { x: 'certo', quebra: 'falhou', nunca: 'nao_percorrido' }); assert.deepEqual(andou(g3), ['@gatilho:agora -dispara-> x', 'x -segue-> quebra']);
  assert.ok(g3.nos.find((n) => n.id === 'quebra').erro); assert.equal(g3.nos.find((n) => n.id === FIM).estado, null);
  // rotas: grafo da última versão e de uma versão antiga, com o desenho junto; escrita do desenho pede token e NÃO pede confirmação
  const atual = (await pede('GET', `${P}/grafo?id=f`)).corpo, antigo = (await pede('GET', `${P}/grafo?id=f&versao=${v1.versao}`)).corpo;
  assert.deepEqual(atual.nos.filter((n) => n.classe === 'passo').map((n) => n.id), ['x', 'quebra', 'nunca']); assert.equal(atual.e_a_ativa, true);
  assert.deepEqual(antigo.nos.filter((n) => n.classe === 'passo').map((n) => n.id), ['a', 'se', 'b', 'c']); assert.equal(antigo.e_a_ativa, false); assert.equal(antigo.sha, v1.sha);
  assert.equal((await pede('POST', `${P}/desenho`, { id: 'f', pos: { x: [10, 20] } }, { 'x-koema-token': 'errado' })).status, 403);
  const gravou = await pede('POST', `${P}/desenho`, { id: 'f', pos: { x: [10, 20] } });
  assert.equal(gravou.status, 200, 'uma ida só, sem 428'); assert.deepEqual((await pede('GET', `${P}/desenho?id=f`)).corpo.pos, { x: [10, 20] });
  assert.deepEqual((await pede('GET', `${P}/grafo?id=f`)).corpo.desenho.pos, { x: [10, 20] }); assert.deepEqual((await pede('GET', `${P}/execucao/grafo?id=f&exec=${e1}`)).corpo.desenho.pos, { x: [10, 20] });
  assert.equal((await pede('GET', `${P}/grafo?id=nao-existe`)).status, 404); assert.equal((await pede('GET', `${P}/execucao/grafo?id=f&exec=e_000000000000`)).status, 404); assert.equal((await pede('GET', `${P}/grafo`)).status, 400);
});
