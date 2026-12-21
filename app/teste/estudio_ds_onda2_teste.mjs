import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ds from '../servidor/estudio/sistemas-od.mjs';
import { blocosSistemaOD } from '../servidor/estudio/estudio.mjs';
const factory=fileURLToPath(new URL('../servidor/estudio/od/design-systems/',import.meta.url));
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'koema-ds-'));

test('OD040 · escrita gerada preserva edição manual', () => {
  const root = tmp();
  try {
    ds.createUserDesignSystem({ root, id: 'x' });
    const dir = path.join(root, 'x');
    ds.filterGeneratedWritesPreservingUserEdits(dir, { 'tokens.css': 'a' });
    fs.writeFileSync(path.join(dir, 'tokens.css'), 'manual');
    assert.deepEqual(ds.filterGeneratedWritesPreservingUserEdits(dir, { 'tokens.css': 'b' }), []);
    assert.equal(fs.readFileSync(path.join(dir, 'tokens.css'), 'utf8'), 'manual');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test('OD041 · extractSwatches reproduz os swatches de três DESIGN.md de fábrica',()=>{for(const [id,want] of Object.entries({stripe:['#533afd','#e5edf5','#061b31','#1c1e54'],airbnb:['#ffffff','#f2f2f2','#ff385c','#ff385c'],airtable:['#181d26','#e0e2e6','#181d26','#1b61c9']})){const md=fs.readFileSync(path.join(factory,id,'DESIGN.md'),'utf8');assert.deepEqual(ds.extractSwatches(md),want,id);}});
test('OD042 · pickSwatchRow escolhe slots por heurística',()=>assert.deepEqual(ds.pickSwatchRow([{name:'background',value:'#ffffff'},{name:'text',value:'#111111'},{name:'accent',value:'#ff0000'},{name:'border',value:'#cccccc'}]).values,['#ffffff','#cccccc','#111111','#ff0000']));
test('OD043 · parseFrontmatter preserva corpo e scalars básicos',()=>{const p=ds.parseFrontmatter('---\nname: Foo\ncount: 2\ntags:\n  - a\n  - b\n---\nHello');assert.deepEqual(p.data,{name:'Foo',count:2,tags:['a','b']});assert.equal(p.body,'Hello');});
test('OD044 · buildDesignTokenContract mapeia evidência para TOKEN_SCHEMA',()=>{const c=ds.buildDesignTokenContract({'color-background':'#fff','color-foreground':'#111','color-primary':'#00f','font-sans':'Arial','radius':'8px'});assert.ok(c.report.summary.declaredTokens>40);assert.match(c.tokensCss,/--accent: #00f/);assert.doesNotMatch(c.tokensCss,/--color-primary/);});
test('OD045 · validateDesignTokenOutputs recusa referência não declarada',()=>{const r=ds.validateDesignTokenOutputs({tokensCss:':root { --bg: #fff; }',fixtureHtml:'a{color:var(--evil)}'});assert.equal(r.ok,false);assert.ok(r.errors.includes('components.html references undeclared token --evil'));});
test('OD046 · coletor reúne evidência css',()=>{const c=ds.createDesignTokenEvidenceCollector();c.add('a.css','a{color:#fff;font-family:Arial;margin:4px}');assert.ok(c.collect().colors.includes('#fff'));});
test('OD047 · importação local tem teto e gera pacote',()=>{const root=tmp(),src=tmp();try{fs.writeFileSync(path.join(src,'a.css'),'a{color:#112233}');const r=ds.importLocalDesignSystemProject({source:src,root,id:'importado'});assert.ok(r.system);assert.ok(r.sourceContext.colors.includes('#112233'));assert.throws(()=>ds.importLocalDesignSystemProject({source:src,root,id:'outro',limits:{bytes:1}}),/teto/);}finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(src,{recursive:true,force:true});}});
test('OD048 · coleta contexto local sem rede',()=>assert.equal(ds.collectDesignSystemSourceContext({files:[{path:'README',summary:'x'}]}).sourceFiles.length,1));
test('OD049 · mescla contexto na entrada de geração',()=>assert.match(ds.mergeSourceContextIntoInput({}, {notes:'origem'}).sourceNotes,/origem/));
test('OD050 · store de jobs acompanha estado e progresso', () => {
  const jobs = ds.createDesignSystemGenerationJobStore();
  const created = jobs.create({});
  assert.equal(jobs.update(created.id, { status: 'running', progress: 50 }).progress, 50);
});

test('OD051 · skills markdown inclui referência de paleta', () => {
  const guide = ds.buildDesignSystemSkillsMarkdown({ id: 'x', design: '**Accent** #123456' });
  assert.match(guide, /Palette quick reference/);
});

test('OD052 · archive ZIP omite ledger gerado', () => {
  const root = tmp();
  try {
    ds.createUserDesignSystem({ root, id: 'x' });
    const archive = ds.buildUserDesignSystemArchive(root, 'user:x');
    assert.equal(archive.buffer.readUInt32LE(0), 0x04034b50);
    assert.ok(!archive.buffer.toString('utf8').includes('.od-generated.json'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD053 · inicia extração e grava o projeto da marca no estado do Estúdio', async () => {
  const root = tmp();
  try {
    const { openEstudioProjectDb } = await import('../servidor/estudio/marca/projetos-db.mjs');
    const job = await ds.startBrandExtraction({
      url: 'https://example.com',
      brandsRoot: path.join(root, 'brands'),
      projectsRoot: path.join(root, 'projetos'),
      db: openEstudioProjectDb(root),
    });
    const estado = JSON.parse(fs.readFileSync(path.join(root, 'estado.json'), 'utf8'));
    assert.equal(estado.projetos[job.projectId].nome, 'example.com Design System');
    assert.equal(estado.projetos[job.projectId].kind, 'brand');
    assert.ok(estado.projetos[job.projectId].conversas[job.conversationId]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD054 · finaliza marca validada em sistema de usuário', async () => {
  const root = tmp();
  try {
    const brand = {
      name: 'X',
      colors: [
        { role: 'background', hex: '#ffffff' },
        { role: 'foreground', hex: '#111111' },
        { role: 'accent', hex: '#123456' },
      ],
    };
    const brandsRoot = path.join(root, 'brands');
    const projectsRoot = path.join(root, 'projetos');
    const userDesignSystemsRoot = path.join(root, 'systems');
    const projectId = 'brand-x';
    fs.mkdirSync(path.join(brandsRoot, 'x'), { recursive: true });
    fs.mkdirSync(path.join(projectsRoot, projectId), { recursive: true });
    fs.writeFileSync(path.join(brandsRoot, 'x', 'meta.json'), JSON.stringify({
      id: 'x', sourceUrl: 'https://x.test/', status: 'extracting', projectId,
    }));
    fs.writeFileSync(path.join(projectsRoot, projectId, 'brand.json'), JSON.stringify(brand));
    const result = await ds.finalizeBrand({
      id: 'x', brandsRoot, projectsRoot, userDesignSystemsRoot, projectId,
    });
    assert.equal(result.brand.name, 'X');
    assert.equal(result.designSystemId, 'user:x');
    assert.ok(fs.existsSync(path.join(userDesignSystemsRoot, 'x', 'DESIGN.md')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD053 · recusa id de marca inválido', () => {
  assert.throws(() => ds.startBrandExtraction({ url: 'https://example.com', id: '../outside' }),
    /id de marca inválido/);
});

test('OD054 · recusa marca que não satisfaz o schema', async () => {
  const root = tmp();
  try {
    const brandsRoot = path.join(root, 'brands');
    const projectsRoot = path.join(root, 'projetos');
    const projectId = 'brand-bad-brand';
    fs.mkdirSync(path.join(brandsRoot, 'bad-brand'), { recursive: true });
    fs.mkdirSync(path.join(projectsRoot, projectId), { recursive: true });
    fs.writeFileSync(path.join(brandsRoot, 'bad-brand', 'meta.json'), JSON.stringify({
      id: 'bad-brand', sourceUrl: 'https://bad.test/', projectId,
    }));
    fs.writeFileSync(path.join(projectsRoot, projectId, 'brand.json'), JSON.stringify({
      name: 'Sem paleta',
    }));
    await assert.rejects(ds.finalizeBrand({
      id: 'bad-brand', brandsRoot, projectsRoot, userDesignSystemsRoot: path.join(root, 'systems'),
      projectId,
    }),
      /colors.*background.*foreground.*accent/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD055 · recusa retry sem id seguro', () => {
  assert.throws(() => ds.continueBrandExtraction({ id: '../outside' }, { html: '<title>X</title>' }),
    /id de marca inválido/);
});

test('OD051 · guia preserva resumo, superfície, paleta e proveniência', () => {
  const guide = ds.buildDesignSystemSkillsMarkdown({
    title: 'Acme Brand',
    summary: 'A bold developer-tools brand.',
    category: 'Developer Tools',
    surface: 'web',
    palette: {
      background: '#ffffff', foreground: '#111111', accent: '#ff5a36',
      border: '#e6e1d8', muted: '#706b65',
    },
    provenance: { sourceUrls: ['https://acme.example'] },
  });
  assert.match(guide, /# How to use the Acme Brand design system/);
  assert.match(guide, /A bold developer-tools brand/);
  assert.match(guide, /landing pages/);
  assert.match(guide, /#ff5a36/);
  assert.match(guide, /https:\/\/acme\.example/);
  assert.match(guide, /https:\/\/github\.com\/nexu-io\/open-design/);
});

test('OD051 · guia enquadra superfície não web e resumo vazio', () => {
  const guide = ds.buildDesignSystemSkillsMarkdown({
    title: 'Sonic', summary: '', category: 'Media', surface: 'audio',
    palette: {
      background: '#ffffff', foreground: '#111111', accent: '#ff5a36',
      border: '#e6e1d8', muted: '#706b65',
    },
  });
  assert.match(guide, /audio, podcast, and sonic-brand work/);
  assert.match(guide, /Sonic-logo & jingle direction/);
  assert.doesNotMatch(guide, /\n\n\n/);
});

test('OD052 · arquivo inclui a árvore completa e guia gerado sem metadados internos', () => {
  const root = tmp();
  try {
    const dir = path.join(root, 'acme-brand');
    fs.mkdirSync(path.join(dir, 'system'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'DESIGN.md'), '# Acme Brand\n\nAccent: #ff5a36\n');
    fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({
      title: 'Acme Brand', category: 'Developer Tools', surface: 'web',
      provenance: { sourceUrls: ['https://acme.example'] },
    }));
    fs.writeFileSync(path.join(dir, 'system', 'kit.html'), '<h1>Kit</h1>');
    const archive = ds.buildUserDesignSystemArchive(root, 'user:acme-brand');
    const raw = archive.buffer.toString('utf8');
    assert.equal(archive.title, 'Acme Brand');
    assert.match(raw, /DESIGN\.md/);
    assert.match(raw, /system\/kit\.html/);
    assert.match(raw, /SKILLS\.md/);
    assert.doesNotMatch(raw, /metadata\.json|\.od-generated\.json/);
    assert.match(raw, /#ff5a36/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD052 · arquivo respeita guia próprio e exclui symlink externo', () => {
  const root = tmp();
  try {
    const dir = path.join(root, 'kit');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'DESIGN.md'), '# Kit');
    fs.writeFileSync(path.join(dir, 'SKILLS.md'), 'CUSTOM GUIDE');
    fs.writeFileSync(path.join(root, 'secret.txt'), 'TOP SECRET');
    fs.symlinkSync(path.join(root, 'secret.txt'), path.join(dir, 'leak.txt'));
    const archive = ds.buildUserDesignSystemArchive(root, 'user:kit');
    const raw = archive.buffer.toString('utf8');
    assert.match(raw, /CUSTOM GUIDE/);
    assert.doesNotMatch(raw, /leak\.txt|TOP SECRET/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD052 · arquivo retorna null para preset e sistema ausente', () => {
  const root = tmp();
  try {
    assert.equal(ds.buildUserDesignSystemArchive(root, 'airbnb'), null);
    assert.equal(ds.buildUserDesignSystemArchive(root, 'user:does-not-exist'), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test('OD057 · brandToDesignMd renderiza um Brand no formato DESIGN.md do OD',()=>{const brand={name:'X',colors:[{role:'accent',name:'Accent',hex:'#123456',usage:'ações'}],typography:{display:{family:'Arial',fallbacks:[],weights:[400,700]},body:{family:'Arial',fallbacks:[],weights:[400,700]}},voice:{adjectives:[],tone:'',messagingPillars:[],vocabulary:{use:[],avoid:[]}},imagery:{style:'',subjects:[],treatment:'',avoid:[]},layout:{radius:'8px',borderWeight:'1px',spacing:'8px',postureRules:[]}};const md=ds.brandToDesignMd(brand);assert.match(md,/## Color Palette/);assert.match(md,/## Typography/);assert.match(md,/## Voice & Tone/);assert.match(md,/accent: "#123456"/);});
test('OD058 · brandFromDesignMd recupera identidade, paleta e fontes de DESIGN.md',()=>{const brand={name:'North',colors:[{role:'background',name:'Paper',hex:'#fafafa',usage:'canvas',oklch:''},{role:'foreground',name:'Ink',hex:'#111111',usage:'text',oklch:''},{role:'accent',name:'Brand',hex:'#ff3366',usage:'actions',oklch:''}],typography:{display:{family:'North Display',fallbacks:[],weights:[400,700]},body:{family:'North Sans',fallbacks:[],weights:[400,700]}},voice:{adjectives:[],tone:'',messagingPillars:[],vocabulary:{use:[],avoid:[]}},imagery:{style:'',subjects:[],treatment:'',avoid:[]},layout:{radius:'8px',borderWeight:'1px',spacing:'8px',postureRules:[]}};const restored=ds.brandFromDesignMd({markdown:ds.brandToDesignMd(brand),sourceUrl:'designmd://north'});assert.equal(restored.name,'North');assert.deepEqual(restored.colors.slice(0,3).map(x=>[x.role,x.hex]),[['background','#fafafa'],['foreground','#111111'],['accent','#ff3366']]);assert.equal(restored.typography.display.family,'North Display');assert.equal(restored.typography.body.family,'North Sans');});
test('OD059 · rebuildSystem gera sistema da marca persistida', async () => {
  const root = tmp();
  try {
    const brandsRoot = path.join(root, 'brands');
    const brandDir = path.join(brandsRoot, 'x');
    fs.mkdirSync(brandDir, { recursive: true });
    fs.writeFileSync(path.join(brandDir, 'brand.json'), JSON.stringify({
      name: 'X',
      colors: [
        { role: 'background', hex: '#ffffff' },
        { role: 'foreground', hex: '#111111' },
        { role: 'accent', hex: '#123456' },
      ],
    }));
    const result = await ds.rebuildSystem(brandsRoot, 'x');
    assert.ok(result.files.includes('BRAND-SYSTEM.md')); // system.ts:124 grava o sistema do motor (build.ts:251), sem DESIGN.md
    assert.ok(result.files.includes('artifacts/deck.html'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test('OD060 · validateBrand recusa nome vazio e ausência de cores obrigatórias',()=>{assert.throws(()=>ds.validateBrand({name:'  '}),/missing required/);assert.throws(()=>ds.validateBrand({name:'x',colors:[]}),/background, foreground and accent/);});
test('OD061 · prefetch seguro usa fetch injetável e recusa loopback',async()=>{let calls=0;const r=await ds.prefetchBrand('https://example.com',{lookup:async()=>[{address:'93.184.216.34'}],fetchImpl:async()=>{calls++;return{ok:true,arrayBuffer:async()=>Buffer.from('<title>X</title>')}}});assert.equal(r.brand.name,'X');assert.equal(calls,1);await assert.rejects(ds.safeFetch('http://127.0.0.1',{fetchImpl:async()=>{throw Error('called')}}),/host local/);await assert.rejects(ds.safeFetch('https://public.example',{lookup:async()=>[{address:'100.64.0.1'}],fetchImpl:async()=>{throw Error('called')}}),/host local/);assert.throws(()=>ds.startBrandExtraction({url:'https://x',id:'../escape'}),/id de marca inválido/);});
test('OD062 · fallback de logo',()=>assert.ok(ds.ensureLogoFallback({name:'X'}).length));
test('OD064 · self-host de fontes grava arquivos reais usando fetch injetável',async()=>{const root=tmp();try{const face=Buffer.concat([Buffer.from('wOF2'),Buffer.alloc(8)]);const result=await ds.selfHostGoogleFonts({typography:{display:{family:'Acme Sans',googleFontsUrl:'https://fonts.googleapis.com/css?family=Acme'}}},root,{lookup:async()=>[{address:'93.184.216.34'}],fetchImpl:async url=>String(url).includes('googleapis')?new Response("@font-face{font-family:'Acme Sans';font-weight:400;src:url(https://font.example/acme.woff2) format('woff2')}"):new Response(face)});assert.equal(result.length,1);assert.ok(fs.existsSync(path.join(root,'fonts',result[0].file)));assert.match(fs.readFileSync(path.join(root,'fonts','fonts.css'),'utf8'),/font-family: "Acme Sans"/);assert.deepEqual(await ds.selfHostGoogleFonts({typography:{}},root),result);}finally{fs.rmSync(root,{recursive:true,force:true});}});
// OD kit-render.ts:80 escapa só `</` e U+2028/2029 no JSON embutido; `<script>` sem barra não fecha a tag.
test('OD065 · preview HTML escapa fechamento de script no payload', () => {
  const html = ds.writeBrandKitPreview({ name: '</script><script>alert(1)</script>' });
  assert.doesNotMatch(html, /<\/script><script>alert/);
  assert.match(html, /<\\\/script><script>alert\(1\)<\\\/script>/);
});
test('OD067 · registra as rotas de marca do OD sob o prefixo do Estúdio', async () => {
  // Os casos do OD (brand-routes.test.ts) estão em estudio_odt_marca_067_teste.mjs; aqui só a tabela de rotas.
  const { criarAppHttp } = await import('../servidor/estudio/marca/rotas-http.mjs');
  const app = criarAppHttp();
  ds.registerBrandRoutes(app, { brandsRoot: tmp(), db: null });
  const casa = (method, url) => app.casa({ method, url });
  const base = '/api/k/estudio/marcas';
  assert.ok(casa('GET', base) && casa('POST', base));
  assert.ok(casa('GET', `${base}/acme`) && casa('DELETE', `${base}/acme`) && casa('GET', `${base}/acme/logo`));
  for (const rota of ['continue-extraction', 'cancel-extraction', 'preview', 'finalize', 'extract-from-html']) {
    assert.ok(casa('POST', `${base}/acme/${rota}`), rota);
  }
  assert.equal(casa('PUT', `${base}/acme`), false);
});
test('OD069 · resolveCraftRequirements combina requeridos, aplicaciones, dispensas y tipografía de deck',()=>assert.deepEqual(ds.resolveCraftRequirements({metadataKind:'deck',skillRequires:['color','typography'],designSystemApplies:['accessibility'],designSystemExemptions:['color']}),['typography','accessibility']));
test('OD070 · loadCraftSections lê seções indicadas em ordem e ignora inexistentes',async()=>{const root=tmp();try{fs.writeFileSync(path.join(root,'a.md'),'A');const r=await ds.loadCraftSections(root,['a','missing']);assert.deepEqual(r.sections,['a']);assert.equal(r.body,'### a\n\nA');}finally{fs.rmSync(root,{recursive:true,force:true});}});
test('OD071 · sistema de fábrica chega ao contexto que consome o Estúdio',()=>{const s=ds.criarSistemasEstudioOD({fabrica:factory,raiz:tmp()}).pegar('stripe');assert.equal(s.disponivel,true);assert.match(s.design,/Stripe/);});
// OD design-systems/index.ts:746: (id, builtInRoot, userRoot) assíncrono; casos completos em estudio_odt_sistemas_072_teste.mjs.
test('OD072 · resolve assets do sistema de fábrica', async () => {
  const assets = await ds.resolveDesignSystemAssets('stripe', factory, tmp(), {});
  assert.equal(typeof assets, 'object');
  assert.equal(assets.usageMd === undefined || typeof assets.usageMd === 'string', true);
});
test('OD073 · digest acompanha o conteúdo do contexto',()=>assert.match(ds.digestDesignSystemContext({body:'x'.repeat(100)}),/^[a-f0-9]{64}$/));
// OD chat-prompt-inputs.ts:431 lê resolvedContext.items (kind design-system, primary primeiro).
test('OD074 · extrai designSystemId do snapshot', () => {
  const snapshot = { resolvedContext: { items: [{ kind: 'design-system', id: ' x ' }] } };
  assert.equal(ds.designSystemIdFromPluginSnapshot(snapshot), 'x');
  assert.equal(ds.designSystemIdFromPluginSnapshot({ resolvedContext: { designSystemId: 'x' } }), null);
});
test('OD075 · checkPromptArgvBudget mede bytes e respeita plataforma',()=>{const d={id:'deepseek',name:'DeepSeek',maxPromptArgBytes:30000};assert.equal(ds.checkPromptArgvBudget(d,'x'.repeat(30000),'win32'),null);assert.equal(ds.checkPromptArgvBudget(d,'x'.repeat(50000),'linux'),null);assert.equal(ds.checkPromptArgvBudget(d,'x'.repeat(30001),'win32').code,'AGENT_PROMPT_TOO_LARGE');});
test('OD076 · Windows cmd shim calcula expansão de aspas',()=>{const d={name:'DeepSeek',maxPromptArgBytes:30000};const r=ds.checkWindowsCmdShimCommandLineBudget(d,'C:\\Users\\Tester\\deepseek.cmd',['\"'.repeat(30000)]);assert.ok(r.commandLineLength>r.limit);});
test('OD077 · detecta escrita bem-sucedida de DESIGN.md com pareamento de resultado',()=>{assert.equal(ds.didRunCreateDesignSystemFile([{event:'agent',data:{type:'tool_use',id:'1',name:'Write',input:{path:'DESIGN.md'}}},{event:'agent',data:{type:'tool_result',toolUseId:'1',isError:false}}]),true);assert.equal(ds.didRunCreateDesignSystemFile([{event:'agent',data:{type:'tool_use',id:'2',name:'Write',input:{path:'DESIGN.md'}}},{event:'agent',data:{type:'tool_result',toolUseId:'2',isError:true}}]),false);});
test('OD078 · diretório de fábrica contém sistemas copiados licenciados',()=>{assert.ok(fs.existsSync(path.join(factory,'stripe/DESIGN.md')));assert.ok(fs.existsSync(path.join(factory,'_schema/manifest.schema.ts')));});
// OD brands/index.ts:283/1328: o id vem de newBrandId(url) e finalize lê brand.json escrito no projeto pelo agente.
test('OD079 · marcas do usuário ficam em marcas e seu sistema entra no catálogo', async () => {
  const root = tmp();
  const s = ds.criarServicoDesignSystems({ raiz: root, fabrica: factory });
  try {
    assert.equal(s.listarMarcas().length, 0);
    const started = await s.iniciarMarca({ url: 'https://example.test', html: '<title>Minha Marca</title>' });
    const brand = {
      name: 'Minha Marca',
      colors: [
        { role: 'background', hex: '#ffffff' },
        { role: 'foreground', hex: '#111111' },
        { role: 'accent', hex: '#123456' },
      ],
    };
    fs.writeFileSync(path.join(root, 'projetos', started.projectId, 'brand.json'), JSON.stringify(brand));
    const done = await s.finalizarMarca({ id: started.id });
    assert.equal(done.designSystemId, started.designSystemId);
    assert.equal(s.listarMarcas().length, 1);
    assert.ok(s.listarSistemas().some(x => x.id === done.designSystemId));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Onda 2 · composição existente injeta digest e assets do sistema ativo',()=>{const b=blocosSistemaOD({sistema:{id:'x',nome:'X',disponivel:true,design:'Regras visuais',designDigest:'a'.repeat(64),assets:[{path:'preview/colors.html'}]}}).join('\n');assert.match(b,/design-system-digest/);assert.match(b,/preview\/colors\.html/);assert.match(b,/Regras visuais/);});
