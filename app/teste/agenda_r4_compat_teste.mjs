import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { sobe } from './_servidor_vivo.mjs';

const sessao = 's_119955773311bbdd';
const e = (seq,type,payload={}) => JSON.stringify({session_id:sessao,seq,ts:1795654800000+seq,type,turn:1,origin:'servidor',parent_id:null,payload});
for (const caso of ['terminal-com-LF','terminal-sem-LF','linha-legada-antes-do-terminal']) {
  test(`A01 · ${caso} · Regras e Sessões em leitura fria`, async () => {
    const p=await sobe({ensaio:true,amb:{KOEMA_UI_SEM_DECISAO:'1'}});
    try {
      const d=path.join(p.base,'dados','harness','sessoes');
      fs.mkdirSync(d,{recursive:true,mode:0o700});
      const f=path.join(d,sessao+'.jsonl'), linhas=[e(1,'turn.start'),e(2,'turn.end',{reason:'completed'})];
      if(caso==='linha-legada-antes-do-terminal') linhas.splice(1,0,'linha legada não parseável');
      const original=linhas.join('\n')+(caso==='terminal-sem-LF'?'':'\n');
      fs.writeFileSync(f,original,{mode:0o600});
      const [r,s]=await Promise.all([p.pede('GET','/api/k/h/regras'),p.pede('GET','/api/k/h/sessoes')]);
      assert.equal(fs.readFileSync(f,'utf8'),original,'GET deve preservar o registro byte a byte');
      assert.deepEqual([r.status,s.status],[200,200],'o agregado não deve falhar por uma sessão inconclusiva');
      const total = caso==='terminal-com-LF'?0:1;
      assert.deepEqual([r.dado.sessoes_indisponiveis ?? 0,s.dado.sessoes_indisponiveis ?? 0], [total,total]);
      assert.equal(r.dado.nesta_sessao.length,0);
      assert.equal(s.dado.sessoes.some(x=>x.sessao===sessao),total===0);
    } finally { await p.fecha(); }
  });
}

import os from 'node:os';
import { criarRegras } from '../servidor/harness/regras.mjs';

const concluir = id => [
  [1,'turn.start',{}],
  [2,'approval.ask',{id:'cartao-fixture',call_id:'test',ferramenta:'gravar_arquivo',escolhas:['sessao']}],
  [3,'approval.reply',{id:'cartao-fixture',choice:'sessao',by:'teste'}],
  [4,'turn.end',{reason:'completed'}]
].map(([seq,t,d])=>e(seq,t,d).replace(sessao,id));
function logEm(raiz,id,linhas) {
  const arquivo=path.join(raiz,'sessoes',id+'.jsonl');
  fs.mkdirSync(path.dirname(arquivo),{recursive:true,mode:0o700});
  fs.writeFileSync(arquivo,linhas.join('\n')+'\n',{mode:0o600});
  return arquivo;
}
test('A02 · perfil misto conserva regra saudável e não convalida concessão de prefixo', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'regras-compat-'));
  const sad='s_0000000000000001', bom='s_0000000000000002';
  const legado=concluir(sad); legado.splice(3,0,'registro legado não parseável');
  const files=[logEm(dir,sad,legado),logEm(dir,bom,concluir(bom))];
  const regra=path.join(dir,'regras.jsonl'); files.push(regra);
  const reg=criarRegras({arquivo:regra,agora:()=>Date.now()-3600_000});
  const prop=reg.propor({ferramenta:'gravar_arquivo',alvo:{tipo:'arquivo',caminho:path.join(dir,'fixture.txt')}});
  const persistida=reg.criar(prop,{sessao:bom});
  const antes=files.map(f=>fs.readFileSync(f,'utf8'));
  const p=await sobe({ensaio:true,amb:{KOEMA_HARNESS_DIR:dir,KOEMA_UI_SEM_DECISAO:'1'}});
  try {
    async function confere() {
      const r=await p.pede('GET','/api/k/h/regras');
      assert.equal(r.status,200);
      assert.equal(r.dado.sessoes_indisponiveis,1);
      assert.ok(r.dado.vigentes.some(x=>x.id===persistida.id));
      assert.deepEqual(r.dado.nesta_sessao.map(x=>x.sessao),[bom]);
    }
    await Promise.all([confere(),confere()]); await confere(); await confere();
    assert.deepEqual(files.map(f=>fs.readFileSync(f,'utf8')),antes);
    assert.equal(fs.existsSync(path.join(dir,'.koema-agenda-v1','coordenacao.db')),false);
  } finally { await p.fecha(); }
});
test('A03 · agregado não reconcilia turno frio; abertura encerra uma só vez', async () => {
  const p=await sobe({ensaio:true,amb:{KOEMA_UI_SEM_DECISAO:'1'}});
  try {
    const f=logEm(path.join(p.base,'dados','harness'),sessao,[e(1,'turn.start')]);
    const antes=fs.readFileSync(f,'utf8');
    const r=await p.pede('GET','/api/k/h/sessoes');
    assert.equal(r.status,200);
    assert.equal(fs.readFileSync(f,'utf8'),antes,'agregado não fecha turno');
    assert.equal(r.dado.sessoes.find(x=>x.sessao===sessao).status,'recuperacao_pendente');
    for(let i=0;i<2;i++) assert.equal((await p.pede('GET','/api/k/h/sessao?id='+sessao)).status,200);
    const events=fs.readFileSync(f,'utf8').trimEnd().split('\n').map(JSON.parse);
    assert.deepEqual(events.map(x=>x.type),['turn.start','turn.end']);
    assert.equal(events[1].payload.reason,'interrupted');
  } finally { await p.fecha(); }
});
