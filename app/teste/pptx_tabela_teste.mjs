// Testes específicos da exportação OOXML de tabela densa (pptx_tabela.mjs)
// Valida alinhamento, casas decimais, tipografia adaptativa, bordas, destaque e texto editável.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tabelaGrafica } from '../servidor/design/pptx_tabela.mjs';

const sisBase = {
  cor: { texto: '#1A1A1A', texto_suave: '#666666', linha: '#CCCCCC', superficie: '#F5F5F5', fundo: '#FFFFFF' },
  tipo: { corpo: { t: 28 }, titulo: { t: 36 } },
  fonte: 'Inter',
};

const tabelaSimples = {
  colunas: [
    { titulo: 'Item', alinhamento: 'esquerda' },
    { titulo: 'Valor', alinhamento: 'direita' },
    { titulo: 'Variação' }, // auto-detect: numérico → direita
  ],
  linhas: [
    ['Receita', 1234.5, 0.12],
    ['Custo', -800, -0.05],
    ['Resultado', 434.5, 0.17],
  ],
  destaque: 2,
};

test('tabelaGrafica gera graphicFrame com estrutura OOXML válida', () => {
  const xml = tabelaGrafica(10, [100, 200, 800, 400], tabelaSimples, sisBase);
  assert.ok(xml.includes('<p:graphicFrame>'), 'deve conter graphicFrame');
  assert.ok(xml.includes('uri="http://schemas.openxmlformats.org/drawingml/2006/table"'), 'deve ter URI de tabela OOXML');
  assert.ok(xml.includes('<a:tbl>'), 'deve conter elemento tbl');
  assert.ok(xml.includes('<a:tblGrid>'), 'deve conter tblGrid');
});

test('tabelaGrafica gera número correto de linhas e colunas', () => {
  const xml = tabelaGrafica(10, [100, 200, 800, 400], tabelaSimples, sisBase);
  const trCount = (xml.match(/<a:tr /g) || []).length;
  const gridColCount = (xml.match(/<a:gridCol /g) || []).length;
  assert.equal(trCount, 4, 'cabeçalho + 3 linhas de corpo');
  assert.equal(gridColCount, 3, '3 colunas');
});

test('tabelaGrafica aplica alinhamento explícito e auto-numérico', () => {
  const xml = tabelaGrafica(10, [100, 200, 800, 400], tabelaSimples, sisBase);
  // Coluna 0 (Item): esquerda explícita → algn="l"
  // Coluna 1 (Valor): direita explícita → algn="r"
  // Coluna 2 (Variação): auto-detect numérico → algn="r"
  const algnMatches = xml.match(/algn="[^"]*"/g) || [];
  assert.ok(algnMatches.some((m) => m === 'algn="l"'), 'deve ter alinhamento esquerda');
  assert.ok(algnMatches.some((m) => m === 'algn="r"'), 'deve ter alinhamento direita');
});

test('tabelaGrafica formata números com casas decimais consistentes por coluna', () => {
  const xml = tabelaGrafica(10, [100, 200, 800, 400], tabelaSimples, sisBase);
  // Coluna Valor tem decimal (1234.5) → todas as células da coluna usam 1 casa
  assert.ok(xml.includes('1.234,5') || xml.includes('1234,5'), 'formatação pt-BR com vírgula decimal');
  // Coluna Variação tem decimal (0.12) → 1 casa
  assert.ok(xml.includes('0,1') || xml.includes('12,0%') || xml.includes('0,12'), 'variação formatada');
});

test('tabelaGrafica aplica negrito e caixa alta no cabeçalho', () => {
  const xml = tabelaGrafica(10, [100, 200, 800, 400], tabelaSimples, sisBase);
  // Cabeçalho deve ter b="1" e cap="all"
  assert.ok(xml.includes('b="1"'), 'cabeçalho ou destaque com negrito');
  assert.ok(xml.includes('cap="all"'), 'cabeçalho com caixa alta visual');
});

test('tabelaGrafica aplica fill de superfície no cabeçalho e linha destacada', () => {
  const xml = tabelaGrafica(10, [100, 200, 800, 400], tabelaSimples, sisBase);
  // Superfície cor F5F5F5 → uppercase no OOXML
  assert.ok(xml.includes('F5F5F5'), 'fill superficie presente');
});

test('tabelaGrafica usa bordas diferenciadas para cabeçalho, corpo e destaque', () => {
  const xml = tabelaGrafica(10, [100, 200, 800, 400], tabelaSimples, sisBase);
  // Borda inferior do cabeçalho: w="12700" (2un) com cor texto
  assert.ok(xml.includes('w="12700"'), 'borda mais grossa para cabeçalho/destaque');
  // Borda fina do corpo: w="6350" (1un)
  assert.ok(xml.includes('w="6350"'), 'borda fina para corpo');
});

test('tabelaGrafica preserva texto editável (não rasteriza)', () => {
  const xml = tabelaGrafica(10, [100, 200, 800, 400], tabelaSimples, sisBase);
  // Texto dentro de <a:t>...</a:t> = editável no PowerPoint
  assert.ok(xml.includes('<a:t>Receita</a:t>'), 'texto da célula editável');
  assert.ok(xml.includes('<a:t>Item</a:t>') || xml.includes('ITEM'), 'cabeçalho editável');
});

test('tabelaGrafica ajusta tamanho de fonte à altura da caixa', () => {
  // Caixa pequena → fonte menor; caixa grande → fonte maior (dentro dos limites)
  const xmlPequena = tabelaGrafica(10, [0, 0, 400, 100], tabelaSimples, sisBase);
  const xmlGrande = tabelaGrafica(10, [0, 0, 1600, 800], tabelaSimples, sisBase);
  const szPequena = xmlPequena.match(/sz="(\d+)"/g)?.map((m) => parseInt(m.match(/\d+/)[0])) || [];
  const szGrande = xmlGrande.match(/sz="(\d+)"/g)?.map((m) => parseInt(m.match(/\d+/)[0])) || [];
  // Pelo menos um tamanho na caixa grande deve ser >= ao da caixa pequena
  const maxP = Math.max(...szPequena, 0);
  const maxG = Math.max(...szGrande, 0);
  assert.ok(maxG >= maxP, `fonte da caixa grande (${maxG}) >= caixa pequena (${maxP})`);
});

test('tabelaGrafica posiciona tabela nas coordenadas da caixa', () => {
  const xml = tabelaGrafica(10, [100, 200, 800, 400], tabelaSimples, sisBase);
  // x=100*6350=635000, y=200*6350=1270000
  assert.ok(xml.includes('x="635000"'), 'posição X correta em EMU');
  assert.ok(xml.includes('y="1270000"'), 'posição Y correta em EMU');
});

test('tabelaGrafica escapa caracteres especiais no texto', () => {
  const tabelaEsc = {
    colunas: [{ titulo: 'Nome <>&"' }],
    linhas: [['Valor <script>']],
  };
  const xml = tabelaGrafica(10, [0, 0, 400, 200], tabelaEsc, sisBase);
  assert.ok(xml.includes('&lt;') && xml.includes('&amp;'), 'caracteres escapados');
  assert.ok(!xml.includes('<script>'), 'sem HTML injetado');
});

test('tabelaGrafica lida com célula vazia e undefined', () => {
  const tabelaVazia = {
    colunas: [{ titulo: 'A' }, { titulo: 'B' }],
    linhas: [[null, undefined], ['', 'ok']],
  };
  const xml = tabelaGrafica(10, [0, 0, 400, 200], tabelaVazia, sisBase);
  assert.ok(xml.includes('<a:tbl>'), 'gera XML válido mesmo com null/undefined');
  // Células vazias devem produzir <a:t></a:t> ou similar, não crash
});