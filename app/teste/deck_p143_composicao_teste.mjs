import { lerZip } from '../servidor/personalizar/zip.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarDesign, RecusaDesign } from '../servidor/design/design.mjs';
import { KOEMA } from '../servidor/design/sistemas.mjs';
import { fmtBase } from '../servidor/design/numeros.mjs';

// Usa o sistema real KOEMA (sem cópia de paleta) e sistemas reais via criarSistemas.
// O fake do modelo devolve a peça sintética diretamente; não testamos helpers.

const sistemasReais = {
  listar: () => [{ id: KOEMA.id, nome: KOEMA.nome, disponivel: true, origem: KOEMA.origem }],
  pegar: (id) => (id === KOEMA.id ? { ...KOEMA, disponivel: true } : null),
};

const basePeca = (paginas) => ({
  formato: 1, tipo: 'deck', nome: 'Teste Composição P143', quadro: { largura: 1920, altura: 1080 },
  sistema: KOEMA.id, paginas,
});

const titulo = (id, texto = 'Receita cresce 12% no trimestre') => ({
  id, tipo: 'titulo', texto, estilo: 'titulo', caixa: [80, 60, 1760, 72],
});

const textoCurto = (id) => ({
  id, tipo: 'texto', texto: 'A operação atingiu margem recorde com eficiência logística.',
  estilo: 'corpo', caixa: [80, 160, 1760, 120],
});

const numeroKpi = (id, x, valor = 1250, rotulo = 'Receita') => ({
  id, tipo: 'numero', valor, rotulo, caixa: [x, 300, 400, 200],
});

const tabelaDre = (id, linhas = 25) => ({
  id, tipo: 'tabela', caixa: [80, 200, 1760, 700],
  colunas: [{ titulo: 'Conta' }, { titulo: 'Valor', alinhamento: 'direita' }],
  linhas: Array.from({ length: linhas }, (_, i) => [`Conta ${i + 1}`, 1000 + i * 100]),
});

const graficoBarra = (id, x = 900) => ({
  id, tipo: 'grafico', forma: 'barra', caixa: [x, 200, 500, 380],
  titulo: 'Evolução', dados: { categorias: ['Q1', 'Q2', 'Q3'], series: [{ nome: 'Atual', valores: [100, 120, 135] }] },
});

const listaLonga = (id) => ({
  id, tipo: 'texto', estilo: 'corpo', caixa: [80, 800, 1760, 200],
  texto: '- Item um\n- Item dois\n- Item três\n- Item quatro\n- Item cinco\n- Item seis',
});

async function gerarComPeca(peca) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-p143-comp-'));
  let htmlGerado = null;
  const design = await criarDesign({
    raiz,
    criaSubpasta: true,
    sistemas: sistemasReais,
    modelos: { local: async () => JSON.stringify(peca) },
    detectar: () => ({ sim: false }),
    voltas: 1,
    exportador: { pdf: async () => ({}) },
  });
  try {
    const r = await design.gerar({ pedido: 'deck teste p143', brief: { tipo: 'deck', sistema: KOEMA.id }, modelo: 'local' });
    // Captura HTML para asserts de precisão
    try {
      const h = design.html(r.id);
      htmlGerado = h?.html || null;
    } catch {}
    return { ok: true, erros: [], id: r.id, design, html: htmlGerado, raiz };
  } catch (e) {
    if (e instanceof RecusaDesign) return { ok: false, erros: e.extra?.erros || [], mensagem: e.message, raiz };
    throw e;
  }
}

// --- Tabela: 5 e 30 linhas aprovam; 31 reprova por tabela_invalida (limite real = 30) ---
test('composição: tabela com 5 linhas passa', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p143-tab5-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const peca = basePeca([{ id: 'p1', elementos: [titulo('t1'), tabelaDre('tb1', 5)] }]);
  const r = await gerarComPeca(peca);
  t.after(() => { try { fs.rmSync(r.raiz, { recursive: true, force: true }); } catch {} });
  assert.ok(r.ok, `esperado ok, got erros: ${JSON.stringify(r.erros)}`);
});

test('composição: tabela com 30 linhas passa (limite real)', async (t) => {
  const peca = basePeca([{ id: 'p1', elementos: [titulo('t1'), tabelaDre('tb1', 30)] }]);
  const r = await gerarComPeca(peca);
  t.after(() => { try { fs.rmSync(r.raiz, { recursive: true, force: true }); } catch {} });
  assert.ok(r.ok, `30 linhas deve passar, got erros: ${JSON.stringify(r.erros)}`);
});

test('composição: tabela com 31 linhas falha com tabela_invalida', async (t) => {
  const peca = basePeca([{ id: 'p1', elementos: [titulo('t1'), tabelaDre('tb1', 31)] }]);
  const r = await gerarComPeca(peca);
  t.after(() => { try { fs.rmSync(r.raiz, { recursive: true, force: true }); } catch {} });
  assert.ok(!r.ok, '31 linhas deve falhar');
  assert.ok(r.erros.some((e) => e.codigo === 'tabela_invalida'), `esperado tabela_invalida, got: ${JSON.stringify(r.erros.map((e) => e.codigo))}`);
});

// --- Listas narrativas >4 itens rejeitadas (slide_denso) ---
test('composição: lista narrativa com 6 itens falha com slide_denso', async (t) => {
  const peca = basePeca([{ id: 'p1', elementos: [titulo('t1'), textoCurto('tx1'), listaLonga('tx2')] }]);
  const r = await gerarComPeca(peca);
  t.after(() => { try { fs.rmSync(r.raiz, { recursive: true, force: true }); } catch {} });
  assert.ok(!r.ok, 'lista >4 deve falhar');
  assert.ok(r.erros.some((e) => e.codigo === 'slide_denso'), `esperado slide_denso, got: ${JSON.stringify(r.erros.map((e) => e.codigo))}`);
});

// --- Precisão numérica pt-BR: 12345 → "12.345", dois zeros consistentes, negativo tipográfico ---
test('composição: precisão HTML usa pt-BR (12.345, 12,345 e −6)', async (t) => {
  const peca = basePeca([{
    id: 'p1',
    elementos: [
      titulo('t1'),
      numeroKpi('n1', 80, 12345, 'Inteiro'),
      numeroKpi('n2', 520, 12.345, 'Precisão'),
      numeroKpi('n3', 960, -6, 'Negativo'),
    ],
  }]);
  const r = await gerarComPeca(peca);
  t.after(() => { try { fs.rmSync(r.raiz, { recursive: true, force: true }); } catch {} });
  assert.ok(r.ok, `peca de precisão deve passar, got: ${JSON.stringify(r.erros)}`);
  assert.ok(r.html, 'HTML deve estar disponível para verificação');

  // fmtBase é a fonte da verdade; confirmamos que o HTML contém as strings formatadas
  const esperadoInteiro = fmtBase(12345, 0); // "12.345"
  const esperadoDoisZeros = '12,345'; // "12,345"
  const esperadoNegativo = fmtBase(-6, 0);   // "−6" (menos tipográfico)
  assert.ok(r.html.includes(esperadoInteiro), `HTML deve conter "${esperadoInteiro}"`);
  assert.ok(r.html.includes(esperadoDoisZeros), `HTML deve conter "${esperadoDoisZeros}"`);
  assert.ok(r.html.includes(esperadoNegativo), `HTML deve conter "${esperadoNegativo}"`);
});

test('composição: precisão PPTX usa pt-BR (12.345, 12,345 e −6)', async (t) => {
  const peca = basePeca([{
    id: 'p1',
    elementos: [
      titulo('t1'),
      numeroKpi('n1', 80, 12345, 'Inteiro'),
      numeroKpi('n2', 520, 12.345, 'Precisão'),
      numeroKpi('n3', 960, -6, 'Negativo'),
    ],
  }]);
  const r = await gerarComPeca(peca);
  t.after(() => { try { fs.rmSync(r.raiz, { recursive: true, force: true }); } catch {} });
  assert.ok(r.ok, `peca de precisão deve passar, got: ${JSON.stringify(r.erros)}`);

  const exp = await r.design.exportar({ id: r.id, formato: 'pptx' });
  assert.ok(exp?.arquivo, 'exportação pptx deve devolver arquivo');
  const xml = lerZip(fs.readFileSync(exp.arquivo)).find(e => e.nome === 'ppt/slides/slide1.xml').ler(2e6).toString();
  const esperadoInteiro = fmtBase(12345, 0);
  const esperadoDoisZeros = '12,345';
  const esperadoNegativo = fmtBase(-6, 0);
  assert.ok(xml.includes(esperadoInteiro), `PPTX deve conter "${esperadoInteiro}"`);
  assert.ok(xml.includes(esperadoDoisZeros), `PPTX deve conter "${esperadoDoisZeros}"`);
  assert.ok(xml.includes(esperadoNegativo), `PPTX deve conter "${esperadoNegativo}"`);
});

// --- Painel de três gráficos (sem limites inventados de KPI) ---
test('composição: painel com três gráficos passa sem erro estrutural', async (t) => {
  const peca = basePeca([{
    id: 'p1',
    elementos: [
      titulo('t1'),
      graficoBarra('g1', 80),
      graficoBarra('g2', 640),
      graficoBarra('g3', 1200),
    ],
  }]);
  const r = await gerarComPeca(peca);
  t.after(() => { try { fs.rmSync(r.raiz, { recursive: true, force: true }); } catch {} });
  assert.ok(r.ok, `painel de 3 gráficos deve passar, got: ${JSON.stringify(r.erros)}`);
});

// --- Gráfico dentro de grupo ---
test('composição: gráfico dentro de grupo passa e renderiza', async (t) => {
  const peca = basePeca([{
    id: 'p1',
    elementos: [
      titulo('t1'),
      {
        id: 'grp1',
        tipo: 'grupo',
        caixa: [80, 200, 1760, 600],
        elementos: [
          graficoBarra('g-dentro-grupo', 80),
        ],
      },
    ],
  }]);
  const r = await gerarComPeca(peca);
  t.after(() => { try { fs.rmSync(r.raiz, { recursive: true, force: true }); } catch {} });
  assert.ok(r.ok, `gráfico em grupo deve passar, got: ${JSON.stringify(r.erros)}`);
  assert.ok(r.html && r.html.includes('<svg'), 'HTML deve conter SVG do gráfico dentro do grupo');
});