import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { describe } from 'node:test';
import * as ds from '../servidor/estudio/sistemas-od.mjs';

const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'od-import-port-'));
const hash=value=>crypto.createHash('sha256').update(value,'utf8').digest('hex');

test('OD040 · filtro mantém escrita nova, refresh, fingerprint manual e remoção obsoleta',async()=>{
  const root=temp();try{
    const target=path.join(root,'tokens.css');fs.writeFileSync(target,'generated-v1');
    const filter=ds.filterGeneratedWritesPreservingUserEdits;
    const refreshed=await filter(root,[{targetPath:target,content:'generated-v2'},{targetPath:path.join(root,'new.css'),content:'new'}],{'tokens.css':hash('generated-v1')});
    assert.deepEqual(refreshed.writes.map(x=>x.content),['generated-v2','new']);
    assert.equal(refreshed.nextManifest['tokens.css'],hash('generated-v2'));assert.equal(refreshed.nextManifest['new.css'],hash('new'));
    fs.writeFileSync(target,'user-edited');
    const edited=await filter(root,[{targetPath:target,content:'generated-v3'}],{'tokens.css':hash('generated-v2'),'removed.css':'obsolete'});
    assert.deepEqual(edited.writes,[]);assert.deepEqual(edited.nextManifest,{'tokens.css':hash('generated-v2')});
    const legacy=await filter(root,[{targetPath:target,content:'overwrite'}],{});assert.deepEqual(legacy.writes,[]);assert.deepEqual(legacy.nextManifest,{});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('OD044 · mapeia evidências para TOKEN_SCHEMA sem expor aliases da origem',()=>{
  const contract=ds.buildDesignTokenContract({generatedAt:new Date('2026-05-18T09:00:00.000Z'),sourceTokens:[
    {name:'--color-primary',value:'#ff3366',source:'src/tokens.css',line:2},
    {name:'--color-background',value:'#101014',source:'src/tokens.css',line:3},
    {name:'--radius-card',value:'12px',source:'src/tokens.css',line:4},
    {name:'--color-broken',value:'var(--source-only)',source:'src/tokens.css',line:5},
  ]});
  assert.match(contract.tokensCss,/--accent: #ff3366/);assert.match(contract.tokensCss,/--bg: #101014/);assert.match(contract.tokensCss,/--radius-md: 12px/);
  assert.doesNotMatch(contract.tokensCss,/--color-primary/);assert.doesNotMatch(contract.tokensCss,/var\(--source-only\)/);assert.equal(contract.report.selfCheck.ok,true);
  assert.ok(contract.report.tokens.some(x=>x.name==='--accent'&&x.confidence==='medium'&&x.sourceName==='--color-primary'&&x.sources[0]==='src/tokens.css:2'));
  assert.ok(contract.report.tokens.some(x=>x.name==='--surface-warm'&&x.confidence==='alias'&&x.value==='var(--surface)'));
});

test('OD045 · valida fixtures contra as declarações finais do schema',()=>{
  const contract=ds.buildDesignTokenContract({sourceTokens:[]});
  assert.deepEqual(ds.validateDesignTokenOutputs({tokensCss:contract.tokensCss,fixtureHtml:'<style>.ok { color: var(--accent); }</style>'}),{ok:true,errors:[],warnings:[]});
  assert.deepEqual(ds.validateDesignTokenOutputs({tokensCss:contract.tokensCss,fixtureHtml:'<style>.bad { color: var(--source-accent); }</style>'}),{ok:false,errors:['components.html references undeclared token --source-accent'],warnings:[]});
});

test('OD048 · coleta metadados GitHub, README e package.json e limita excerpt',async()=>{
  const fetchFn=async url=>{
    if(url==='https://api.github.com/repos/acme/product')return json({description:'Acme product UI repository.',homepage:'https://acme.example',default_branch:'trunk',language:'TypeScript',stargazers_count:42,topics:['design-system','dashboard']});
    if(url==='https://raw.githubusercontent.com/acme/product/trunk/README.md')return text('# Acme Product\n\nDesign tokens and dense workflow components for Acme.');
    if(url==='https://raw.githubusercontent.com/acme/product/trunk/package.json')return text(JSON.stringify({name:'@acme/product',description:'Workspace UI package.'}));
    return text('not found',404);
  };
  const context=await ds.collectDesignSystemSourceContext({provenance:{githubUrls:['https://github.com/acme/product/tree/trunk']}},{fetch:fetchFn,maxReadmeChars:160});
  assert.deepEqual({...context.github[0],url:undefined},{owner:'acme',repo:'product',url:undefined,description:'Acme product UI repository.',homepage:'https://acme.example',defaultBranch:'trunk',language:'TypeScript',stars:42,topics:['design-system','dashboard'],readmeExcerpt:'Acme Product Design tokens and dense workflow components for Acme.',packageName:'@acme/product',packageDescription:'Workspace UI package.'});
  assert.match(context.notes,/Fetched GitHub context/);assert.match(context.notes,/Design tokens and dense workflow components/);
  const merged=ds.mergeSourceContextIntoInput({sourceNotes:'GitHub/code: https://github.com/acme/product',provenance:{githubUrls:['https://github.com/acme/product'],sourceNotes:'GitHub/code: https://github.com/acme/product'}},context);
  assert.match(merged.sourceNotes,/GitHub\/code:/);assert.match(merged.sourceNotes,/Fetched GitHub context/);
  assert.match(merged.provenance.sourceNotes,/README excerpt/);assert.doesNotMatch(merged.provenance.sourceNotes,/GitHub\/code:/);
});

test('OD048 · metadados indisponíveis viram erro contextual sem interromper geração',async()=>{
  const context=await ds.collectDesignSystemSourceContext({provenance:{githubUrls:['git@github.com:acme/missing.git']}},{fetch:async()=>text('not found',404)});
  assert.deepEqual(context.github[0],{owner:'acme',repo:'missing',url:'https://github.com/acme/missing',error:'GitHub repository metadata unavailable (HTTP 404)'});
  assert.match(context.notes,/GitHub repository metadata unavailable/);
});

describe('OD049 · mergeSourceContextIntoInput (source-context.test.ts)', () => {
  test('mescla contexto coletado à entrada sem perder a origem', () => {
    const input = {
      sourceNotes: 'GitHub/code: https://github.com/ensaio-sintetico/produto-ficticio',
      provenance: {
        githubUrls: ['https://github.com/ensaio-sintetico/produto-ficticio'],
        sourceNotes: 'GitHub/code: https://github.com/ensaio-sintetico/produto-ficticio',
      },
    };
    const context = {
      notes: 'Fetched GitHub context:\n- Repositório sintético para ensaio de contexto positivo.',
    };
    const merged = ds.mergeSourceContextIntoInput(input, context);
    assert.match(merged.sourceNotes, /GitHub\/code:/);
    assert.match(merged.sourceNotes, /Fetched GitHub context/);
    assert.match(merged.provenance.sourceNotes, /Repositório sintético/);
    assert.doesNotMatch(merged.provenance.sourceNotes, /GitHub\/code:/);
  });
});

test('OD049 local · remove blocos repetidos e retorna a mesma entrada sem notas', () => {
  const input = {
    sourceNotes: 'Base\n\nNota repetida',
    provenance: { sourceNotes: 'Nota repetida\n\nOriginal separado', githubUrls: ['x'] },
  };
  const merged = ds.mergeSourceContextIntoInput(input, { notes: ' Base \n\nNota repetida ' });
  assert.equal(merged.sourceNotes, 'Base\n\nNota repetida');
  assert.equal(merged.provenance.sourceNotes,
    'Nota repetida\n\nOriginal separado\n\nBase\n\nNota repetida');
  assert.equal(ds.mergeSourceContextIntoInput(input, { notes: ' \n' }), input);
});

test('OD046 · deduplica evidência e registra arquivos, categorias, avisos e data',()=>{
  const collector=ds.createDesignTokenEvidenceCollector();
  collector.scanText({file:'src/a.ts',language:'ts',text:'const color = "#aabbcc";\n--color-brand: #aabbcc; --font-body: Inter; --gap: 8px; --radius-card: 4px; --shadow-card: 0 1px #000;'});
  collector.scanText({file:'src/a.ts',text:'font-family: "Inter", sans-serif; padding: 8px; border-radius: 4px; box-shadow: 0 1px #000;'});
  collector.scanText({file:'src/long.css',text:`--color-note: ${'x'.repeat(121)};`});
  const report=collector.toReport({warnings:['scan warning'],endedAt:'2026-01-01T00:00:00.000Z'});
  assert.deepEqual(report.scannedFiles,['src/a.ts','src/a.ts','src/long.css']);assert.equal(report.warnings[0],'scan warning');assert.equal(report.endedAt,'2026-01-01T00:00:00.000Z');
  assert.equal(report.colors.filter(x=>x.value==='#aabbcc'&&x.name==='--color-brand').length,1);
  assert.ok(report.typography.some(x=>x.value==='Inter, sans-serif'));assert.ok(report.spacing.some(x=>x.value==='8px'));
  assert.ok(report.radius.some(x=>x.value==='4px'));assert.ok(report.shadow.length);
});

test('OD047 · importa pacote local completo, com evidência, previews, assets e fonts',async()=>{
  const root=temp(),source=temp();
  try{
    fs.mkdirSync(path.join(source,'src/components'),{recursive:true});fs.mkdirSync(path.join(source,'src/styles'),{recursive:true});
    fs.mkdirSync(path.join(source,'src/assets/fonts'),{recursive:true});fs.mkdirSync(path.join(source,'public'),{recursive:true});
    fs.writeFileSync(path.join(source,'package.json'),JSON.stringify({name:'@acme/kami-app',description:'A focused workspace for AI design reviews.',dependencies:{react:'^18',tailwindcss:'^3'}}));
    fs.writeFileSync(path.join(source,'README.md'),'# Kami App\n\nA calm review surface with crisp cards and bright primary actions.\n');
    fs.writeFileSync(path.join(source,'src/styles/tokens.css'),':root { --color-primary: #ff3366; --color-background: #101014; --radius-card: 12px; }');
    fs.writeFileSync(path.join(source,'tailwind.config.ts'),'export default { theme: { extend: { colors: {}, fontFamily: {}, borderRadius: {} } } }');
    fs.writeFileSync(path.join(source,'src/components/Button.tsx'),'export function Button() {}');
    fs.writeFileSync(path.join(source,'public/logo.svg'),'<svg xmlns="http://www.w3.org/2000/svg" />');
    fs.writeFileSync(path.join(source,'src/assets/fonts/AcmeSans-Regular.woff2'),'font');
    const result=await ds.importLocalDesignSystemProject(source,root,{now:new Date('2026-05-18T09:00:00.000Z')});
    assert.equal(result.id,'kami-app');
    const required = [
      'USAGE.md', 'DESIGN.md', 'tokens.css', 'design-tokens.json', 'tailwind-v4.css',
      'components.html', 'components.manifest.json', 'manifest.json', 'assets/logo.svg',
      'fonts/acmesans-regular.woff2', 'preview/colors.html', 'preview/typography.html',
      'preview/spacing.html', 'preview/components-buttons.html', 'preview/components-inputs.html',
      'preview/app.html', 'source/scanned-files.json', 'source/evidence.md',
      'source/tokens.source.json', 'source/token-contract.report.json',
      'source/token-evidence.json', 'source/snippets/INDEX.json', 'source/snippets/button.tsx',
    ];
    for (const file of required) assert.ok(fs.existsSync(path.join(result.dir, file)), file);
    const manifest=JSON.parse(fs.readFileSync(path.join(result.dir,'manifest.json'),'utf8'));
    assert.equal(manifest.schemaVersion,'od-design-system-project/v1');assert.equal(manifest.name,'kami app');assert.equal(manifest.category,'Imported');
    assert.equal(manifest.source.path,fs.realpathSync(source));assert.equal(manifest.source.importedAt,'2026-05-18T09:00:00.000Z');
    assert.deepEqual(manifest.craft,{applies:[],suggested:['color'],exemptions:[]});assert.equal(manifest.preview.pages.length,6);
    assert.deepEqual(manifest.fonts,[{family:'AcmeSans Regular',file:'fonts/acmesans-regular.woff2'}]);
    const design=fs.readFileSync(path.join(result.dir,'DESIGN.md'),'utf8');assert.match(design,/A focused workspace for AI design reviews/);assert.match(design,/Button: `src\/components\/Button.tsx`/);assert.match(design,/`--color-primary: #ff3366`/);
    const usage=fs.readFileSync(path.join(result.dir,'USAGE.md'),'utf8');assert.match(usage,/Auto-generated by OpenDesign importer/);assert.match(usage,/## Read Order/);assert.match(usage,/source\/tokens.source.json/);assert.match(usage,/source\/token-contract.report.json/);
    const tokens=JSON.parse(fs.readFileSync(path.join(result.dir,'design-tokens.json'),'utf8'));assert.equal(tokens.format,'od-design-tokens/v1');assert.equal(tokens.contract,'TOKEN_SCHEMA');
    assert.ok(tokens.tokens.some(x=>x.name==='--accent'&&x.value==='#ff3366'&&x.type==='color'&&x.sourceName==='--color-primary'));
    assert.ok(tokens.tokens.some(x=>x.name==='--bg'&&x.value==='#101014'&&x.sourceName==='--color-background'));
    const tailwind=fs.readFileSync(path.join(result.dir,'tailwind-v4.css'),'utf8');assert.match(tailwind,/@import "tailwindcss"/);assert.match(tailwind,/--color-accent: var\(--accent\)/);assert.match(tailwind,/--radius-md: var\(--radius-md\)/);
    const scanned=JSON.parse(fs.readFileSync(path.join(result.dir,'source/scanned-files.json'),'utf8'));assert.ok(scanned.files.some(x=>x.path==='src/styles/tokens.css'&&x.kind==='style'));assert.ok(scanned.files.some(x=>x.path==='src/components/Button.tsx'&&x.kind==='component'));
    const sourceTokens=JSON.parse(fs.readFileSync(path.join(result.dir,'source/tokens.source.json'),'utf8'));assert.equal(sourceTokens.tokenCount,3);assert.ok(sourceTokens.tokens.some(x=>x.name==='--color-primary'&&x.normalizedRole==='accent'));
    const report=JSON.parse(fs.readFileSync(path.join(result.dir,'source/token-contract.report.json'),'utf8'));assert.equal(report.contract,'TOKEN_SCHEMA');assert.equal(report.selfCheck.ok,true);assert.ok(report.summary.declaredTokens>40);assert.ok(report.summary.sourceBackedTokens>0);
    const evidence=JSON.parse(fs.readFileSync(path.join(result.dir,'source/token-evidence.json'),'utf8'));
    assert.ok(evidence.scannedFiles.includes('src/styles/tokens.css'));
    assert.ok(evidence.colors.some(x=>x.value==='#ff3366'&&x.sources.includes('src/styles/tokens.css')));
    assert.ok(report.tokens.some(x=>x.name==='--accent'&&x.confidence==='medium'&&x.sourceName==='--color-primary'));
    const index=JSON.parse(fs.readFileSync(path.join(result.dir,'source/snippets/INDEX.json'),'utf8'));assert.deepEqual(index.snippets,[{path:'source/snippets/button.tsx',role:'button',sourcePath:'src/components/Button.tsx'}]);
    assert.match(fs.readFileSync(path.join(result.dir,'preview/app.html'),'utf8'),/src\/components\/Button.tsx/);
  }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(source,{recursive:true,force:true});}
});

test('OD047 · reserva ids distintos em imports simultâneos com mesmo nome',async()=>{
  const root=temp(),source=temp();try{fs.writeFileSync(path.join(source,'package.json'),JSON.stringify({name:'@acme/kami-app'}));
    const [a,b]=await Promise.all([ds.importLocalDesignSystemProject(source,root),ds.importLocalDesignSystemProject(source,root)]);
    assert.deepEqual(new Set([a.id,b.id]),new Set(['kami-app','kami-app-2']));
    for(const result of [a,b])assert.equal(JSON.parse(fs.readFileSync(path.join(result.dir,'manifest.json'),'utf8')).id,result.id);
  }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(source,{recursive:true,force:true});}
});

test('OD047 · aloca slug após ids reservados',async()=>{
  const root=temp(),source=temp();try{fs.writeFileSync(path.join(source,'package.json'),JSON.stringify({name:'@acme/kami-app'}));
    const a=await ds.importLocalDesignSystemProject(source,root,{reservedIds:['kami-app']});
    const b=await ds.importLocalDesignSystemProject(source,root,{reservedIds:['kami-app']});
    assert.equal(a.id,'kami-app-2');assert.equal(b.id,'kami-app-3');
  }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(source,{recursive:true,force:true});}
});

test('OD047 · grava modo verbatim e craft aplicado no manifest',async()=>{
  const root=temp(),source=temp();try{const result=await ds.importLocalDesignSystemProject(source,root,{now:new Date('2026-05-18T09:00:00.000Z'),importMode:'verbatim',craftApplies:['color','accessibility-baseline','color']});
    const manifest=JSON.parse(fs.readFileSync(path.join(result.dir,'manifest.json'),'utf8'));assert.equal(manifest.importMode,'verbatim');assert.deepEqual(manifest.craft,{applies:['color','accessibility-baseline'],suggested:[],exemptions:[]});
  }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(source,{recursive:true,force:true});}
});

test('OD047 · rota importa {path,name} no diretório interno e ignora root do corpo',async()=>{
  const root=temp(),source=temp(),attackerRoot=temp();
  try{
    fs.mkdirSync(path.join(source,'src/styles'),{recursive:true});
    fs.writeFileSync(path.join(source,'package.json'),JSON.stringify({name:'fixture-import'}));
    fs.writeFileSync(path.join(source,'src/styles/tokens.css'),':root { --color-accent: #7a3e9d; }');
    const {criarServicoDesignSystems}=await import('../servidor/estudio/sistemas-od.mjs');
    const service=criarServicoDesignSystems({raiz:root});
    const result=await service.importar({path:source,name:'Horta Sintética',root:attackerRoot});

    assert.ok(result.dir.startsWith(path.join(root,'sistemas')));
    assert.ok(fs.existsSync(path.join(result.dir,'USAGE.md')));
    assert.ok(fs.existsSync(path.join(result.dir,'components.html')));
    const report=JSON.parse(fs.readFileSync(path.join(result.dir,'source/token-contract.report.json'),'utf8'));
    assert.equal(report.selfCheck.ok,true);
    assert.match(fs.readFileSync(path.join(result.dir,'tokens.css'),'utf8'),/--accent:\s*#7a3e9d/);
    assert.deepEqual(fs.readdirSync(attackerRoot),[]);
  }finally{
    fs.rmSync(root,{recursive:true,force:true});
    fs.rmSync(source,{recursive:true,force:true});
    fs.rmSync(attackerRoot,{recursive:true,force:true});
  }
});

function json(value,status=200){return Promise.resolve({ok:status>=200&&status<300,status,json:async()=>value,text:async()=>JSON.stringify(value)});}
function text(value,status=200){return Promise.resolve({ok:status>=200&&status<300,status,json:async()=>JSON.parse(value),text:async()=>value});}
