import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ajustarGeometria } from '../servidor/design/ajustes_geometria.mjs';
import { conferirVisual, validar } from '../servidor/design/peca.mjs';
import { KOEMA } from '../servidor/design/sistemas.mjs';

// Cenário realista: título longo que exige 2-3 linhas na largura útil,
// gráfico ocupando logo abaixo e legenda de rodapé. A segunda opção de
// composição deve reposicionar sem colidir, preservando conteúdo e IDs.
test('segunda opção de composição resolve título longo sobre gráfico+legenda sem colisão', () => {
  const tituloLongo = 'Evolução trimestral da receita líquida consolidada por segmento de negócio comparado ao mesmo período do ano anterior';
  const pecaAntes = {
    formato: 1, tipo: 'deck', sistema: 'koema', quadro: { largura: 1920, altura: 1080 },
    paginas: [{
      id: 'p1', elementos: [
        { id: 'tit', tipo: 'titulo', texto: tituloLongo, estilo: 'display', caixa: [80, 60, 900, 80], cor: 'texto' },
        { id: 'graf', tipo: 'grafico', forma: 'barra', caixa: [80, 160, 1760, 700], dados: { categorias: ['T1', 'T2', 'T3'], series: [{ nome: 'Receita', valores: [100, 120, 135] }] } },
        { id: 'leg', tipo: 'texto', texto: 'Fonte: demonstrações financeiras auditadas.', estilo: 'legenda', caixa: [80, 900, 1760, 40], cor: 'texto_suave' },
      ]
    }]
  };

  // Validação de esquema antes e depois
  const vAntes = validar(pecaAntes);
  assert.equal(vAntes.ok, true, JSON.stringify(vAntes.erros));

  const pecaDepois = ajustarGeometria(structuredClone(pecaAntes), KOEMA, null);

  // Esquema continua válido
  const vDepois = validar(pecaDepois);
  assert.equal(vDepois.ok, true, JSON.stringify(vDepois.erros));

  // Conferência visual passa (sem transbordo nem contraste quebrado)
  const cv = conferirVisual(pecaDepois, KOEMA);
  assert.equal(cv.ok, true, JSON.stringify(cv.erros));

  const els = pecaDepois.paginas[0].elementos;
  const tit = els.find(e => e.id === 'tit');
  const graf = els.find(e => e.id === 'graf');
  const leg = els.find(e => e.id === 'leg');

  // Título continua no topo (y não desceu além do original + margem razoável)
  assert.ok(tit.caixa[1] <= 120, `título deveria permanecer no topo, y=${tit.caixa[1]}`);

  // Texto integral preservado
  assert.equal(tit.texto, tituloLongo);

  // Estilo rebaixado dentro da hierarquia permitida (display -> titulo ou subtitulo)
  assert.ok(['titulo', 'subtitulo'].includes(tit.estilo), `estilo inesperado: ${tit.estilo}`);

  // Caixa do título cabe no quadro e usa largura útil
  assert.ok(tit.caixa[0] + tit.caixa[2] <= 1920, 'título ultrapassa largura do quadro');
  assert.ok(tit.caixa[1] + tit.caixa[3] <= 1080, 'título ultrapassa altura do quadro');

  // Gráfico e legenda não colidem com título
  const cruza = (a, b) => Math.min(a[0]+a[2], b[0]+b[2]) - Math.max(a[0], b[0]) > 2 && Math.min(a[1]+a[3], b[1]+b[3]) - Math.max(a[1], b[1]) > 2;
  assert.ok(!cruza(tit.caixa, graf.caixa), 'título e gráfico se sobrepõem');
  assert.ok(!cruza(tit.caixa, leg.caixa), 'título e legenda se sobrepõem');

  // Gráfico e legenda continuam dentro do quadro
  assert.ok(graf.caixa[0] + graf.caixa[2] <= 1920 && graf.caixa[1] + graf.caixa[3] <= 1080, 'gráfico fora do quadro');
  assert.ok(leg.caixa[0] + leg.caixa[2] <= 1920 && leg.caixa[1] + leg.caixa[3] <= 1080, 'legenda fora do quadro');

  // IDs e tipos preservados
  assert.deepEqual(els.map(e => e.id).sort(), ['graf', 'leg', 'tit']);
});

test('segunda opção não altera página cujo título já cabe', () => {
  const peca = {
    formato: 1, tipo: 'deck', sistema: 'koema', quadro: { largura: 1920, altura: 1080 },
    paginas: [{
      id: 'p1', elementos: [
        { id: 'tit', tipo: 'titulo', texto: 'Resumo executivo', estilo: 'titulo', caixa: [80, 60, 1760, 80], cor: 'texto' },
        { id: 'txt', tipo: 'texto', texto: 'Conteúdo curto.', estilo: 'corpo', caixa: [80, 160, 1760, 200], cor: 'texto' },
      ]
    }]
  };
  const antes = structuredClone(peca);
  const depois = ajustarGeometria(structuredClone(peca), KOEMA, null);
  const tA = antes.paginas[0].elementos.find(e => e.id === 'tit');
  const tD = depois.paginas[0].elementos.find(e => e.id === 'tit');
  assert.deepEqual(tD.caixa, tA.caixa, 'caixa do título não deveria mudar quando já cabe');
  assert.equal(tD.estilo, tA.estilo, 'estilo do título não deveria mudar quando já cabe');
});