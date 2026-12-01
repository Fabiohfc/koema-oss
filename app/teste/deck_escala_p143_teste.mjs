import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarDesign } from '../servidor/design/design.mjs';
import { lerZip } from '../servidor/personalizar/zip.mjs';

const destino = { tipo: 'assinatura', assinatura: 'claude-8' };
const fonteFixa = 'FonteEscalaP143-v1';

/**
 * Fake que respeita op.roteiro: na fase 'roteiro' devolve exatamente `quantidade` slides;
 * nas fases de lote, gera páginas com títulos correspondentes ao sub-roteiro recebido.
 * IDs internos podem repetir entre lotes — a API real renumera (p1, p2, …) após reunir.
 */
function criarModeloFake() {
  const chamadas = [];
  async function modelo(op) {
    chamadas.push(JSON.parse(JSON.stringify(op)));
    if (op.fase === 'roteiro') {
      const q = Number(op.quantidade) || 0;
      const slides = Array.from({ length: q }, (_, i) => ({
        titulo: `Slide Demonstrativo ${i + 1}`,
        evidencia: `Evidencia do slide ${i + 1}`,
        composicao: i % 2 === 0 ? 'texto' : 'numero',
      }));
      return { slides };
    }
    // Fase normal: recebe sub-roteiro fatiado; gera páginas na mesma ordem.
    const base = Array.isArray(op.roteiro?.slides) ? op.roteiro.slides : [];
    const paginas = base.map((s, idx) => {
      const idPagina = `pag-lote-${idx}`; // IDs repetidos entre lotes são intencionais
      const elementos = [
        { id: `${idPagina}-titulo`, tipo: 'titulo', texto: s.titulo, estilo: 'titulo', caixa: [80, 80, 1760, 160] },
      ];
      if (s.composicao === 'texto') {
        elementos.push({ id: `${idPagina}-corpo`, tipo: 'texto', texto: `Conteúdo textual de ${s.titulo}`, estilo: 'corpo', caixa: [80, 350, 800, 240] });
      } else {
        elementos.push({ id: `${idPagina}-corpo`, tipo: 'numero', valor: 1000 + idx, rotulo: `Métrica ${idx}`, caixa: [80, 350, 800, 240] });
      }
      // Grupo com filho para validar unicidade global pós-renumeração
      elementos.push({
        id: `${idPagina}-grupo`,
        tipo: 'grupo', caixa: [80, 620, 800, 180],
        elementos: [{ id: `${idPagina}-grupo-filho`, tipo: 'texto', texto: 'Filho interno', estilo: 'corpo', caixa: [0, 0, 800, 120] }],
      });
      // Gráfico simples para garantir presença de gráfico em escala
      elementos.push({
        id: `${idPagina}-grafico`,
        tipo: 'grafico',
        forma: 'barra',
        caixa: [900, 350, 940, 400],
        dados: { categorias: ['A', 'B'], series: [{ nome: 'S', valores: [10, 20] }] },
      });
      return {
        id: idPagina, titulo: s.titulo, elementos,
        calculos: [{ id: 'soma-dados', operacao: 'soma', operandos: [10, 20], resultado: 30,
          precisao: 0, origem: fonteFixa, elemento: `${idPagina}-grafico` }],
      };
    });
    return { formato: 1, tipo: 'deck', nome: 'Simulação Escala', sistema: 'koema', quadro: { largura: 1920, altura: 1080 }, paginas };
  }
  Object.assign(modelo, { planejaDeck: true, resolver: async () => destino });
  return { modelo, chamadas };
}

test('escala: gerar 82 páginas, salvar lâmina 81 e confirmar alteração no PPTX', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-escala-p143-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const { modelo, chamadas } = criarModeloFake();
  const d = await criarDesign({
    raiz: tmpDir,
    voltas: 2,
    modelos: { nuvem: modelo },
    exportador: { pdf: async () => ({}) },
  });

  // Contagens fora da faixa devem ser recusadas ANTES de chamar o provedor
  const invalidos = [0, -3, 97, 105, 1000];
  for (const v of invalidos) {
    await assert.rejects(
      () => d.gerar({ pedido: `Gere ${v} slides`, brief: { tipo: 'deck' }, fontes: fonteFixa, modelo: 'nuvem', destino }),
      /fora do intervalo|inválido/i,
      `contagem ${v} deve ser recusada antes do modelo`,
    );
  }
  assert.equal(chamadas.length, 0, 'nenhuma chamada ao modelo para contagens inválidas');

  const resultado = await d.gerar({
    pedido: 'Gere 82 slides demonstrativos',
    brief: { tipo: 'deck' },
    fontes: fonteFixa,
    modelo: 'nuvem',
    destino,
  });

  assert.ok(Array.isArray(resultado.peca?.paginas), 'resultado deve conter páginas');
  assert.equal(resultado.peca.paginas.length, 82, 'deve ter exatamente 82 páginas');
  for (let i = 0; i < 82; i++) {
    assert.equal(resultado.peca.paginas[i].titulo, `Slide Demonstrativo ${i + 1}`, `título da página ${i + 1}`);
    const pagina = resultado.peca.paginas[i];
    assert.equal(pagina.calculos[0].elemento, pagina.elementos.find(e => e.tipo === 'grafico').id);
  }

  // IDs reais começam com YYYY-MM-DD-...
  assert.match(resultado.id, /^\d{4}-\d{2}-\d{2}-/, 'id da peça deve começar com data YYYY-MM-DD');

  // Unicidade global de IDs (páginas, elementos e filhos de grupo) após renumeração
  const todosIds = new Set();
  for (const pag of resultado.peca.paginas) {
    assert.ok(!todosIds.has(pag.id), `ID de página duplicado: ${pag.id}`);
    todosIds.add(pag.id);
    for (const el of pag.elementos || []) {
      assert.ok(!todosIds.has(el.id), `ID de elemento duplicado: ${el.id}`);
      todosIds.add(el.id);
      if (el.tipo === 'grupo' && Array.isArray(el.elementos)) {
        for (const filho of el.elementos) {
          assert.ok(!todosIds.has(filho.id), `ID de filho duplicado: ${filho.id}`);
          todosIds.add(filho.id);
        }
      }
    }
  }

  const tamanhos = chamadas.filter(ch => ch.roteiro).map(ch => ch.roteiro.slides.length);
  assert.deepEqual(tamanhos, [...Array(10).fill(8), 2]);
  for (const ch of chamadas) {
    assert.equal(ch.fontes, fonteFixa, 'fonte deve ser consistente');
    assert.deepEqual(ch.destino, destino, 'destino deve ser consistente');
  }

  // Salvar alteração no slide 81 (índice 80)
  const idLamina81 = resultado.peca.paginas[80].id;
  const { peca: pecaOriginal } = d.peca(resultado.id);
  const clone = JSON.parse(JSON.stringify(pecaOriginal));
  const pag81 = clone.paginas[80];
  pag81.titulo = 'Título Modificado Lâmina 81';
  const tituloEl = (pag81.elementos || []).find((e) => e.tipo === 'titulo');
  if (tituloEl) tituloEl.texto = 'Título Modificado Lâmina 81';

  await d.salvar({ id: resultado.id, base: resultado.versao, peca: clone });
  const { peca: pecaSalva } = d.peca(resultado.id);
  assert.equal(pecaSalva.paginas[80].titulo, 'Título Modificado Lâmina 81', 'título da lâmina 81 atualizado');

  // Exportar PPTX e confirmar alteração no ZIP
  const exp = await d.exportar({ id: resultado.id, formato: 'pptx' });
  assert.ok(exp?.arquivo, 'exportação deve devolver arquivo');
  const buf = fs.readFileSync(exp.arquivo);
  const entradas = lerZip(buf);
  const slidesZip = entradas.filter((e) => /ppt\/slides\/slide\d+\.xml$/.test(e.nome));
  assert.equal(slidesZip.length, 82, 'ZIP deve conter 82 slides');

  const slide81 = slidesZip.find((e) => /slide81\.xml$/.test(e.nome));
  assert.ok(slide81, 'slide81.xml deve existir no ZIP');
  const xml81 = slide81.ler(5_000_000).toString('utf8');
  assert.ok(xml81.includes('Título Modificado Lâmina 81'), 'alteração da lâmina 81 deve constar no PPTX');

  // Sem nomes duplicados no ZIP
  const nomes = entradas.map((e) => e.nome);
  assert.equal(nomes.length, new Set(nomes).size, 'não deve haver nomes duplicados no ZIP');
});

test('escala: falha no segundo lote não gera entrada final', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-escala-reject-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  let chamadas = 0;
  async function modeloFalhaLote2(op) {
    chamadas++;
    if (op.fase === 'roteiro') {
      return { slides: Array.from({ length: 82 }, (_, i) => ({ titulo: `S${i + 1}`, evidencia: 'e', composicao: 'texto' })) };
    }
    // Primeiro lote OK; segundo lote falha sem devolver peça válida
    if (op.roteiro.slides[0].titulo === 'S9') return { paginas: [] };
    const base = Array.isArray(op.roteiro?.slides) ? op.roteiro.slides : [];
    return {
      formato: 1, tipo: 'deck', nome: 'Simulação', sistema: 'koema',
      quadro: { largura: 1920, altura: 1080 },
      paginas: base.map((s, i) => ({ id: `p${i}`, titulo: s.titulo, elementos: [{ id: `p${i}-e1`, tipo: 'titulo', texto: s.titulo, estilo: 'titulo', caixa: [80, 80, 1760, 160] }] })),
    };
  }
  Object.assign(modeloFalhaLote2, { planejaDeck: true, resolver: async () => destino });

  const d = await criarDesign({
    raiz: tmpDir,
    voltas: 2,
    modelos: { nuvem: modeloFalhaLote2 },
    exportador: { pdf: async () => ({}) },
  });

  await assert.rejects(
    () => d.gerar({ pedido: 'Gere 82 slides', brief: { tipo: 'deck' }, fontes: fonteFixa, modelo: 'nuvem', destino }),
    (err) => err?.status === 422 || /lote/.test(err?.message || ''),
    'segundo lote deve falhar com 422',
  );

  // Nenhuma pasta de peça publicada deve existir após falha
  const pastas = fs.readdirSync(tmpDir).filter((f) => {
    try { return fs.statSync(path.join(tmpDir, f)).isDirectory(); } catch { return false; }
  });
  const pastasPeca = pastas.filter((p) => /^\d{4}-\d{2}-\d{2}-/.test(p));
  assert.equal(pastasPeca.length, 0, 'nenhuma pasta de peça deve permanecer após falha no lote');
});
test('quantidades explícitas fora do intervalo falham antes de gastar uma chamada', async t => {
  const raiz=fs.mkdtempSync(path.join(os.tmpdir(),'koema-contagem-'));
  t.after(() => fs.rmSync(raiz,{recursive:true,force:true}));
  const {modelo,chamadas}=criarModeloFake();
  const design=criarDesign({raiz,modelos:{local:modelo}});
  for (const n of [0,-3,97,105,1000]) await assert.rejects(design.gerar({pedido:`Faça ${n} slides`,brief:{tipo:'deck'}}), err=>err.status===400);
  assert.equal(chamadas.length,0);
});
