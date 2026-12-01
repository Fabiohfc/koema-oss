import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {criarSessoesSupervisionadas} from '../servidor/assinaturas/sessoes_supervisionadas.mjs';

test('falha de materialização limpa só a sessão não admitida e não agenda o modelo',async t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'sessao-preparo-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const projeto=path.join(base,'repo'), dir=path.join(base,'estado');
 execFileSync('git',['init','-q',projeto]);
 const arquivo=path.join(projeto,'caderno.md');fs.writeFileSync(arquivo,'Caderno sintético.');
 const app=criarSessoesSupervisionadas({
   dir,resolverProjeto:()=>projeto,
   prepararWorktree:()=>({abrir(){throw new Error('falha controlada ao copiar');}}),
   executar:async()=>assert.fail('não foi admitida'),
 });
 await assert.rejects(()=>app.iniciar({projeto:'fa2200aa55bb1199cc770033',tarefa:'Resuma o caderno.'}),e=>e.status===503);
 assert.deepEqual(fs.readdirSync(dir),[]);
 assert.deepEqual(app.estado().sessoes,[]);
 assert.equal(fs.readFileSync(arquivo,'utf8'),'Caderno sintético.');
});
