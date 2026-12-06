#!/usr/bin/env node
// D1043 · servidor próprio do hub (opcional): para quem quer deixar a Koema num servidor, além do celular e do computador.
// Usa o MESMO núcleo; guarda só o que o celular mandar (a pessoa escolhe as categorias no celular). Sem configuração: na primeira vez gera a
// chave em <dados>/chave (0600) e mostra no terminal uma vez; o celular adiciona "servidor próprio" com o endereço HTTPS e essa chave.
// Não responde conversa (não tem modelo): só guarda e devolve. HTTPS fica com o proxy da pessoa (Caddy, nginx, tailscale serve).
// Uso: node scripts/koema_hub_servidor.mjs [--dados ~/.koema-hub-servidor] [--porta 8790] [--host 127.0.0.1]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { atenderSync } from '../servidor/hub/nucleo.mjs';
import { abrirReplica } from '../servidor/hub/hub_servidor.mjs';

export function criarServidorHub({ dados, aparelho = 'servidor' }) {
  fs.mkdirSync(dados, { recursive: true, mode: 0o700 });
  const arqChave = path.join(dados, 'chave');
  let nova = false;
  if (!fs.existsSync(arqChave)) { fs.writeFileSync(arqChave, crypto.randomBytes(24).toString('base64url'), { mode: 0o600 }); nova = true; }
  const chave = fs.readFileSync(arqChave, 'utf8').trim();
  const replica = abrirReplica(path.join(dados, 'registros.jsonl'), aparelho);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type, x-koema-hub-chave', 'access-control-max-age': '600' };
  const resp = (res, st, d) => { res.writeHead(st, { ...cors, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(d)); };
  const servidor = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (u.pathname !== '/hub/sync' || req.method !== 'POST') return resp(res, 404, { erro: 'só POST /hub/sync' });
    const k = Buffer.from(String(req.headers['x-koema-hub-chave'] || '')), c = Buffer.from(chave);
    if (k.length !== c.length || !crypto.timingSafeEqual(k, c)) return resp(res, 401, { erro: 'chave inválida' });
    let corpo = '';
    for await (const b of req) { corpo += b; if (corpo.length > 4 * 1024 * 1024) return resp(res, 413, { erro: 'pedido grande demais' }); }
    try { return resp(res, 200, atenderSync(replica, JSON.parse(corpo))); } catch { return resp(res, 400, { erro: 'pedido inválido' }); }
  });
  return { servidor, chave, nova, replica };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (n, p) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : p; };
  const { servidor, chave, nova } = criarServidorHub({ dados: arg('dados', path.join(os.homedir(), '.koema-hub-servidor')) });
  const porta = Number(arg('porta', 8790)), host = arg('host', '127.0.0.1');
  servidor.listen(porta, host, () => {
    console.log(`hub da Koema em http://${host}:${porta}/hub/sync (ponha HTTPS na frente)`);
    if (nova) console.log(`chave para o celular (só aparece agora; fica em ${arg('dados', '~/.koema-hub-servidor')}/chave): ${chave}`);
  });
}
