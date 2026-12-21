// Implementação nativa Onda 2. Portes referenciados por função, conforme a fonte Open Design 0.25.1.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { recusa } from '../onda2/comum.mjs';
import { parseFrontmatter } from './sistemas/frontmatter.mjs';
import { extractSwiftColors } from './sistemas/swift-colors.mjs';
import { buildDesignTokenContract as buildTokenContract, validateDesignTokenOutputs as validateTokenOutputs,
  createDesignTokenEvidenceCollector as createEvidenceCollector } from './sistemas/tokens.mjs';
import { collectDesignSystemSourceContext as collectSourceContext,
  mergeSourceContextIntoInput as mergeSourceContext } from './sistemas/source-context.mjs';
import { importLocalDesignSystemProject as importLocalProject } from './sistemas/import-local.mjs';
import { resolveCraftRequirements, loadCraftSections } from './sistemas/craft.mjs';
import { didRunCreateDesignSystemFile } from './sistemas/run-artifacts.mjs';
export { resolveDesignSystemAssets } from './sistemas/assets.mjs';
import { prefetchBrand } from './marca/prefetch.mjs';
export { prefetchBrand } from './marca/prefetch.mjs';
import { validateBrand } from './marca/validate.mjs';
import { brandFromDesignMd } from './marca/design-md-input.mjs';
import { selfHostGoogleFonts } from './marca/fonts.mjs';
import { brandSystemDir, rebuildSystem as rebuildSystemImpl } from './marca/rebuild-system.mjs';
import { extractBrandFromHtml as extractBrandFromHtmlCore } from './marca/extract-html.mjs';
import { writeBrandKitPreview } from './marca/kit-render.mjs';
import {
  brandExtractionPrompt,
  continueBrandExtraction as continueBrandExtractionImpl,
  programmaticExtractionAttemptIsCurrent,
  throwIfProgrammaticExtractionNotCurrent,
  reconcileProgrammaticExtractionTranscript,
  renderBrandPreviewIntoProject as renderBrandPreviewIntoProjectImpl,
  startBrandExtraction as startBrandExtractionImpl,
} from './marca/start-extraction.mjs';
import { prefetchFromHtml } from './marca/prefetch.mjs';
import { brandGuideMd } from './marca/design-md.mjs';
import { getProject, openEstudioProjectDb, updateProject } from './marca/projetos-db.mjs';
import { bindBrandProjectIntoRequestWorkspace } from './marca/bind-project-workspace.mjs';
import { finalizeBrand as finalizeBrandImpl } from './marca/finalize.mjs';
import { brandFromMaterial } from './marca/provisional.mjs';
import { createDesignSystemGenerationJobStore as createGenerationJobStore } from './sistemas/jobs.mjs';
import { reflowBrandToMemory } from './marca/memoria.mjs';
import { criarMemoriaEstudio } from './od/memoria.mjs';
import { patchMeta, resolveBrandFile } from './marca/store.mjs';
export { brandToMemoryEntries, reflowBrandToMemory } from './marca/memoria.mjs';
export { selfHostGoogleFonts } from './marca/fonts.mjs';
export { brandFromDesignMd } from './marca/design-md-input.mjs';
export { validateBrand } from './marca/validate.mjs';

export { parseFrontmatter } from './sistemas/frontmatter.mjs';
export { buildTokenContract as buildDesignTokenContract, validateTokenOutputs as validateDesignTokenOutputs,
  createEvidenceCollector as createDesignTokenEvidenceCollector };
export function collectDesignSystemSourceContext(input={}, options={}) {
  if (Array.isArray(input.files)) return collectDesignSystemSourceContextLegacy(input);
  return collectSourceContext(input,options);
}
export { mergeSourceContext as mergeSourceContextIntoInput };
export { resolveCraftRequirements, loadCraftSections } from './sistemas/craft.mjs';
export { didRunCreateDesignSystemFile } from './sistemas/run-artifacts.mjs';
export { checkPromptArgvBudget, checkWindowsCmdShimCommandLineBudget, checkWindowsDirectExeCommandLineBudget } from './sistemas/prompt-budget.mjs';
export { brandToDesignMd } from './marca/design-md.mjs';
export { safeFetch } from './marca/safe-fetch.mjs';
export { ensureImageryFallback, findImageRefs, imageSize, adoptExistingImagery,
  harvestSiteImagery } from './marca/imagery-fallback.mjs';
import { checkPromptArgvBudget, checkWindowsCmdShimCommandLineBudget, checkWindowsDirectExeCommandLineBudget } from './sistemas/prompt-budget.mjs';
import { brandToDesignMd as brandToDesignMdImpl } from './marca/design-md.mjs';
import { criarCatalogoDesignSystems } from './sistemas/catalogo.mjs';
import {
  createUserDesignSystem,
  deleteUserDesignSystem,
  filterGeneratedWritesPreservingUserEdits,
  readUserDesignSystemFile,
  syncUserDesignSystemAssetsFromFiles,
  updateUserDesignSystem,
} from './sistemas/usuario.mjs';
export { criarCatalogoDesignSystems } from './sistemas/catalogo.mjs';
export {
  createUserDesignSystem,
  deleteUserDesignSystem,
  filterGeneratedWritesPreservingUserEdits,
  readUserDesignSystemFile,
  syncUserDesignSystemAssetsFromFiles,
  updateUserDesignSystem,
} from './sistemas/usuario.mjs';

const LIMITE = 20 * 1024 * 1024, MAX_ARQUIVOS = 2000;
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const HEX = /^#[\da-f]{3,8}$/i;
const MIME = { '.md':'text/markdown; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8' };
const seguroRel = p => { if(typeof p!=='string'||!p||p.includes('\0')||p.includes('\\')||path.isAbsolute(p)||p.split('/').some(x=>!x||x==='..'||x==='.')||/^[a-z]:/i.test(p)) recusa(400,'caminho inválido'); return p; };
const contido = (root,p) => { const abs=path.resolve(root,seguroRel(p)); if(!abs.startsWith(path.resolve(root)+path.sep)) recusa(403,'caminho fora da raiz'); return abs; };
function semLinks(root,p){ let cur=root; try{if(fs.lstatSync(root).isSymbolicLink())recusa(403,'link simbólico recusado');}catch(e){if(e.code!=='ENOENT')throw e;} for(const part of path.relative(root,p).split(path.sep)){cur=path.join(cur,part);try{if(fs.lstatSync(cur).isSymbolicLink())recusa(403,'link simbólico recusado');}catch(e){if(e.code!=='ENOENT')throw e;}} }
function listarFicheiros(root, {max=MAX_ARQUIVOS}={}) { const out=[]; const walk=(dir,rel='')=>{for(const ent of fs.readdirSync(dir,{withFileTypes:true})){if(ent.name==='node_modules'||ent.name==='.git')continue;const r=rel?`${rel}/${ent.name}`:ent.name,p=path.join(dir,ent.name);if(ent.isSymbolicLink())continue;if(ent.isDirectory())walk(p,r);else if(ent.isFile()){out.push({path:r,size:fs.statSync(p).size});if(out.length>max)recusa(413,'arquivo demais');}}};if(fs.existsSync(root))walk(root);return out; }

// porta de apps/daemon/src/design-systems/frontmatter.ts:1



// porta de apps/daemon/src/design-systems/index.ts:4208
export function extractSwatches(raw = '') {
  const colors = [];
  const seen = new Set();
  const push = (name, value) => {
    const cleanName = name.replace(/[*_`]+/g, '').replace(/\s+/g, ' ')
      .trim().toLowerCase();
    let hex = value.trim().toLowerCase();
    if (!HEX.test(hex) || cleanName.length > 60) return;
    if (hex.length === 4) hex = `#${[...hex.slice(1)].map(c => c + c).join('')}`;
    if (hex.length === 5) hex = `#${[...hex.slice(1)].map(c => c + c).join('')}`;
    if (hex.length !== 7 && hex.length !== 9) return;
    const key = `${cleanName}|${hex}`;
    if (seen.has(key)) return;
    seen.add(key);
    colors.push({ name: cleanName, value: hex });
  };
  const forms = [
    /^[\s>*-]*([A-Za-z][A-Za-z0-9 /&()+_-]{1,40}?)\s*[:：]?\s*\**\s*[:：]?\s*`?(#[0-9a-fA-F]{3,8})/gm,
    /\*\*([A-Za-z][A-Za-z0-9 /&()+_-]{1,40}?)\*\*\s*\(?\s*`?(#[0-9a-fA-F]{3,8})/g,
  ];
  for (const pattern of forms) {
    let match;
    while ((match = pattern.exec(raw)) !== null) push(match[1], match[2]);
  }
  const rows = /^[ \t]*\|(.+)\|[ \t]*$/gm;
  let match;
  while ((match = rows.exec(raw)) !== null) {
    const cells = match[1].split('|').map(cell => cell.trim());
    const hexCell = cells.find(cell => /#[\da-f]{3,8}\b/i.test(cell));
    if (!hexCell) continue;
    const hex = hexCell.match(/#[\da-f]{3,8}/i)?.[0];
    const label = cells.find(cell => cell && !HEX.test(cell) && !/^[-:\s]+$/.test(cell));
    if (hex) push(label || '', hex);
  }
  for(const token of extractSwiftColors(raw))push(token.name,token.hex);
  return colors.length ? pickSwatchRow(colors).values : [];
}
// porta de apps/daemon/src/design-systems/index.ts:4260
export function pickSwatchRow(colors) {
  const pick = hints => {
    for (const hint of hints) {
      const found = colors.find(color => color.name.includes(hint));
      if (found) return found.value;
    }
    return null;
  };
  const isNeutral = hex => {
    if (!/^#[0-9a-f]{6}$/.test(hex)) return false;
    const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    return Math.max(...channels) - Math.min(...channels) < 10;
  };
  const bgHit = pick(['page background', 'background', 'canvas', 'paper', 'surface']);
  const fgHit = pick(['heading', 'foreground', 'ink', 'fg', 'text', 'navy', 'graphite']);
  const accentHit = pick(['primary brand', 'brand primary', 'accent', 'brand', 'primary']);
  const supportHit = pick(['border', 'divider', 'rule', 'muted', 'secondary', 'subtle']);
  const bg = bgHit ?? '#ffffff';
  const fg = fgHit ?? '#111111';
  const accent = accentHit ?? colors.find(c => !isNeutral(c.value))?.value
    ?? colors[0]?.value ?? '#888888';
  const support = supportHit ?? colors.find(c => isNeutral(c.value)
    && c.value !== bg && c.value !== fg)?.value ?? '#cccccc';
  return {
    values: [bg, support, fg, accent],
    filledAllSlots: Boolean(bgHit && fgHit && accentHit && supportHit),
  };
}

// porta de apps/daemon/src/design-systems/token-contract.ts:142
function buildDesignTokenContractLegacy(sourceTokens={}){const entries=Object.entries(sourceTokens), tokens={};for(const [k,v] of entries){const key=k.startsWith('--')?k:`--${k.replace(/[A-Z]/g,m=>'-'+m.toLowerCase()).replaceAll('_','-')}`;if(typeof v==='string'&&v.trim())tokens[key]=v.trim();}const required=['--color-background','--color-foreground','--color-primary','--font-sans','--radius'];const missing=required.filter(k=>!(k in tokens));const css=':root {\n'+Object.entries(tokens).map(([k,v])=>`  ${k}: ${v};`).join('\n')+'\n}\n';return{tokensCss:css,report:{grade:missing.length?'needs-review':'usable',score:Math.round(100*(required.length-missing.length)/required.length),missing,tokenCount:Object.keys(tokens).length}};}
// porta de apps/daemon/src/design-systems/token-contract.ts:171
function validateDesignTokenOutputsLegacy(outputs={},contract={}){const css=String(outputs.css||outputs.tokensCss||Object.values(outputs).filter(x=>typeof x==='string').join('\n')),contractCss=String(contract.tokensCss||''),allowed=new Set([...contractCss.matchAll(/(--[\w-]+)\s*:/g)].map(m=>m[1])),used=[...css.matchAll(/var\((--[\w-]+)/g)].map(m=>m[1]),undefined=[...new Set(used.filter(x=>!allowed.has(x)))],allowedColors=new Set([...contractCss.matchAll(/:\s*(#[\da-f]{3,8})\s*;/gi)].map(m=>m[1].toLowerCase())),rawColors=[...new Set([...css.matchAll(/#[\da-f]{3,8}\b/gi)].map(m=>m[0].toLowerCase()))],outsideColors=rawColors.filter(x=>!allowedColors.has(x)),errors=[];if(undefined.length)errors.push('tokens fora do contrato: '+undefined.join(', '));if(outsideColors.length)errors.push('cores fora do contrato: '+outsideColors.join(', '));return{valid:errors.length===0,undefinedTokens:undefined,rawColors,outsideColors,errors};}
// porta de apps/daemon/src/design-systems/token-evidence.ts:43
function createDesignTokenEvidenceCollectorLegacy() {
  const groups = Object.fromEntries(
    ['color', 'typography', 'spacing', 'radius', 'shadow']
      .map(kind => [kind, new Map()]),
  );
  const scannedFiles = [];
  const addEvidence = (kind, value, file, name = undefined) => {
    const key = `${name || ''}|${value.toLowerCase()}`;
    const prior = groups[kind].get(key);
    const entry = prior || { kind, value, sources: [], usage: [] };
    if (name) entry.name = name;
    if (!entry.sources.includes(file)) entry.sources.push(file);
    groups[kind].set(key, entry);
  };
  const scanText = ({ text, file, language } = {}) => {
    const source = String(text ?? '');
    const filename = String(file ?? '');
    scannedFiles.push(filename);
    for (const match of source.matchAll(/#[0-9a-f]{3,8}\b/gi)) {
      addEvidence('color', match[0], filename);
    }
    for (const match of source.matchAll(/(--[\w-]+)\s*:\s*([^;{}\n]+);/g)) {
      const name = match[1];
      const value = match[2].trim();
      if (value.length > 120) continue;
      if (/^#|^rgba?\(|^hsla?\(/i.test(value) || /color|background|accent|border/i.test(name)) {
        addEvidence('color', value, filename, name);
      }
      if (/font/i.test(name) && /[a-z]/i.test(value)) {
        addEvidence('typography', value.replace(/["']/g, ''), filename, name);
      }
      if (/spacing|gap|gutter|padding|margin/i.test(name) && /\d/.test(value)) {
        addEvidence('spacing', value, filename, name);
      }
      if (/radius/i.test(name) && /\d/.test(value)) {
        addEvidence('radius', value, filename, name);
      }
      if (/shadow|elev/i.test(name)) addEvidence('shadow', value, filename, name);
    }
    for (const match of source.matchAll(/font-family\s*:\s*([^;\n]+)/gi)) {
      addEvidence('typography', match[1].replace(/["']/g, '').trim(), filename);
    }
    for (const match of source.matchAll(/(?:padding|margin|gap|inset|top|left|right|bottom)\s*:\s*(\d+(?:\.\d+)?(?:px|rem|em))/gi)) {
      addEvidence('spacing', match[1], filename);
    }
    for (const match of source.matchAll(/border-radius\s*:\s*([^;\n]+)/gi)) {
      addEvidence('radius', match[1].trim(), filename);
    }
    for (const match of source.matchAll(/box-shadow\s*:\s*([^;\n]+)/gi)) {
      addEvidence('shadow', match[1].trim(), filename);
    }
    if (language === 'js' || language === 'ts') {
      for (const match of source.matchAll(/["'](#[0-9a-f]{3,8})["']/gi)) {
        addEvidence('color', match[1], filename);
      }
    }
  };
  const toReport = ({ warnings = [], endedAt = new Date().toISOString() } = {}) => ({
    colors: [...groups.color.values()].sort(byEvidenceName),
    typography: [...groups.typography.values()].sort(byEvidenceName),
    spacing: [...groups.spacing.values()].sort(byEvidenceName),
    radius: [...groups.radius.values()].sort(byEvidenceName),
    shadow: [...groups.shadow.values()].sort(byEvidenceName),
    scannedFiles: [...scannedFiles],
    warnings,
    endedAt,
  });
  return {
    scannedFiles,
    scanText,
    toReport,
    add(file, text) { scanText({ file, text }); },
    collect() {
      const report = toReport({ warnings: [], endedAt: '' });
      return {
        files: scannedFiles.map(file => ({ file })),
        colors: [...new Set(report.colors.map(entry => entry.value))],
        fontFamilies: [...new Set(report.typography.map(entry => entry.value))],
        spacing: [...new Set(report.spacing.map(entry => entry.value))],
      };
    },
  };
}

function byEvidenceName(a, b) {
  return (a.name || a.value).localeCompare(b.name || b.value);
}

function parseMd(p){const raw=fs.readFileSync(p,'utf8'),fm=parseFrontmatter(raw);return{raw,...fm};}
function systemEntries(root){return fs.readdirSync(root,{withFileTypes:true}).filter(x=>x.isDirectory()&&x.name!=='_schema').map(x=>x.name);}
function lerSistema(root,id){if(!ID.test(id))recusa(400,'id inválido');const dir=path.join(root,id);if(!fs.existsSync(dir))return null;const files=listarFicheiros(dir);const design=files.find(x=>x.path==='DESIGN.md')||files.find(x=>x.path.endsWith('/DESIGN.md'));const p=design&&path.join(dir,design.path);const md=p?parseMd(p):{raw:'',data:{},body:''};let manifest={};try{manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));}catch{}let tokens='';for(const t of ['tokens.css','system/tokens.css'])try{tokens=fs.readFileSync(path.join(dir,t),'utf8');break;}catch{}const fm=md.data;return{id,nome:fm.name||fm.title||manifest.name||id,categoria:fm.category||manifest.category||'other',resumo:fm.description||fm.summary||md.body.trim().slice(0,240),swatches:extractSwatches(md.raw),design:md.raw,body:md.body,frontmatter:fm,manifest,tokensCss:tokens,dir,files};}


function readFileOpt(dir,name){try{return fs.readFileSync(path.join(dir,name),'utf8');}catch{return'';}}

function safeWrite(file,data){fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const tmp=file+'.tmp-'+crypto.randomBytes(5).toString('hex');fs.writeFileSync(tmp,data,{mode:0o600,flag:'wx'});fs.renameSync(tmp,file);}

// porta de apps/daemon/src/design-systems/index.ts:4137
function summarizeDesignSystem(raw) {
  const lines = raw.split(/\r?\n/);
  const firstH1 = lines.findIndex(line => /^#\s+/.test(line));
  if (firstH1 === -1) return '';
  const afterH1 = lines.slice(firstH1 + 1);
  const nextHeading = afterH1.findIndex(line => /^#{1,6}\s+/.test(line));
  const summary = (nextHeading === -1 ? afterH1 : afterH1.slice(0, nextHeading))
    .join('\n')
    .replace(/^>\s*Category:.*$/gim, '')
    .replace(/^>\s*Surface:.*$/gim, '')
    .replace(/^>\s*/gm, '')
    .trim();
  return summary.split(/\n\n/)[0]?.slice(0, 240) ?? '';
}

// porta de apps/daemon/src/design-systems/index.ts:3547
function normalizeDesignSystemSwatches(body) {
  const [background, border, foreground, accent] = extractSwatches(body);
  return {
    background: background ?? '#fbfaf7',
    border: border ?? '#ddd8d0',
    foreground: foreground ?? '#1f1d1b',
    accent: accent ?? '#d66f4d',
    muted: '#706b65',
    success: '#5d8f5a',
  };
}

// porta de apps/daemon/src/design-systems/index.ts:1814
export function buildUserDesignSystemArchive(rootOrInput, requestedId) {
  const root = typeof rootOrInput === 'string' ? rootOrInput : rootOrInput?.root;
  const id = typeof rootOrInput === 'string' ? requestedId : rootOrInput?.id;
  const cleanId = String(id || '').replace(/^user:/, '');
  if (!ID.test(cleanId)) return null;
  const dir = path.join(root, cleanId);
  if (!fs.existsSync(dir)) return null;

  const entries = listarFicheiros(dir)
    .filter(file => !['.od-generated.json', 'metadata.json'].includes(file.path))
    .map(file => ({
      name: file.path,
      data: fs.readFileSync(path.join(dir, file.path)),
    }));
  let manifest = {};
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  } catch {}
  let metadata = {};
  try {
    metadata = JSON.parse(fs.readFileSync(path.join(dir, 'metadata.json'), 'utf8'));
  } catch {}
  let design = '';
  try {
    design = fs.readFileSync(path.join(dir, 'DESIGN.md'), 'utf8');
  } catch {}
  const title = metadata.title || manifest.name || /^#\s+(.+)$/m.exec(design)?.[1] || cleanId;
  if (!entries.some(file => file.name.toLowerCase() === 'skills.md')) {
    entries.push({
      name: 'SKILLS.md',
      data: Buffer.from(buildDesignSystemSkillsMarkdown({
        title,
        summary: summarizeDesignSystem(design),
        category: metadata.category ?? extractArchiveCategory(design)
          ?? manifest.category ?? 'Custom',
        surface: metadata.surface ?? extractArchiveSurface(design)
          ?? manifest.surface ?? 'web',
        palette: normalizeDesignSystemSwatches(design),
        provenance: metadata.provenance || manifest.provenance,
      })),
    });
  }
  return {
    buffer: zip(entries),
    baseName: title || cleanId,
    title,
  };
}

// porta de apps/daemon/src/design-systems/index.ts:4153
function extractArchiveCategory(raw) {
  const match = /^>\s*Category:\s*(.+?)\s*$/im.exec(raw);
  return match?.[1];
}

// porta de apps/daemon/src/design-systems/index.ts:4165
function extractArchiveSurface(raw) {
  const match = /^>\s*Surface:\s*(.+?)\s*$/im.exec(raw);
  if (!match) return undefined;
  const surface = match[1]?.trim().toLowerCase();
  return ['web', 'image', 'video', 'audio'].includes(surface) ? surface : undefined;
}
function zip(files) {
  const crcTable = Array.from({ length: 256 }, (_, value) => {
    let crc = value;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    return crc >>> 0;
  });
  const checksum = bytes => {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const data = Buffer.from(file.data);
    const crc = checksum(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralDirectory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralDirectory, end]);
}

// porta de apps/daemon/src/design-systems/import.ts:119
function importLocalDesignSystemProjectLegacy({source,root,id,name,limits={}}){let sourceStat;try{sourceStat=fs.lstatSync(source);}catch{recusa(404,'pasta de importação não encontrada');}if(!ID.test(id)||!sourceStat.isDirectory()||sourceStat.isSymbolicLink())recusa(400,'raiz/id de importação inválidos');const cap=limits.bytes||LIMITE,max=limits.files||MAX_ARQUIVOS,all=listarFicheiros(source,{max});let bytes=0;for(const x of all)bytes+=x.size;if(bytes>cap)recusa(413,'projeto excede teto de importação');const read=all.filter(f=>/\.(css|scss|json|html|md)$/.test(f.path));const content=read.map(f=>`/* ${f.path} */\n`+fs.readFileSync(path.join(source,f.path),'utf8')).join('\n').slice(0,1_000_000);const colors=[...new Set(content.match(/#[\da-f]{3,8}\b/gi)||[])];const tokens=Object.fromEntries(colors.slice(0,64).map((v,i)=>[`source-color-${i+1}`,v]));const contract=buildDesignTokenContractLegacy(tokens);const design=`---\nname: ${name||id}\ncategory: imported\n---\n\n# ${name||id}\n\nImported local project. Files scanned: ${read.length}.\n`;const system=createUserDesignSystem({root,id,name,category:'imported',designMd:design,files:{generated:{'tokens.css':contract.tokensCss,'design-tokens.json':JSON.stringify(tokens,null,2)}}});return{system,sourceContext:{fileCount:read.length,colors,bytes}};}
// Adapter preserves the pre-existing synchronous Koema API while exposing the OD positional API.
export function importLocalDesignSystemProject(input, userRoot, options) {
  return arguments.length > 1 ? importLocalProject(input,userRoot,options) : importLocalDesignSystemProjectLegacy(input);
}
// porta de apps/daemon/src/design-systems/source-context.ts:51
function collectDesignSystemSourceContextLegacy(input={}){const files=input.files||[];return{notes:String(input.notes||''),provenance:input.provenance||{},sourceFiles:files.map(f=>({path:f.path,summary:String(f.summary||'').slice(0,500)}))};}
// porta de apps/daemon/src/design-systems/source-context.ts:74
function mergeSourceContextIntoInputLegacy(input={},context={}){return{...input,sourceNotes:[input.sourceNotes,context.notes,...(context.sourceFiles||[]).map(f=>`${f.path}: ${f.summary}`)].filter(Boolean).join('\n'),provenance:{...(input.provenance||{}),...(context.provenance||{})}};}

// Adapter keeps the Estúdio's existing import surface while using the full OD job runner.
export function createDesignSystemGenerationJobStore(options = {}) {
  return createGenerationJobStore(options);
}

// porta de apps/daemon/src/design-systems/index.ts:1920
export function buildDesignSystemSkillsMarkdown(input) {
  const title = input.title || input.name || input.id || 'Design system';
  const summary = input.summary || '';
  const category = input.category || 'Custom';
  const surface = input.surface || 'web';
  const palette = input.palette || paletteFromDesign(input.design || '');
  const guides = {
    web: {
      deliverables: 'websites, landing pages, dashboards, decks, and product UI',
      goodFor: ['Landing pages & marketing sites', 'Slide decks & pitch decks',
        'Dashboards & product UI', 'Prototypes & component mockups'],
    },
    image: {
      deliverables: 'social posts, ads, posters, and other image creative',
      goodFor: ['Social posts & ad creative', 'Posters & one-pagers',
        'Cover art & thumbnails', 'On-brand illustration prompts'],
    },
    video: {
      deliverables: 'video, motion, and animated creative',
      goodFor: ['Promo & explainer video', 'Motion graphics & title cards',
        'Animated social clips', 'Storyboards & shot lists'],
    },
    audio: {
      deliverables: 'audio, podcast, and sonic-brand work',
      goodFor: ['Podcast & episode branding', 'Audio ad scripts',
        'Sonic-logo & jingle direction', 'Voice & tone guidance'],
    },
  };
  const guide = guides[surface] || guides.web;
  const lines = [`# How to use the ${title} design system`, ''];
  if (summary) lines.push(summary, '');
  lines.push(`This package is a portable **${category}** design system for ${guide.deliverables}. ` +
    'Hand the unzipped folder to any AI coding agent — Claude Code, Codex, Cursor, Gemini, ' +
    'OpenCode, or Qwen — alongside `DESIGN.md`, and it will produce on-brand work without ' +
    'further art direction.', '');
  lines.push('## What it is good for', '', ...guide.goodFor.map(item => `- ${item}`), '');
  lines.push('## How to apply it', '',
    '1. Unzip this folder and open it in your AI coding tool.',
    '2. Tell the agent: "Use `DESIGN.md` as the design system for everything you generate."',
    '3. Ask for the artifact you want — e.g. "a pricing page" or "a 10-slide deck".',
    '4. The agent reads `DESIGN.md` (identity, palette, typography, voice, layout) and the ' +
      '`system/` kit, then matches the brand.', '',
    '`DESIGN.md` is the single source of truth. The `system/` directory (when present) ships ' +
      'the rendered kit and design tokens — keep them together so the agent can read both.', '',
    '## Palette quick reference', '', '| Role | Hex |', '| --- | --- |',
    `| Background | \`${palette.background}\` |`,
    `| Foreground | \`${palette.foreground}\` |`,
    `| Accent | \`${palette.accent}\` |`,
    `| Border | \`${palette.border}\` |`,
    `| Muted | \`${palette.muted}\` |`, '',
    '## Tips for better results', '',
    '- Reference `DESIGN.md` explicitly in every prompt so the agent stays on-brand.',
    '- Ask the agent to pull exact hex values and font families from `DESIGN.md` rather than ' +
      'inventing its own.',
    '- For multi-page or multi-slide work, ask it to reuse the same tokens across every page.',
    '- Iterate by pointing at a specific section of `DESIGN.md` when something looks off.', '');
  const sourceUrls = (input.provenance?.sourceUrls || [])
    .filter(url => typeof url === 'string' && url.trim());
  if (sourceUrls.length) lines.push('## Source', '', `Extracted from: ${sourceUrls.join(', ')}`, '');
  lines.push('---', '',
    'Generated with **OpenDesign** — the open-source, local-first Claude Design alternative. ' +
      'Generate decks, landing pages, dashboards, and brand systems with your favourite AI ' +
      'coding agent.', '', 'https://github.com/nexu-io/open-design', '');
  return lines.join('\n');
}

function paletteFromDesign(design) {
  const colors = extractSwatches(design).map((value, index) => ({
    name: ['background', 'border', 'foreground', 'accent'][index] || `color-${index + 1}`,
    value,
  }));
  const byName = name => colors.find(color => color.name === name)?.value;
  return {
    background: byName('background') || '#ffffff',
    foreground: byName('foreground') || '#111111',
    accent: byName('accent') || '#ff5a36',
    border: byName('border') || '#e6e1d8',
    muted: '#706b65',
  };
}
// porta de apps/daemon/src/runtimes/run-artifacts.ts:190


// porta de apps/daemon/src/brands/validate.ts:1

// porta de apps/daemon/src/brands/design-md.ts:1

// porta de apps/daemon/src/brands/design-md-input.ts:1

// porta de apps/daemon/src/brands/system.ts:1
export const rebuildSystem = rebuildSystemImpl;
// porta de apps/daemon/src/brands/index.ts:1753
// porta de apps/daemon/src/brands/prefetch.ts:1 (safe-fetch.ts): DNS privado também é rejeitado antes de conexão.

// porta de apps/daemon/src/brands/logo-fallback.ts:1
export function ensureLogoFallback(brand){const name=String(brand.name||'Brand').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));return brand.logos?.length?brand.logos:[`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="80"><text x="8" y="54" font-size="42">${name}</text></svg>`)}`];}
// porta de apps/daemon/src/brands/imagery-fallback.ts:1
// porta de apps/daemon/src/brands/fonts.ts:1

export { writeBrandKitPreview };
// porta de apps/daemon/src/brands/index.ts:1393 — `finalizeBrandCore` recebe a marca já em memória. A Koema tem um só
// corpo de finalize (OD054, marca/finalize.mjs), que lê brand.json do projeto; o adapter grava a marca e o guia
// (BRAND.md, como o `finalizeBrand` do OD lê em index.ts:1361) no projeto e delega.
async function finalizeBrandCore(opts) {
  throwIfProgrammaticExtractionNotCurrent(opts);
  const projectDir = path.join(opts.projectsRoot, opts.projectId);
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, 'brand.json'), `${JSON.stringify(opts.brand, null, 2)}\n`);
  fs.writeFileSync(path.join(projectDir, 'BRAND.md'), opts.guideMd ?? '');
  const finalized = await finalizeBrandImpl(opts);
  // porta de apps/daemon/src/brands/index.ts:1462,2114 — o sistema da marca sai do motor do OD (OD059) e é copiado
  // para `system/` do projeto (copyDirectoryToProject sobrescreve, não apaga). marca/finalize.mjs ainda grava a
  // própria versão simplificada de system/; aqui ela é substituída pela do motor.
  await rebuildSystemImpl(opts.brandsRoot, opts.id);
  fs.cpSync(brandSystemDir(opts.brandsRoot, opts.id), path.join(projectDir, 'system'), { recursive: true, force: true });
  // porta de apps/daemon/src/brands/index.ts:1559 — fecha a linha sintética da transcrição no ponto real de conclusão.
  try {
    await reconcileProgrammaticExtractionTranscript({
      db: opts.db,
      brandsRoot: opts.brandsRoot,
      projectsRoot: opts.projectsRoot,
      brandId: opts.id,
      outcome: 'succeeded',
      ...(opts.locale ?? opts.meta?.locale ? { locale: opts.locale ?? opts.meta?.locale } : {}),
    });
  } catch (err) {
    console.warn(`[brand] failed to reconcile success transcript for ${opts.id}`, err);
  }
  if (opts.dataDir) {
    try {
      await reflowBrandToMemory(projectDir, opts.brand, {
        readMemoryConfig: async directory => opts.memory.lerConfiguracao(directory),
        upsertMemoryEntry: async (directory, entry, options) =>
          opts.memory.salvarEntrada(directory, entry, options),
      });
    } catch (err) {
      console.warn(`[brand] memory reflow failed for ${opts.id}`, err);
    }
  }
  return finalized;
}

// No OD a passada programática chama `brandFromMaterial` (provisional.ts:91) e `finalizeBrandCore` direto;
// aqui entram como padrão e o chamador (teste) ainda pode trocar.
function withProgrammaticDefaults(options = {}) {
  return { brandFromMaterial, finalizeBrandCore, ...options };
}

// porta de apps/daemon/src/brands/index.ts:283
// O OD não recebe `id`: a marca ganha `newBrandId(url)`. A guarda fica só para recusar id forjado vindo da rota.
export function startBrandExtraction(options) {
  if (options?.id && !ID.test(options.id)) recusa(400, 'id de marca inválido');
  const resolvedOptions = { ...options };
  if (!resolvedOptions.bindCreatedProject && resolvedOptions.workspaceContext) {
    resolvedOptions.bindCreatedProject = projectId => bindLocalBrandWorkspace(
      resolvedOptions.db,
      resolvedOptions.workspaceContext,
      projectId,
    );
  }
  return startBrandExtractionImpl(withProgrammaticDefaults(resolvedOptions), {
    writeBrandKitPreview: (brand, state = {}) => writeBrandKitPreview(
      { ...brand, status: state.status },
      state,
    ),
  });
}
// porta de apps/daemon/src/brands/index.ts:685
export function continueBrandExtraction(options) {
  if (!ID.test(options?.id || '')) recusa(400, 'id de marca inválido');
  return continueBrandExtractionImpl(withProgrammaticDefaults(options), {
    writeBrandKitPreview: (brand, state = {}) => writeBrandKitPreview(
      { ...brand, status: state.status },
      state,
    ),
  });
}
// porta de apps/daemon/src/brands/index.ts:1328
export async function finalizeBrand(options) {
  const finalized = await finalizeBrandImpl(options);
  if (options.memory) {
    const projectDir = path.join(options.projectsRoot, finalized.projectId);
    try {
      await reflowBrandToMemory(projectDir, finalized.brand, {
        readMemoryConfig: async directory => options.memory.lerConfiguracao(directory),
        upsertMemoryEntry: async (directory, entry, memoryOptions) =>
          options.memory.salvarEntrada(directory, entry, memoryOptions),
      });
    } catch (err) {
      console.warn(`[brand] memory reflow failed for ${options.id}`, err);
    }
  }
  return finalized;
}
// porta de apps/daemon/src/brands/index.ts:1753 — o núcleo (OD056, marca/extract-html.mjs) com o motor da Koema.
export function extractBrandFromHtml(options) {
  return extractBrandFromHtmlCore(options, {
    resolveBrandFile,
    patchMeta,
    prefetchFromHtml,
    brandFromMaterial,
    brandGuideMd,
    finalizeBrandCore,
    updateProject,
    brandExtractionPrompt,
    isAttemptCurrent: programmaticExtractionAttemptIsCurrent,
  });
}
// porta de apps/daemon/src/brands/index.ts:1839 — com o render do kit (OD065) injetado, como nas passadas acima.
export function renderBrandPreviewIntoProject(options) {
  return renderBrandPreviewIntoProjectImpl(options, {
    writeBrandKitPreview: (brand, state = {}) => writeBrandKitPreview(
      { ...brand, status: state.status },
      state,
    ),
  });
}
import { registerBrandRoutes } from './marca/brand-routes.mjs';
import { comTravasKoema, criarAppHttp } from './marca/rotas-http.mjs';
export { registerBrandRoutes };
export { bindBrandProjectIntoRequestWorkspace } from './marca/bind-project-workspace.mjs';

export function bindLocalBrandWorkspace(db, context, projectId, now = Date.now()) {
  return bindBrandProjectIntoRequestWorkspace(context, projectId, now, binding => {
    const project = getProject(db, projectId);
    if (!project) throw new Error(`projeto de marca não encontrado: ${projectId}`);
    updateProject(db, projectId, {
      metadata: {
        ...(project.metadata ?? {}),
        workspaceProject: binding,
      },
      updatedAt: now,
    });
  });
}

// portas de apps/daemon/src/craft.ts:45,78

// porta de apps/daemon/src/craft.ts:78

function designSystemAssetPaths(system, maxFiles = 30) {
  return (system?.files || [])
    .filter(file => /\.(html|css|svg|png|jpg|webp)$/i.test(file.path))
    .slice(0, maxFiles);
}
// porta de apps/daemon/src/design-systems/index.ts:710
export function digestDesignSystemContext(input = {}) {
  const contentFields = [
    input.body,
    input.usageMd,
    input.tokensCss,
    input.componentsManifest,
    input.fixtureHtml,
    input.pullIndex,
    input.importMode,
  ];
  const hasContent = contentFields.some(
    value => typeof value === 'string' && value.length > 0,
  );
  if (!hasContent) return null;

  const payload = {
    id: input.id ?? null,
    title: input.title ?? null,
    body: input.body ?? null,
    usageMd: input.usageMd ?? null,
    tokensCss: input.tokensCss ?? null,
    componentsManifest: input.componentsManifest ?? null,
    fixtureHtml: input.fixtureHtml ?? null,
    pullIndex: input.pullIndex ?? null,
    importMode: input.importMode ?? null,
  };
  return crypto.createHash('sha256')
    .update(JSON.stringify(payload), 'utf8')
    .digest('hex');
}
// porta de apps/daemon/src/runtimes/chat-prompt-inputs.ts:431
export function designSystemIdFromPluginSnapshot(snapshot) {
  if (!isRecord(snapshot)) return null;

  const resolvedContext = snapshot.resolvedContext;
  if (!isRecord(resolvedContext)) return null;

  const items = resolvedContext.items;
  if (!Array.isArray(items)) return null;

  const designSystemItems = items.filter(item => (
    isRecord(item) && item.kind === 'design-system'
  ));
  const primary = designSystemItems.find(item => item.primary === true);
  return normalizedDesignSystemId(primary?.id ?? designSystemItems[0]?.id);
}

// porta de apps/daemon/src/plugins/apply.ts:203-207
export function designSystemSnapshotFromActivePlugins(plugins = [], activeIds = []) {
  const active = new Set(Array.isArray(activeIds) ? activeIds : []);
  const items = (Array.isArray(plugins) ? plugins : [])
    .filter(plugin => active.has(plugin?.id))
    .flatMap(plugin => {
      const context = plugin?.metadados?.od?.context?.designSystem;
      return typeof context?.ref === 'string' && context.ref.trim()
        ? [{
          kind: 'design-system',
          id: context.ref,
          primary: context.primary === true,
        }]
        : [];
    });
  return { resolvedContext: { items } };
}

// porta de apps/daemon/src/runtimes/chat-prompt-inputs.ts:386
function normalizedDesignSystemId(value) {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : null;
}

// porta de apps/daemon/src/runtimes/chat-prompt-inputs.ts:785
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
// porta de apps/daemon/src/runtimes/prompt-budget.ts:41

// porta de apps/daemon/src/runtimes/prompt-budget.ts:150


export const DESIGN_SYSTEM_SOURCE = path.resolve(path.dirname(fileURLToPath(import.meta.url)),'od','design-systems');

// Adapter para o contrato já consumido por `estudio.mjs` (designSystem.sistema).
export function criarSistemasEstudioOD({
  fabrica = DESIGN_SYSTEM_SOURCE,
  raiz,
  koema,
} = {}) {
  const catalog = criarCatalogoDesignSystems({
    fabrica,
    raiz,
    koema,
    extractSwatches,
  });
  const adaptar = system => {
    if (!system) return null;
    const css = system.tokensCss || '';
    const vars = Object.fromEntries(
      [...css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)]
        .map(match => [match[1], match[2].trim()]),
    );
    const aliases = {
      fundo: ['--color-background', '--background', '--background-color'],
      superficie: ['--color-surface', '--surface', '--card'],
      texto: ['--color-foreground', '--foreground', '--text'],
      texto_suave: ['--color-muted-foreground', '--muted-foreground'],
      acento: ['--color-primary', '--primary', '--brand-primary'],
      acento_forte: ['--color-primary', '--primary'],
      sobre_acento: ['--color-primary-foreground', '--primary-foreground'],
      linha: ['--color-border', '--border'],
    };
    const cor = {};
    for (const [key, names] of Object.entries(aliases)) {
      const value = names.map(name => vars[name]).find(Boolean);
      if (value) cor[key] = value;
    }
    for (const [key, value] of Object.entries(system.frontmatter?.colors || {})) {
      if (typeof value === 'string' && HEX.test(value)) cor[key] = value;
    }
    const digest = digestDesignSystemContext({
      id: system.id,
      title: system.title,
      body: system.body,
      usageMd: readFileOpt(system.dir, 'USAGE.md'),
      tokensCss: system.tokensCss,
      componentsManifest: system.manifest.componentsManifest,
      fixtureHtml: readFileOpt(system.dir, 'components.html'),
      pullIndex: system.pullIndex,
      importMode: system.importMode,
    });
    return {
      id: system.id,
      // porta de apps/daemon/src/server.ts:10779 (designSystemTitle = summary.title): o catálogo guarda `title`, não `nome`
      nome: system.title,
      disponivel: true,
      design: system.body,
      designDigest: digest,
      assets: designSystemAssetPaths(system),
      files: system.files,
      craft: system.manifest.craft || {},
      uso: readFileOpt(system.dir, 'USAGE.md'),
      tokensCssArquivo: css,
      cor,
      fonte: system.frontmatter?.font || vars['--font-sans'] || 'system-ui',
      raio: Number.parseFloat(vars['--radius']) || 8,
      tipo: {},
      manifestoFicha: system.manifest.componentsManifest || '',
      fichaHtml: readFileOpt(system.dir, 'components.html'),
    };
  };
  return {
    listar: () => catalog.listar(),
    pegar: id => id === 'koema' ? (koema || null) : adaptar(catalog.pegar(id)),
    catalog,
  };
}

export function criarServicoDesignSystems({
  fabrica = DESIGN_SYSTEM_SOURCE,
  raiz,
  koema = null,
  jobStore,
  memory = criarMemoriaEstudio(),
} = {}) {
  const catalog = criarCatalogoDesignSystems({ fabrica, raiz, koema, extractSwatches });
  const user = catalog.userDir;
  const brands = catalog.marcasDir;
  const projects = path.join(raiz, 'projetos');
  const jobs = jobStore || createDesignSystemGenerationJobStore({
    root: user,
    collectSourceContext: collectEnsaioSourceContext,
  });

  return {
    listarSistemas: () => catalog.listar(),
    lerSistema: (id, what) => catalog.ler(id, what),
    listarAssets: id => catalog.lerAssets(id),
    criarSistema(body) {
      return createUserDesignSystem({ root: user, ...body });
    },
    atualizarSistema(body) {
      return updateUserDesignSystem({ root: user, ...body });
    },
    lerArquivoSistema(id, file) {
      const cleanId = String(id || '').replace(/^user:/, '');
      return readUserDesignSystemFile({ root: user, id: cleanId, file });
    },
    apagarSistema(id) {
      return deleteUserDesignSystem({ root: user, id });
    },
    arquivoSistema(id) {
      return buildUserDesignSystemArchive({ root: user, id });
    },
    async importar(body) {
      if (!body || typeof body !== 'object' || typeof body.path !== 'string'
        || !path.isAbsolute(body.path)) {
        recusa(400, 'caminho absoluto do projeto local obrigatório');
      }
      let source;
      try {
        source = fs.realpathSync.native(body.path);
      } catch {
        recusa(400, 'pasta de importação não encontrada');
      }
      const stats = fs.statSync(source);
      if (!stats.isDirectory()) recusa(400, 'caminho do projeto local não é uma pasta');
      if (source === path.dirname(source)) recusa(400, 'não é permitido importar a raiz do sistema');
      const dataRoot = fs.realpathSync.native(raiz);
      if (source === dataRoot || source.startsWith(`${dataRoot}${path.sep}`)) {
        recusa(400, 'não é permitido importar os dados do Estúdio');
      }
      // porta de apps/daemon/src/routes/static-resource.ts:436 (reservedDesignSystemDirIds): ids de pasta, sem `user:`.
      const reservedIds = catalog.listar().map(system => system.id.replace(/^user:/, ''));
      return importLocalProject(source, user, {
        ...(typeof body.name === 'string' ? { name: body.name } : {}),
        reservedIds,
      });
    },
    jobs,
    // OD067: as dependências que `registerBrandRoutes` recebe do server.ts do OD, no estado do Estúdio.
    // O kit sai do OD065 (sem template de skill em disco); `skillsRoot` só é repassado ao motor.
    rotasMarca: () => ({
      brandsRoot: brands,
      userDesignSystemsRoot: user,
      projectsRoot: projects,
      skillsRoot: raiz,
      dataDir: raiz,
      memory,
      db: openEstudioProjectDb(raiz),
      // O motor do OD usa `prefetchBrand(url, brandDir, { signal })`; o da Koema (OD061) recebe brandDir nas opções.
      prefetch: (url, brandDir, options = {}) => prefetchBrand(url, { ...options, brandDir }),
    }),
    listarMarcas() {
      if (!fs.existsSync(brands)) return [];
      return fs.readdirSync(brands, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => {
          try {
            return JSON.parse(fs.readFileSync(path.join(brands, entry.name, 'brand.json'), 'utf8'));
          } catch {
            return { id: entry.name };
          }
        });
    },
    iniciarMarca(body) {
      return startBrandExtraction({
        ...body,
        brandsRoot: brands,
        projectsRoot: projects,
        db: openEstudioProjectDb(raiz),
        userDesignSystemsRoot: user,
      });
    },
    continuarMarca(body) {
      return continueBrandExtraction({
        ...body,
        brandsRoot: brands,
        projectsRoot: projects,
        db: openEstudioProjectDb(raiz),
        userDesignSystemsRoot: user,
      });
    },
    async finalizarMarca(body) {
      return finalizeBrand({
        ...body,
        brandsRoot: brands,
        projectsRoot: projects,
        userDesignSystemsRoot: user,
        memory,
      });
    },
    extractBrandFromHtml,
  };
}

async function collectEnsaioSourceContext(input) {
  const url = 'https://github.com/ensaio-sintetico/produto-ficticio';
  const links = input.provenance?.githubUrls ?? [];
  if (process.env.KOEMA_ENSAIO_PORTAS && links.includes(url)) {
    const repo = {
      url,
      owner: 'ensaio-sintetico',
      repo: 'produto-ficticio',
      description: 'Repositório sintético para ensaio de contexto positivo.',
      defaultBranch: 'main',
      language: 'TypeScript',
      stars: 17,
      topics: ['interface-sintetica', 'ensaio-local'],
      readmeExcerpt: 'Produto fictício com cartões claros e navegação compacta.',
      packageName: 'produto-ficticio-ui',
      packageDescription: 'Componentes de interface sintéticos para ensaio local.',
    };
    return {
      github: [repo],
      notes: [
        'Fetched GitHub context:',
        '- https://github.com/ensaio-sintetico/produto-ficticio',
        '  Description: Repositório sintético para ensaio de contexto positivo.',
        '  README excerpt: Produto fictício com cartões claros e navegação compacta.',
        '  package.json: produto-ficticio-ui — Componentes de interface sintéticos para ensaio local.',
      ].join('\n'),
    };
  }
  return collectSourceContext(input);
}

export function registrarSistemasDesign(roteador, service) {
  const base = '/api/k/estudio';
  roteador.leitura(`${base}/sistemas`, () => service.listarSistemas());
  roteador.leitura(`${base}/sistema`, q => service.lerSistema(q.get('id'), q.get('what') || 'design'));
  roteador.leitura(`${base}/sistema/assets`, q => service.listarAssets(q.get('id')));
  roteador.leitura(`${base}/sistema/arquivo-texto`, q => service.lerArquivoSistema(
    q.get('id'), q.get('file'),
  ));
  roteador.leitura(`${base}/sistema/arquivo`, q => ({
    zip: service.arquivoSistema(q.get('id')).buffer.toString('base64'),
  }));
  roteador.escrita(`${base}/sistema/criar`, body => service.criarSistema(body));
  roteador.escrita(`${base}/sistema/atualizar`, body => service.atualizarSistema(body));
  roteador.escrita(`${base}/sistema/apagar`, body => service.apagarSistema(body.id));
  roteador.escrita(`${base}/sistema/importar`, body => service.importar(body));
  roteador.escrita(`${base}/sistema/jobs`, body => service.jobs.create(body));
  roteador.leitura(`${base}/sistema/jobs`, () => service.jobs.list());
  roteador.leitura(`${base}/sistema/job`, query => service.jobs.get(query.get('id')));
  roteador.escrita(`${base}/sistema/job`, body => service.jobs.update(body.id, body.patch || {}));
  // OD067: as rotas de marca respondem com status/corpo do OD (DELETE, `:id`, logo em bytes), o que o roteador JSON
  // não faz; vão num app HTTP próprio com as mesmas travas. A ponte chama o `atende` devolvido.
  const app = criarAppHttp();
  registerBrandRoutes(app, service.rotasMarca());
  return comTravasKoema(app, { hosts: roteador.hosts, token: roteador.token, soLeitura: roteador.soLeitura });
}
