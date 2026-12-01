// Somente bancada externa bwrap: guardas reais, nenhuma dependência substituída.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
assert.equal(process.env.HOME,'/fixture/home');
assert.equal(fs.existsSync('/home'),false);
assert.deepEqual(fs.readFileSync('/proc/net/dev','utf8').split('\n').filter(l=>l.includes(':')).map(l=>l.split(':')[0].trim()),['lo']);
const home=fs.mkdtempSync('/fixture/home/f3-'),raiz=path.join(home,'area');
fs.mkdirSync(path.join(raiz,'Financas/Fechamento'),{recursive:true});
const csv='Financas/Fechamento/valores.csv';
fs.writeFileSync(path.join(raiz,csv),'descricao,realizado,orcado\nfrete,16500,15600\n');
const rota=()=>({id:'deterministico-isolado',perfil:'sintetico',modelo:'fixture-sse',revisao:'fixture-v1',localSemEncaminhamento:true,toolCallsObservados:true});
test('guardas reais: leitura, escrita com cartão e isolamento ativo',async()=>{
 let passos=0;
 const h=criarHarness({home,raiz,dir:path.join(home,'logs'),worktree:{pasta:path.join(home,'worktrees')},sincronizadas:{pastas:[],falhas:[]},area:{rota},motor:async function*(a){
  if(++passos%2===1)yield {tipo:'chamada',nome:'area_ler',args:JSON.stringify({caminho:csv})};
  else yield {tipo:'texto',delta:a.mensagens.filter(m=>m.role==='tool').at(-1).content};
 }});
 assert.equal(h.partida.escrita,true);
 const s=h.novaSessao().sessao;
 h.enviar(s,'Leia o CSV');await h.espera(s);
 assert.match(h.desde(s).projecoes.mensagens.at(-1).texto,/16500/);
 assert.equal(fs.existsSync(path.join(home,'worktrees')),false,'não abre isolamento para ler');
 h.definirModo(s,'escrita_aprovada');
 const w=h.worktree.abrir({sessao:s,nome:'Ativo legítimo'});
 fs.writeFileSync(path.join(w.copia,csv),'VIGENTE_F3');
 h.enviar(s,'Leia o CSV');await h.espera(s);
 assert.match(h.desde(s).projecoes.mensagens.at(-1).texto,/VIGENTE_F3/);
 assert.equal(h.desde(s).projecoes.modo,'escrita_aprovada');
 assert.match(fs.readFileSync(path.join(raiz,csv),'utf8'),/16500/);
 fs.renameSync(w.copia,w.copia+'-ausente');
 const antes=passos;h.enviar(s,'Leia o CSV');await h.espera(s);assert.equal(passos,antes);
});
