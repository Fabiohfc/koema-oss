// Onda 26e · .pptx de verdade: cada lâmina do deck vira slide 16:9 do PowerPoint/LibreOffice Impress, com título e corpo como
// TEXTO EDITÁVEL (caixa de texto, não imagem) e cores do tema. Sem dependência nova: um .pptx é um .zip de XML (OOXML);
// este arquivo escreve o zip (método "guardado", sem compressão: shortcut — arquivo maior, mas sem depender de deflate) e o XML mínimo
// que o PowerPoint e o LibreOffice Impress abrem. Gráficos barra/linha são nativos editáveis; cascata usa formas editáveis OOXML.
import zlib from 'node:zlib';
import { tamanhoNumero } from './render.mjs';
import { exportarGrafico } from './grafico_pptx.mjs';
import { tabelaGrafica } from './pptx_tabela.mjs';

// ───────── zip (método "guardado" = 0, sem compressão) ─────────
const crc32 = (() => {
  const tabela = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  return (buf) => { let c = 0xffffffff; for (const b of buf) c = tabela[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
})();

/** criarZip([{ nome, dados: Buffer }]) → Buffer de um .zip válido (sem compressão; cada entrada vale como está). */
export function criarZip(entradas) {
  const partesLocais = [], partesCentrais = []; let offset = 0;
  for (const { nome, dados } of entradas) {
    const nomeBuf = Buffer.from(nome, 'utf8'), crc = crc32(dados), tamanho = dados.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(tamanho, 18); local.writeUInt32LE(tamanho, 22); local.writeUInt16LE(nomeBuf.length, 26); local.writeUInt16LE(0, 28);
    partesLocais.push(local, nomeBuf, dados);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(0x21, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(tamanho, 20); central.writeUInt32LE(tamanho, 24); central.writeUInt16LE(nomeBuf.length, 28); central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32); central.writeUInt16LE(0, 34); central.writeUInt16LE(0, 36); central.writeUInt32LE(0, 38); central.writeUInt32LE(offset, 42);
    partesCentrais.push(central, nomeBuf);
    offset += local.length + nomeBuf.length + dados.length;
  }
  const inicioCentral = offset, central = Buffer.concat(partesCentrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(0, 4); fim.writeUInt16LE(0, 6); fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10); fim.writeUInt32LE(central.length, 12); fim.writeUInt32LE(inicioCentral, 16); fim.writeUInt16LE(0, 20);
  return Buffer.concat([...partesLocais, central, fim]);
}
void zlib; // reservado: hoje só "guardado" (shortcut acima); trocar por deflate se o arquivo ficar grande demais

// ───────── geometria: unidade do quadro (1920×1080) → EMU do OOXML (slide 16:9 = 12192000×6858000 EMU) ─────────
const EMU_POR_UNIDADE = 6350; // 1920*6350 = 12 192 000 e 1080*6350 = 6 858 000: bate exato com o slide 16:9 padrão
const PT_POR_UNIDADE = 0.5; // 1920 unidades ocupam a mesma largura que 960pt (13,333in) de um slide 16:9
const emu = (n) => Math.round(n * EMU_POR_UNIDADE);
const sz = (tUnidades) => Math.max(600, Math.round(tUnidades * PT_POR_UNIDADE * 100)); // sz do OOXML = centésimos de ponto
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const corHex = (sis, token, reserva = 'texto') => (sis.cor[token] || sis.cor[reserva] || '#000000').replace('#', '').toUpperCase();
const ALIN = { esquerda: 'l', centro: 'ctr', direita: 'r' };
const fonte = (sis) => String(sis.fonte || 'Inter').split(',')[0].replace(/["']/g, '').trim() || 'Inter';
const fonteTitulo = (sis) => String(sis.fonteTitulos || sis.fonte || 'Inter').split(',')[0].replace(/["']/g, '').trim() || fonte(sis);
import { fmtBase as fmtNumero } from './numeros.mjs';

/** Parágrafos de um texto: linha "- "/"•" vira marcador; o resto é parágrafo normal (mesma leitura de render.mjs `texto()`, sem HTML). */
function paragrafos(texto, { tamanho, cor, negrito = false, algn = null, caixaAlta = false, fonte = null } = {}) {
  // caixaAlta usa cap="all" (maiúsculas só na exibição) em vez de maiusculizar a string: o texto editável continua o original, igual à prévia HTML (CSS text-transform).
  const abreRPr = `sz="${tamanho}"${negrito ? ' b="1"' : ''}${caixaAlta ? ' cap="all"' : ''}><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill>`;
  const algnAttr = algn ? ` algn="${algn}"` : '';
  const face = fonte || '+mn-lt';
  return String(texto).split('\n').filter((l) => l.trim()).map((l) => {
    const marcador = /^\s*[-•]\s+/.test(l), corpo = esc(l.replace(/^\s*[-•]\s+/, ''));
    const pPr = marcador ? `<a:pPr marL="285750" indent="-285750"${algnAttr}><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>` : `<a:pPr marL="0" indent="0"${algnAttr}><a:buNone/></a:pPr>`;
    return `<a:p>${pPr}<a:r><a:rPr lang="pt-BR" ${abreRPr}<a:latin typeface="${face}"/></a:rPr><a:t>${corpo}</a:t></a:r></a:p>`;
  }).join('') || `<a:p><a:pPr marL="0" indent="0"${algnAttr}><a:buNone/></a:pPr><a:endParaRPr lang="pt-BR" sz="${tamanho}"${negrito ? ' b="1"' : ''}/></a:p>`;
}

function caixaTexto(id, [x, y, w, h], corpoTxBody) {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Caixa ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
<p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>
<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>${corpoTxBody}</p:txBody></p:sp>`;
}

function formaRetangulo(id, [x, y, w, h], { fundo, borda }) {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Forma ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
<p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
${fundo ? `<a:solidFill><a:srgbClr val="${fundo}"/></a:solidFill>` : '<a:noFill/>'}${borda ? `<a:ln><a:solidFill><a:srgbClr val="${borda}"/></a:solidFill></a:ln>` : '<a:ln><a:noFill/></a:ln>'}</p:spPr>
<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`;
}


function figuraImagem(id, [x, y, w, h], rId) {
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Imagem ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
<p:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
<p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}

/** Monta os shapes de uma página (recursivo em grupo, com deslocamento acumulado). `midia` acrescenta imagens embutidas nesta slide. */
function shapesDaPagina(elementos, sis, { imagem, midia, proximoId, proximoGrafico, chartRels, chartEntradas, offset = [0, 0] }) {
  const [ox, oy] = offset, out = [];
  for (const e of elementos) {
    const [ex, ey, ew, eh] = e.caixa, caixa = [ex + ox, ey + oy, ew, eh], id = proximoId();
    if (e.tipo === 'titulo') {
      const estilo = e.estilo || 'titulo', t = sis.tipo[estilo] || sis.tipo.titulo;
      const isTitulo = ['display', 'titulo', 'subtitulo'].includes(estilo);
      const fam = isTitulo ? fonteTitulo(sis) : fonte(sis);
      out.push(caixaTexto(id, caixa, paragrafos(e.texto, { tamanho: sz(t.t), cor: corHex(sis, e.cor || t.cor), negrito: t.p >= 600, algn: ALIN[e.alinhamento], caixaAlta: Boolean(t.caixa_alta), fonte: fam })));
    } else if (e.tipo === 'texto') {
      const estilo = e.estilo || 'corpo', t = sis.tipo[estilo] || sis.tipo.corpo;
      out.push(caixaTexto(id, caixa, paragrafos(e.texto, { tamanho: sz(t.t), cor: corHex(sis, e.cor || t.cor), algn: ALIN[e.alinhamento] })));
    } else if (e.tipo === 'numero') {
      const partes = [e.rotulo ? { t: e.rotulo, s: sis.tipo.sobretitulo.t, c: corHex(sis, 'texto_suave') } : null,
        { t: fmtNumero(e.valor), s: tamanhoNumero(e, sis, elementos, fmtNumero), c: corHex(sis, e.cor || sis.tipo.numero.cor) },
        e.nota ? { t: e.nota, s: sis.tipo.legenda.t, c: corHex(sis, e.cor_nota || 'texto_suave') } : null].filter(Boolean);
      const corpo = partes.map((p) => `<a:p><a:pPr marL="0" indent="0"${e.alinhamento ? ` algn="${ALIN[e.alinhamento]}"` : ''}><a:buNone/></a:pPr><a:r><a:rPr lang="pt-BR" sz="${sz(p.s)}" b="1"><a:solidFill><a:srgbClr val="${p.c}"/></a:solidFill><a:latin typeface="+mn-lt"/></a:rPr><a:t>${esc(p.t)}</a:t></a:r></a:p>`).join('');
      out.push(caixaTexto(id, caixa, corpo));
    } else if (e.tipo === 'forma') {
      out.push(e.forma === 'regua' ? formaRetangulo(id, caixa, { fundo: corHex(sis, e.cor || 'linha') }) : formaRetangulo(id, caixa, { fundo: corHex(sis, e.fundo || 'superficie'), borda: e.cor ? corHex(sis, e.cor) : null }));
    } else if (e.tipo === 'tabela') {
      out.push(tabelaGrafica(id, caixa, e, sis));
    } else if (e.tipo === 'imagem') {
      const dataUri = imagem ? imagem(e.origem) : null, m = typeof dataUri === 'string' && /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUri);
      if (m) { const rId = midia(Buffer.from(m[2], 'base64'), dataUri.includes('image/png') ? 'png' : 'jpeg'); out.push(figuraImagem(id, caixa, rId)); }
      else out.push(caixaTexto(id, caixa, paragrafos(e.legenda ? `${e.legenda} · imagem não disponível` : 'imagem não disponível', { tamanho: sz(sis.tipo.legenda.t), cor: corHex(sis, 'texto_suave') })));
    } else if (e.tipo === 'grafico') {
      const resultado = exportarGrafico(id, caixa, e, sis, { proximoId, proximoGrafico, criarZip });
      out.push(...resultado.shapes);
      chartRels.push(...resultado.slideRelEntries);
      chartEntradas.push(...resultado.entradas);
    } else if (e.tipo === 'grupo') {
      if (e.fundo || e.borda) out.push(formaRetangulo(id, caixa, { fundo: e.fundo ? corHex(sis, e.fundo) : null, borda: e.borda ? corHex(sis, e.borda) : null }));
      out.push(...shapesDaPagina(e.elementos, sis, { imagem, midia, proximoId, proximoGrafico, chartRels, chartEntradas, offset: [ex + ox, ey + oy] }));
    }
  }
  return out;
}

const slideXml = (corpo, fundoHex) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld>${fundoHex ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${fundoHex}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` : ''}
<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
${corpo}
</p:spTree></p:cSld><p:clrMapOvr><a:overrideClrMapping bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:clrMapOvr>
</p:sld>`;

const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="jpeg" ContentType="image/jpeg"/>
<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
{SLIDES}
</Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

const coreXml = (nome) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${esc(nome)}</dc:title><dc:creator>Koema</dc:creator></cp:coreProperties>`;

const appXml = (n) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
<Application>Koema</Application><Slides>${n}</Slides></Properties>`;

const presentationXml = (idsSlides) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst>
<p:sldIdLst>${idsSlides.map((rid, i) => `<p:sldId id="${256 + i}" r:id="${rid}"/>`).join('')}</p:sldIdLst>
<p:sldSz cx="12192000" cy="6858000" type="screen16x9"/><p:notesSz cx="6858000" cy="12192000"/></p:presentation>`;

const presentationRels = (idsSlides) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdMaster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
${idsSlides.map((rid, i) => `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join('\n')}
</Relationships>`;

const slideLayoutXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
<p:cSld name="Em branco"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`;
const slideLayoutRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`;

function slideMasterXml(sis, logoShape) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${corHex(sis, 'fundo')}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${logoShape || ''}</p:spTree></p:cSld>
<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rIdLayout"/></p:sldLayoutIdLst></p:sldMaster>`;
}
const slideMasterRels = (comLogo) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdLayout" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
<Relationship Id="rIdTheme" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
${comLogo ? `<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${comLogo}"/>` : ''}
</Relationships>`;

function themeXml(sis) {
  const c = (t, reserva) => corHex(sis, t, reserva), f = esc(fonte(sis));
  const series = ['serie1', 'serie2', 'serie3', 'serie4', 'serie5', 'serie6'];
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Koema">
<a:themeElements>
<a:clrScheme name="Koema"><a:dk1><a:srgbClr val="${c('texto')}"/></a:dk1><a:lt1><a:srgbClr val="${c('fundo')}"/></a:lt1>
<a:dk2><a:srgbClr val="${c('texto_suave')}"/></a:dk2><a:lt2><a:srgbClr val="${c('superficie')}"/></a:lt2>
${series.map((s, i) => `<a:accent${i + 1}><a:srgbClr val="${c(s)}"/></a:accent${i + 1}>`).join('')}
<a:hlink><a:srgbClr val="${c('acento')}"/></a:hlink><a:folHlink><a:srgbClr val="${c('acento_forte')}"/></a:folHlink></a:clrScheme>
<a:fontScheme name="Koema"><a:majorFont><a:latin typeface="${f}"/></a:majorFont><a:minorFont><a:latin typeface="${f}"/></a:minorFont></a:fontScheme>
<a:fmtScheme name="Koema">
<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
</a:fmtScheme></a:themeElements></a:theme>`;
}

/** gerarPptx(peca, sistema, { imagem, logo }) → Buffer do .pptx. `peca` já vem conferida e com os dados preenchidos (preencher()).
 *  `imagem(origem)` → data URI ou null (mesma função usada no renderizador HTML). `logo` → { bytes, mime, ext, caixa } ou null. */
export function gerarPptx(peca, sistema, { imagem = () => null, logo = null } = {}) {
  const midiaGlobal = [];
  let proximoMidia = 1;
  const registrarMidia = (bytes, ext) => { const nome = `imagem${proximoMidia++}.${ext}`; midiaGlobal.push({ nome, bytes }); return nome; };

  const chartEntradasGlobais = [];
  let indiceGrafico = 0;
  const proximoGrafico = () => ++indiceGrafico;
  const slides = peca.paginas.map((pagina, i) => {
    let idShape = 1; const proximoId = () => ++idShape;
    const midiaDaSlide = []; // { rId, nome, bytes }
    const midia = (bytes, ext) => { const rId = `rId${midiaDaSlide.length + 1}`; const nome = registrarMidia(bytes, ext); midiaDaSlide.push({ rId, nome }); return rId; };
    const chartRels = [];
    const corpo = shapesDaPagina(pagina.elementos, sistema, { imagem, midia, proximoId, proximoGrafico, chartRels, chartEntradas: chartEntradasGlobais }).join('\n');
    const fundoHex = pagina.fundo ? corHex(sistema, pagina.fundo) : null;
    return { nome: `slide${i + 1}.xml`, xml: slideXml(corpo, fundoHex), midia: midiaDaSlide, chartRels, titulo: pagina.titulo };
  });

  const entradas = [
    { nome: '[Content_Types].xml', dados: Buffer.from(CT.replace('{SLIDES}', [
 ...slides.map((_s, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`),
 ...chartEntradasGlobais.filter((e) => e.nome.startsWith('ppt/charts/') && e.nome.endsWith('.xml')).map((e) => `<Override PartName="/${e.nome}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`),
 ...chartEntradasGlobais.filter((e) => e.nome.startsWith('ppt/embeddings/')).map((e) => `<Override PartName="/${e.nome}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>`),
 ].join('\n')), 'utf8') },
    { nome: '_rels/.rels', dados: Buffer.from(ROOT_RELS, 'utf8') },
    { nome: 'docProps/core.xml', dados: Buffer.from(coreXml(peca.nome || 'Deck'), 'utf8') },
    { nome: 'docProps/app.xml', dados: Buffer.from(appXml(slides.length), 'utf8') },
    { nome: 'ppt/presentation.xml', dados: Buffer.from(presentationXml(slides.map((_s, i) => `rId${i + 10}`)), 'utf8') },
    { nome: 'ppt/_rels/presentation.xml.rels', dados: Buffer.from(presentationRels(slides.map((_s, i) => `rId${i + 10}`)), 'utf8') },
    { nome: 'ppt/theme/theme1.xml', dados: Buffer.from(themeXml(sistema), 'utf8') },
    { nome: 'ppt/slideLayouts/slideLayout1.xml', dados: Buffer.from(slideLayoutXml, 'utf8') },
    { nome: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', dados: Buffer.from(slideLayoutRels, 'utf8') },
  ];

  let logoArquivo = null;
  if (logo && logo.bytes && logo.bytes.length) { logoArquivo = `logo.${logo.ext}`; midiaGlobal.push({ nome: logoArquivo, bytes: logo.bytes }); }
  const logoShape = logo ? figuraImagem('2', logo.caixa, 'rIdLogo') : '';
  entradas.push({ nome: 'ppt/slideMasters/slideMaster1.xml', dados: Buffer.from(slideMasterXml(sistema, logoShape), 'utf8') });
  entradas.push({ nome: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', dados: Buffer.from(slideMasterRels(logoArquivo), 'utf8') });

  for (const [i, s] of slides.entries()) {
    entradas.push({ nome: `ppt/slides/slide${i + 1}.xml`, dados: Buffer.from(s.xml, 'utf8') });
    const rels = [`<Relationship Id="rId${s.midia.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`,
      ...s.midia.map((m) => `<Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${m.nome}"/>`),
      ...(s.chartRels || []).map((cr) => `<Relationship Id="${cr.id}" Type="${cr.type}" Target="${cr.target}"/>`)].join('\n');
    entradas.push({ nome: `ppt/slides/_rels/slide${i + 1}.xml.rels`, dados: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`, 'utf8') });
  }
  // a relação do layout usa sempre o último rId da slide (o índice 1-based coincide com midia.length+1 calculado acima por slide)
  for (const m of midiaGlobal) entradas.push({ nome: `ppt/media/${m.nome}`, dados: m.bytes });
  for (const ce of chartEntradasGlobais) entradas.push(ce);

  return criarZip(entradas);
}
