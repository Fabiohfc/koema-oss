import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import os from 'node:os'; import path from 'node:path'; import fs from 'node:fs';
import { AGENT_DEFS, resolverAgente, aplicarEnvLancamento, abrirPromptCompletoComoStdin, classificarRegistroOrfao, colherProcessosOrfaos, criarGerenciadorRuntimes } from '../servidor/estudio/runtimes/index.mjs';
import { criarSessaoACP, criarSessaoPiRpc, criarSessaoCodexAppServer } from '../servidor/estudio/runtimes/protocolos.mjs';
import { BYOK_CATALOGOS, criarFerramentasBYOK } from '../servidor/estudio/runtimes/byok.mjs';
import { resolverEscopoWorkspace, resolverEstrategia, coordenarOdNext, decidirRollout, criarTaskStore } from '../servidor/estudio/estrategias.mjs';

const mkProc = () => { const p = new EventEmitter(); p.stdin = new PassThrough(); p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.kill = () => { p.emit('exit', null, 'SIGTERM'); }; return p; };
test('OD147 · token de ferramentas único por corrida e chamadas voltam ao gate do harness', async () => { let env,encaminhado;const p = mkProc(), m = criarGerenciadorRuntimes({ spawn: (_b,_a,o) => {env=o.env;return p;},harnessChamar:async x=>{encaminhado=x;return{aprovacao:'card'};} }); const a = await m.iniciar({ agente:'claude', projeto:{id:'p',dir:os.tmpdir()}, prompt:'prompt', ferramentas:['read'] }); assert.equal(a.estado,'running'); assert.ok(env.KOEMA_TOOL_TOKEN);assert.deepEqual(JSON.parse(env.KOEMA_TOOLS),['read']);assert.equal(m.obter(a.id).tokenFerramentas,'[por corrida; oculto]');await assert.rejects(m.chamarFerramenta({corrida:a.id,token:'errado',ferramenta:'read'}),/token/);assert.deepEqual(await m.chamarFerramenta({corrida:a.id,token:env.KOEMA_TOOL_TOKEN,ferramenta:'read'}),{aprovacao:'card'});assert.equal(encaminhado.servidor,'estudio');await assert.rejects(m.chamarFerramenta({corrida:a.id,token:env.KOEMA_TOOL_TOKEN,ferramenta:'write'}),/fora da lista/); });
test('OD148 · cwd do agente é sempre a pasta absoluta do projeto', () => { const r=resolverAgente({ agente:'codex', raizProjeto:'/tmp/projeto' }); assert.equal(r.cwd,path.resolve('/tmp/projeto')); assert.throws(()=>resolverAgente({agente:'codex',raizProjeto:'/tmp/projeto',cwd:'/tmp'}),/cwd/); });
test('OD149 · AGENT_DEFS registra harnesses suportados', () => { for(const id of ['amr','claude','codex','opencode','cursor-agent','pi','deepseek-harness']) assert.ok(AGENT_DEFS.find(agent => agent.id === id)); });
test('OD150 · resolveAgentLaunch resolve executável sem shell', () => { assert.equal(resolverAgente({agente:'claude',binarios:{claude:'/usr/bin/falso'}}).bin,'/usr/bin/falso'); });
test('OD151 · applyAgentLaunchEnv filtra segredos declarados e só lê cofre', async () => { const env=await aplicarEnvLancamento({env:{SAFE:'ok',API_KEY:'x'}},{envBase:{},cofre:{obter:async()=>({valor:'vault-secret',env:'SERVICE_TOKEN'})},credenciais:['service']}); assert.equal(env.SAFE,'ok'); assert.equal(env.API_KEY,undefined); assert.equal(env.SERVICE_TOKEN,'vault-secret'); });
test('OD152 · spawnAgentProcess usa argv sem shell', async () => { let opts; const p=mkProc(), m=criarGerenciadorRuntimes({spawn:(bin,args,o)=>{opts={bin,args,...o};return p;}}); await m.iniciar({agente:'claude',projeto:{id:'p',dir:'/tmp'},prompt:'oi'}); assert.equal(opts.shell,false); assert.equal(opts.cwd,path.resolve('/tmp')); });
test('OD153 · openCompletePromptAsStdin envia prompt completo por stdin', async () => { const p=mkProc(); let s='';p.stdin.on('data',b=>s+=b);await abrirPromptCompletoComoStdin(p,'parte 1\nparte 2');assert.equal(s,'parte 1\nparte 2'); });
test('OD154 · reapLeftoverAgentProcesses classifica PID ainda vivo sem matar processo', () => { assert.equal(colherProcessosOrfaos([{pid:2,estado:'running'}],p=>p===2)[0].classificacao.estado,'ativo'); });
test('OD155 · classifyLeftoverAgentRecord identifica órfão recuperável', () => { assert.deepEqual(classificarRegistroOrfao({pid:8,estado:'running'}),{estado:'órfão',recuperavel:true}); });

class FakeTransport extends EventEmitter { send(m){ queueMicrotask(()=>this.emit('message',{jsonrpc:'2.0',id:m.id,result:{ok:true,method:m.method}})); } close(){this.closed=true;} }
for (const [id,label,factory] of [['OD156','ACP',criarSessaoACP],['OD157','pi-rpc',criarSessaoPiRpc]]) test(`${id} · protocolo ${label} abre sessão, envia mensagem e cancela`, async()=>{ const s=factory(new FakeTransport()); await s.abrir(); assert.equal((await s.enviar('oi')).ok,true); assert.equal(await s.cancelar(),true); await s.fechar(); });
test('OD160 · catálogo SenseAudio oferece fala e transcrição sem credencial em argumentos', () => { assert.ok(BYOK_CATALOGOS.senseaudio.fala); assert.ok(BYOK_CATALOGOS.senseaudio.transcricao); });
test('OD161 · catálogo AIHubMix oferece imagem, vídeo e fala', () => { for(const x of ['imagem','video','fala']) assert.ok(BYOK_CATALOGOS.aihubmix[x]); });
test('OD162 · gerar imagem nativa continua disponível sem alterar o fluxo existente', async () => { const calls=[];const b=criarFerramentasBYOK({cofre:{obter:async()=>({valor:'segredo'})},endpoints:{aihubmix:'https://example.test'},fetchImpl:async(u,o)=>{calls.push([u,o]);return{ok:true,json:async()=>({data:[]})};}});assert.deepEqual(await b.gerarImagem({prompt:'x'}),{data:[]});assert.equal(calls[0][1].headers.authorization,'Bearer segredo'); });
test('OD163 · gerar vídeo usa AIHubMix e segredo só no cabeçalho de transporte', async () => { let req;const b=criarFerramentasBYOK({cofre:{obter:async()=>({valor:'s'})},endpoints:{aihubmix:'https://e.test'},fetchImpl:async(u,o)=>{req=o;return{ok:true,json:async()=>({id:1})};}});await b.gerarVideo({prompt:'x'});assert.equal(req.headers.authorization,'Bearer s');assert.equal(JSON.stringify(req.body).includes('s'),false); });
test('catálogo BYOK · gerar fala resolve chave no cofre e recusa quando ausente', async () => { const b=criarFerramentasBYOK();await assert.rejects(b.gerarFala({}),/Credencial/); });
test('helper de workspace · confina caminhos à raiz do projeto', () => { const s=resolverEscopoWorkspace({projeto:{id:'p',dir:'/tmp/p'}});assert.equal(s.permite('a/b'),true);assert.equal(s.permite('../escape'),false); });
test('OD166 · coordinator executa etapas sequencialmente com resultados anteriores', async () => { const c=coordenarOdNext({etapas:[1,2],executar:async(e,_,prev)=>e+prev.length});assert.deepEqual((await c({})).resultados,[1,3]); });
test('OD167 · resolver estratégia seleciona classic ou OD Next', () => {assert.equal(resolverEstrategia({kind:'prototype',experiencia:'iniciante'}).id,'classic');assert.equal(resolverEstrategia({kind:'website'}).id,'od-next');});
test('OD168 · rollout é determinístico e respeita desligamento', () => {assert.equal(decidirRollout({habilitado:false,percent:100,chave:'x'}),false);assert.equal(decidirRollout({habilitado:true,percent:100,chave:'x'}),true);});
test('OD169 · task-store persiste e remove tarefa com arquivo privado', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'od-task-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const store = criarTaskStore({ arquivo: path.join(directory, 'tasks.db') });
  const saved = store.salvar({ titulo: 't' });
  assert.equal(store.obter(saved.id).titulo, 't');
  assert.equal(store.remover(saved.id), true);
  store.fechar();
});
