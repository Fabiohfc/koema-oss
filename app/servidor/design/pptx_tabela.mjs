// Exportação OOXML de tabela densa para PPTX — espelha as regras de render.mjs (alinhamento automático,
// casas decimais por coluna, cabeçalho/destaque, tipografia e padding ajustados à caixa). Texto editável.
// Módulo separado de pptx.mjs para evitar conflito com agente que edita gráficos no mesmo arquivo.

const EMU_POR_UNIDADE = 6350; // igual a pptx.mjs: 1920*6350 = 12192000 EMU (slide 16:9)
const PT_POR_UNIDADE = 0.5;
const emu = (n) => Math.round(n * EMU_POR_UNIDADE);
const sz = (tUnidades) => Math.max(600, Math.round(tUnidades * PT_POR_UNIDADE * 100)); // centésimos de ponto
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const corHex = (sis, token, reserva = 'texto') => (sis.cor[token] || sis.cor[reserva] || '#000000').replace('#', '').toUpperCase();
const ALIN_OOXML = { esquerda: 'l', centro: 'ctr', direita: 'r' };

import { casas, fmtBase as fmtNumero } from './numeros.mjs';

// Espelha render.mjs:numerico — detecta valor numérico ou string monetária/percentual
const numerico = (c) => typeof c === 'number' || /^[\s(+\-−]*(R\$|US\$|€)?\s*[\d.,]+\s*(%|x|pp|p\.p\.|mil|mi|bi|MM|k)?\)?$/.test(c);

/**
 * Gera XML OOXML de tabela editável dentro de graphicFrame.
 * @param {string|number} id - ID do shape
 * @param {[number,number,number,number]} caixa - [x, y, w, h] em unidades do quadro (1920×1080)
 * @param {object} e - elemento tabela { colunas, linhas, destaque }
 * @param {object} sis - sistema de design { cor, tipo, fonte }
 */
export function tabelaGrafica(id, [x, y, w, h], e, sis) {
  const nCols = e.colunas.length;
  const nLin = 1 + e.linhas.length; // cabeçalho + corpo
  const alturaLinEmu = Math.max(1, Math.round(emu(h) / nLin));
  const larguraColEmu = Math.max(1, Math.round(emu(w) / nCols));

  // Tipografia adaptativa espelhando render.mjs:tabela — fs proporcional à altura da linha
  const fsCorpo = Math.max(15, Math.min(sis.tipo.corpo.t, (h / nLin) * 0.42));
  const fsCab = Math.max(13, fsCorpo * 0.72);
  // Padding vertical adaptativo; horizontal fixo em 18un (espelha render.mjs)
  const padV = Math.max(4, Math.min(18, ((h / nLin) - fsCorpo * 1.3) / 2));
  const padH = 18;
  const marL = emu(padH), marR = emu(padH), marT = emu(padV), marB = emu(padV);

  // Alinhamento por coluna: explícito > auto-numérico (direita) > esquerda — igual a render.mjs
  const classeAlin = e.colunas.map((c, j) => {
    if (c.alinhamento) return { esquerda: 'l', centro: 'c', direita: 'd' }[c.alinhamento];
    const todosNumericos = e.linhas.every((l) => l[j] === undefined || l[j] === '' || numerico(l[j]));
    const algumNumerico = e.linhas.some((l) => numerico(l[j] ?? ''));
    return (todosNumericos && algumNumerico) ? 'd' : 'l';
  });

  // Casas decimais por coluna — igual a render.mjs
  const dc = e.colunas.map((_c, j) => casas(e.linhas.map((l) => l[j])));

  const linhaCor = corHex(sis, 'linha');
  const textoCor = corHex(sis, 'texto');
  const superficieCor = corHex(sis, 'superficie');
  const textoSuaveCor = corHex(sis, 'texto_suave');

  // Bordas finas estilo HTML (.tb td border-bottom 1un; th border-bottom 2un)
  const bordaFina = `<a:lnL w="6350"><a:solidFill><a:srgbClr val="${linhaCor}"/></a:solidFill></a:lnL>` +
    `<a:lnR w="6350"><a:noFill/></a:lnR>` +
    `<a:lnT w="6350"><a:noFill/></a:lnT>` +
    `<a:lnB w="6350"><a:solidFill><a:srgbClr val="${linhaCor}"/></a:solidFill></a:lnB>`;
  const bordaCab = `<a:lnL w="6350"><a:noFill/></a:lnL>` +
    `<a:lnR w="6350"><a:noFill/></a:lnR>` +
    `<a:lnT w="6350"><a:noFill/></a:lnT>` +
    `<a:lnB w="12700"><a:solidFill><a:srgbClr val="${textoCor}"/></a:solidFill></a:lnB>`;
  const bordaDestaque = `<a:lnL w="6350"><a:noFill/></a:lnL>` +
    `<a:lnR w="6350"><a:noFill/></a:lnR>` +
    `<a:lnT w="12700"><a:solidFill><a:srgbClr val="${textoCor}"/></a:solidFill></a:lnT>` +
    `<a:lnB w="12700"><a:solidFill><a:srgbClr val="${textoCor}"/></a:solidFill></a:lnB>`;

  const celula = (texto, { cab = false, destaque = false, alinClasse, fontSize }) => {
    const algn = ALIN_OOXML[{ l: 'esquerda', c: 'centro', d: 'direita' }[alinClasse]] || 'l';
    const fill = (cab || destaque) ? `<a:solidFill><a:srgbClr val="${superficieCor}"/></a:solidFill>` : '<a:noFill/>';
    const borda = cab ? bordaCab : destaque ? bordaDestaque : bordaFina;
    const corTexto = cab ? textoSuaveCor : textoCor;
    const negrito = (cab || destaque) ? ' b="1"' : '';
    const capAll = cab ? ' cap="all"' : '';
    return `<a:tc>` +
      `<a:txBody><a:bodyPr wrap="square" lIns="${marL}" tIns="${marT}" rIns="${marR}" bIns="${marB}" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/>` +
      `<a:p><a:pPr algn="${algn}"/><a:r><a:rPr lang="pt-BR" sz="${fontSize}"${negrito}${capAll}><a:solidFill><a:srgbClr val="${corTexto}"/></a:solidFill><a:latin typeface="+mn-lt"/></a:rPr><a:t>${esc(texto)}</a:t></a:r></a:p>` +
      `</a:txBody>` +
      `<a:tcPr marL="${marL}" marR="${marR}" marT="${marT}" marB="${marB}" anchor="ctr">${borda}${fill}</a:tcPr>` +
      `</a:tc>`;
  };

  const grid = e.colunas.map(() => `<a:gridCol w="${larguraColEmu}"/>`).join('');
  const linhaCabXml = `<a:tr h="${alturaLinEmu}">` +
    e.colunas.map((c, j) => celula(c.titulo, { cab: true, alinClasse: classeAlin[j], fontSize: sz(fsCab) })).join('') +
    `</a:tr>`;
  const linhasCorpoXml = e.linhas.map((l, i) => {
    const dest = e.destaque === i;
    return `<a:tr h="${alturaLinEmu}">` +
      e.colunas.map((c, j) => celula(fmtNumero(l[j] ?? '', dc[j]), { destaque: dest, alinClasse: classeAlin[j], fontSize: sz(fsCorpo) })).join('') +
      `</a:tr>`;
  }).join('');

  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Tabela ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${alturaLinEmu * nLin}"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${grid}</a:tblGrid>${linhaCabXml}${linhasCorpoXml}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}