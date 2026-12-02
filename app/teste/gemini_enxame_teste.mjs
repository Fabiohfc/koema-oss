import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { lancadoresDoEnxame } from '../servidor/assinaturas/enxame_lancadores.mjs';
import { criarAssinaturas } from '../servidor/assinaturas/assinaturas.mjs';
import { criarEnxame } from '../servidor/assinaturas/enxame.mjs';

const MODELO = 'gemini-4-hydrogen-high';
const IDs = ['gemini-ga', 'gemini-fc'];
const CANARIO = 'KOEMA_GEM_TEST_515e2a36d6';
const CLI = path.join(import.meta.dirname, '..', 'servidor', 'assinaturas', 'koema-gemini');
const SO_LINUX = process.platform === 'win32' && 'o canal Gemini do enxame só existe no Linux (wrapper koema-gemini em Python com bwrap; lancadoresDoEnxame não o oferece fora do Linux)';
const FIXTURE = path.join(import.meta.dirname, 'gemini_enxame_fixture.py');

test('Gemini: ambos os IDs usam só o wrapper dedicado e stdin estático', t => {
  const raiz = mkdtempSync(path.join(tmpdir(), 'enx-gem-cfg-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const modoTeste = lancadoresDoEnxame({ home: raiz, binFalso: raiz, plataforma: 'linux' })
    .filter(a => a.familia === 'gemini');
  assert.deepEqual(modoTeste.map(a => a.id), IDs);
  for (const [i, a] of modoTeste.entries()) {
    assert.equal(a.bin, path.join(raiz, 'koema-gemini'));
    assert.equal(a.modelo, MODELO);
    assert.equal(a.f.entrada, 'stdin');
    assert.notEqual(a.f.stdinRegular, true);
    assert.deepEqual(a.f.args(CANARIO, CANARIO, { comando: CANARIO }), [i ? '@fc' : '@ga', 'pro', '--stdin']);
  }
  const host = lancadoresDoEnxame({ home: raiz, ambiente: { PATH: '/usr/bin:/bin' }, plataforma: 'linux' });
  assert.ok(host.filter(a => a.familia === 'gemini').every(a => !a.bin || a.bin === CLI));
});

test('Gemini: fila real e executor compartilham dois canais, quota só na conta atingida, sem reenvio', { timeout: 7000, skip: SO_LINUX }, async t => {
  const raiz = mkdtempSync(path.join(tmpdir(), 'enx-gem-fila-'));
  const casa = path.join(raiz, 'casa');
  const bin = path.join(raiz, 'bin');
  const rastro = path.join(raiz, 'rastro');
  mkdirSync(casa); mkdirSync(bin);
  const fake = `#!${process.execPath}
const {appendFileSync}=require("node:fs");
const args=process.argv.slice(2);
let text="";process.stdin.setEncoding("utf8");
process.stdin.on("data",d=>text+=d).on("end",()=>{
  const [,id]=text.match(/"clone_id":"(c-\\d+)"/)??[];
  const [conta]=args;
  appendFileSync(${JSON.stringify(rastro)},JSON.stringify({conta,id,fatiaPrópria:text.includes("MISSÃO-"+id),
    isolado:!Array.from({length:3},(_,i)=>"c-"+(i+1)).some(x=>x!==id&&text.includes("MISSÃO-"+x)),
    marcadorEmArgv:args.some(x=>x.includes(${JSON.stringify(CANARIO)})),
    validouArgs:args.slice(1).join(" ")==="pro --stdin"})+"\\n");
  if(conta==="@ga"){console.error("429 quota Gemini");process.exitCode=3;return;}
  console.log(JSON.stringify({clone_id:id,mode:"map-reduce",assigned_lens_or_shard:"fatia",status:"succeeded",summary:"SOLUÇÃO SINTÉTICA",
    key_findings:[],verification:{method:"unverified",passed:false,details:"bancada"},traps_encountered:[],recommended_next_action:"conferir"}));
});
`;
  writeFileSync(path.join(bin, 'koema-gemini'), fake, { mode: 0o700 });
  const historico = [];
  const ass = criarAssinaturas({ lancadores: [], lancadoresEnxame: lancadoresDoEnxame({ home: casa, binFalso: bin, plataforma: 'linux' }),
    home: casa, base: path.join(raiz, 'pedidos'), registro: x => historico.push(x) });
  const fila = criarEnxame({ listar: ass.contasEnxame, ativas: ass.ocupacao, executar: ass.executarEnxame, trava: ass.trava });
  t.after(() => { ass.encerrarTudo(); rmSync(raiz, { recursive: true, force: true }); });
  assert.deepEqual(ass.contasEnxame().map(a => a.id), IDs);
  const dados = (ids) => ({ publico:true, modo:'map-reduce', clones:ids.map(id=>({id,fatia:'fatia',briefing:`${CANARIO} MISSÃO-${id}`})) });
  async function acabou(lote){
    const ate = Date.now()+3000;
    while (Date.now() < ate) {
      const x=fila.estado().lotes.find(l=>l.lote===lote);
      if (['fim','com_falhas'].includes(x.estado)) return x;
      await new Promise(resolve=>setTimeout(resolve, 15));
    }
    assert.fail('Fila não liquidou o lote');
  }
  const r1 = await acabou(fila.iniciar(dados(['c-1','c-2'])).lote);
  assert.equal(r1.estado,'com_falhas');
  assert.equal(fila.estado().contas.find(a=>a.id==='gemini-ga').saude, 'limite');
  assert.equal(fila.estado().contas.find(a=>a.id==='gemini-fc').saude, 'disponivel');
  assert.equal((await acabou(fila.iniciar(dados(['c-3'])).lote)).estado,'fim');
  const vars = readFileSync(rastro,'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(vars.filter(x=>x.conta==='@ga').length,1);
  assert.equal(vars.filter(x=>x.conta==='@fc').length,2);
  assert.deepEqual(vars.map(x=>x.id).sort(), ['c-1','c-2','c-3']);
  assert.ok(vars.every(x=>x.fatiaPrópria&&x.isolado&&!x.marcadorEmArgv&&x.validouArgs));
  assert.ok(!JSON.stringify({estado:fila.estado(),historico}).includes(CANARIO));
});

test('Gemini: transporte, supervisão, higiene de subprocesso e falhas determinísticas', {timeout: 15000, skip: SO_LINUX}, () => {
  const msg = execFileSync('/usr/bin/python3', ['-I', FIXTURE, 'suite', CLI], {
    env: {PATH:'/usr/bin:/bin', LANG:'C.UTF-8'}, timeout: 12000, encoding:'utf8',
  });
  assert.match(msg, /Fixture Gemini: 8 casos OK/);
});
