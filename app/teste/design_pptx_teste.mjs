// Onda 26e · prova do gerador de .pptx (servidor/design/pptx.mjs): roda sem Chrome, sem rede, só com o zip gerado em memória.
// node --test teste/design_pptx_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { gerarPptx, criarZip } from '../servidor/design/pptx.mjs';
import { lerZip } from '../servidor/personalizar/zip.mjs';
import { KOEMA } from '../servidor/design/sistemas.mjs';

const SISTEMA = { id: KOEMA.id, fonte: KOEMA.fonte, cor: KOEMA.cor, tipo: KOEMA.tipo };

const pngFalso = (w, h) => { const b = Buffer.alloc(24); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0); b.write('IHDR', 12, 'ascii'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const jpegFalso = (w, h) => { const b = Buffer.alloc(11); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xc0; b.writeUInt16BE(9, 4); b[6] = 8; b.writeUInt16BE(h, 7); b.writeUInt16BE(w, 9); return b; };

/** Conferência de boa formação bem simples (pilha de tags), suficiente para pegar tag sem fechar ou "/>" solto — sem depender de parser XML novo. */
function xmlBemFormado(xmlOriginal) {
  const xml = xmlOriginal.replace(/<\?[\s\S]*?\?>/g, (m) => ' '.repeat(m.length)); // tira a declaração <?xml ... ?>, sem mexer nas posições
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

function pecaExemplo({ comImagem = false, comGrafico = true } = {}) {
  return {
    formato: 1, tipo: 'deck', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: 'Deck de prova',
    paginas: [
      { id: 'p1', titulo: 'Abertura', elementos: [
        { id: 'p1-so', tipo: 'titulo', estilo: 'sobretitulo', caixa: [120, 110, 1680, 32], texto: 'Deck de prova' },
        { id: 'p1-ti', tipo: 'titulo', estilo: 'display', caixa: [120, 170, 1680, 260], texto: 'Abertura' },
        { id: 'p1-re', tipo: 'forma', forma: 'regua', caixa: [120, 460, 160, 6], cor: 'acento' },
        { id: 'p1-tx', tipo: 'texto', estilo: 'corpo_grande', caixa: [120, 520, 1560, 460], texto: 'Primeira linha\n- Item um\n- Item dois' },
      ] },
      { id: 'p2', titulo: 'Números', elementos: [
        { id: 'p2-nu', tipo: 'numero', caixa: [120, 120, 500, 300], rotulo: 'Receita', valor: 42.5, nota: '+12% a/a' },
        { id: 'p2-fo', tipo: 'forma', forma: 'caixa', caixa: [700, 120, 400, 300], fundo: 'superficie', cor: 'linha' },
        { id: 'p2-ta', tipo: 'tabela', caixa: [120, 500, 1000, 300], colunas: [{ titulo: 'Item' }, { titulo: 'Valor', alinhamento: 'direita' }], linhas: [['Um', 10], ['Dois', 20]], destaque: 1 },
        ...(comGrafico ? [{ id: 'p2-gr', tipo: 'grafico', forma: 'barra', titulo: 'Vendas', caixa: [1200, 500, 500, 300], dados: { categorias: ['Jan', 'Fev'], series: [{ nome: 'S1', valores: [1, 2] }] } }] : []),
        ...(comImagem ? [{ id: 'p2-im', tipo: 'imagem', caixa: [120, 850, 300, 150], origem: 'biblioteca:foto1' }] : []),
        { id: 'p2-gp', tipo: 'grupo', caixa: [1300, 850, 400, 150], elementos: [{ id: 'g1', tipo: 'titulo', estilo: 'legenda', caixa: [0, 0, 380, 40], texto: 'Dentro do grupo' }] },
      ] },
    ],
  };
}

function abrirPptx(buf) {
  const entradas = lerZip(buf);
  const porNome = new Map(entradas.map((e) => [e.nome, e]));
  const texto = (nome) => porNome.get(nome).ler(5_000_000).toString('utf8');
  return { entradas, porNome, texto };
}

test('criarZip: o que entra é o que sai (round-trip)', () => {
  const buf = criarZip([{ nome: 'a.txt', dados: Buffer.from('olá mundo') }, { nome: 'pasta/b.txt', dados: Buffer.from('x'.repeat(500)) }]);
  const entradas = lerZip(buf);
  assert.equal(entradas.length, 2);
  assert.equal(entradas.find((e) => e.nome === 'a.txt').ler(1000).toString('utf8'), 'olá mundo');
  assert.equal(entradas.find((e) => e.nome === 'pasta/b.txt').ler(1000).toString('utf8'), 'x'.repeat(500));
});

test('gerarPptx: estrutura mínima do pacote está toda presente', () => {
  const buf = gerarPptx(pecaExemplo(), SISTEMA, {});
  const { entradas } = abrirPptx(buf);
  const nomes = new Set(entradas.map((e) => e.nome));
  for (const n of ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'docProps/app.xml', 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels',
    'ppt/theme/theme1.xml', 'ppt/slideMasters/slideMaster1.xml', 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    'ppt/slideLayouts/slideLayout1.xml', 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', 'ppt/slides/slide1.xml', 'ppt/slides/slide2.xml',
    'ppt/slides/_rels/slide1.xml.rels', 'ppt/slides/_rels/slide2.xml.rels']) assert.ok(nomes.has(n), `faltou ${n}`);
});

test('gerarPptx: todo XML do pacote é bem formado', () => {
  const buf = gerarPptx(pecaExemplo({ comImagem: true }), SISTEMA, { imagem: () => `data:image/png;base64,${pngFalso(10, 10).toString('base64')}`, logo: { bytes: pngFalso(20, 10), ext: 'png', mime: 'image/png', caixa: [1700, 48, 160, 80] } });
  const { entradas } = abrirPptx(buf);
  for (const e of entradas) {
    if (!/\.xml$/.test(e.nome) && !/\.rels$/.test(e.nome)) continue;
    const problema = xmlBemFormado(e.ler(5_000_000).toString('utf8'));
    assert.equal(problema, null, `${e.nome}: ${problema}`);
  }
});

test('gerarPptx: [Content_Types].xml cobre cada slide e as relações não apontam para nada que não exista', () => {
  const buf = gerarPptx(pecaExemplo({ comImagem: true }), SISTEMA, { imagem: () => `data:image/jpeg;base64,${jpegFalso(8, 8).toString('base64')}`, logo: { bytes: pngFalso(30, 15), ext: 'png', mime: 'image/png', caixa: [1700, 48, 160, 80] } });
  const { entradas, porNome, texto } = abrirPptx(buf);
  const nomes = new Set(entradas.map((e) => e.nome));
  const ct = texto('[Content_Types].xml');
  assert.match(ct, /slide1\.xml/); assert.match(ct, /slide2\.xml/);

  for (const e of entradas) {
    if (!e.nome.endsWith('.rels')) continue;
    const baseDir = e.nome.replace(/_rels\/[^/]*$/, ''); // ex.: "ppt/slides/_rels/slide1.xml.rels" → "ppt/slides/"; "_rels/.rels" → ""
    const corpo = e.ler(1_000_000).toString('utf8');
    for (const m of corpo.matchAll(/Target="([^"]+)"/g)) {
      const alvo = new URL(m[1], `file:///${baseDir}`).pathname.replace(/^\//, '');
      assert.ok(nomes.has(alvo), `${e.nome} aponta para "${m[1]}" (resolvido "${alvo}") que não existe no pacote`);
    }
  }
  assert.ok(porNome.has('ppt/media/logo.png'), 'o logo devia estar embutido em ppt/media/');
});

test('gerarPptx: o texto das lâminas está em <a:t>, não em imagem', () => {
  const buf = gerarPptx(pecaExemplo(), SISTEMA, {});
  const { texto } = abrirPptx(buf);
  const s1 = texto('ppt/slides/slide1.xml');
  assert.match(s1, /<a:t>Deck de prova<\/a:t>/);
  assert.match(s1, /<a:t>Abertura<\/a:t>/);
  assert.match(s1, /<a:t>Primeira linha<\/a:t>/);
  assert.match(s1, /<a:t>Item um<\/a:t>/); // linha "- " virou item de lista, mas o texto em si está intacto
  const s2 = texto('ppt/slides/slide2.xml');
  assert.match(s2, /<a:t>Receita<\/a:t>/);
  assert.match(s2, /<a:t>\+12% a\/a<\/a:t>/);
  assert.match(s2, /<a:t>Dois<\/a:t>/); // célula da tabela
  assert.match(s2, /<a:t>Dentro do grupo<\/a:t>/); // dentro de grupo
});

test('gerarPptx: título com estilo caixa_alta (sobretítulo) fica maiúsculo na exibição (cap="all"), mas o texto editável continua o original', () => {
  const buf = gerarPptx(pecaExemplo(), SISTEMA, {});
  const { texto } = abrirPptx(buf);
  const s1 = texto('ppt/slides/slide1.xml');
  assert.match(s1, /<a:t>Deck de prova<\/a:t>/); // editável = texto original, igual à prévia HTML (que maiusculiza só por CSS)
  assert.match(s1, /cap="all"[^>]*>[\s\S]{0,120}<a:t>Deck de prova<\/a:t>/);
});

test('gerarPptx: sem logo, a slideMaster não referencia imagem nenhuma', () => {
  const buf = gerarPptx(pecaExemplo(), SISTEMA, {});
  const { texto } = abrirPptx(buf);
  assert.doesNotMatch(texto('ppt/slideMasters/_rels/slideMaster1.xml.rels'), /relationships\/image/);
});

test('gerarPptx: deck de 1 página sem gráfico nem imagem ainda fecha com XML válido (caso do ensaio de tela)', () => {
  const peca = { formato: 1, tipo: 'deck', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: 'Três lâminas',
    paginas: [1, 2, 3].map((n) => ({ id: `s${n}`, elementos: [
      { id: `s${n}-so`, tipo: 'titulo', estilo: 'sobretitulo', caixa: [120, 110, 1680, 32], texto: 'Três lâminas' },
      { id: `s${n}-ti`, tipo: 'titulo', estilo: 'display', caixa: [120, 170, 1680, 260], texto: `Slide ${n}` },
      { id: `s${n}-re`, tipo: 'forma', forma: 'regua', caixa: [120, 460, 160, 6], cor: 'acento' },
    ] })) };
  const buf = gerarPptx(peca, SISTEMA, {});
  const { entradas, texto } = abrirPptx(buf);
  assert.equal(entradas.filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.nome)).length, 3);
  for (const n of [1, 2, 3]) { const problema = xmlBemFormado(texto(`ppt/slides/slide${n}.xml`)); assert.equal(problema, null, problema || ''); assert.match(texto(`ppt/slides/slide${n}.xml`), new RegExp(`<a:t>Slide ${n}</a:t>`)); }
});
