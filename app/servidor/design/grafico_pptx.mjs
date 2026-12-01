// Exportação PPTX real de gráficos: barra e linha como gráfico nativo editável (chart.xml + planilha embutida);
// cascata como formas editáveis OOXML (retângulos + rótulos + linhas tracejadas), sem screenshot nem placeholder.
// Mesma geometria do render.mjs (quadro 1920×1080 → EMU), mesmas cores do sistema de design.

const EMU_POR_UNIDADE = 6350;
const emu = (n) => Math.round(n * EMU_POR_UNIDADE);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const corHex = (sis, token, reserva = 'texto') => (sis.cor[token] || sis.cor[reserva] || '#000000').replace('#', '').toUpperCase();
const sz = (tUnidades) => Math.max(600, Math.round(tUnidades * 0.5 * 100)); // centésimos de ponto

/** Planilha XML mínima embutida no chart (worksheet OOXML puro, sem OLE). */
function planilhaXml(categorias, series) {
  const linhas = [];
  linhas.push(`<row r="1"><c r="A1" t="inlineStr"><is><t/></is></c>${series.map((s, i) => {
    const col = String.fromCharCode(66 + i);
    return `<c r="${col}1" t="inlineStr"><is><t>${esc(s.nome)}</t></is></c>`;
  }).join('')}</row>`);
  categorias.forEach((cat, ri) => {
    const r = ri + 2;
    const celulas = [`<c r="A${r}" t="inlineStr"><is><t>${esc(cat)}</t></is></c>`];
    series.forEach((s, si) => {
      const col = String.fromCharCode(66 + si);
      const v = s.valores[ri] ?? 0;
      celulas.push(`<c r="${col}${r}"><v>${v}</v></c>`);
    });
    linhas.push(`<row r="${r}">${celulas.join('')}</row>`);
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>${linhas.join('')}</sheetData>
</worksheet>`;
}

function planilhaXlsx(categorias, series, criarZip) {
  const sheet = planilhaXml(categorias, series);
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;
  return criarZip([
    { nome: '[Content_Types].xml', dados: Buffer.from(contentTypes, 'utf8') },
    { nome: '_rels/.rels', dados: Buffer.from(rels, 'utf8') },
    { nome: 'xl/workbook.xml', dados: Buffer.from(workbook, 'utf8') },
    { nome: 'xl/_rels/workbook.xml.rels', dados: Buffer.from(wbRels, 'utf8') },
    { nome: 'xl/worksheets/sheet1.xml', dados: Buffer.from(sheet, 'utf8') }
  ]);
}

function referenciasSerie(s, i, categorias) {
  const col = String.fromCharCode(66 + i);
  const last = categorias.length + 1;
  const catRef = `Sheet1!$A$2:$A$${last}`;
  const valRef = `Sheet1!$${col}$2:$${col}$${last}`;
  const catPts = categorias.map((c, idx) => `<c:pt idx="${idx}"><c:v>${esc(c)}</c:v></c:pt>`).join('');
  const valPts = categorias.map((_, idx) => {
    const v = s.valores[idx] ?? 0;
    return `<c:pt idx="${idx}"><c:v>${v}</c:v></c:pt>`;
  }).join('');
  return {
    nomeXml: `<c:tx><c:strRef><c:f>Sheet1!$${col}$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${esc(s.nome)}</c:v></c:pt></c:strCache></c:strRef></c:tx>`,
    categoriasXml: `<c:cat><c:strRef><c:f>${catRef}</c:f><c:strCache><c:ptCount val="${categorias.length}"/>${catPts}</c:strCache></c:strRef></c:cat>`,
    valoresXml: `<c:val><c:numRef><c:f>${valRef}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${categorias.length}"/>${valPts}</c:numCache></c:numRef></c:val>`
  };
}

function chartXmlBarra(e, sis) {
  const { categorias, series } = e.dados;
  const m = series.length;
  const { lo, hi } = escalaGrafico('barra', series);
  const corSerie = (i) => corHex(sis, m === 1 ? (e.cor || 'acento') : `serie${(i % 6) + 1}`);
  const serXml = series.map((s, i) => {
    const { nomeXml, categoriasXml, valoresXml } = referenciasSerie(s, i, categorias);
    return `<c:ser>
<c:idx val="${i}"/><c:order val="${i}"/>
${nomeXml}
<c:spPr><a:solidFill><a:srgbClr val="${corSerie(i)}"/></a:solidFill></c:spPr>
${categoriasXml}
${valoresXml}

</c:ser>`; }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<c:chart>
${e.titulo ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="l"/><a:r><a:rPr lang="pt-BR" sz="${sz(19)}" b="1" cap="all"><a:solidFill><a:srgbClr val="${corHex(sis, 'texto')}"/></a:solidFill><a:latin typeface="+mn-lt"/></a:rPr><a:t>${esc(e.titulo.toUpperCase())}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` : ''}
<c:autoTitleDeleted val="${e.titulo ? 0 : 1}"/>
<c:plotArea>
<c:layout/>
<c:barChart>
<c:barDir val="col"/>
<c:grouping val="clustered"/>
<c:varyColors val="0"/>
${serXml}
${categorias.length * m <= 18 ? '<c:dLbls><c:dLblPos val="outEnd"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/></c:dLbls>' : ''}
<c:axId val="1"/><c:axId val="2"/>
</c:barChart>
<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx>
<c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/><c:max val="${hi}"/><c:min val="${lo}"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx>
</c:plotArea>
${m > 1 ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : ''}
<c:plotVisOnly val="1"/>
</c:chart>
<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData>
</c:chartSpace>`;
}

function chartXmlLinha(e, sis) {
  const { categorias, series } = e.dados;
  const m = series.length;
  const { lo, hi } = escalaGrafico('linha', series);
  const corSerie = (i) => corHex(sis, m === 1 ? (e.cor || 'acento') : `serie${(i % 6) + 1}`);
  const serXml = series.map((s, i) => {
    const { nomeXml, categoriasXml, valoresXml } = referenciasSerie(s, i, categorias);
    return `<c:ser>
<c:idx val="${i}"/><c:order val="${i}"/>
${nomeXml}
<c:spPr><a:ln w="38100"><a:solidFill><a:srgbClr val="${corSerie(i)}"/></a:solidFill><a:round/></a:ln></c:spPr>
<c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr><a:solidFill><a:srgbClr val="${corHex(sis, 'fundo')}"/></a:solidFill><a:ln w="28575"><a:solidFill><a:srgbClr val="${corSerie(i)}"/></a:solidFill></a:ln></c:spPr></c:marker>
${categoriasXml}
${valoresXml}
<c:smooth val="0"/>
</c:ser>`; }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<c:chart>
${e.titulo ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="l"/><a:r><a:rPr lang="pt-BR" sz="${sz(19)}" b="1" cap="all"><a:solidFill><a:srgbClr val="${corHex(sis, 'texto')}"/></a:solidFill><a:latin typeface="+mn-lt"/></a:rPr><a:t>${esc(e.titulo.toUpperCase())}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` : ''}
<c:autoTitleDeleted val="${e.titulo ? 0 : 1}"/>
<c:plotArea>
<c:layout/>
<c:lineChart>
<c:grouping val="standard"/>
<c:varyColors val="0"/>
${serXml}
<c:marker val="1"/>
<c:axId val="1"/><c:axId val="2"/>
</c:lineChart>
<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx>
<c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/><c:max val="${hi}"/><c:min val="${lo}"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx>
</c:plotArea>
${m > 1 ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : ''}
<c:plotVisOnly val="1"/>
</c:chart>
<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData>
</c:chartSpace>`;
}

/** Gráfico nativo OOXML: devolve shape + entradas do pacote + rel entry pra slide. */
export function graficoNativo(idBase, [x, y, w, h], e, sis, chartIdx, criarZip) {
  const chartNome = `chart${chartIdx}.xml`;
  const { categorias, series } = e.dados;

  const chartXml = e.forma === 'linha' ? chartXmlLinha(e, sis) : chartXmlBarra(e, sis);
  const planilha = planilhaXlsx(categorias, series, criarZip);

  const graphicFrame = `<p:graphicFrame>
<p:nvGraphicFramePr><p:cNvPr id="${idBase}" name="Gráfico ${idBase}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>
<p:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></p:xfrm>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdChart${chartIdx}"/></a:graphicData></a:graphic>
</p:graphicFrame>`;

  const entradas = [
    { nome: `ppt/charts/${chartNome}`, dados: Buffer.from(chartXml, 'utf8') },
    { nome: `ppt/charts/_rels/${chartNome}.rels`, dados: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/package" Target="../embeddings/Microsoft_Excel_Worksheet${chartIdx}.xlsx"/>
</Relationships>`, 'utf8') },
    { nome: `ppt/embeddings/Microsoft_Excel_Worksheet${chartIdx}.xlsx`, dados: planilha },
  ];

  const slideRelEntry = { id: `rIdChart${chartIdx}`, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart', target: `../charts/${chartNome}` };
  return { shape: graphicFrame, entradas, slideRelEntry };
}

// ───────── Cascata: formas editáveis (mesmo layout visual do render.mjs) ─────────

import { casas, fmtBase } from './numeros.mjs';
import { escalaGrafico } from './escala_grafico.mjs';

function caixaTextoGrafico(id, [x, y, w, h], texto, { tamanho, cor, negrito = false, algn = 'ctr' }) {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Txt ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
<p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>
<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/>
<a:p><a:pPr algn="${algn}"/><a:r><a:rPr lang="pt-BR" sz="${tamanho}"${negrito ? ' b="1"' : ''}><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill><a:latin typeface="+mn-lt"/></a:rPr><a:t>${esc(texto)}</a:t></a:r></a:p>
</p:txBody></p:sp>`;
}

function retanguloGrafico(id, [x, y, w, h], corFundo) {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Bar ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
<p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${Math.max(emu(h), 1)}"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 3000"/></a:avLst></a:prstGeom>
<a:solidFill><a:srgbClr val="${corFundo}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr>
<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`;
}

function linhaTracejadaGrafico(id, x1, y1, x2, y2, cor) {
  return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="Ln ${id}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>
<p:spPr><a:xfrm><a:off x="${emu(Math.min(x1, x2))}" y="${emu(Math.min(y1, y2))}"/><a:ext cx="${emu(Math.abs(x2 - x1)) || 1}" cy="${emu(Math.abs(y2 - y1)) || 1}"/></a:xfrm>
<a:prstGeom prst="line"><a:avLst/></a:prstGeom>
<a:ln w="19050"><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill><a:prstDash val="dash"/></a:ln></p:spPr></p:cxnSp>`;
}

/** Cascata como formas editáveis. Devolve array de shapes XML (sem entradas extras). */
export function cascataFormas(proximoId, [x, y, w, h], e, sis) {
  const { categorias: cat, series } = e.dados;
  const vals = series[0].valores;
  const decimais = casas(vals);
  const fmtNumero = valor => fmtBase(valor, decimais);
  const n = cat.length;
  const barras = [];
  let ac = 0;
  for (let i = 0; i < n; i++) {
    const v = vals[i];
    barras.push({ de: i === 0 ? 0 : ac, ate: ac + v, v, rot: i === 0 ? fmtNumero(v) : `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtNumero(Math.abs(v))}`, cor: i === 0 ? 'acento_forte' : v >= 0 ? 'positivo' : 'negativo' });
    ac += v;
  }
  if (e.total) barras.push({ de: 0, ate: ac, v: ac, rot: fmtNumero(ac), cor: 'acento_forte', label: e.total });

  const pontos = barras.flatMap((b) => [b.de, b.ate]);
  const lo = Math.min(0, ...pontos), hi = Math.max(0, ...pontos), faixa = hi - lo || 1;
  const k = barras.length;
  const banda = w / k;
  const lw = banda * 0.6;
  const topoY = y + 48;
  const baseY = y + h - 52;
  const areaH = baseY - topoY;
  const Y = (v) => baseY - ((v - lo) / faixa) * areaH;

  const shapes = [];


  if (e.titulo) {
    shapes.push(caixaTextoGrafico(proximoId(), [x, y, w, 40], e.titulo.toUpperCase(), { tamanho: sz(19), cor: corHex(sis, 'texto'), negrito: true, algn: 'l' }));
  }

  const zeroY = Y(0);
  shapes.push(linhaTracejadaGrafico(proximoId(), x, zeroY, x + w, zeroY, corHex(sis, 'texto_suave')));

  for (let i = 0; i < barras.length; i++) {
    const b = barras[i];
    const bx = x + i * banda + (banda - lw) / 2;
    const ya = Y(Math.max(b.de, b.ate));
    const yb = Y(Math.min(b.de, b.ate));
    const bh = yb - ya;

    shapes.push(retanguloGrafico(proximoId(), [bx, ya, lw, bh], corHex(sis, b.cor)));
    shapes.push(caixaTextoGrafico(proximoId(), [bx, ya - 28, lw, 24], b.rot, { tamanho: sz(16), cor: corHex(sis, 'texto'), negrito: true }));

    const catLabel = b.label || cat[i];
    if (catLabel) shapes.push(caixaTextoGrafico(proximoId(), [x + i * banda, y + h - 36, banda, 32], catLabel, { tamanho: sz(14), cor: corHex(sis, 'texto_suave') }));

    if (i < barras.length - 1) {
      const proxX = x + (i + 1) * banda + (banda - lw) / 2;
      shapes.push(linhaTracejadaGrafico(proximoId(), bx + lw, Y(b.ate), proxX, Y(b.ate), corHex(sis, 'texto_suave')));
    }
  }

  return shapes;
}

/** Entry point único: devolve { shapes: string[], entradas: [{nome,dados}], slideRelEntries: [{id,type,target}] }. */
export function exportarGrafico(idBase, caixa, e, sis, { proximoId, proximoGrafico, criarZip }) {
  if (e.forma === 'cascata') {
    return { shapes: cascataFormas(proximoId, caixa, e, sis), entradas: [], slideRelEntries: [] };
  }
  const nativo = graficoNativo(idBase, caixa, e, sis, proximoGrafico(), criarZip);
  return { shapes: [nativo.shape], entradas: nativo.entradas, slideRelEntries: [nativo.slideRelEntry] };
}