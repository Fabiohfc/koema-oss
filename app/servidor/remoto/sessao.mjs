// D1037 · Sessão remota pela Tailscale: roda uma tarefa (um comando) numa máquina do próprio tailnet por ssh e traz o resultado.
// Regras: (1) só host do ~/.ssh/config cujo HostName é IP da Tailscale (100.64.0.0/10); (2) a sessão só abre se a Tailscale disser que
// o aparelho está online E com caminho DIRETO (CurAddr): via relay DERP (servidor da Tailscale) recusa, para nenhum dado passar por
// terceiro; (3) cada tarefa passa pelo cartão com host, IP, caminho e o comando exato; (4) ssh em BatchMode, sem agente nem túnel.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { recusa, exigeConfirmacao } from '../onda2/comum.mjs';

export const TAILNET = (ip) => { const p = String(ip).split('.').map(Number); return p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) && p[0] === 100 && p[1] >= 64 && p[1] <= 127; };

/** Hosts do ssh config com HostName no tailnet (sem curinga). */
export function hostsTailnet(texto) {
    const hosts = [];
    let atual = [];
    for (const cru of String(texto || '').split('\n')) {
        const l = cru.trim(); if (!l || l.startsWith('#')) continue;
        const [k, ...v] = l.split(/\s+/), val = v.join(' ');
        if (/^host$/i.test(k)) { atual = val.split(/\s+/).filter((h) => !/[*?!]/.test(h)).map((nome) => ({ nome, ip: null })); hosts.push(...atual); }
        else if (/^match$/i.test(k)) atual = [];
        else if (/^hostname$/i.test(k)) for (const h of atual) h.ip ??= val;
    }
    const vistos = new Set();
    return hosts.filter((h) => h.ip && TAILNET(h.ip) && /^[A-Za-z0-9._-]{1,64}$/.test(h.nome) && !vistos.has(h.nome) && vistos.add(h.nome));
}

/** Estado do aparelho na Tailscale a partir de `tailscale status --json`. CurAddr preenchido = caminho direto; vazio = relay DERP. */
export function estadoPar(status, ip) {
    const par = Object.values(status?.Peer || {}).find((p) => (p.TailscaleIPs || []).includes(ip));
    if (!par) return { achado: false, online: false, direto: false, caminho: null };
    return { achado: true, nome_ts: par.HostName, online: par.Online === true, direto: Boolean(par.CurAddr), caminho: par.CurAddr || (par.Relay ? `relay ${par.Relay}` : null) };
}

const roda = (cmd, args, { timeout = 20_000, max = 64 * 1024 } = {}) => new Promise((ok) => {
    let out = '', err = '', fim = false;
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const t = setTimeout(() => { if (!fim) p.kill('SIGKILL'); }, timeout);
    p.stdout.on('data', (b) => { if (out.length < max) out += b; });
    p.stderr.on('data', (b) => { if (err.length < max) err += b; });
    p.on('error', (e) => { fim = true; clearTimeout(t); ok({ code: -1, out, err: String(e.message) }); });
    p.on('close', (code, sinal) => { fim = true; clearTimeout(t); ok({ code: sinal ? -1 : code, out: out.slice(0, max), err: (sinal ? 'tempo esgotado' : err).slice(0, 4000) }); });
});

export function criarSessaoRemota({ sshConfig = path.join(os.homedir(), '.ssh', 'config'), historico = null, executar = roda } = {}) {
    const hosts = () => hostsTailnet(fs.existsSync(sshConfig) ? fs.readFileSync(sshConfig, 'utf8') : '');
    const status = async () => {
        const r = await executar('tailscale', ['status', '--json'], { timeout: 8000 });
        if (r.code !== 0) return null;
        try { return JSON.parse(r.out); } catch { return null; }
    };
    // Conexão ociosa fica sem CurAddr mesmo com caminho direto: o ping da Tailscale (pacotes de descoberta, sem dado do usuário) acorda o caminho
    // e diz por onde respondeu. "via <ip>:<porta>" = direto; "via DERP(...)" = relay, que continua recusado.
    const acorda = async (h, e) => {
        if (!e.online || e.direto) return e;
        const r = await executar('tailscale', ['ping', '-c', '3', '--until-direct', '--timeout', '3s', h.ip], { timeout: 15_000 });
        const via = String(r.out).match(/via (\d{1,3}(?:\.\d{1,3}){3}:\d+)/g)?.pop()?.slice(4);
        return via ? { ...e, direto: true, caminho: via } : e;
    };
    const lerHistorico = () => { try { return fs.readFileSync(historico, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
    async function situacao() {
        const st = await status();
        return { tailscale: Boolean(st), eu: st?.Self?.HostName ?? null, hosts: await Promise.all(hosts().map(async (h) => ({ ...h, ...await acorda(h, estadoPar(st, h.ip)) }))), ultimas: lerHistorico().slice(-5).reverse() };
    }
    async function rodar(corpo = {}) {
        const h = hosts().find((x) => x.nome === corpo.host);
        if (!h) recusa(400, 'host fora da lista: só máquinas do ssh config com IP da Tailscale (100.64.0.0/10)');
        const comando = String(corpo.comando || '').trim();
        if (!comando || comando.length > 500 || /[\x00-\x08\x0a-\x1f\x7f]/.test(comando)) recusa(400, 'tarefa: um comando de 1 a 500 caracteres, numa linha só');
        const st = await status();
        if (!st) recusa(409, 'a Tailscale não respondeu nesta máquina: sem ela a sessão remota não abre');
        const e = await acorda(h, estadoPar(st, h.ip));
        if (!e.online) recusa(409, `${h.nome} (${h.ip}) não está online na Tailscale: a sessão não abre`);
        if (!e.direto) recusa(409, `${h.nome} só é alcançável por relay da Tailscale (${e.caminho}): a sessão não abre, para nenhum dado passar por servidor de terceiro`);
        const resumo = `Rodar uma tarefa em ${h.nome} (${e.nome_ts}, ${h.ip}) pela Tailscale.\nCaminho direto: ${e.caminho} (sem relay: nenhum servidor de terceiro no meio).\nssh sem agente nem túnel; o comando roda com os poderes do seu usuário lá.\nComando: ${comando}`;
        exigeConfirmacao(corpo, resumo);
        const t0 = Date.now();
        const r = await executar('ssh', ['-o', 'BatchMode=yes', '-o', 'ForwardAgent=no', '-o', 'ForwardX11=no', '-o', 'ClearAllForwardings=yes', '-o', 'ConnectTimeout=8', '-o', 'RequestTTY=no', '--', h.nome, comando], { timeout: 60_000 });
        const reg = { em: new Date(t0).toISOString(), host: h.nome, ip: h.ip, caminho: e.caminho, comando, ok: r.code === 0, codigo: r.code, ms: Date.now() - t0, saida: r.out.slice(0, 4000), ...(r.code ? { erro: r.err.slice(0, 1000) } : {}) };
        if (historico) { fs.mkdirSync(path.dirname(historico), { recursive: true }); fs.appendFileSync(historico, `${JSON.stringify(reg)}\n`); }
        return reg;
    }
    return { situacao, rodar, hosts };
}

export function registrar(roteador, sessao) {
    roteador.leitura('/api/k/remoto/situacao', () => sessao.situacao());
    roteador.escrita('/api/k/remoto/rodar', async (c) => sessao.rodar(c));
}
