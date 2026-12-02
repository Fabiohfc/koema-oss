import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {criarVoz} from '../servidor/voz/voz.mjs';

test('padrão standalone: venv whisper e módulo próprio, sem credenciais, módulo explícito tem prioridade', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'voz-r2-config-'));
  try {
    const py = path.join(d, '.koema/venvs/whisper/bin/python'), modulo = path.join(d, 'anterior.py');
    fs.mkdirSync(path.dirname(py), {recursive:true});
    fs.writeFileSync(py,''); fs.writeFileSync(modulo,'');
    const chamadas = [];
    const executar = async (p,args,o) => { chamadas.push({p,args,env:o.env});return {saida:JSON.stringify({ok:true,transcrever:{ok:true},falar:{ok:true}})}; };
    const ambiente = {HOME:d, PATH:'/usr/bin', KOEMA_UI_TOKEN:'nao-vai', HF_TOKEN:'nao-vai'};
    assert.equal((await criarVoz({ambiente,executar}).estado()).transcrever.disponivel,true);
    assert.equal(chamadas[0].p,py);
    assert.match(chamadas[0].env.KOEMA_VOZ_MODULO,/[\\/]servidor[\\/]voz[\\/]voz_local\.py$/);
    assert.equal(chamadas[0].env.HF_HUB_OFFLINE,'1');
    assert.equal(chamadas[0].env.KOEMA_UI_TOKEN,undefined);
    assert.equal(chamadas[0].env.HF_TOKEN,undefined);
    assert.equal((await criarVoz({ambiente,executar,python:py,modulo}).estado()).falar.disponivel,true);
    assert.equal(chamadas[1].env.KOEMA_VOZ_MODULO,modulo);
  } finally { fs.rmSync(d,{recursive:true,force:true}); }
});

test('standalone de verdade: português da fixture, OGG/Opus local, temporários limpos', {skip:process.env.KOEMA_D739_VOZ_REAL!=='1',timeout:150000}, async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'voz-r2-real-'));
  try {
    const entrada=path.join(d,'entrada.wav'), saida=path.join(d,'saida.ogg'), tmp=path.join(d,'voz-tmp');
    execFileSync('espeak-ng',['-v','pt-br','-s','132','-w',entrada,'A palmeira verde está no jardim.']);
    const v=criarVoz({tmp,permitido:()=>true});
    const e=await v.estado();
    assert.equal(e.transcrever.disponivel,true,e.transcrever.motivo);
    assert.equal(e.falar.disponivel,true,e.falar.motivo);
    const buf=fs.readFileSync(entrada);
    const r=await v.transcrever({audio_base64:buf.toString('base64'),mime:'audio/wav',onde:'local',origem:'microfone'});
    assert.match(r.texto,/palmeira verde.*jardim/i);
    assert.equal(r.local,true);
    const s=await v.falar({texto:'Leitura local de teste. A palmeira verde está no jardim.',onde:'local'});
    fs.writeFileSync(saida,Buffer.from(s.audio_base64,'base64'));
    const q=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name:format=duration','-of','json',saida],{encoding:'utf8'}));
    assert.equal(q.streams[0].codec_name,'opus'); assert.ok(Number(q.format.duration)>1);
    assert.deepEqual(fs.readdirSync(tmp),[]);
    console.log(JSON.stringify({palavras_sinteticas_ok:true,duracao_entrada:r.duracao_s,stt_s:r.segundos,duracao_saida:Number(q.format.duration),codec:'opus',bytes:s.bytes}));
  } finally { fs.rmSync(d,{recursive:true,force:true}); }
});

test('o adaptador standalone indica a saída explícita dos dois caminhos one-shot',()=>{
 const src=fs.readFileSync(new URL('../servidor/voz/voz_servico.py',import.meta.url),'utf8');
 assert.match(src,/except Exception as e:\n        motivo = motivo_importacao\(e\)\n        return responde\(/);
 assert.match(src,/if callable\(getattr\(mod, "prontidao_local", None\)\):\n        return responde\(mod\.prontidao_local\(\)\)/);
});
