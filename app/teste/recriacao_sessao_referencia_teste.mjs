import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

async function mundo(t, executar) {
 const {criarSessoesSupervisionadas}=await import('../servidor/assinaturas/sessoes_supervisionadas.mjs');
 const raiz=fs.mkdtempSync(path.join(os.tmpdir(),'sessao-'));t.after(()=>fs.rmSync(raiz,{recursive:true,force:true}));
 const repo=path.join(raiz,'repo');fs.mkdirSync(repo);
 execFileSync('git',['init','-q',repo]);
 fs.writeFileSync(path.join(repo,'indice.md'),'Índice de cortiça F93.\n');
 fs.writeFileSync(path.join(repo,'.env'),'SEGREDO-SINTETICO-NAO-LER');
 fs.symlinkSync(path.join(raiz,'fora'),path.join(repo,'fora.md'));
 const config={dir:path.join(raiz,'estado'),resolverProjeto:id=>id==='fa2200aa55bb1199cc770033'?repo:null,executar};
 return {app:criarSessoesSupervisionadas(config),config,repo};
}
test('relatório com referência não entregue ao modelo termina em falha',async t=>{
 const {app}=await mundo(t,async()=>({resumo:'Uma referência inválida',referencias:['inexistente.md']}));
 const {id}=await app.iniciar({projeto:'fa2200aa55bb1199cc770033',tarefa:'Leia o índice.'});await app.ociosa();
 assert.equal(app.estado({id}).estado,'falhou');assert.equal(app.estado({id}).relatorio,null);
});
