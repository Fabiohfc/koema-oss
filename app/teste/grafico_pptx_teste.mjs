// Prova da exportação PPTX real de gráficos (servidor/design/grafico_pptx.mjs + integração em pptx.mjs).
// Barra e linha → gráfico nativo editável (chart.xml + planilha embutida); cascata → formas editáveis OOXML.
// node --test teste/grafico_pptx_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { gerarPptx } from '../servidor/design/pptx.mjs';
import { lerZip } from '../servidor/personalizar/zip.mjs';
import { KOEMA } from '../servidor/design/sistemas.mjs';

const SISTEMA = { id: KOEMA.id, fonte: KOEMA.fonte, cor: KOEMA.cor, tipo: KOEMA.tipo };

function abrirPptx(buf) {
  const entradas = lerZip(buf);
  const porNome = new Map(entradas.map((e) => [e.nome, e]));
  const texto = (nome) => porNome.get(nome).ler(5_000_000).toString('utf8');
  return { entradas, porNome, texto };
}

/** Conferência de boa formação XML (pilha de tags), mesma do design_pptx_teste.mjs. */
function xmlBemFormado(xmlOriginal) {
  const xml = xmlOriginal.replace(/<\?[\s\S]*?\?>/g, (m) => ' '.repeat(m.length));
  const pilha = [];
  const re = /<\/?([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>/g;
  let i = 0;
  for (const m of xml.matchAll(re)) {
    if (xml.slice(i, m.index).includes('<')) return `caractere "<" solto antes de ${m[0].slice(0, 30)}`;
    i = m.index + m[0].length;
    const fecha = xml[m.index + 1] === '/', autoFecha = m[3] === '/';
    if (fecha) { if (pilha.pop() !== m[1]) return `fechamento não casa: ${m[0]}`; }
    else if (!autoFecha) pilha.push(m[1]);
  }
  if (xml.slice(i).includes('<')) return 'caractere "<" solto no final';
  return pilha.length ? `tag sem fechar: ${pilha.join(', ')}` : null;
}

function pecaComGrafico(forma, extras = {}) {
  return {
    formato: 1, tipo: 'deck', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: `Deck ${forma}`,
    paginas: [{ id: 'p1', titulo: 'Gráfico', elementos: [
      { id: 'gr', tipo: 'grafico', forma, caixa: [120, 120, 1680, 800], titulo: 'Título do gráfico',
        dados: { categorias: ['Jan', 'Fev', 'Mar'], series: [{ nome: 'Série A', valores: [10, -3, 7] }] }, ...extras },
    ] }],
  };
}

// ───────── Barra: gráfico nativo editável ─────────

test('barra: gera chart.xml nativo com c:barChart e séries editáveis', () => {
  const buf = gerarPptx(pecaComGrafico('barra'), SISTEMA, {});
  const { entradas, porNome, texto } = abrirPptx(buf);
  const charts = entradas.filter((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome));
  assert.equal(charts.length, 1, 'deve existir exatamente 1 chart.xml');
  const chartXml = texto(charts[0].nome);
  assert.match(chartXml, /<c:barChart>/, 'chart.xml deve conter c:barChart');
  assert.match(chartXml, /<c:barDir val="col"/, 'direção col (barras verticais)');
  assert.match(chartXml, /<c:ser>/, 'deve ter pelo menos uma série');
  assert.match(chartXml, /Série A/, 'nome da série presente no chart');
  assert.match(chartXml, /TÍTULO DO GRÁFICO/, 'título em caixa alta no chart');
  // Dados na planilha embutida
  const embeddings = entradas.filter((e) => /^ppt\/embeddings\/.*\.xlsx$/.test(e.nome));
  assert.equal(embeddings.length, 1, 'deve existir 1 planilha embutida');
  const folhas = lerZip(embeddings[0].ler(5_000_000));
  const sheetXml = folhas.find(e => e.nome === 'xl/worksheets/sheet1.xml').ler(5_000_000).toString();
  assert.match(chartXml, /<c:numCache>/);
  assert.match(sheetXml, /Jan/, 'categoria Jan na planilha');
  assert.match(sheetXml, /Fev/, 'categoria Fev na planilha');
  assert.match(sheetXml, /<v>10<\/v>/, 'valor 10 na planilha');
  assert.match(sheetXml, /<v>-3<\/v>/, 'valor negativo -3 na planilha');
});

test('barra: slide tem graphicFrame apontando para o chart via rels', () => {
  const buf = gerarPptx(pecaComGrafico('barra'), SISTEMA, {});
  const { texto } = abrirPptx(buf);
  const slide = texto('ppt/slides/slide1.xml');
  assert.match(slide, /<p:graphicFrame>/, 'slide deve ter graphicFrame');
  assert.match(slide, /r:id="rIdChart\d+"/, 'graphicFrame referencia chart via rId');
  const rels = texto('ppt/slides/_rels/slide1.xml.rels');
  assert.match(rels, /relationships\/chart/, 'rels da slide deve ter relação chart');
});

test('barra: Content_Types inclui chart e embedding', () => {
  const buf = gerarPptx(pecaComGrafico('barra'), SISTEMA, {});
  const { texto } = abrirPptx(buf);
  const ct = texto('[Content_Types].xml');
  assert.match(ct, /drawingml\.chart\+xml/, 'Content_Types deve declarar chart');
  assert.match(ct, /spreadsheetml\.sheet"/, 'Content_Types deve declarar embedding');
});

// ───────── Linha: gráfico nativo editável ─────────

test('linha: gera chart.xml nativo com c:lineChart e marcadores', () => {
  const buf = gerarPptx(pecaComGrafico('linha'), SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  const charts = entradas.filter((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome));
  assert.equal(charts.length, 1);
  const chartXml = texto(charts[0].nome);
  assert.match(chartXml, /<c:lineChart>/, 'chart.xml deve conter c:lineChart');
  assert.match(chartXml, /<c:marker/, 'linha deve ter marcadores');
  assert.match(chartXml, /<c:symbol val="circle"/, 'marcador círculo');
  assert.match(chartXml, /Série A/, 'nome da série presente');
});

test('linha: múltiplas séries com cores distintas do sistema', () => {
  const peca = {
    formato: 1, tipo: 'deck', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: 'Multi',
    paginas: [{ id: 'p1', elementos: [{ id: 'gr', tipo: 'grafico', forma: 'linha', caixa: [120, 120, 1680, 800],
      dados: { categorias: ['A', 'B'], series: [
        { nome: 'S1', valores: [1, 2] }, { nome: 'S2', valores: [3, 4] }, { nome: 'S3', valores: [5, 6] },
      ] } }] }],
  };
  const buf = gerarPptx(peca, SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  const chartXml = texto(entradas.find((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome)).nome);
  const seriesMatches = chartXml.match(/<c:ser>/g);
  assert.equal(seriesMatches.length, 3, 'deve ter 3 séries');
  assert.match(chartXml, /S1/, 'S1 presente'); assert.match(chartXml, /S2/, 'S2 presente'); assert.match(chartXml, /S3/, 'S3 presente');
  // Cores das séries vêm do sistema (serie1, serie2, serie3)
  const cor1 = (SISTEMA.cor.serie1 || '').replace('#', '').toUpperCase();
  const cor2 = (SISTEMA.cor.serie2 || '').replace('#', '').toUpperCase();
  assert.match(chartXml, new RegExp(cor1, 'i'), 'cor da serie1 no chart');
  assert.match(chartXml, new RegExp(cor2, 'i'), 'cor da serie2 no chart');
});

// ───────── Cascata: formas editáveis OOXML ─────────

test('cascata: gera formas editáveis (retângulos + rótulos + linhas tracejadas), sem chart.xml', () => {
  const peca = pecaComGrafico('cascata', { total: 'Total' });
  const buf = gerarPptx(peca, SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  // Sem chart.xml para cascata
  const charts = entradas.filter((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome));
  assert.equal(charts.length, 0, 'cascata NÃO deve gerar chart.xml');
  const slide = texto('ppt/slides/slide1.xml');
  // Retângulos das barras (roundRect)
  assert.match(slide, /prst="roundRect"/, 'barras da cascata são retângulos arredondados');
  // Rótulos de valor
  assert.match(slide, /<a:t>10<\/a:t>/, 'rótulo do primeiro valor');
  assert.match(slide, /−3/, 'rótulo do valor negativo com sinal −');
  assert.match(slide, /\+7/, 'rótulo do valor positivo com sinal +');
  assert.match(slide, /<a:t>Total<\/a:t>/, 'rótulo da barra de total');
  // Título
  assert.match(slide, /TÍTULO DO GRÁFICO/, 'título em caixa alta');
  // Categorias
  assert.match(slide, /<a:t>Jan<\/a:t>/, 'categoria Jan');
  assert.match(slide, /<a:t>Fev<\/a:t>/, 'categoria Fev');
  // Linhas tracejadas conectoras
  assert.match(slide, /prstDash val="dash"/, 'linhas tracejadas entre barras');
});

test('cascata: cores seguem o sistema (acento_forte para base/total, positivo/negativo para variações)', () => {
  const peca = pecaComGrafico('cascata', { total: 'Resultado' });
  const buf = gerarPptx(peca, SISTEMA, {});
  const { texto } = abrirPptx(buf);
  const slide = texto('ppt/slides/slide1.xml');
  const corPos = (SISTEMA.cor.positivo || '').replace('#', '').toUpperCase();
  const corNeg = (SISTEMA.cor.negativo || '').replace('#', '').toUpperCase();
  const corForte = (SISTEMA.cor.acento_forte || '').replace('#', '').toUpperCase();
  assert.match(slide, new RegExp(corForte, 'i'), 'cor acento_forte para barra inicial');
  assert.match(slide, new RegExp(corNeg, 'i'), 'cor negativo para variação negativa');
  assert.match(slide, new RegExp(corPos, 'i'), 'cor positivo para variação positiva');
});

// ───────── Integração: XML bem formado e relações válidas ─────────

test('todos os tipos de gráfico geram XML bem formado no pacote inteiro', () => {
  for (const forma of ['barra', 'linha', 'cascata']) {
    const peca = pecaComGrafico(forma, forma === 'cascata' ? { total: 'Total' } : {});
    const buf = gerarPptx(peca, SISTEMA, {});
    const { entradas } = abrirPptx(buf);
    for (const e of entradas) {
      if (!/\.xml$/.test(e.nome) && !/\.rels$/.test(e.nome)) continue;
      const problema = xmlBemFormado(e.ler(5_000_000).toString('utf8'));
      assert.equal(problema, null, `${forma} → ${e.nome}: ${problema}`);
    }
  }
});

test('relações de chart apontam para arquivos que existem no pacote', () => {
  const buf = gerarPptx(pecaComGrafico('barra'), SISTEMA, {});
  const { entradas } = abrirPptx(buf);
  const nomes = new Set(entradas.map((e) => e.nome));
  for (const e of entradas) {
    if (!e.nome.endsWith('.rels')) continue;
    const baseDir = e.nome.replace(/_rels\/[^/]*$/, '');
    const corpo = e.ler(1_000_000).toString('utf8');
    for (const m of corpo.matchAll(/Target="([^"]+)"/g)) {
      const alvo = new URL(m[1], `file:///${baseDir}`).pathname.replace(/^\//, '');
      assert.ok(nomes.has(alvo), `${e.nome} → "${m[1]}" (resolvido "${alvo}") não existe`);
    }
  }
});

test('gráfico dentro de grupo exporta corretamente', () => {
  const peca = {
    formato: 1, tipo: 'deck', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: 'Grupo',
    paginas: [{ id: 'p1', elementos: [{ id: 'gp', tipo: 'grupo', caixa: [100, 100, 800, 600], elementos: [
      { id: 'gr', tipo: 'grafico', forma: 'barra', caixa: [0, 0, 800, 600],
        dados: { categorias: ['X'], series: [{ nome: 'S', valores: [5] }] } },
    ] }] }],
  };
  const buf = gerarPptx(peca, SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  const charts = entradas.filter((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome));
  assert.equal(charts.length, 1, 'gráfico dentro de grupo deve gerar chart');
  assert.match(texto('ppt/slides/slide1.xml'), /<p:graphicFrame>/, 'graphicFrame presente na slide');
});

// ───────── Limites do eixo Y (c:scaling orientation → max → min) ─────────

import { escalaGrafico } from '../servidor/design/escala_grafico.mjs';

function limitesEixoY(chartXml) {
  const mMax = chartXml.match(/<c:valAx>[\s\S]*?<c:max val="([^"]+)"/);
  const mMin = chartXml.match(/<c:valAx>[\s\S]*?<c:min val="([^"]+)"/);
  return { max: mMax ? Number(mMax[1]) : null, min: mMin ? Number(mMin[1]) : null };
}

function pecaGrafico(forma, valores) {
  return {
    formato: 1, tipo: 'deck', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: `Escala ${forma}`,
    paginas: [{ id: 'p1', elementos: [{ id: 'gr', tipo: 'grafico', forma, caixa: [120, 120, 1680, 800],
      dados: { categorias: valores.map((_, i) => `C${i}`), series: [{ nome: 'S', valores }] } }] }],
  };
}

test('barra positiva: eixo Y inclui zero e margem superior para rótulo', () => {
  const valores = [100, 120];
  const esperado = escalaGrafico('barra', [{ valores }]);
  const buf = gerarPptx(pecaGrafico('barra', valores), SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  const chartXml = texto(entradas.find((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome)).nome);
  const { max, min } = limitesEixoY(chartXml);
  assert.equal(min, esperado.lo, 'min deve bater com escalaBarra');
  assert.equal(max, esperado.hi, 'max deve bater com escalaBarra');
  assert.ok(min <= 0, 'barra positiva deve incluir zero');
  assert.ok(max >= 120, 'max deve cobrir maior valor');
});

test('barra negativa: eixo Y inclui zero e margem inferior', () => {
  const valores = [-80, -40];
  const esperado = escalaGrafico('barra', [{ valores }]);
  const buf = gerarPptx(pecaGrafico('barra', valores), SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  const chartXml = texto(entradas.find((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome)).nome);
  const { max, min } = limitesEixoY(chartXml);
  assert.equal(min, esperado.lo);
  assert.equal(max, esperado.hi);
  assert.ok(max >= 0, 'barra negativa deve incluir zero');
  assert.ok(min <= -80, 'min deve cobrir menor valor');
});

test('barra mista: eixo Y cobre negativos e positivos com margem', () => {
  const valores = [-30, 50, 10];
  const esperado = escalaGrafico('barra', [{ valores }]);
  const buf = gerarPptx(pecaGrafico('barra', valores), SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  const chartXml = texto(entradas.find((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome)).nome);
  const { max, min } = limitesEixoY(chartXml);
  assert.equal(min, esperado.lo);
  assert.equal(max, esperado.hi);
  assert.ok(min < 0 && max > 0, 'mista deve abranger ambos os lados de zero');
});

test('barra todos zero: eixo Y tem faixa mínima simétrica em torno de zero', () => {
  const valores = [0, 0, 0];
  const esperado = escalaGrafico('barra', [{ valores }]);
  const buf = gerarPptx(pecaGrafico('barra', valores), SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  const chartXml = texto(entradas.find((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome)).nome);
  const { max, min } = limitesEixoY(chartXml);
  assert.equal(min, esperado.lo);
  assert.equal(max, esperado.hi);
  assert.ok(min < 0 && max > 0, 'todos zero deve ter faixa simétrica');
});

test('linha: eixo Y preserva limites proporcionais do HTML', () => {
  const valores = [90, 100, 110, 120];
  const esperado = escalaGrafico('linha', [{ valores }]);
  const buf = gerarPptx(pecaGrafico('linha', valores), SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  const chartXml = texto(entradas.find((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome)).nome);
  const { max, min } = limitesEixoY(chartXml);
  assert.equal(min, esperado.lo, 'min da linha deve bater com escalaLinha');
  assert.equal(max, esperado.hi, 'max da linha deve bater com escalaLinha');
  assert.ok(min <= 90, 'linha deve cobrir menor valor');
  assert.ok(max >= 120, 'linha deve cobrir maior valor');
});

test('c:scaling respeita ordem normativa orientation → max → min', () => {
  const buf = gerarPptx(pecaGrafico('barra', [10, 20]), SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  const chartXml = texto(entradas.find((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.nome)).nome);
  const scalingMatch = chartXml.match(/<c:valAx>[\s\S]*?<c:scaling>([\s\S]*?)<\/c:scaling>/);
  assert.ok(scalingMatch, 'valAx deve ter c:scaling');
  const inner = scalingMatch[1];
  const idxOri = inner.indexOf('<c:orientation');
  const idxMax = inner.indexOf('<c:max');
  const idxMin = inner.indexOf('<c:min');
  assert.ok(idxOri >= 0 && idxMax > idxOri && idxMin > idxMax, 'ordem deve ser orientation → max → min');
});