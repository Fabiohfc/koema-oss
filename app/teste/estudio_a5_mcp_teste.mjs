import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { criarMcpEstudio, protocoloMcpEstudio, FERRAMENTAS_ESTUDIO, DEFINICOES_FERRAMENTAS_ESTUDIO } from '../servidor/estudio/mcp/index.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'od-mcp-')); const projeto=path.join(dir,'p1');fs.mkdirSync(projeto);fs.writeFileSync(path.join(projeto,'index.html'),'<h1>Koema</h1>');
const estudio={listarProjetos:()=>({projetos:[{id:'p1',nome:'P'}]}),obter:id=>({projeto:{id,nome:'P',kind:'prototype'},arquivos:['index.html'],fase:'producao',sessao:'s'})};
const m = criarMcpEstudio({
  estudio,
  raizProjetos: () => projeto,
  gate: async x => ({ aprovacao: 'card', ...x }),
  executarRun: async () => ({ id: 'r1', estado: 'running' }),
  catalogos: {
    agentes: { a: { id: 'a', available: true } },
    skills: ['s'],
    plugins: [{ id: 'p' }],
  },
});
test.after(() => { m.fechar(); fs.rmSync(dir, { recursive: true, force: true }); });
test('OD170 · collect_brief conserva brief estruturado após gate',async()=>{const b=await m.chamar('collect_brief',{artifactType:'website',projectTitle:'n'});assert.equal(b.projectTitle,'n');assert.ok(b.nonce);});
test('OD171 · confirm_brief valida nonce e respostas antes da confirmação', async () => {
  const brief = await m.chamar('collect_brief', { artifactType: 'website' });
  const answers = Object.fromEntries(brief.questionForm.questions.map(question => [
    question.id,
    [question.defaultValue],
  ]));
  const confirmed = await m.chamar('confirm_brief', {
    briefDraftId: brief.briefDraftId,
    nonce: brief.nonce,
    answers,
  });
  assert.equal(confirmed.view, 'brief-confirmed');
  await assert.rejects(m.chamar('confirm_brief', {
    briefDraftId: brief.briefDraftId,
    nonce: 'errado',
    answers,
  }), /nonce/);
});
test('OD172 · list_projects enumera projetos',async()=>assert.equal((await m.chamar('list_projects'))[0].id,'p1'));
test('OD173 · get_active_context informa quando não existe projeto aberto',async()=>assert.equal((await m.chamar('get_active_context')).active,false));
test('OD174 · get_artifact devolve o bundle do artefato', async () => {
  const result = await m.chamar('get_artifact', { id: 'p1', path: 'index.html' });
  assert.equal(result.entryFile, 'index.html');
  assert.match(result.files[0].content, /Koema/);
});
test('OD175 · get_project devolve metadados e fase',async()=>assert.equal((await m.chamar('get_project',{id:'p1'})).kind,'prototype'));
test('OD176 · get_file rejeita travessia fora do projeto',async()=>await assert.rejects(m.chamar('get_file',{id:'p1',path:'../escape'}),/fora do projeto/));
test('OD176 · get_file bloqueia symlink intermediário', async () => {
  const exterior = path.join(dir, 'segredo.txt');
  fs.writeFileSync(exterior, 'segredo');
  fs.symlinkSync(dir, path.join(projeto, 'atalho'));
  fs.writeFileSync(path.join(projeto, 'grande.txt'), 'arquivo');
  await assert.rejects(m.chamar('get_file', { id: 'p1', path: 'atalho/segredo.txt' }), /fora do projeto/);
});
test('OD177 · search_files busca conteúdo sem sair da pasta do projeto',async()=>assert.equal((await m.chamar('search_files',{id:'p1',query:'koema'})).matches.length,1));
test('OD178 · list_files enumera metadados de arquivos regulares e ignora symlinks',async()=>{
  const files = await m.chamar('list_files', { id: 'p1' });
  assert.deepEqual(files.map(file => file.name).sort(), ['grande.txt', 'index.html']);
  assert.equal(files.find(file => file.name === 'index.html').kind, 'html');
  assert.equal(files.find(file => file.name === 'index.html').mime, 'text/html; charset=utf-8');
});
test('OD179 · create_artifact passa obrigatoriamente pelo gate',async()=>assert.equal((await m.chamar('create_artifact',{project:'p1',name:'novo.html',content:'<h1>Novo</h1>'})).aprovacao,'card'));
test('OD180 · write_file recusa sem gate de aprovação', async () => {
  const sem = criarMcpEstudio({ estudio, raizProjetos: () => projeto });
  await assert.rejects(
    sem.chamar('write_file', { project: 'p1', path: 'novo.html', content: 'x' }),
    /portão/,
  );
});
test('OD181 · delete_file passa obrigatoriamente pelo gate',async()=>assert.equal((await m.chamar('delete_file',{id:'p1',path:'index.html'})).ferramenta,'excluir_arquivo'));
test('OD182 · start_run delega execução ao harness/runtime',async()=>assert.equal((await m.chamar('start_run',{})).id,'r1'));
test('OD183 · get_run recupera corrida iniciada',async()=>{await m.chamar('start_run',{});assert.equal((await m.chamar('get_run',{runId:'r1'})).estado,'running');});
test('OD184 · cancel_run delega cancelamento da corrida',async()=>{let cancel=false;const x=criarMcpEstudio({estudio,raizProjetos:()=>projeto,executarRun:async()=>({id:'x',cancelar:()=>{cancel=true;return true;}})});await x.chamar('start_run',{});assert.equal(await x.chamar('cancel_run',{runId:'x'}),true);assert.equal(cancel,true);});
test('OD185 · list_agents lê catálogo fornecido',async()=>assert.equal((await m.chamar('list_agents')).agents.length,1));
test('OD186 · list_skills lê catálogo fornecido',async()=>assert.deepEqual(await m.chamar('list_skills'),{skills:['s']}));
test('OD187 · list_plugins lê catálogo fornecido no formato do OD',async()=>assert.deepEqual(await m.chamar('list_plugins'),{plugins:[{id:'p',title:'p'}]}));
test('OD188 · create_project passa pelo cartão antes de criar',async()=>{assert.ok(FERRAMENTAS_ESTUDIO.includes('get_project'));assert.equal((await m.chamar('create_project',{name:'novo'})).aprovacao,'card');});
test('OD189 · idle-exit executa o callback de saída após inatividade',async()=>{let saiu=false;const x=criarMcpEstudio({estudio,raizProjetos:()=>projeto,idleMs:5,onIdleExit:()=>saiu=true});await new Promise(r=>setTimeout(r,15));assert.equal(saiu,true);x.fechar();});
test('OD170-OD189 · tools/list expõe schemas específicos e hints de mutação', async () => {
  const list = await protocoloMcpEstudio(m)({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list',
  });
  const defs = list.result.tools;
  assert.equal(defs.length, 22);
  assert.equal(defs.find(x => x.name === 'write_file').inputSchema.required.join(','), 'path,content');
  assert.equal(defs.find(x => x.name === 'write_file').annotations.readOnlyHint, false);
  assert.equal(defs.find(x => x.name === 'get_file').annotations.readOnlyHint, true);
  assert.equal(DEFINICOES_FERRAMENTAS_ESTUDIO.length, FERRAMENTAS_ESTUDIO.length);
});
test('OD189 · idle-exit espera uma chamada em voo antes de encerrar', async () => {
  let encerrou = false;
  let destravar;
  const bloqueio = new Promise(resolve => { destravar = resolve; });
  const x = criarMcpEstudio({
    estudio,
    raizProjetos: () => projeto,
    idleMs: 5,
    onIdleExit: () => { encerrou = true; },
    executarRun: async () => { await bloqueio; return { id: 'r2' }; },
  });
  const chamada = x.chamar('start_run', {});
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(encerrou, false);
  destravar();
  await chamada;
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(encerrou, true);
});
test('OD170-OD189 · JSON-RPC rejeita método desconhecido e pedido inválido', async () => {
  const handler = protocoloMcpEstudio(m);
  assert.equal((await handler({ jsonrpc: '2.0', id: 2, method: 'unknown' })).error.code, -32601);
  assert.equal((await handler({ jsonrpc: '1.0', id: 3, method: 'tools/list' })).error.code, -32600);
  assert.equal(await handler({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});
test('CLI · od --help imprime ajuda legível',async()=>{let s='';const code=await (await import('../servidor/estudio/cli/index.mjs')).executarCLI(['--help'],{stdout:{write:x=>s+=x}});assert.equal(code,0);assert.match(s,/koema-estudio/);});

// OD194-OD198 (deploy/automation/memory/brand/figma) têm porta própria e testes em estudio_odt_19x_*_cli_teste.mjs.
import { executarCLI, iniciarServidorEnsaio } from '../servidor/estudio/cli/index.mjs';
for (const [id,args,tool] of [
['OD191',['mcp','list_projects','{}'],'list_projects'],['OD192',['media','generate','--project','p','--surface','image','--model','m'],'generate_media'],['OD199',['plugin','p'],'list_plugins'],
]) test(`${id} · CLI ${args.join(' ')} encaminha pelo MCP`,async()=>{let seen;await executarCLI(args,{chamar:async(n)=>{seen=n;return{};},stdout:{write:()=>{}}});assert.equal(seen,tool);});
test('OD195 · CLI automation list dispatches to the routine API adapter', async () => {
  let request;
  const code = await executarCLI(['automation', 'list'], {
    endpoint: 'http://estudio.test',
    fetchImpl: async (url, init) => {
      request = { url, init };
      return new Response(JSON.stringify({ routines: [] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    },
    stdout: { write: () => {} }, stderr: { write: () => {} },
  });
  assert.equal(code, 0);
  assert.equal(new URL(request.url).pathname, '/api/routines');
  assert.equal(request.init?.method || 'GET', 'GET');
});
test('OD196 · CLI memory tree dispatches to the project memory API', async () => {
  let request;
  const code = await executarCLI(['memory', 'tree', 'list'], {
    endpoint: 'http://estudio.test',
    fetchImpl: async (url, init) => {
      request = { url, init };
      return new Response(JSON.stringify({ tree: [] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    },
    stdout: { write: () => {} }, stderr: { write: () => {} },
  });
  assert.equal(code, 0);
  assert.equal(new URL(request.url).pathname, '/api/memory/tree');
  assert.equal(request.init?.method || 'GET', 'GET');
});
test('OD197 · unsupported brand list fails closed without MCP fallback', async () => {
  let mcpCalls = 0;
  let fetchCalls = 0;
  let error = '';
  const code = await executarCLI(['brand', 'list'], {
    endpoint: 'http://estudio.test',
    chamar: async () => { mcpCalls += 1; },
    fetchImpl: async () => { fetchCalls += 1; return new Response('{}'); },
    stdout: { write: () => {} }, stderr: { write: value => { error += value; } },
  });
  assert.equal(code, 2);
  assert.match(error, /não portado/);
  assert.equal(mcpCalls, 0);
  assert.equal(fetchCalls, 0);
});
test('OD200 · CLI templates list dispatches to the templates API adapter', async () => {
  let request;
  const code = await executarCLI(['templates', 'list'], {
    endpoint: 'http://estudio.test',
    fetchImpl: async (url, init) => {
      request = { url, init };
      return new Response(JSON.stringify({ templates: [] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    },
    stdout: { write: () => {} }, stderr: { write: () => {} },
  });
  assert.equal(code, 0);
  assert.equal(new URL(request.url).pathname, '/api/k/estudio/templates');
});
test('OD201 · research search sem credencial recusa antes de consultar MCP',async()=>await assert.rejects(executarCLI(['research','search','p','x'],{chamar:async()=>{},stdout:{write:()=>{}}}),/credencial no cofre/));
test('OD202 · alias od encaminha subcomando pelo MCP',async()=>{let seen;await executarCLI(['od','plugin','p'],{chamar:async(n)=>{seen=n;},stdout:{write:()=>{}}});assert.equal(seen,'list_plugins');});
test('OD203 · alias od-mcp preserva chamada MCP',async()=>{let seen;await executarCLI(['od-mcp','list_projects','{}'],{chamar:async(n)=>{seen=n;},stdout:{write:()=>{}}});assert.equal(seen,'list_projects');});
test('OD204 · alias od-up inicia servidor em porta de ensaio e nunca 3030',async()=>{await assert.rejects(executarCLI(['od-up'],{servidor:iniciarServidorEnsaio,portaTeste:3030,stdout:{write:()=>{}}}),/3030/);let porta;await executarCLI(['od-up'],{servidor:async({port})=>{porta=port;return{port,close:async()=>{}};},portaTeste:34567,stdout:{write:()=>{}}});assert.equal(porta,34567);});
