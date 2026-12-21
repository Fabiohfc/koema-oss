const SCHEMA = [
  ['--bg','A1-identity'],['--surface','A1-identity'],['--surface-warm','B-slot','var(--surface)'],
  ['--fg','A1-identity'],['--fg-2','B-slot','var(--fg)'],['--muted','A1-identity'],
  ['--meta','B-slot','var(--muted)'],['--border','A1-identity'],['--border-soft','B-slot','var(--border)'],
  ['--accent','A1-identity'],['--accent-on','A2',null,'#ffffff'],
  ['--accent-hover','A2',null,'color-mix(in oklab, var(--accent), black 8%)'],
  ['--accent-active','A2',null,'color-mix(in oklab, var(--accent), black 14%)'],
  ['--success','A2',null,'#16a34a'],['--warn','A2',null,'#eab308'],['--danger','A2',null,'#dc2626'],
  ['--font-display','A1-identity'],['--font-body','A1-identity'],['--font-mono','A2',null,'ui-monospace, "SF Mono", Menlo, monospace'],
  ...['xs','sm','base','lg','xl','2xl','3xl','4xl'].map(x=>[`--text-${x}`,'A1-structure']),
  ['--leading-body','A1-structure'],['--leading-tight','A1-structure'],['--tracking-display','A1-structure'],
  ...[['1','4px'],['2','8px'],['3','12px'],['4','16px'],['5','20px'],['6','24px'],['8','32px'],['12','48px']].map(([n,v])=>[`--space-${n}`,'A2',null,v]),
  ['--section-y-desktop','A1-structure'],['--section-y-tablet','A1-structure'],['--section-y-phone','A1-structure'],
  ...[['sm','8px'],['md','12px'],['lg','16px'],['pill','9999px']].map(([n,v])=>[`--radius-${n}`,'A2',null,v]),
  ['--elev-flat','A2',null,'none'],['--elev-ring','A2',null,'0 0 0 1px var(--border)'],
  ['--elev-raised','A2',null,'0 2px 8px color-mix(in oklab, var(--fg), transparent 92%)'],
  ['--focus-ring','A2',null,'0 0 0 3px color-mix(in oklab, var(--accent), transparent 70%)'],
  ['--motion-fast','A2',null,'150ms'],['--motion-base','A2',null,'200ms'],['--ease-standard','A2',null,'cubic-bezier(0.2, 0, 0, 1)'],
  ['--container-max','A1-structure'],['--container-gutter-desktop','A1-structure'],
  ['--container-gutter-tablet','A1-structure'],['--container-gutter-phone','A1-structure'],
].map(([name,layer,aliasTo,fallback])=>({name,layer,aliasTo,fallback}));

const HINTS = {
  '--bg':['background','bg'],'--surface':['surface','card','popover','panel'],
  '--surface-warm':['surface-warm','secondary','subtle'],'--fg':['foreground','text','fg'],
  '--fg-2':['text-secondary','secondary-foreground','secondary-fg','fg-2'],
  '--muted':['muted','placeholder','subtext'],'--meta':['meta','caption','tertiary'],
  '--border':['border'],'--border-soft':['border-soft','border-subtle','separator'],
  '--accent':['accent','primary','brand'],'--accent-on':['accent-on','primary-foreground','accent-foreground','on-primary'],
  '--font-display':['font-display','font-heading','font-title','font-sans','font-family'],
  '--font-body':['font-body','font-sans','font-family','font'],
  '--font-mono':['font-mono','font-code','font-monospace'],
  '--radius-sm':['radius-sm','radius-small'],'--radius-md':['radius-md','radius-card','radius'],
  '--radius-lg':['radius-lg','radius-xl','radius-panel'],'--radius-pill':['radius-pill','radius-full'],
  '--container-max':['container-max','container'],
  '--container-gutter-desktop':['container-gutter-desktop','gutter-desktop'],
  '--container-gutter-tablet':['container-gutter-tablet','gutter-tablet'],
  '--container-gutter-phone':['container-gutter-phone','gutter-phone'],
};

// porta de apps/daemon/src/design-systems/token-contract.ts:142
export function buildDesignTokenContract(input = {}) {
  const generatedAt = (input.generatedAt ?? new Date()).toISOString();
  const sourceTokens = Array.isArray(input.sourceTokens) ? input.sourceTokens
    : Object.entries(input).filter(([key,value])=>key!=='generatedAt'&&typeof value==='string')
      .map(([name,value])=>({name:name.startsWith('--')?name:`--${name}`,value,source:'input'}));
  const bindings = SCHEMA.map(spec => bind(spec, sourceTokens));
  const tokensCss = renderCss(bindings);
  const selfCheck = validateDesignTokenOutputs({tokensCss});
  const layers = Object.fromEntries(['A1-identity','A1-structure','A2','B-slot'].map(layer => {
    const rows = bindings.filter(row => row.layer === layer);
    return [layer,{total:rows.length,sourceBacked:rows.filter(x=>x.confidence==='high'||x.confidence==='medium').length,
      fallback:rows.filter(x=>x.confidence==='fallback').length,alias:rows.filter(x=>x.confidence==='alias').length}];
  }));
  const sourceBackedA1 = bindings.filter(x=>x.layer.startsWith('A1')&&(x.confidence==='high'||x.confidence==='medium')).length;
  const requiredA1 = bindings.filter(x=>x.layer.startsWith('A1')).length;
  const fallbackTokens = bindings.filter(x=>x.confidence==='fallback').length;
  const aliasTokens = bindings.filter(x=>x.confidence==='alias').length;
  const score = bindings.length ? Math.round(100*(sourceBackedA1+bindings.filter(x=>x.confidence==='high').length)/bindings.length) : 0;
  const grade = score >= 70 ? 'excellent' : score >= 35 ? 'usable' : score >= 10 ? 'needs-review' : 'needs-rebuild';
  const oldRequired=['--color-background','--color-foreground','--color-primary','--font-sans','--radius'];
  const oldNames=new Set(sourceTokens.map(x=>x.name));
  const report = {schemaVersion:1,contract:'TOKEN_SCHEMA',generatedAt,summary:{totalTokens:bindings.length,
    declaredTokens:bindings.length,sourceBackedTokens:bindings.filter(x=>x.sources.length).length,sourceBackedA1,
    requiredA1,fallbackTokens,aliasTokens,score,grade,recommendRebuild:grade==='needs-rebuild'},
    grade:oldRequired.every(name=>oldNames.has(name))?'usable':'needs-review',
    missing:oldRequired.filter(name=>!oldNames.has(name)),layers,selfCheck,tokens:bindings};
  return {bindings,report,tokensCss};
}

function bind(spec, sourceTokens) {
  const valid = sourceTokens.map(t=>({...t,name:String(t.name||'').trim(),value:String(t.value||'').trim()}));
  const exact = valid.find(t=>t.name===spec.name && usable(t.value));
  if (exact) return binding(spec,exact.value,'high',`Exact source token ${exact.name} matched TOKEN_SCHEMA.`,refs(exact),exact.name);
  const needles = HINTS[spec.name] || [];
  const candidates = valid.map(token=>({token,score:scoreName(token.name,needles)}))
    .filter(x=>x.score>0&&usable(x.token.value)&&validFor(spec.name,x.token.value))
    .sort((a,b)=>b.score-a.score||a.token.name.localeCompare(b.token.name));
  if (candidates[0]) {
    const token = candidates[0].token;
    const reason = `Mapped source token ${token.name} to ${spec.name} by role/name heuristic.`;
    return binding(spec, token.value, 'medium', reason, refs(token), token.name);
  }
  if (spec.layer==='B-slot'&&spec.aliasTo) return binding(spec,spec.aliasTo,'alias',`No richer source tier found; using schema alias ${spec.aliasTo}.`,[]);
  if (spec.fallback) return binding(spec,spec.fallback,'fallback','No source-backed value found; using TOKEN_SCHEMA A2 fallback.',[]);
  return binding(spec,'initial','low','No source-backed value or schema fallback found.',[]);
}

function binding(spec,value,confidence,reason,sources,sourceName) {
  return {name:spec.name,layer:spec.layer,value,confidence,reason,sources,...(sourceName?{sourceName}:{})};
}
function refs(token) { return [token.source ? `${token.source}${token.line ? `:${token.line}` : ''}` : ''].filter(Boolean); }
function scoreName(name, needles) {
  const normalized = name.toLowerCase().replace(/^--/, '');
  const scores = needles.map(needle => {
    if (normalized === needle) return 100;
    if (normalized.endsWith(`-${needle}`)) return 80;
    return normalized.includes(needle) ? 40 : 0;
  });
  return Math.max(0, ...scores);
}
function usable(value) { return Boolean(value)&&!/^var\(/i.test(value)&&value.length<=160; }
function validFor(name,value) {
  if (name.startsWith('--font')) return /[a-z]/i.test(value);
  if (name.includes('radius')||name.includes('container')||name.includes('space-')||name.startsWith('--text-')) return /\d/.test(value);
  if (['--bg','--surface','--surface-warm','--fg','--fg-2','--muted','--meta','--border','--border-soft','--accent','--accent-on'].includes(name))
    return /^(#(?:[\da-f]{3,8})|rgba?\(|hsla?\(|oklch\(|oklab\()/i.test(value);
  return true;
}

// porta de apps/daemon/src/design-systems/token-contract.ts:171
export function validateDesignTokenOutputs(input = {}) {
  const errors=[]; const warnings=[]; const declarations=parseDeclarations(String(input.tokensCss||''));
  const declared=new Set(declarations.keys()); const schemaNames=new Set(SCHEMA.map(x=>x.name));
  for(const spec of SCHEMA) if(!declared.has(spec.name)) errors.push(`tokens.css is missing ${spec.name}`);
  for(const name of declared) if(!schemaNames.has(name)) errors.push(`tokens.css declares non-schema token ${name}`);
  for (const [name, value] of declarations) {
    for (const ref of variableRefs(value)) {
      if (!declared.has(ref)) errors.push(`${name} references undeclared token ${ref}`);
    }
  }
  if (input.fixtureHtml !== undefined) {
    for (const ref of variableRefs(input.fixtureHtml)) {
      if (!declared.has(ref)) errors.push(`components.html references undeclared token ${ref}`);
    }
  }
  const fixtureCss=String(input.fixtureHtml||'').replace(/:root(?!\[)\s*\{[\s\S]*?\}/g,'');
  const uses=(fixtureCss.match(/var\(--accent\)/g)||[]).length;
  if(uses>2) warnings.push(`components.html references --accent ${uses} times; schema lint target is <=2 visible uses`);
  return {ok:errors.length===0,errors,warnings};
}
function parseDeclarations(css) { const map=new Map(); for(const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) map.set(m[1],m[2].trim()); return map; }
function variableRefs(raw) { return [...String(raw).matchAll(/var\(\s*(--[\w-]+)/g)].map(m=>m[1]); }
function renderCss(bindings) {
  return [
    ':root {',
    '  /* OD TOKEN_SCHEMA contract. Evidence lives in source/token-contract.report.json. */',
    ...bindings.map(binding => `  ${binding.name}: ${binding.value};`),
    '}',
    '',
  ].join('\n');
}

// porta de apps/daemon/src/design-systems/token-evidence.ts:43
export function createDesignTokenEvidenceCollector() {
  const groups=Object.fromEntries(['color','typography','spacing','radius','shadow'].map(kind=>[kind,new Map()]));
  const scannedFiles=[];
  function addEvidence(kind,value,file,name) {
    const key=`${name||''}|${String(value).toLowerCase()}`; const prior=groups[kind].get(key);
    const entry=prior||{kind,value,sources:[],usage:[]}; if(name) entry.name=name;
    if(!entry.sources.includes(file)) entry.sources.push(file); groups[kind].set(key,entry);
  }
  function scanText({text,file,language}={}) {
    const source=String(text??''); const filename=String(file??''); scannedFiles.push(filename);
    for(const m of source.matchAll(/#[0-9a-f]{3,8}\b/gi)) addEvidence('color',m[0],filename);
    for(const m of source.matchAll(/(--[\w-]+)\s*:\s*([^;{}\n]+);/g)) {
      const name=m[1],value=m[2].trim(); if(value.length>120) continue;
      if(/^#|^rgba?\(|^hsla?\(/i.test(value)||/color|background|accent|border/i.test(name)) addEvidence('color',value,filename,name);
      if(/font/i.test(name)&&/[a-z]/i.test(value)) addEvidence('typography',value.replace(/["']/g,''),filename,name);
      if(/spacing|gap|gutter|padding|margin/i.test(name)&&/\d/.test(value)) addEvidence('spacing',value,filename,name);
      if(/radius/i.test(name)&&/\d/.test(value)) addEvidence('radius',value,filename,name);
      if(/shadow|elev/i.test(name)) addEvidence('shadow',value,filename,name);
    }
    for(const m of source.matchAll(/font-family\s*:\s*([^;\n]+)/gi)) addEvidence('typography',m[1].replace(/["']/g,'').trim(),filename);
    const spacingPattern = /(?:padding|margin|gap|inset|top|left|right|bottom)\s*:\s*(\d+(?:\.\d+)?(?:px|rem|em))/gi;
    for (const match of source.matchAll(spacingPattern)) {
      addEvidence('spacing', match[1], filename);
    }
    for(const m of source.matchAll(/border-radius\s*:\s*([^;\n]+)/gi)) addEvidence('radius',m[1].trim(),filename);
    for(const m of source.matchAll(/box-shadow\s*:\s*([^;\n]+)/gi)) addEvidence('shadow',m[1].trim(),filename);
    if(language==='js'||language==='ts') for(const m of source.matchAll(/["'](#[0-9a-f]{3,8})["']/gi)) addEvidence('color',m[1],filename);
  }
  function toReport({warnings=[],endedAt=new Date().toISOString()}={}) {
    const sorted=kind=>[...groups[kind].values()].sort((a,b)=>(a.name||a.value).localeCompare(b.name||b.value));
    return {
      colors: sorted('color'),
      typography: sorted('typography'),
      spacing: sorted('spacing'),
      radius: sorted('radius'),
      shadow: sorted('shadow'),
      scannedFiles: [...scannedFiles],
      warnings,
      endedAt,
    };
  }
  return {scannedFiles,scanText,toReport,add(file,text){scanText({file,text});},collect(){
    const report=toReport({warnings:[],endedAt:''});
    return {files:scannedFiles.map(file=>({file})),colors:[...new Set(report.colors.map(x=>x.value))],
      fontFamilies:[...new Set(report.typography.map(x=>x.value))],spacing:[...new Set(report.spacing.map(x=>x.value))]};
  }};
}
