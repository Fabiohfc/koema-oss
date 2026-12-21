// Porta de apps/daemon/src/{deck-export,export-cli-request,import-export-routes,document-preview}.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { deflateSync, inflateSync } from 'node:zlib';
import {
    bundleStandaloneHtml,
    MAX_STANDALONE_ENTRY_BYTES,
    StandaloneHtmlExportError,
} from '../artefatos/standalone.mjs';
import { criarExportador } from '../../design/exportar.mjs';
import { criarZip } from '../../design/pptx.mjs';
import { kindForArtifactPath } from '../artefatos/chat-store.mjs';
import { buildDocumentPreview as buildDocumentPreviewOd } from './document-preview.mjs';
const promisifyExecFile = promisify(execFile);
function escaparXml(texto) {
    return String(texto).replace(/[&<>"']/g, (caractere) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
    })[caractere]);
}
function localizarBinario(nome) {
    const caminhos = String(process.env.PATH || '').split(path.delimiter);
    return caminhos.map((dir) => path.join(dir, nome)).find((arquivo) => {
        try {
            return fs.statSync(arquivo).isFile();
        }
        catch {
            return false;
        }
    });
}
async function renderizarPaginas(html, { projetoDir, renderer = {} } = {}) {
    if (typeof renderer.renderSlides === 'function') {
        return renderer.renderSlides(buildDesktopDeckRenderInput({
            html,
            baseHref: `file://${path.resolve(projetoDir)}/`,
        }));
    }
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-estudio-export-'));
    const pdf = path.join(pasta, 'documento.pdf');
    const saida = path.join(pasta, 'pagina');
    try {
        const exportador = renderer.exportador || criarExportador();
        await exportador.pdf(html, pdf, { medirQualidade: false });
        const pdftoppm = renderer.pdftoppm || localizarBinario('pdftoppm');
        if (!pdftoppm)
            throw new Error('pdftoppm não está disponível para capturar as páginas');
        execFileSync(pdftoppm, ['-png', '-r', '96', pdf, saida], { timeout: 60000 });
        const paginas = fs.readdirSync(pasta)
            .filter((nome) => /^pagina-\d+\.png$/.test(nome))
            .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
        if (!paginas.length)
            throw new Error('o renderizador não produziu páginas PNG');
        return paginas.map((nome) => ({
            name: nome,
            bytes: fs.readFileSync(path.join(pasta, nome)),
        }));
    }
    finally {
        fs.rmSync(pasta, { recursive: true, force: true });
    }
}
// Porta de apps/daemon/src/deck-export.ts:159; OOXML local substitui pptxgenjs.
function criarPptxDeCapturas(slides, { width = 1280, height = 720, aspect, title } = {}) {
    const proporcao = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
    const larguraPolegadas = 13.333;
    const tamanhoX = Math.round(larguraPolegadas * 914400);
    const tamanhoY = Math.round((larguraPolegadas / proporcao) * 914400);
    const rels = (target) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${target}</Relationships>`;
    const entries = [
        {
            nome: '[Content_Types].xml',
            dados: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>` +
                `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
                `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
                `<Default Extension="xml" ContentType="application/xml"/>` +
                `<Default Extension="png" ContentType="image/png"/>` +
        `<Default Extension="jpeg" ContentType="image/jpeg"/>` +
                '<Override PartName="/docProps/core.xml" '
                + 'ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
                '<Override PartName="/ppt/presentation.xml" '
                + 'ContentType="application/vnd.openxmlformats-officedocument.'
                + 'presentationml.presentation.main+xml"/>' +
        `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>` +
        `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>` +
                slides.map((_, i) => '<Override PartName="/ppt/slides/slide'
                    + `${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.`
                    + 'presentationml.slide+xml"/>').join('') +
                `</Types>`),
        },
        {
            nome: '_rels/.rels',
            dados: Buffer.from(rels(
                '<Relationship Id="rId1" '
                + 'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
                + 'officeDocument" Target="ppt/presentation.xml"/>'
                + '<Relationship Id="rId2" '
                + 'Type="http://schemas.openxmlformats.org/package/2006/relationships/'
                + 'metadata/core-properties" Target="docProps/core.xml"/>',
            )),
        },
        {
            nome: 'docProps/core.xml',
            dados: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>`
                + '<cp:coreProperties '
                + 'xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
                + 'xmlns:dc="http://purl.org/dc/elements/1.1/">'
                + (title ? `<dc:title>${escaparXml(title)}</dc:title>` : '')
                + '<dc:creator>OpenDesign</dc:creator></cp:coreProperties>'),
        },
        {
            nome: 'ppt/presentation.xml',
            dados: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>` +
                '<p:presentation '
                + 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
                + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst>` +
                `<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldIdLst>` +
                `<p:sldSz cx="${tamanhoX}" cy="${tamanhoY}" type="custom"/>` +
                `<p:notesSz cx="6858000" cy="9144000"/></p:presentation>`),
        },
        {
            nome: 'ppt/_rels/presentation.xml.rels',
      dados: Buffer.from(rels(
        '<Relationship Id="rIdMaster" '
        + 'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
        + 'slideMaster" Target="slideMasters/slideMaster1.xml"/>' +
        slides.map((_, i) => '<Relationship Id="rId' + `${i + 1}" `
            + 'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
            + `slide" Target="slides/slide${i + 1}.xml"/>`).join(''),
      )),
    },
    {
      nome: 'ppt/slideMasters/slideMaster1.xml',
      dados: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>` +
        '<p:sldMaster '
        + 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
        + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>` +
        '<p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" '
        + 'accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" '
        + 'bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/>' +
        `<p:sldLayoutIdLst><p:sldLayoutId id="1" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`),
    },
    {
      nome: 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      dados: Buffer.from(rels(
        '<Relationship Id="rId1" '
        + 'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
        + 'slideLayout" Target="../slideLayouts/slideLayout1.xml"/>',
      )),
    },
    {
      nome: 'ppt/slideLayouts/slideLayout1.xml',
      dados: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>` +
        '<p:sldLayout '
        + 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
        + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        + 'type="blank" preserve="1">' +
        '<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr>'
        + '<p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/>'
        + '</p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>'
        + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'),
    },
    {
      nome: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      dados: Buffer.from(rels(
        '<Relationship Id="rId1" '
        + 'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
        + 'slideMaster" Target="../slideMasters/slideMaster1.xml"/>',
      )),
        },
    ];
    slides.forEach((slide, i) => {
    const ext = slide.mimeType === 'image/jpeg' || /\.jpe?g$/i.test(slide.name || '')
      ? 'jpeg'
      : 'png';
    const imageTarget = `../media/image${i + 1}.${ext}`;
        entries.push({
            nome: `ppt/slides/slide${i + 1}.xml`,
            dados: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>` +
                '<p:sld '
                + 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
                + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
                + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
                `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>` +
                `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Slide ${i + 1}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
                `<p:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
                '<p:spPr><a:xfrm><a:off x="0" y="0"/>'
                + `<a:ext cx="${tamanhoX}" cy="${tamanhoY}"/></a:xfrm>`
                + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
                + '</p:spPr></p:pic>' +
                `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`),
        });
        entries.push({
            nome: `ppt/slides/_rels/slide${i + 1}.xml.rels`,
      dados: Buffer.from(rels(
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${escaparXml(imageTarget)}"/>` +
        '<Relationship Id="rId2" '
        + 'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
        + 'slideLayout" Target="../slideLayouts/slideLayout1.xml"/>',
      )),
        });
    entries.push({ nome: `ppt/media/image${i + 1}.${ext}`, dados: slide.bytes });
    });
    return criarZip(entries);
}
// Prepara o input do renderer desktop com HTML já disponível no Estúdio.
function buildDesktopDeckRenderInput({ html, baseHref = 'file:///', width = 1280, height = 720 }) {
    if (typeof html !== 'string' || !html.trim())
        throw new Error('HTML de deck obrigatório');
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 320 || height < 180)
        throw new Error('dimensões do deck inválidas');
    const base = `<base href="${String(baseHref).replace(/["<>]/g, '')}">`;
    const withBase = /<head\b[^>]*>/i.test(html)
        ? html.replace(/<head\b[^>]*>/i, (head) => head + base)
        : `${base}${html}`;
    return { html: injetarFallbackDeck(withBase), width, height };
}

// Porta de packages/contracts/src/runtime/deck-stage-fallback.ts:334.
function injetarFallbackDeck(html) {
    if (!/<deck-stage\b/i.test(html) || html.includes('data-od-deck-stage-fallback'))
        return html;
    const script = `<script data-od-deck-stage-fallback>(function(){
if(window.__odDeckStageFallbackInstalled)return;
window.__odDeckStageFallbackInstalled=true;
if(!window.customElements||window.customElements.get('deck-stage'))return;
class OdDeckStageFallback extends HTMLElement{
connectedCallback(){this.setAttribute('data-od-deck-fallback-ready','');
this._slides=Array.from(this.querySelectorAll('.slide,.deck-slide,.ppt-slide,.slide-frame,[data-screen-label]'));
this._index=0;this._go(0);window.addEventListener('keydown',this._key);
window.addEventListener('message',this._message);this._ready();}
disconnectedCallback(){window.removeEventListener('keydown',this._key);
window.removeEventListener('message',this._message);}
_go(index){if(!this._slides.length)return;this._index=Math.max(0,Math.min(index,this._slides.length-1));
this._slides.forEach((slide,i)=>{slide.toggleAttribute('hidden',i!==this._index);
slide.toggleAttribute('data-od-deck-active',i===this._index);});
this._state();}
_key=(event)=>{if(event.target.closest('input,textarea,select,button,a,[contenteditable="true"]'))return;
if(['ArrowRight','PageDown',' '].includes(event.key)){event.preventDefault();this._go(this._index+1);}
if(['ArrowLeft','PageUp'].includes(event.key)){event.preventDefault();this._go(this._index-1);}};
_message=(event)=>{if(event.data?.type==='od:slide-state'&&Number.isInteger(event.data.index))this._go(event.data.index);};
_state(){try{window.parent.postMessage({type: "od:slide-state",protocolVersion: 1,
active:this._index,count:this._slides.length},'*');}catch(_){}}
_ready(){try{window.parent.postMessage({type: "od:deck-ready",protocolVersion: 1,
capabilities:['slide-navigation','slide-state']},'*');}catch(_){}}
}
window.customElements.define('deck-stage',OdDeckStageFallback);
})();</script>`;
    const pos = html.search(/<\/body\s*>/i);
    return pos < 0 ? html + script : html.slice(0, pos) + script + html.slice(pos);
}

// Prepara a requisição local consumida pela interface OD logo abaixo.
export async function buildDeckRenderRequest(options) {
    let html = options.sourceHtml;
    if (html == null) {
        const root = path.resolve(options.projectsRoot);
        const projectDir = path.resolve(root, options.projectId);
        const file = path.resolve(projectDir, options.fileName);
        if (!projectDir.startsWith(`${root}${path.sep}`)
            || !file.startsWith(`${projectDir}${path.sep}`)) {
            throw new Error('caminho de deck fora do projeto');
        }
        const stat = fs.lstatSync(file);
        if (stat.isSymbolicLink() || !stat.isFile())
            throw new Error('arquivo de deck não é regular');
        html = fs.readFileSync(file, 'utf8');
    }
    const titulo = typeof options.title === 'string' && options.title.trim()
        ? options.title.trim()
        : path.posix.basename(options.fileName).replace(/\.[^.]+$/, '') || 'deck';
    const safeName = (titulo || 'deck').replace(/[\\/\0-\x1f\x7f]+/g, ' ')
        .replace(/\s+/g, ' ').trim().slice(0, 120) || 'deck';
    const relDir = path.posix.dirname(options.fileName.replace(/^\/+/, ''));
    const rawBase = `${String(options.daemonUrl).replace(/\/+$/, '')}`
        + `/api/projects/${encodeURIComponent(options.projectId)}/raw/`;
    const encodedDir = relDir && relDir !== '.'
        ? `${relDir.split('/').filter(Boolean).map(encodeURIComponent).join('/')}/`
        : '';
    const input = {
        baseHref: options.baseHref ?? `${rawBase}${encodedDir}`,
        html: injetarFallbackDeck(html),
    };
    for (const key of ['deck', 'editable', 'index', 'outputDir', 'pageImageFormat',
        'stitch', 'paginate', 'width', 'height']) {
        if (options[key] != null) input[key] = options[key];
    }
    return { input, title: titulo, defaultFilename: safeName };
}

// Porta de apps/daemon/src/deck-export.ts:78; conserva também o helper legado local.
export function buildDeckRenderInput(options) {
    if (Object.hasOwn(options, 'html'))
        return buildDesktopDeckRenderInput(options);
    return buildDeckRenderRequest(options).then((request) => ({
        defaultFilename: request.defaultFilename,
        title: request.title,
        input: request.input,
    }));
}

// Porta de apps/daemon/src/deck-export.ts:136.
export function decodeSlideDataUrls(slides) {
    if (!Array.isArray(slides))
        throw new Error('slides deve ser uma lista');
    return slides.map((value, i) => {
        const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(value));
        if (!m)
            throw new Error(`slide ${i + 1} não é PNG/JPEG data URL`);
        const bytes = Buffer.from(m[2], 'base64');
        if (!bytes.length || bytes.length > 20 * 1024 * 1024)
            throw new Error('slide acima do limite');
        return { mimeType: `image/${m[1]}`, bytes, buffer: bytes, jpeg: m[1] === 'jpeg' };
    });
}
// Porta de apps/daemon/src/deck-export.ts:124, com confinamento ao diretório da Koema.
export function readSlideFiles(dir, names) {
    if (Array.isArray(dir) && names === undefined) {
        return dir.map((file) => {
            if (typeof file !== 'string' || !file)
                throw new Error('caminho de slide ausente');
            const bytes = fs.readFileSync(file);
            return { name: file, bytes, buffer: bytes, jpeg: /\.jpe?g$/i.test(file) };
        });
    }
    return names.map((name) => {
        if (path.isAbsolute(name) || name.split(/[\\/]/).includes('..'))
            throw new Error('caminho de slide inválido');
        const file = path.resolve(dir, name);
        if (!file.startsWith(`${path.resolve(dir)}${path.sep}`))
            throw new Error('slide fora do diretório');
        const st = fs.lstatSync(file);
        if (st.isSymbolicLink() || !st.isFile())
            throw new Error('slide não é arquivo regular');
        const bytes = fs.readFileSync(file);
        return { name, bytes, buffer: bytes, jpeg: /\.jpe?g$/i.test(name) };
    });
}
// Porta de apps/daemon/src/deck-export.ts:159; pptxFactory mantém a saída injetável.
export async function buildScreenshotPptx(slides, { pptxFactory, width = 1280, height = 720, aspect, title } = {}) {
    if (!Array.isArray(slides) || slides.length === 0)
        throw new Error('no slides to export');
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
        throw new Error('dimensões do deck inválidas');
    const data = slides.every((s) => s && typeof s === 'object'
        && Buffer.isBuffer(s.bytes || s.buffer))
        ? slides.map((s) => ({ ...s, bytes: s.bytes || s.buffer,
            jpeg: s.jpeg ?? s.mimeType === 'image/jpeg' }))
        : decodeSlideDataUrls(slides);
    if (typeof pptxFactory !== 'function')
        return criarPptxDeCapturas(data, { width, height, aspect, title });
    const layout = { width, height };
    if (aspect != null) layout.aspect = aspect;
    const options = { slides: data, layout, mode: 'screenshot' };
    if (title != null) options.title = title;
    return pptxFactory(options);
}
// porta de apps/daemon/src/deck-export.ts:204; o renderer local pode injetar pdfFactory.
export async function buildScreenshotPdf(slides, { pdfFactory, width = 960, height = 540 } = {}) {
    if (!Array.isArray(slides) || slides.length === 0)
        throw new Error('no slides to export');
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
        throw new Error('dimensões do deck inválidas');
    const data = slides.every((s) => s && typeof s === 'object'
        && Buffer.isBuffer(s.bytes || s.buffer))
        ? slides.map((s) => ({ ...s, bytes: s.bytes || s.buffer,
            jpeg: s.jpeg ?? s.mimeType === 'image/jpeg' }))
        : decodeSlideDataUrls(slides);
    if (typeof pdfFactory === 'function')
        return pdfFactory({ slides: data, page: { width, height }, mode: 'screenshot' });
    return criarPdfDeCapturas(data);
}

function dimensoesJpeg(bytes) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
        if (bytes[offset] !== 0xff) { offset += 1; continue; }
        const marker = bytes[offset + 1];
        const length = bytes.readUInt16BE(offset + 2);
        if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7,
            0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
            return {
                width: bytes.readUInt16BE(offset + 7),
                height: bytes.readUInt16BE(offset + 5),
            };
        }
        if (length < 2) break;
        offset += length + 2;
    }
    throw new Error('imagem JPEG inválida');
}

function decodificarPng(bytes) {
    if (bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a')
        throw new Error('imagem PNG inválida');
    let offset = 8;
    let largura, altura, tipo, profundidade;
    const partes = [];
    while (offset + 12 <= bytes.length) {
        const tamanho = bytes.readUInt32BE(offset);
        const tipoChunk = bytes.toString('ascii', offset + 4, offset + 8);
        const dados = bytes.subarray(offset + 8, offset + 8 + tamanho);
        if (tipoChunk === 'IHDR') {
            largura = dados.readUInt32BE(0);
            altura = dados.readUInt32BE(4);
            profundidade = dados[8];
            tipo = dados[9];
        }
        if (tipoChunk === 'IDAT') partes.push(dados);
        offset += tamanho + 12;
        if (tipoChunk === 'IEND') break;
    }
    const canais = ({ 0: 1, 2: 3, 4: 2, 6: 4 })[tipo];
    if (!largura || !altura || profundidade !== 8 || !canais)
        throw new Error('PNG de captura deve usar canais de 8 bits');
    const stride = largura * canais;
    const comprimido = inflateSync(Buffer.concat(partes));
    const pixels = Buffer.alloc(stride * altura);
    let entrada = 0;
    for (let y = 0; y < altura; y += 1) {
        const filtro = comprimido[entrada++];
        for (let x = 0; x < stride; x += 1) {
            const bruto = comprimido[entrada++];
            const esquerda = x >= canais ? pixels[y * stride + x - canais] : 0;
            const cima = y ? pixels[(y - 1) * stride + x] : 0;
            const canto = y && x >= canais ? pixels[(y - 1) * stride + x - canais] : 0;
            let previsao = 0;
            if (filtro === 1) previsao = esquerda;
            if (filtro === 2) previsao = cima;
            if (filtro === 3) previsao = Math.floor((esquerda + cima) / 2);
            if (filtro === 4) previsao = paeth(esquerda, cima, canto);
            if (filtro > 4) throw new Error('filtro PNG inválido');
            pixels[y * stride + x] = (bruto + previsao) & 255;
        }
    }
    const cor = tipo === 0 || tipo === 4 ? 1 : 3;
    const alpha = canais === 2 || canais === 4;
    const cores = Buffer.alloc(largura * altura * cor);
    const mascara = alpha ? Buffer.alloc(largura * altura) : null;
    for (let i = 0, pixel = 0; i < largura * altura; i += 1, pixel += canais) {
        pixels.copy(cores, i * cor, pixel, pixel + cor);
        if (mascara) mascara[i] = pixels[pixel + cor];
    }
    return { width: largura, height: altura, color: deflateSync(cores),
        alpha: mascara && deflateSync(mascara), colors: cor };
}

function paeth(a, b, c) {
    const p = a + b - c;
    const da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
    return da <= db && da <= dc ? a : db <= dc ? b : c;
}

// Porta de apps/daemon/src/deck-export.ts:204.
function criarPdfDeCapturas(slides) {
    const objetos = [];
    const adicionar = (conteudo) => { objetos.push(conteudo); return objetos.length; };
    const catalogo = adicionar('');
    const paginasId = adicionar('');
    const paginas = [];
    for (let i = 0; i < slides.length; i += 1) {
        const slide = slides[i];
        const jpeg = slide.mimeType === 'image/jpeg' || slide.jpeg === true;
        let largura, altura, imagem, filtro, espaco, mascara;
        if (jpeg) {
            ({ width: largura, height: altura } = dimensoesJpeg(slide.bytes || slide.buffer));
            imagem = slide.bytes || slide.buffer;
            filtro = '/DCTDecode';
            espaco = '/DeviceRGB';
        } else {
            const png = decodificarPng(slide.bytes || slide.buffer);
            ({ width: largura, height: altura } = png);
            imagem = png.color;
            filtro = '/FlateDecode';
            espaco = png.colors === 1 ? '/DeviceGray' : '/DeviceRGB';
            if (png.alpha) {
                const mascaraDict = `<< /Type /XObject /Subtype /Image /Width ${largura}`
                    + ` /Height ${altura} /ColorSpace /DeviceGray /BitsPerComponent 8`;
                const mascaraStream = ` /Filter /FlateDecode /Length ${png.alpha.length}`
                    + ` >>\nstream\n${png.alpha.toString('binary')}\nendstream`;
                mascara = adicionar(mascaraDict + mascaraStream);
            }
        }
        const proporcao = largura / altura;
        const pageW = proporcao >= 1 ? 960 : 960 * proporcao;
        const pageH = proporcao >= 1 ? 960 / proporcao : 960;
        const imageDict = `<< /Type /XObject /Subtype /Image /Width ${largura}`
            + ` /Height ${altura} /ColorSpace ${espaco} /BitsPerComponent 8`;
        const imageOptions = ` /Filter ${filtro}${mascara ? ` /SMask ${mascara} 0 R` : ''}`
            + ` /Length ${imagem.length} >>`;
        const imageStream = `\nstream\n${imagem.toString('binary')}\nendstream`;
        const imageId = adicionar(imageDict + imageOptions + imageStream);
        const content = Buffer.from(`q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q`);
        const contentId = adicionar(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
        const pageDict = `<< /Type /Page /Parent ${paginasId} 0 R`;
        const pageBox = ` /MediaBox [0 0 ${pageW} ${pageH}]`;
        const pageResources = ` /Resources << /XObject << /Im0 ${imageId} 0 R >> >>`;
        const pageContent = ` /Contents ${contentId} 0 R >>`;
        const pageId = adicionar(pageDict + pageBox + pageResources + pageContent);
        paginas.push(pageId);
    }
    objetos[catalogo - 1] = `<< /Type /Catalog /Pages ${paginasId} 0 R >>`;
    objetos[paginasId - 1] = `<< /Type /Pages /Kids [${paginas.map((id) => `${id} 0 R`).join(' ')}] /Count ${paginas.length} >>`;
    let pdf = '%PDF-1.7\n%âãÏÓ\n';
    const offsets = [0];
    objetos.forEach((objeto, i) => {
        offsets.push(Buffer.byteLength(pdf, 'binary'));
        pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    });
    const xref = Buffer.byteLength(pdf, 'binary');
    pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
    for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
    pdf += `trailer\n<< /Size ${objetos.length + 1} /Root ${catalogo} 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return Buffer.from(pdf, 'binary');
}
// Porta de apps/daemon/src/import-export-routes.ts:1499.
export async function buildVectorPdf({ html, windowExporter, fileName }) {
    if (typeof windowExporter !== 'function') {
        const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-estudio-pdf-'));
        const destino = fileName || path.join(pasta, 'documento.pdf');
        try {
            const exportador = criarExportador();
            const resultado = await exportador.pdf(html, destino, { medirQualidade: false });
            return { ...resultado, bytes: fs.readFileSync(destino), rasterize: false };
        }
        finally {
            fs.rmSync(pasta, { recursive: true, force: true });
        }
    }
    return windowExporter({ html, fileName, printBackground: true, preferCSSPageSize: true, rasterize: false });
}

// Porta de apps/daemon/src/pdf-export.ts:25.
export async function buildDesktopPdfExportInput(options) {
    const projectDir = path.resolve(options.projectDir);
    const file = path.resolve(projectDir, options.fileName);
    if (!file.startsWith(`${projectDir}${path.sep}`))
        throw new Error('arquivo fora do projeto');
    let parent = projectDir;
    for (const segment of path.relative(projectDir, file).split(path.sep).slice(0, -1)) {
        parent = path.join(parent, segment);
        if (fs.existsSync(parent) && fs.lstatSync(parent).isSymbolicLink())
            throw new Error('link simbólico recusado');
    }
    let html = options.sourceHtml;
    if (html === undefined) {
        const stat = fs.lstatSync(file);
        if (stat.isSymbolicLink() || !stat.isFile())
            throw new Error('arquivo do projeto não é regular');
        html = fs.readFileSync(file, 'utf8');
    }
    const base = `${pathToFileURL(`${projectDir}${path.sep}`).href}`;
    const titulo = typeof options.title === 'string' && options.title.trim()
        ? options.title.trim()
        : path.posix.basename(options.fileName).replace(/\.[^.]+$/, '') || 'artifact';
    const safeName = titulo.replace(/[^\w.\-]+/g, '-')
        .replace(/^-+|-+$/g, '').slice(0, 60) || 'artifact';
    return {
        baseHref: base,
        deck: options.deck === true,
        defaultFilename: `${safeName}.pdf`,
        html,
        title: titulo,
    };
}

// Porta de apps/daemon/src/export-cli-request.ts:18.
export function resolveExportCliDeckMode(options) {
    const explicitDeck = options.deck === true;
    const explicitPage = options.page === true || options.noDeck === true;
    if (explicitDeck && explicitPage) {
        throw new Error('--deck cannot be combined with --page or --no-deck');
    }
    if (options.format === 'html' && (explicitDeck || explicitPage)) {
        throw new Error('--deck/--page/--no-deck is not valid with --format html');
    }
    if (options.format === 'pptx') {
        if (explicitPage) {
            throw new Error('--page/--no-deck is not valid with --format pptx');
        }
        return true;
    }
    if (explicitDeck) {
        return true;
    }
    if (explicitPage) {
        return false;
    }
    return undefined;
}
// Porta de apps/daemon/src/export-cli-request.ts:36.
export function buildExportCliRequestBody(options) {
    const deck = options.format === 'pptx' ? true : options.deck;
    return {
        fileName: options.fileName,
        // PPTX is deck-only. PDF/image omit deck by default for auto-detection.
        ...(deck !== undefined ? { deck } : {}),
        ...(options.format === 'image' && options.imageFormat
            ? { imageFormat: options.imageFormat }
            : {}),
        ...(options.title ? { title: options.title } : {}),
    };
}
export function buildExportManifest({ entry, files = [], output = 'html', dependencies = [] }) {
    const localFiles = files.filter((f) => typeof f === 'string' || (f && typeof f.path === 'string'));
    const supporting = localFiles.map((file) => {
        const item = typeof file === 'string' ? { path: file } : file;
        const role = typeof file === 'string'
            ? 'supporting'
            : file.role || (file.asset ? 'asset' : 'supporting');
        return { path: item.path, role };
    });
    return { version: 1, output, files: [{ path: entry, role: 'entry' }, ...supporting], dependencies };
}

// Porta de apps/daemon/src/import-export-routes.ts:1839.
export function buildProjectExportManifest({ project, projectId, files = [] }) {
    if (typeof projectId !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(projectId)) {
        throw Object.assign(new Error('invalid project id'), { status: 400 });
    }
    if (project?.importedFolder && project?.sandboxMode) {
        throw Object.assign(
            new Error('imported-folder projects are unavailable in OD_SANDBOX_MODE'),
            { status: 400 },
        );
    }
    const sortedFiles = [...files].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const filesByName = new Map(sortedFiles.map((file) => [file.name, file]));
    const reasons = new Map();
    const supportingNames = new Set();
    const artifactNames = new Set();
    const artifacts = [];
    const note = (name, reason) => {
        if (typeof name !== 'string' || !filesByName.has(name)) return;
        if (!reasons.has(name)) reasons.set(name, new Set());
        reasons.get(name).add(reason);
    };
    for (const file of sortedFiles) {
        const manifest = file.artifactManifest && typeof file.artifactManifest === 'object'
            ? file.artifactManifest : null;
        if (!manifest || isInferredArtifactManifest(manifest)) continue;
        artifactNames.add(file.name);
        note(file.name, 'artifact-manifest');
        const artifactSupporting = new Set();
        const addReference = (ref, reason, options = {}) => {
            const ownerRelative = normalizeManifestProjectRef(ref, file.name);
            const projectRoot = normalizeManifestProjectRef(ref, '');
            const candidates = options.preferProjectRoot
                ? [projectRoot, ownerRelative]
                : [ownerRelative, ...(options.allowProjectRootFallback ? [projectRoot] : [])];
            const normalized = candidates.find((candidate) => candidate && filesByName.has(candidate));
            if (!normalized || normalized === file.name) return;
            supportingNames.add(normalized);
            artifactSupporting.add(normalized);
            note(normalized, reason);
        };
        addReference(manifest.entry, 'artifact-entry', { preferProjectRoot: true });
        if (typeof manifest.primary === 'string') {
            addReference(manifest.primary, 'artifact-primary', { preferProjectRoot: true });
        }
        if (Array.isArray(manifest.supportingFiles)) {
            for (const ref of manifest.supportingFiles) {
                addReference(ref, 'artifact-supporting-file', { allowProjectRootFallback: true });
            }
        }
        artifacts.push({
            file: file.name,
            title: typeof manifest.title === 'string' && manifest.title.trim()
                ? manifest.title : file.name,
            kind: typeof manifest.kind === 'string' ? manifest.kind : (file.artifactKind ?? null),
            renderer: typeof manifest.renderer === 'string' ? manifest.renderer : null,
            status: typeof manifest.status === 'string' ? manifest.status : null,
            exports: Array.isArray(manifest.exports)
                ? manifest.exports.filter((value) => typeof value === 'string') : [],
            supportingFiles: [...artifactSupporting].sort((a, b) => a.localeCompare(b)),
            updatedAt: typeof manifest.updatedAt === 'string' ? manifest.updatedAt : null,
        });
    }
    const entryFile = chooseProjectExportEntry(project, sortedFiles, filesByName);
    note(entryFile, 'project-entry-file');
    return {
        schema: 'open-design.project-export-manifest.v1',
        projectId,
        projectName: typeof project?.name === 'string' ? project.name : null,
        generatedAt: new Date().toISOString(),
        entryFile,
        files: sortedFiles.map((file) => ({
            ...file,
            included: true,
            role: roleForProjectExportFile(file, { entryFile, artifactNames, supportingNames }),
            reasons: [...(reasons.get(file.name) ?? new Set(['visible-project-file']))]
                .sort((a, b) => a.localeCompare(b)),
        })),
        artifacts,
    };
}

function isInferredArtifactManifest(manifest) {
    return manifest?.metadata && typeof manifest.metadata === 'object'
        && manifest.metadata.inferred === true;
}

function chooseProjectExportEntry(project, files, filesByName) {
    const metadataEntry = typeof project?.metadata?.entryFile === 'string'
        ? project.metadata.entryFile : null;
    if (metadataEntry && filesByName.has(metadataEntry)) return metadataEntry;
    for (const file of files) {
        const manifest = file.artifactManifest;
        if (!manifest || typeof manifest !== 'object' || isInferredArtifactManifest(manifest)) continue;
        if (manifest.primary === true) return file.name;
        for (const ref of [manifest.primary, manifest.entry]) {
            const rootRef = normalizeManifestProjectRef(ref, '');
            if (rootRef && filesByName.has(rootRef)) return rootRef;
            const ownerRef = normalizeManifestProjectRef(ref, file.name);
            if (ownerRef && filesByName.has(ownerRef)) return ownerRef;
        }
    }
    return files.find((file) => /(^|\/)index\.html?$/i.test(file.name))?.name
        ?? files.find((file) => file.kind === 'html')?.name
        ?? files[0]?.name ?? null;
}

function normalizeManifestProjectRef(ref, ownerFile) {
    if (typeof ref !== 'string' || !ref.trim()) return null;
    const value = ref.trim();
    if (value.includes('\0') || value.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
    const ownerDir = path.posix.dirname(ownerFile);
    const joined = ownerDir === '.' ? value : `${ownerDir}/${value}`;
    const normalized = path.posix.normalize(joined).replace(/^\.\//, '');
    if (!normalized || normalized === '.' || normalized.startsWith('../')) return null;
    if (normalized.split('/').some((segment) => segment === '..' || segment === '.')) return null;
    return normalized;
}

function roleForProjectExportFile(file, refs) {
    if (file.name === refs.entryFile) return 'entry';
    if (refs.artifactNames.has(file.name)) return 'artifact';
    if (refs.supportingNames.has(file.name)) return 'supporting';
    if (['image', 'video', 'audio'].includes(file.kind)) return 'asset';
    if (['code', 'text'].includes(file.kind)) return 'source';
    return 'other';
}

// Porta de apps/daemon/src/import-export-routes.ts:810.
export function buildStandaloneHtmlExportResponse({
    projectDir,
    fileName,
    title,
    versionId,
    readFile = fs.readFileSync,
    stat = fs.lstatSync,
    bundle = bundleStandaloneHtml,
}) {
    const errorResponse = (status, code, message, details) => ({
        status,
        headers: {},
        body: { error: { code, message, ...(details ? { details } : {}) } },
    });
    const name = typeof fileName === 'string' ? fileName.trim() : '';
    if (!name) return errorResponse(400, 'BAD_REQUEST', 'fileName required');
    if (typeof versionId === 'string' && versionId.trim()) {
        return errorResponse(
            409,
            'CONFLICT',
            'standalone HTML cannot export a historical entry with current project dependencies',
            { kind: 'historical-dependency-snapshot-unavailable' },
        );
    }

    const root = path.resolve(projectDir);
    const absolute = path.resolve(root, name);
    if (!absolute.startsWith(`${root}${path.sep}`)) {
        return errorResponse(400, 'BAD_REQUEST', 'invalid HTML entry path');
    }
    let entryStat;
    try {
        let cursor = root;
        for (const part of path.relative(root, absolute).split(path.sep)) {
            cursor = path.join(cursor, part);
            if (stat(cursor).isSymbolicLink()) {
                return errorResponse(400, 'BAD_REQUEST', 'HTML entry cannot traverse a symbolic link');
            }
        }
        entryStat = stat(absolute);
    }
    catch (error) {
        if (error.code === 'ENOENT') {
            return errorResponse(404, 'FILE_NOT_FOUND', `HTML entry not found: ${name}`);
        }
        return errorResponse(400, 'BAD_REQUEST', error.message || String(error));
    }
    if (!entryStat.isFile()) {
        return errorResponse(400, 'BAD_REQUEST', 'HTML entry is not a regular file');
    }
    if (entryStat.size > MAX_STANDALONE_ENTRY_BYTES) {
        return errorResponse(
            413,
            'PAYLOAD_TOO_LARGE',
            `owner html ${entryStat.size} bytes exceeds ${MAX_STANDALONE_ENTRY_BYTES}`,
            { kind: 'limit-exceeded', limit: 'entryBytes' },
        );
    }
    if (!/\.html?$/iu.test(name)) {
        return errorResponse(415, 'UNSUPPORTED_MEDIA_TYPE', 'standalone export only supports HTML entry files');
    }

    try {
        let entryPath = name.replace(/\\/gu, '/').replace(/^\/+/, '');
        let html = readFile(absolute).toString('utf8');
        if (/<script\b[^>]*\btype\s*=\s*["']module["'][^>]*\bsrc\s*=\s*["']\/src\/[^"']+["'][^>]*>\s*<\/script>/iu.test(html)) {
            const ownerDir = path.posix.dirname(entryPath);
            const distPath = ownerDir === '.' ? 'dist/index.html' : `${ownerDir}/dist/index.html`;
            const distFile = path.resolve(root, distPath);
            try {
                const distStat = stat(distFile);
                if (!distStat.isFile()) {
                    const error = new Error(`EISDIR: ${distPath}`);
                    error.code = 'EISDIR';
                    throw error;
                }
                if (distStat.size <= MAX_STANDALONE_ENTRY_BYTES) {
                    html = readFile(distFile).toString('utf8')
                        .replace(/\b(href|src)=(['"])\/assets\//giu, '$1=$2assets/');
                    entryPath = distPath;
                }
            }
            catch (error) {
                if (error.code !== 'ENOENT') throw error;
            }
        }
        const readAsset = (projectPath) => {
            const assetPath = path.resolve(root, projectPath);
            if (!assetPath.startsWith(`${root}${path.sep}`)) {
                throw new StandaloneHtmlExportError(
                    `Project path escapes the root: ${projectPath}`,
                    'path-outside-project',
                    projectPath,
                    [projectPath],
                );
            }
            let cursor = root;
            try {
                for (const part of path.relative(root, assetPath).split(path.sep)) {
                    cursor = path.join(cursor, part);
                    if (stat(cursor).isSymbolicLink()) {
                        throw new Error(`dependency cannot traverse a symbolic link: ${projectPath}`);
                    }
                }
                const assetStat = stat(assetPath);
                if (!assetStat.isFile()) return null;
                const buffer = readFile(assetPath);
                return { buffer, size: buffer.length, mime: 'application/octet-stream' };
            }
            catch (error) {
                if (error.code === 'ENOENT') return null;
                throw error;
            }
        };
        const result = bundle({ projectDir: root, entryPath, html, readAsset });
        const titleBase = typeof title === 'string' && title.trim()
            ? title.trim()
            : path.basename(name, path.extname(name)) || 'artifact';
        const safeTitle = titleBase.replace(/[\\/\0-\x1f\x7f]+/gu, ' ')
            .replace(/\s+/gu, '-').trim();
        const filename = `${safeTitle || 'artifact'}.html`;
        const ascii = filename.replace(/[^\x20-\x7e]/gu, '_').replace(/"/gu, '_');
        return {
            status: 200,
            headers: {
                'Content-Security-Policy': 'sandbox allow-scripts',
                'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
                'X-Open-Design-External-Dependencies': String(result.externalDependencies.length),
                'Content-Type': 'text/html; charset=utf-8',
            },
            body: result.html,
        };
    }
    catch (error) {
        if (error instanceof StandaloneHtmlExportError || error?.name === 'StandaloneHtmlExportError') {
            const details = {
                kind: error.kind,
                ...(error.dependency ? { dependency: error.dependency } : {}),
                ...(error.chain.length ? { chain: error.chain } : {}),
                ...(error.limit ? { limit: error.limit } : {}),
            };
            if (error.kind === 'limit-exceeded') {
                return errorResponse(413, 'PAYLOAD_TOO_LARGE', error.message, details);
            }
            const validation = error.kind === 'missing-local-dependency'
                || error.kind === 'invalid-source';
            return errorResponse(
                validation ? 422 : 400,
                validation ? 'VALIDATION_FAILED' : 'BAD_REQUEST',
                error.message,
                details,
            );
        }
        return errorResponse(400, 'BAD_REQUEST', error.message || String(error));
    }
}

// Porta de apps/daemon/src/export-cli-routing.ts: exporta pelo backend adequado.
export function exportRoutePath(format) {
    if (format === 'html') return 'export/html';
    if (format === 'pptx') return 'export/pptx';
    if (format === 'image') return 'export/image';
    return 'export/pdf-image';
}

export async function exportArtifact({ html, projectDir, entry = 'index.html', format = 'html', renderer = {}, outputPath }) {
    const kind = String(format).toLowerCase();
    if (kind === 'html') {
        const bundled = bundleStandaloneHtml({ html, projectDir, entry });
        if (outputPath)
            fs.writeFileSync(outputPath, bundled.html, { mode: 0o600 });
        return { format: kind, ...bundled, manifest: buildExportManifest({ entry, dependencies: bundled.dependencies }) };
    }
    const input = buildDesktopDeckRenderInput({ html, baseHref: `file://${path.resolve(projectDir)}/` });
    if (kind === 'pdf' && typeof renderer.renderSlides !== 'function') {
        const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-estudio-pdf-'));
        const destino = outputPath || path.join(pasta, 'documento.pdf');
        try {
            const exportador = renderer.exportador || criarExportador();
            const resultado = await exportador.pdf(input.html, destino, { medirQualidade: false });
            const bytes = fs.readFileSync(destino);
            return { format: kind, ...resultado, bytes, manifest: buildExportManifest({ entry, output: kind }) };
        }
        finally {
            fs.rmSync(pasta, { recursive: true, force: true });
        }
    }
    const slides = await renderizarPaginas(input.html, { projetoDir: projectDir, renderer });
    const capturas = slides.every((slide) => Buffer.isBuffer(slide.bytes))
        ? slides
        : decodeSlideDataUrls(slides);
    const bytes = kind === 'pdf' ? await buildScreenshotPdf(capturas, renderer)
        : kind === 'pptx' ? await buildScreenshotPptx(capturas, renderer)
            : kind === 'png' ? capturas[0]?.bytes : null;
    if (!bytes)
        throw new Error(`formato de exportação não suportado: ${kind}`);
    if (outputPath)
        fs.writeFileSync(outputPath, bytes, { mode: 0o600 });
    return { format: kind, bytes, manifest: buildExportManifest({ entry, output: kind }) };
}
// Porta de apps/daemon/src/import-export-routes.ts:367; importa uma pasta local
// para a cópia gerenciada do projeto, limitada às raízes explicitamente liberadas.
export function importProjectFolder({
    sourceDir,
    files,
    projectDir,
    allowedRoots = [],
    maxFiles = 1000,
    maxBytes = 64 * 1024 * 1024,
}) {
    // porta de apps/daemon/src/import-export-routes.ts:367; aceita arquivos relativos da seleção no navegador.
    if (Array.isArray(files)) {
        fs.rmSync(path.join(projectDir, '.od-frames'), { recursive: true, force: true });
        const imported = [];
        let totalBytes = 0;
        for (const entry of files) {
            const rel = String(entry?.name || '').replace(/\\/g, '/');
            const segments = rel.split('/');
            if (!rel || path.posix.isAbsolute(rel) || path.win32.isAbsolute(rel)
                || path.win32.parse(rel).root
                || segments.some((part) => !part || part === '.' || part === '..')) {
                throw new Error('caminho de arquivo inválido');
            }
            if (segments.some((part) => part.startsWith('.'))) continue;
            if (imported.length >= maxFiles) throw new Error(`importação excede ${maxFiles} arquivos`);
            const bytes = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content || '', 'base64');
            totalBytes += bytes.length;
            if (totalBytes > maxBytes) throw new Error(`importação excede ${maxBytes} bytes`);
            const dest = path.join(projectDir, ...segments);
            fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
            fs.writeFileSync(dest, bytes, { flag: 'wx', mode: 0o600 });
            imported.push(segments.join('/'));
        }
        return { imported };
    }
    const root = path.resolve(sourceDir);
    const imported = [];
    let totalBytes = 0;
    const isAllowed = allowedRoots.some((allowed) => {
        const allowedPath = path.resolve(allowed);
        return root === allowedPath
            || root.startsWith(`${allowedPath}${path.sep}`);
    });
    if (!isAllowed)
        throw new Error('origem de importação não está em raiz autorizada');
    const rootStat = fs.lstatSync(root);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
        throw new Error('origem de importação precisa ser pasta local regular');
    }
    const visit = (dir) => {
        for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
            if (d.name.startsWith('.') || d.isSymbolicLink())
                continue;
            const abs = path.join(dir, d.name);
            const rel = path.relative(root, abs);
            if (d.isDirectory())
                visit(abs);
            else {
                if (imported.length >= maxFiles)
                    throw new Error(`importação excede ${maxFiles} arquivos`);
                const st = fs.lstatSync(abs);
                if (!st.isFile() || st.isSymbolicLink())
                    continue;
                totalBytes += st.size;
                if (totalBytes > maxBytes) {
                    throw new Error(`importação excede ${maxBytes} bytes`);
                }
                const dest = path.join(projectDir, rel);
                fs.mkdirSync(path.dirname(dest), {
                    recursive: true,
                    mode: 0o700,
                });
                fs.copyFileSync(abs, dest, fs.constants.COPYFILE_EXCL);
                imported.push(rel);
            }
        }
    };
    visit(root);
    return { imported };
}
// Porta de apps/daemon/src/document-preview.ts:32.
export function buildDocumentPreview(file, dependencies = {}) {
    return buildDocumentPreviewOd(file, {
        kindFor: kindForArtifactPath,
        execFile: dependencies.execFile || promisifyExecFile,
        ...dependencies,
    });
}
