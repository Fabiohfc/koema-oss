// D1037 · sessão remota pela Tailscale: só host do tailnet, só caminho direto (relay recusa), sem Tailscale não abre, cartão obrigatório.
// Rodar: node --test teste/d1037_sessao_remota_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarSessaoRemota, hostsTailnet, TAILNET } from '../servidor/remoto/sessao.mjs';
import { clica } from './_confirmacao.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'd1037-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const CFG = path.join(TMP, 'config');
fs.writeFileSync(CFG, 'Host predator\n  HostName 100.100.10.20\n  User x\nHost publico\n  HostName 8.8.8.8\nHost *\n  ServerAliveInterval 30\nHost lan\n  HostName 192.168.0.5\n');
const par = (extra) => ({ Self: { HostName: 'eu' }, Peer: { a: { HostName: 'fabio_pc', TailscaleIPs: ['100.100.10.20'], Online: true, CurAddr: '192.168.0.9:41641', Relay: 'sao', ...extra } } });
const mundo = (st, ping = 'pong from fabio-pc (100.100.10.20) via DERP(sao) in 40ms\n') => { const chamadas = []; return { chamadas, S: criarSessaoRemota({ sshConfig: CFG, historico: path.join(TMP, 'h.jsonl'), executar: async (cmd, args) => { chamadas.push([cmd, args]); if (cmd === 'tailscale' && args[0] === 'ping') return { code: 0, out: ping, err: '' }; if (cmd === 'tailscale') return st ? { code: 0, out: JSON.stringify(st), err: '' } : { code: 1, out: '', err: 'não' }; return { code: 0, out: 'FABIO_PC\n', err: '' }; } }) }; };
const pega = async (p) => { try { await p; } catch (e) { return e; } return assert.fail('devia recusar'); };

test('lista só host do tailnet, sem curinga', () => {
    assert.deepEqual(hostsTailnet(fs.readFileSync(CFG, 'utf8')).map((h) => h.nome), ['predator']);
    assert.equal(TAILNET('100.64.0.1'), true); assert.equal(TAILNET('100.128.0.1'), false); assert.equal(TAILNET('10.0.0.1'), false);
});

test('roda com cartão pelo caminho direto e traz o resultado', async () => {
    const { S, chamadas } = mundo(par());
    const e = await pega(S.rodar({ host: 'predator', comando: 'hostname' }));
    assert.equal(e.status, 428); assert.match(e.message + JSON.stringify(e.extra || {}), /Caminho direto: 192\.168\.0\.9:41641/);
    assert.equal(chamadas.filter(([c]) => c === 'ssh').length, 0, 'sem cartão o ssh não roda');
    const r = await S.rodar({ host: 'predator', comando: 'hostname', confirmacao: clica(e.extra) });
    assert.equal(r.ok, true); assert.equal(r.saida.trim(), 'FABIO_PC');
    const ssh = chamadas.find(([c]) => c === 'ssh')[1];
    assert.ok(ssh.includes('BatchMode=yes') && ssh.includes('ForwardAgent=no') && ssh.at(-3) === '--' && ssh.at(-2) === 'predator');
    const si = await S.situacao(); assert.equal(si.ultimas[0].comando, 'hostname'); assert.equal(si.hosts[0].nome, 'predator'); assert.equal(si.hosts[0].nome_ts, 'fabio_pc');
});

test('conexão ociosa (sem CurAddr): o ping acorda o caminho direto e a sessão abre', async () => {
    const { S, chamadas } = mundo(par({ CurAddr: '' }), 'pong from fabio-pc (100.100.10.20) via DERP(sao) in 40ms\npong from fabio-pc (100.100.10.20) via 192.168.0.41:41641 in 3ms\n');
    const e = await pega(S.rodar({ host: 'predator', comando: 'whoami' }));
    assert.equal(e.status, 428); assert.match(JSON.stringify(e.extra || {}) + e.message, /192\.168\.0\.41:41641/);
    assert.ok(chamadas.some(([c, a]) => c === 'tailscale' && a[0] === 'ping' && a.includes('--until-direct')));
    assert.equal((await S.situacao()).hosts[0].direto, true);
});

test('relay, offline, sem Tailscale e host de fora: a sessão não abre', async () => {
    assert.match((await pega(mundo(par({ CurAddr: '' })).S.rodar({ host: 'predator', comando: 'x' }))).message, /relay.*não abre/);
    assert.match((await pega(mundo(par({ Online: false })).S.rodar({ host: 'predator', comando: 'x' }))).message, /não está online/);
    assert.match((await pega(mundo(null).S.rodar({ host: 'predator', comando: 'x' }))).message, /Tailscale não respondeu/);
    for (const host of ['publico', 'lan', 'nada']) assert.equal((await pega(mundo(par()).S.rodar({ host, comando: 'x' }))).status, 400);
    assert.equal((await pega(mundo(par()).S.rodar({ host: 'predator', comando: 'a\nb' }))).status, 400);
});
