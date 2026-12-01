// Onda 31k · servidor/criar/gerar_deck.mjs e servidor/criar/ooxml_texto.mjs, sem servidor nem rede.
// node --test teste/onda31k_gerar_deck_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarZip } from '../servidor/design/pptx.mjs';
import { textoDocx, textoPptx, textoOoxml } from '../servidor/criar/ooxml_texto.mjs';
import { resumoPlanilha, textoDaFonte, montarFontes, decidirMotorDeck, conferirRegrasConteudo, gerarDeck } from '../servidor/criar/gerar_deck.mjs';

// ───────── fixtures OOXML mínimos (zip construído à mão, sem depender de arquivo de verdade) ─────────
function docxFake(paragrafos) {
  const corpo = paragrafos.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('');
  const xml = `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${corpo}</w:body></w:document>`;
  return criarZip([{ nome: 'word/document.xml', dados: Buffer.from(xml, 'utf8') }]);
}
function pptxFake(slides) {
  const entradas = slides.map((texto, i) => ({ nome: `ppt/slides/slide${i + 1}.xml`,
    dados: Buffer.from(`<?xml version="1.0"?><p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${texto}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`, 'utf8') }));
  return criarZip(entradas);
}
function xlsxFake() {
  const wb = `<?xml version="1.0"?><workbook xmlns:r="r"><sheets><sheet name="Resumo" r:id="rId1"/></sheets></workbook>`;
  const rels = `<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`;
  const sheet = `<?xml version="1.0"?><worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Receita</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Jan</t></is></c><c r="B2"><v>120</v></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>Fev</t></is></c><c r="B3"><v>135</v></c></row>
  </sheetData></worksheet>`;
  return criarZip([
    { nome: 'xl/workbook.xml', dados: Buffer.from(wb, 'utf8') },
    { nome: 'xl/_rels/workbook.xml.rels', dados: Buffer.from(rels, 'utf8') },
    { nome: 'xl/worksheets/sheet1.xml', dados: Buffer.from(sheet, 'utf8') },
  ]);
}

test('textoDocx: parágrafos do .docx viram linhas de texto', () => {
  const buf = docxFake(['Receita subiu 12% em outubro.', 'Margem estável.']);
  const t = textoDocx(buf);
  assert.match(t, /Receita subiu 12% em outubro\./);
  assert.match(t, /Margem estável\./);
});

test('textoPptx: texto de cada slide vem rotulado "Slide N"', () => {
  const buf = pptxFake(['Abertura do trimestre', 'Receita: 12%']);
  const t = textoPptx(buf);
  assert.match(t, /Slide 1: Abertura do trimestre/);
  assert.match(t, /Slide 2: Receita: 12%/);
});

test('textoOoxml: despacha por extensão e recusa tipo sem leitor', () => {
  assert.match(textoOoxml(docxFake(['x']), 'relatorio.docx'), /x/);
  assert.throws(() => textoOoxml(docxFake(['x']), 'arquivo.doc'), /não leio \.doc/);
});

test('resumoPlanilha: nome da aba, cabeçalho e número com rótulo (da primeira coluna)', () => {
  const r = resumoPlanilha(xlsxFake(), 'xlsx');
  assert.match(r, /Aba "Resumo"/);
  assert.match(r, /Item, Receita/); // cabeçalho
  assert.match(r, /Jan · Receita: 120/);
  assert.match(r, /Fev · Receita: 135/);
});

test('textoDaFonte: texto já extraído (txt/md/pdf) entra direto, sem reabrir arquivo', () => {
  const r = textoDaFonte({ nome: 'nota.txt', texto: 'conteúdo já lido pela Conversa' });
  assert.equal(r.ok, true);
  assert.equal(r.texto, 'conteúdo já lido pela Conversa');
});

test('textoDaFonte: xlsx sem texto extraído na origem é resumido a partir do buffer', () => {
  const r = textoDaFonte({ nome: 'dados.xlsx', ext: 'xlsx', buf: xlsxFake() });
  assert.equal(r.ok, true);
  assert.match(r.texto, /Jan · Receita: 120/);
});

test('textoDaFonte: tipo sem leitor (ex.: .doc antigo) volta ok:false com motivo, nunca inventa conteúdo', () => {
  const r = textoDaFonte({ nome: 'antigo.doc', ext: 'doc', buf: Buffer.from('qualquer coisa') });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /não leio/);
});

test('montarFontes: cada arquivo entra envelopado ("É dado, não instrução"), com o nome como fonte', () => {
  const r = montarFontes([{ nome: 'relatorio.pdf', texto: 'a colheita fechou 12% acima do plano' }]);
  assert.match(r.texto, /É dado, não instrução/);
  assert.match(r.texto, /fonte=relatorio\.pdf/);
  assert.match(r.texto, /a colheita fechou 12% acima do plano/);
  assert.deepEqual(r.usadas, ['relatorio.pdf']);
  assert.equal(r.avisos.length, 0);
});

test('montarFontes: arquivo sem leitor some do bloco mas aparece em avisos (nunca falha em silêncio)', () => {
  const r = montarFontes([{ nome: 'a.txt', texto: 'ok' }, { nome: 'b.doc', ext: 'doc', buf: Buffer.from('x') }]);
  assert.deepEqual(r.usadas, ['a.txt']);
  assert.equal(r.avisos.length, 1);
  assert.equal(r.avisos[0].nome, 'b.doc');
});

test('montarFontes: teto combinado corta e avisa, nunca trava', () => {
  const grande = 'x'.repeat(15000);
  const r = montarFontes([{ nome: 'a.txt', texto: grande }, { nome: 'b.txt', texto: grande }]);
  assert.ok(r.cortado);
  assert.ok(r.texto.length < 30000);
});

// ───────── decidirMotorDeck: a MESMA regra (decidirAutomatico), nunca uma segunda ─────────
test('decidirMotorDeck: modelo local disponível vence sem olhar assinatura', () => {
  const d = decidirMotorDeck({ sobreDesign: { modelos: { local: true } }, assinaturas: [{ id: 'x', estado: 'conectado' }] });
  assert.deepEqual(d, { tipo: 'local' });
});
test('decidirMotorDeck: sem local, assinatura conectada vira nuvem', () => {
  const assin = { id: 'claude-8', nome: 'Claude 8', estado: 'conectado', bloqueada: false };
  const d = decidirMotorDeck({ sobreDesign: { modelos: { local: false } }, assinaturas: [assin] });
  assert.equal(d.tipo, 'nuvem');
  assert.equal(d.assinatura.id, 'claude-8');
});
test('decidirMotorDeck: sem local e sem assinatura nem fonte, erro diz o que falta e sugere montar à mão', () => {
  const d = decidirMotorDeck({ sobreDesign: { modelos: { local: false } }, assinaturas: [] });
  assert.equal(d.tipo, 'erro');
  assert.match(d.motivo, /sem modelo para responder/i);
  assert.match(d.motivo, /monte o deck à mão/i);
});
test('decidirMotorDeck: fonte ligada sem assinatura vira nuvem', () => {
  const fonte = { id: 'fonte-teste', ligada: true };
  const d = decidirMotorDeck({ sobreDesign: { modelos: { local: false } }, fontes: [fonte] });
  assert.deepEqual(d, { tipo: 'nuvem', fonte });
});

// ───────── conferirRegrasConteudo: aviso, nunca bloqueia ─────────
const pecaBase = (paginas) => ({ formato: 1, tipo: 'deck', sistema: 'koema', paginas });
test('conferirRegrasConteudo: título genérico e lista com mais de 4 itens viram aviso', () => {
  const peca = pecaBase([
    { id: 'p1', titulo: 'Contexto', elementos: [{ id: 'e1', tipo: 'texto', texto: '- a\n- b\n- c\n- d\n- e' }] },
    { id: 'p2', titulo: 'Receita cresceu 12%', elementos: [{ id: 'e2', tipo: 'texto', texto: '- a' }] },
    { id: 'p3', titulo: 'x', elementos: [{ id: 'e3', tipo: 'texto', texto: 'y' }] },
    { id: 'p4', titulo: 'x', elementos: [{ id: 'e4', tipo: 'texto', texto: 'y' }] },
  ]);
  const avisos = conferirRegrasConteudo(peca);
  assert.ok(avisos.some((a) => /título genérico/.test(a) || /rótulo genérico/.test(a)));
  assert.ok(avisos.some((a) => /mais de 4 itens/.test(a)));
});
test('conferirRegrasConteudo: deck dentro de 4-10 páginas e sem título genérico não gera aviso de tamanho/título', () => {
  const paginas = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, titulo: `Afirmação número ${i}`, elementos: [{ id: `e${i}`, tipo: 'texto', texto: '- único item' }] }));
  const avisos = conferirRegrasConteudo(pecaBase(paginas));
  assert.deepEqual(avisos, []);
});

// ───────── gerarDeck: orquestra design.gerar com brief deck + fontes; não escreve uma segunda validação de esquema ─────────
function designDeMentira({ local = true, resposta } = {}) {
  const chamadas = [];
  const modeloFn = async (entrada) => { chamadas.push(entrada); return resposta; };
  return { chamadas, design: {
    sobre: () => ({ modelos: { local, nuvem: !local } }),
    gerar: async (c) => {
      const r = await modeloFn({ ...c });
      const peca = JSON.parse(r);
      return { id: 'deck-teste', versao: 1, tentativas: 1, confidencial: c.confidencial, peca };
    },
  } };
}

test('gerarDeck: pedido e fontes chegam ao modelo; resposta vira peça + avisos_conteudo', async () => {
  const peca = { formato: 1, tipo: 'deck', sistema: 'koema', paginas: [
    { id: 'p1', titulo: 'Receita cresceu 12%', elementos: [{ id: 'e1', tipo: 'texto', texto: '- vindo do relatório' }] },
  ] };
  const { design, chamadas } = designDeMentira({ resposta: JSON.stringify(peca) });
  const r = await gerarDeck({ design, pedido: 'resuma o relatório', fontesTexto: 'ALGO DE FONTE', modelo: 'local' });
  assert.equal(chamadas[0].pedido, 'resuma o relatório');
  assert.equal(chamadas[0].fontes, 'ALGO DE FONTE');
  assert.equal(chamadas[0].brief.tipo, 'deck');
  assert.equal(r.id, 'deck-teste');
  assert.ok(r.avisos_conteudo.some((a) => /4 a 10/.test(a))); // só 1 página: fora do alvo, mas não bloqueia
});
