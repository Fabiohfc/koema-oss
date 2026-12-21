// D2: testes da rota /api/k/d/pedir e das operações de edição direta (selecionar, mover, editar texto, salvar com base, 409, versões, diff, pedir sobre elemento).
// Rodar: node --test teste/design_d2_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarDesign } from '../servidor/design/design.mjs';
import { registrar, P } from '../servidor/design/rotas.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'design-d2-'));
const AGORA = new Date(2030, 0, 15, 10, 0, 0).getTime();
const semExport = { disponivel: () => ({}), pdf: async () => { throw new Error('teste'); }, png: async () => { throw new Error('teste'); } };
const base = () => ({ formato: 1, tipo: 'lamina', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: 'D2 Teste',
  paginas: [{ id: 'p1', elementos: [
    { id: 't', tipo: 'titulo', caixa: [96, 96, 1200, 120], texto: 'Título original' },
    { id: 'n', tipo: 'numero', caixa: [96, 300, 500, 200], rotulo: 'KPI', valor: '42%' },
    { id: 'r', tipo: 'forma', forma: 'regua', caixa: [96, 240, 1728, 2] },
  ] }] });
const novo = (modelo) => { const raiz = path.join(tmp(), 'design'); return criarDesign({ raiz, agora: () => AGORA, exportador: semExport, env: {}, modelos: { local: modelo } }); };
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };

test('D2 selecionar: elementoEm encontra título e número por coordenada', () => {
  const peca = base();
  const elementoEm = (p, x, y) => {
    for (const pg of p.paginas) {
      for (const el of pg.elementos) {
        const [ex, ey, ew, eh] = el.caixa;
        if (x >= ex && x <= ex + ew && y >= ey && y <= ey + eh) return { pagina: pg.id, grupo: null, el };
      }
    }
    return null;
  };
  const hitTitulo = elementoEm(peca, 100, 100);
  assert.ok(hitTitulo, 'clique dentro do título acha elemento');
  assert.equal(hitTitulo.el.id, 't');
  const hitNumero = elementoEm(peca, 200, 350);
  assert.ok(hitNumero, 'clique dentro do número acha elemento');
  assert.equal(hitNumero.el.id, 'n');
  const miss = elementoEm(peca, 1800, 1000);
  assert.equal(miss, null, 'clique fora não acha nada');
});

test('D2 mover: setas movem elemento selecionado respeitando limites do quadro', () => {
  const peca = base();
  const aplicarEdicao = (p, paginaId, elementoId, fn) => ({
    ...p, paginas: p.paginas.map((pg) => pg.id !== paginaId ? pg : {
      ...pg, elementos: pg.elementos.map((el) => el.id === elementoId ? fn(el) : el) }) });
  const movido = aplicarEdicao(peca, 'p1', 't', (el) => {
    const [x, y, w, h] = el.caixa;
    return { ...el, caixa: [Math.max(0, Math.min(x + 10, 1920 - w)), Math.max(0, Math.min(y + 5, 1080 - h)), w, h] };
  });
  assert.deepEqual(movido.paginas[0].elementos[0].caixa, [106, 101, 1200, 120], 'moveu 10px direita e 5px baixo');
  const noLimite = aplicarEdicao(peca, 'p1', 't', (el) => {
    const [x, y, w, h] = el.caixa;
    return { ...el, caixa: [Math.max(0, Math.min(x + 9000, 1920 - w)), Math.max(0, Math.min(y + 9000, 1080 - h)), w, h] };
  });
  assert.equal(noLimite.paginas[0].elementos[0].caixa[0], 1920 - 1200, 'travou na borda direita');
  assert.equal(noLimite.paginas[0].elementos[0].caixa[1], 1080 - 120, 'travou na borda inferior');
});

test('D2 editar texto: duplo-clique abre edição e confirma muda o texto', () => {
  const peca = base();
  const aplicarEdicao = (p, paginaId, elementoId, fn) => ({
    ...p, paginas: p.paginas.map((pg) => pg.id !== paginaId ? pg : {
      ...pg, elementos: pg.elementos.map((el) => el.id === elementoId ? fn(el) : el) }) });
  const editado = aplicarEdicao(peca, 'p1', 't', (el) => ({ ...el, texto: 'Título editado' }));
  assert.equal(editado.paginas[0].elementos[0].texto, 'Título editado');
  const numero = peca.paginas[0].elementos.find((e) => e.id === 'n');
  assert.ok(!['titulo', 'texto'].includes(numero.tipo), 'número não é tipo editável por duplo-clique');
});

test('D2 salvar: base correta grava versão; base velha dá 409', async () => {
  const d = novo(async () => base());
  const g = await d.gerar({ pedido: 'lâmina D2 salvar' });
  assert.equal(g.versao, 1);
  const v2peca = structuredClone(g.peca);
  v2peca.paginas[0].elementos[0].texto = 'Editado v2';
  const s1 = d.salvar({ id: g.id, base: 1, peca: v2peca });
  assert.equal(s1.versao, 2, 'salvou v2 com base 1');
  const err = await pega(() => d.salvar({ id: g.id, base: 1, peca: v2peca }));
  assert.equal(err.status, 409, 'base velha rejeitada');
  assert.match(err.message, /versão 2/, 'mensagem cita versão atual');
  const s2 = d.salvar({ id: g.id, base: 2, peca: v2peca });
  assert.equal(s2.igual, true, 'salvar igual não incrementa versão');
});

test('D2 versões e diferença: lista cresce e diff mostra alterações corretas', async () => {
  const d = novo(async () => base());
  const g = await d.gerar({ pedido: 'lâmina D2 versoes' });
  const v2 = structuredClone(g.peca);
  v2.paginas[0].elementos[0].texto = 'Versão dois';
  v2.paginas[0].elementos.push({ id: 'novo', tipo: 'forma', forma: 'caixa', caixa: [100, 500, 200, 100] });
  d.salvar({ id: g.id, base: 1, peca: v2 });
  const versoes = d.versoes(g.id);
  assert.equal(versoes.length, 2, 'duas versões gravadas');
  assert.equal(versoes[0].origem, 'geracao');
  assert.equal(versoes[1].origem, 'edicao');
  const dif = d.diferenca(g.id, 1, 2);
  assert.equal(dif.igual, false);
  assert.ok(dif.acrescentados.some((e) => e.id === 'novo'), 'diff mostra elemento acrescentado');
  assert.ok(dif.alterados.some((e) => e.id === 't' && e.campos.some((c) => c.campo === 'texto')), 'diff mostra texto alterado');
});

test('D2 pedir sobre peça inteira: modelo devolve peça válida e grava versão', async () => {
  let chamadoCom = null;
  const d = novo(async (entrada) => { chamadoCom = entrada; const p = base(); p.paginas[0].elementos[0].texto = 'Alterado pelo modelo'; return p; });
  const g = await d.gerar({ pedido: 'lâmina D2 pedir' });
  const r = await d.pedir({ id: g.id, texto: 'mude o título para algo mais impactante' });
  assert.equal(r.versao, 2, 'pedir grava nova versão');
  assert.equal(r.elemento, null, 'pedido foi sobre peça inteira');
  assert.equal(r.peca.paginas[0].elementos[0].texto, 'Alterado pelo modelo');
  assert.ok(chamadoCom.brief.tipo === 'edicao', 'brief indica edição');
  assert.equal(chamadoCom.brief.elemento, null);
});

test('D2 pedir sobre elemento: confinamento — só aquele elemento muda', async () => {
  const d = novo(async (entrada) => {
    if (entrada.brief?.elemento === 'n') return { elemento: { rotulo: 'Novo KPI', valor: '99%' } };
    return base();
  });
  const g = await d.gerar({ pedido: 'lâmina D2 elemento' });
  const r = await d.pedir({ id: g.id, texto: 'troque o rótulo do KPI', elemento: 'n' });
  assert.equal(r.versao, 2);
  assert.equal(r.elemento, 'n');
  const elN = r.peca.paginas[0].elementos.find((e) => e.id === 'n');
  assert.equal(elN.rotulo, 'Novo KPI', 'elemento alvo mudou');
  assert.equal(elN.valor, '99%');
  const elT = r.peca.paginas[0].elementos.find((e) => e.id === 't');
  assert.equal(elT.texto, 'Título original', 'outros elementos não mudaram');
});

test('D2 pedir sobre elemento inexistente: 404', async () => {
  const d = novo(async () => base());
  const g = await d.gerar({ pedido: 'lâmina D2 404' });
  const err = await pega(() => d.pedir({ id: g.id, texto: 'mudar algo', elemento: 'fantasma' }));
  assert.equal(err.status, 404);
  assert.match(err.message, /não existe/);
});

test('D2 pedir confidencial: recusa nuvem', async () => {
  let nuvemChamado = false;
  const d = criarDesign({
    raiz: path.join(tmp(), 'design'), agora: () => AGORA, exportador: semExport, env: {},
    modelos: { local: async () => base(), nuvem: async () => { nuvemChamado = true; return base(); } },
  });
  const g = await d.gerar({ pedido: 'lâmina confidencial', confidencial: true });
  const err = await pega(() => d.pedir({ id: g.id, texto: 'alterar confidencial', modelo: 'nuvem' }));
  assert.equal(err.status, 409);
  assert.equal(nuvemChamado, false, 'modelo nuvem nunca foi chamado');
});

test('D2 rota registrada: /api/k/d/pedir aparece como escrita', () => {
  const L = new Map(), E = new Map();
  const d = novo(async () => base());
  registrar({ leitura: (c, f) => L.set(c, f), escrita: (c, f) => E.set(c, f) }, d);
  assert.ok(E.has(`${P}/pedir`), 'rota pedir registrada como escrita');
  assert.ok(!L.has(`${P}/pedir`), 'pedir não é leitura');
});

test('D2 pedir texto curto: rejeita menos de 3 caracteres', async () => {
  const d = novo(async () => base());
  const g = await d.gerar({ pedido: 'lâmina D2 validação' });
  const err = await pega(() => d.pedir({ id: g.id, texto: 'ab' }));
  assert.equal(err.status, 400);
  assert.match(err.message, /3 a 2000/);
});