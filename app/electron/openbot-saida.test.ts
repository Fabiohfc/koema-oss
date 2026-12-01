import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { Writable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarPortaoSaidaOpenBot, pedirSaidaServidor, rastrearFilhosLinux, limparFilhosLinux } from './openbot-saida.ts';

const esperar = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
async function fixture(t: { after: (fn: () => void) => void }, modo: string) {
    const f = spawn(process.execPath, ['-e', 'let s="";process.stdin.setEncoding("utf8");process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{console.log(JSON.stringify({linhas:s.trimEnd().split("\\n"),eof:true}));if(process.argv[1]==="preso")setInterval(()=>{},1000);else process.exitCode=process.argv[1]==="falha"?7:0;});console.log("pronto");', modo], { stdio: ['pipe', 'pipe', 'pipe'] });
    t.after(() => { if (f.exitCode === null && f.signalCode === null) f.kill('SIGKILL'); });
    await once(f.stdout, 'data');
    const linhas: string[] = [];
    f.stdout.setEncoding('utf8').on('data', x => linhas.push(x));
    return { f, linhas };
}

test('filho real recebe um unpublish antes do EOF e é cooperativo apenas com exit 0', async t => {
    const { f, linhas } = await fixture(t, 'ok');
    assert.equal(await pedirSaidaServidor(f, f.stdin, 900), 'cooperativa');
    const x = JSON.parse(linhas.join('').trim());
    assert.deepEqual(x, { linhas: ['{"type":"unpublish"}'], eof: true });
    assert.equal(f.exitCode, 0);
});
test('filho preso não congela o host nem é tratado como cooperação', async t => {
    const { f } = await fixture(t, 'preso');
    let pulso = false;
    const tick = setTimeout(() => { pulso = true; }, 15);
    const inicio = performance.now();
    try {
        assert.equal(await pedirSaidaServidor(f, f.stdin, 90), 'prazo');
        assert.ok(pulso);
        assert.ok(performance.now() - inicio < 1500);
        assert.equal(f.exitCode, null);
    } finally { clearTimeout(tick); }
});
test('código não zero, sinal e pipe indisponível não são sucesso', async t => {
    const { f } = await fixture(t, 'falha');
    assert.equal(await pedirSaidaServidor(f, f.stdin, 900), 'sem-sucesso');
    const { f: s } = await fixture(t, 'preso');
    const p = pedirSaidaServidor(s, s.stdin, 900);
    s.kill('SIGTERM');
    assert.equal(await p, 'sem-sucesso');
    assert.equal(await pedirSaidaServidor(f, null, 900), 'sem-canal');
});
test('erro assíncrono de escrita não vira exceção do host nem sucesso', async t => {
    const { f } = await fixture(t, 'preso');
    const mau = new Writable({ write(_b, _e, cb) { cb(new Error('fixture de pipe fechado')); } });
    assert.equal(await pedirSaidaServidor(f, mau, 150), 'sem-canal');
});
test('quit reentrante aguarda trabalho uma vez e permite próxima chamada', async () => {
    let pediu = 0, bloqueios = 0, saiu = 0, sinal!: () => void;
    const aguarda = new Promise<void>(ok => { sinal = ok; });
    const gate = criarPortaoSaidaOpenBot(() => { pediu++; return aguarda; }, () => { saiu++; });
    const e = { preventDefault: () => { bloqueios++; } };
    gate(e); gate(e);
    assert.deepEqual([pediu, bloqueios, saiu], [1,2,0]);
    sinal(); await esperar(1); gate(e);
    assert.deepEqual([pediu, bloqueios, saiu], [1,2,1]);
});
test('quit sem filho não posterga e erro de preparação libera limpeza legada', async () => {
    let bloqueios = 0, saiu = 0;
    const e = { preventDefault: () => { bloqueios++; } };
    criarPortaoSaidaOpenBot(() => null, () => { saiu++; })(e);
    criarPortaoSaidaOpenBot(() => { throw Error('fixture'); }, () => { saiu++; })(e);
    assert.deepEqual([bloqueios, saiu], [0,0]);
    const rejeita = criarPortaoSaidaOpenBot(() => Promise.reject(Error('fixture')), () => { saiu++; });
    rejeita(e); await esperar(1); rejeita(e);
    assert.deepEqual([bloqueios, saiu], [1,1]);
});
test('descendentes desaparecidos, zumbis e PID reaproveitado não recebem sinal indevido', async t => {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-proc-r1-'));
    t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
    const grava = (pid: number, inicio: string, estado = 'S') => {
        const d = path.join(raiz, String(pid)); fs.mkdirSync(d, { recursive: true });
        const outros = Array(20).fill('0'); outros[0] = estado; outros[19] = inicio;
        fs.writeFileSync(path.join(d, 'stat'), String(pid) + ' (nome com ) e espaços) ' + outros.join(' '));
    };
    grava(301, '11'); grava(302, '12'); grava(303, '13'); grava(304, '14', 'Z');
    const r = rastrearFilhosLinux([301, 302, 303, 304, 999, 1], raiz);
    grava(302, '812');
    const sinais: string[] = [];
    await limparFilhosLinux(r, { raiz, esperar: async () => { grava(301, '887'); }, matar: (pid, sinal) => { sinais.push(pid + ':' + sinal); } });
    assert.deepEqual(sinais, ['301:SIGTERM','303:SIGTERM','303:SIGKILL']);
});
test('gate nativo existe só no before-quit e o canal fecha sem publicar uma conclusão tardia', () => {
    const main = fs.readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
    const app = fs.readFileSync(new URL('./openbot.ts', import.meta.url), 'utf8');
    assert.match(main, /app\.on\('before-quit', \(evento\) => \{ quitting = true; portaoSaidaOpenBot\(evento\); \}\)/);
    assert.match(app, /if \(fechando \|\| controle\.destroyed \|\| controle\.writableEnded\) return;/);
    assert.match(app, /const nodeFilho|function nodeFilho[\s\S]{0,160}exigirPartidaAberta/);
});
